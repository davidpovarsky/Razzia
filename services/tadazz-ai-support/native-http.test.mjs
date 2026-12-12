import test from "node:test"
import assert from "node:assert/strict"
import { SupportPolicy } from "./policy.mjs"
import { ChannelStore } from "./channel-store.mjs"
import { SupportRuntime } from "./runtime.mjs"
import { createSupportServer } from "./server.mjs"
import { sign } from "./protocol.mjs"
import { mockSupportAnswer } from "./test-support.mjs"

test("signed native local HTTP streams real milestones and a grounded answer, resumes state and hands off", async (t) => {
  const key = "synthetic-native-http-key-01234567890123456789"
  const now = Date.now(),
    clock = () => now
  const policy = new SupportPolicy(":memory:", { enabled: true }, clock)
  const store = new ChannelStore(policy, key, clock)
  let calls = 0
  const runtime = new SupportRuntime({
    policy,
    store,
    clock,
    flags: { native: true, web: false },
    authority: (p) =>
      new Promise((resolve) => {
        resolve({
          entitlement: {
            ...p,
            active: true,
            checkedAt: now,
            expiresAt: now + 3600000,
          },
          diagnostic: { available: true, liveRooms: 0, failures: {} },
        })
      }),
    respond: (text, context) =>
      new Promise((resolve) => {
        calls += 1

        resolve({
          ...mockSupportAnswer(text, context),
          openUi:
            'root = SupportCard("Title", [Steps("Edit", ["Change the title"])])',
        })
      }),
  })
  const { server } = createSupportServer({
    runtime,
    store,
    alerts: {},
    keys: { site: key },
    clock,
  })
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve)
    })
    policy.close()
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const body = {
    accountId: "http-account",
    gameId: "http-game",
    eventId: "http-event",
    text: "game title",
    lang: "en",
    navigationTargetIds: [],
  }
  const request = (action, payload, signed = true) =>
    new Promise((resolve) => {
      const path = `/internal/native/${action}`
      const raw = Buffer.from(JSON.stringify(payload))

      resolve(
        fetch(base + path, {
          method: "POST",
          body: raw,
          headers: signed ? sign(key, { role: "site", path, raw, now }) : {},
        }),
      )
    })
  assert.equal((await request("turn", body, false)).status, 404)
  const res = await request("turn", body)
  assert.equal(res.status, 200)
  assert.match(res.headers.get("content-type"), /text\/event-stream/)
  const frames = (await res.text())
    .trim()
    .split("\n\n")
    .map((frame) => {
      const [event, data] = frame.split("\n")

      return { event: event.slice(7), data: JSON.parse(data.slice(6)) }
    })
  assert.deepEqual(
    frames.filter((x) => x.event === "progress").map((x) => x.data.kind),
    ["diagnostic", "lookup", "compose"],
  )
  assert.equal(frames.at(-1).data.answer.generated, true)
  assert.match(frames.at(-1).data.answer.openUi, /SupportCard/)
  const scope = { accountId: body.accountId, gameId: body.gameId }
  assert.equal((await (await request("state", scope)).json()).history.length, 2)
  assert.equal((await (await request("handoff", scope)).json()).handoff, true)
  const after = await (
    await request("turn", { ...body, eventId: "after-handoff" })
  ).text()
  assert.match(after, /"handoff":true/)
  assert.equal(calls, 1)
  assert.equal(
    (await request("state", { ...scope, account: "extra" })).status,
    400,
  )
})
