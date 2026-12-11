import { test } from "node:test"
import assert from "node:assert/strict"
import { createHmac, randomBytes } from "node:crypto"
import { SupportPolicy } from "./policy.mjs"
import { SupportIdentity } from "./identity.mjs"
import { ChannelStore } from "./channel-store.mjs"
import { SupportRuntime } from "./runtime.mjs"
import { AlertWorker } from "./outbox.mjs"
import { sign } from "./protocol.mjs"
import { createSupportServer } from "./server.mjs"
test("real loopback HTTP: signed issue, Crisp pairing, verified incident, four deliveries, signed Resend receipt", async (t) => {
  const key = "synthetic-key-0123456789012345678901234567",
    now = Date.now(),
    clock = () => now
  const policy = new SupportPolicy(":memory:", { enabled: true }, clock),
    identity = new SupportIdentity(":memory:", randomBytes(32), clock),
    store = new ChannelStore(policy, key, clock)
  const rt = new SupportRuntime({
    policy,
    identity,
    store,
    clock,
    flags: { web: true },
    authority: (p) =>
      Promise.try(() => ({
        entitlement: {
          ...p,
          active: true,
          checkedAt: now,
          expiresAt: now + 3600000,
        },
        diagnostic: { available: true, liveRooms: 1, failures: { phone: 2 } },
      })),
  })
  const deliveries = [],
    sent = []
  const transport = (a) =>
    Promise.try(() => {
      deliveries.push(a)

      return { kind: "accepted", receipt: `synthetic-${deliveries.length}` }
    })
  const alerts = new AlertWorker(
      policy,
      { email: transport, whatsapp: transport },
      clock,
    ),
    crisp = {
      enabled: true,
      websiteId: "f6d46852-8268-450a-b959-5b71f6a3db0d",
      signingSecret: key,
    },
    resend = {
      enabled: true,
      signingSecret: `whsec_${Buffer.from(key).toString("base64")}`,
    }
  const { server, tick } = createSupportServer({
    runtime: rt,
    store,
    alerts,
    keys: { site: key, gateway: `${key}g`, operator: `${key}o` },
    crisp,
    resend,
    clock,
    send: {
      web: (a, text) =>
        Promise.try(() => {
          sent.push(text)

          return true
        }),
    },
  })
  await new Promise((r) => {
    server.listen(0, "127.0.0.1", r)
  })
  t.after(async () => {
    await new Promise((r) => {
      server.close(r)
    })
    identity.close()
    policy.close()
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const path = "/internal/issue",
    body = Buffer.from(
      JSON.stringify({ accountId: "a", gameId: "g", channel: "web" }),
    ),
    headers = sign(key, {
      role: "site",
      path,
      raw: body,
      now,
    })
  assert.equal((await fetch(base + path, { method: "POST", body })).status, 404)
  const res = await fetch(base + path, { method: "POST", body, headers })
  assert.equal(res.status, 200)
  const issued = await res.json()
  assert.ok(issued.ok)
  assert.equal(
    (await fetch(base + path, { method: "POST", body, headers })).status,
    404,
  )
  const event = (text, fp) =>
    Promise.try(() => {
      const raw = Buffer.from(
        JSON.stringify({
          website_id: crisp.websiteId,
          event: "message:send",
          data: {
            website_id: crisp.websiteId,
            session_id: "session_12345678-1234-1234-1234-123456789012",
            from: "user",
            origin: "chat",
            type: "text",
            content: text,
            fingerprint: fp,
          },
        }),
      )
      const ts = String(now),
        sig = createHmac("sha256", key)
          .update(`[${ts};`)
          .update(raw)
          .update("]")
          .digest("hex")

      return fetch(`${base}/webhooks/crisp`, {
        method: "POST",
        body: raw,
        headers: { "x-crisp-request-timestamp": ts, "x-crisp-signature": sig },
      })
    })
  assert.equal((await event(`TADAZZ SUPPORT ${issued.code}`, 1)).status, 200)
  await tick()
  assert.match(sent[0], /Verified/)
  assert.equal(
    (await event("phone not working and everyone is stuck right now", 2))
      .status,
    200,
  )
  await tick()
  assert.equal(
    policy.db.prepare("SELECT severity FROM incidents").get().severity,
    "P0",
  )
  assert.equal(await alerts.runBatch(), 4)
  assert.equal(deliveries.length, 4)
  const { receipt } = policy.db
    .prepare("SELECT receipt FROM alert_outbox WHERE channel='email' LIMIT 1")
    .get()
  const raw = Buffer.from(
      JSON.stringify({ type: "email.delivered", data: { email_id: receipt } }),
    ),
    ts = String(Math.floor(now / 1000)),
    id = "msg_test"
  const sig = `v1,${createHmac("sha256", key)
    .update(`${id}.${ts}.`)
    .update(raw)
    .digest("base64")}`
  assert.equal(
    (await fetch(`${base}/webhooks/resend`, { method: "POST", body: raw }))
      .status,
    403,
  )
  assert.equal(
    (
      await fetch(`${base}/webhooks/resend`, {
        method: "POST",
        body: raw,
        headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": sig },
      })
    ).status,
    200,
  )
  assert.equal(
    policy.db
      .prepare("SELECT count(*) AS n FROM alert_outbox WHERE state='delivered'")
      .get().n,
    1,
  )
})

test("first-party Studio uses signed loopback turns and verified licence, no paid provider", async (t) => {
  const key = "synthetic-studio-bridge-key-not-a-real-secret"
  const policy = new SupportPolicy(":memory:", { enabled: true })
  const identity = new SupportIdentity(":memory:", randomBytes(32))
  const store = new ChannelStore(policy, key)
  let calls = 0
  const runtime = new SupportRuntime({
    policy,
    identity,
    store,
    flags: { web: true },
    studioEnabled: true,
    authority: async (p) => ({
      entitlement: {
        ...p,
        active: p.accountId === "a" && p.gameId === "g",
        checkedAt: Date.now(),
        expiresAt: Date.now() + 600000,
      },
      diagnostic: { available: false },
    }),
    answerer: async ({ allowedTargets, onUsage }) => {
      calls++
      onUsage(500)
      return {
        text: "Open the timing control of the selected question.",
        evidenceIds: ["editor-timer"],
        targetIds: allowedTargets.includes("editor.timer")
          ? ["editor.timer"]
          : [],
        steps: ["Select a question"],
        checklist: [],
        choices: [],
        handoff: false,
      }
    },
  })
  const { server } = createSupportServer({
    runtime,
    store,
    keys: { site: key, gateway: key + "g", operator: key + "o" },
    alerts: {},
  })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  t.after(async () => {
    await new Promise((r) => server.close(r))
    identity.close()
    policy.close()
  })
  const base = "http://127.0.0.1:" + server.address().port
  const path = "/internal/studio/turn"
  const payload = {
    accountId: "a",
    gameId: "g",
    conversationId: "c",
    eventId: "1",
    text: "timer",
    lang: "en",
    allowedTargets: ["editor.timer"],
  }
  const call = async (p, body, signed = true) => {
    const raw = Buffer.from(JSON.stringify(body))
    return fetch(base + p, {
      method: "POST",
      body: raw,
      headers: signed
        ? sign(key, { role: "site", path: p, raw, now: Date.now() })
        : {},
    })
  }
  assert.equal((await call(path, payload, false)).status, 404)
  assert.deepEqual(
    await (await call("/internal/studio/capabilities", {})).json(),
    { enabled: true, version: 1 },
  )
  assert.deepEqual(
    await (await call(path, { ...payload, gameId: "foreign" })).json(),
    { ok: false },
  )
  assert.equal(calls, 0)
  const r = await call(path, payload)
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), {
    ok: true,
    text: "Open the timing control of the selected question.",
    generated: true,
    handoff: false,
    targetIds: ["editor.timer"],
    steps: ["Select a question"],
    checklist: [],
    choices: [],
  })
  assert.equal(calls, 1)
  assert.deepEqual(await (await call(path, payload)).json(), { ok: false })
  assert.equal(calls, 1)
})
