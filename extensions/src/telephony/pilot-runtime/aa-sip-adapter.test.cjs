"use strict"

const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const { once } = require("node:events")
const http = require("node:http")
const test = require("node:test")
const { createCallAdapter, readCallFrame } = require("./aa-sip-adapter.cjs")
const { createServer, readConfig } = require("./aa-sip-pilot.cjs")

const did = "+441632960001"
const caller = "+447700900001"
const token = "synthetic-only-aa-adapter-token-000"
const pilotSecret = "synthetic-only-pilot-phone-secret-000"
const gameId = "first-room"
const rosterPlayerId = "player-one"
const inviteCode = "012345"
const hangup = { action: "hangup" }
const cues = (...ids) => ({ action: "continue", cues: ids })

function makeFrameFactory(defaults = {}) {
  const callId = randomUUID()
  return (event, extra = {}) => ({
    event,
    callId,
    eventId: randomUUID(),
    did,
    caller,
    ...defaults,
    ...extra,
  })
}

function state(changes = {}) {
  return {
    gameId,
    inviteCode,
    epoch: 7,
    acceptingAnswers: true,
    answeredCurrentQuestion: false,
    answersCount: 5,
    isSupportedOnPstn: true,
    ...changes,
  }
}

function joined(changes = {}) {
  return {
    status: 200,
    ok: true,
    data: {
      ok: true,
      joined: true,
      rosterPlayerId,
      phoneE164: caller,
      state: state(changes),
    },
  }
}

function success(data) {
  return { status: 200, ok: true, data: { ok: true, ...data } }
}

async function enterCode(adapter, frame, code = inviteCode) {
  let reply
  for (const digit of code)
    reply = await adapter.handle(frame("digit", { digit }))
  return reply
}

test("collects six digits before admission and re-prompts for an unknown code", async () => {
  const requests = []
  const adapter = createCallAdapter({
    backend: async (payload) => {
      requests.push(payload)
      return payload.inviteCode === inviteCode
        ? joined()
        : {
            status: 404,
            ok: false,
            data: { error: "errors:game.notFound" },
          }
    },
  })
  const frame = makeFrameFactory()
  assert.deepEqual(await adapter.handle(frame("start")), cues("000"))
  assert.deepEqual(await adapter.handle(frame("poll")), cues())
  const initialDigit = frame("digit", { digit: "8" })
  await adapter.handle(initialDigit)
  await adapter.handle(initialDigit)
  assert.deepEqual(await enterCode(adapter, frame, "54321"), cues("006"))
  assert.equal(requests.length, 1)
  assert.equal(requests[0].inviteCode, "854321")
  assert.deepEqual(await enterCode(adapter, frame), cues("001"))
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1], {
    action: "join_or_poll",
    callId: "aa-sip:" + frame("poll").callId,
    phone: caller,
    inviteCode,
  })
})

test("a room at its licence cap plays unavailable instead of requesting another PIN", async () => {
  const requests = []
  const adapter = createCallAdapter({
    backend: async (payload) => {
      requests.push(payload)
      return { status: 403, ok: false, data: { reason: "participant_limit" } }
    },
  })
  const frame = makeFrameFactory()
  await adapter.handle(frame("start"))
  assert.deepEqual(await enterCode(adapter, frame), cues("008"))
  assert.equal(requests.length, 1)
})

test("pins game and roster and maps only an eligible keypad digit into the authoritative epoch", async () => {
  const requests = []
  let allowedAnswers = 5
  let epoch = 7
  let pending = false
  let survey = false
  let lastVerdict
  let answered = false
  const adapter = createCallAdapter({
    backend: async (payload) => {
      requests.push(payload)
      const changes = {
        inviteCode: payload.gameId ? "543210" : inviteCode,
        epoch,
        answersCount: allowedAnswers,
        lastVerdict,
        answeredCurrentQuestion: answered,
      }
      if (payload.action === "answer") {
        answered = true
        return success({
          accepted: true,
          correct: !pending && payload.answerIndex === 4,
          isSurvey: survey,
          verdictPending: pending,
          rosterPlayerId,
          state: state({ ...changes, answeredCurrentQuestion: true }),
        })
      }
      if (payload.action === "hangup") return success({})
      return joined(changes)
    },
  })
  const frame = makeFrameFactory()
  await adapter.handle(frame("start"))
  await enterCode(adapter, frame)

  const answer = frame("digit", { digit: "5" })
  assert.deepEqual(await adapter.handle(answer), cues("007", "002"))
  assert.deepEqual(await adapter.handle(answer), cues("007", "002"))
  const answers = () => requests.filter(({ action }) => action === "answer")
  assert.equal(answers().length, 1)
  assert.deepEqual(answers()[0], {
    action: "answer",
    gameId,
    rosterPlayerId,
    phone: caller,
    callId: "aa-sip:" + answer.callId,
    answerIndex: 4,
    epoch: 7,
  })
  assert.deepEqual(
    await adapter.handle(frame("digit", { digit: "3" })),
    cues("004"),
  )
  epoch = 8
  answered = false
  allowedAnswers = 4
  pending = true
  assert.deepEqual(
    await adapter.handle(frame("digit", { digit: "5" })),
    cues("004"),
  )
  assert.deepEqual(
    await adapter.handle(frame("digit", { digit: "2" })),
    cues("007"),
  )
  lastVerdict = { epoch: 8, correct: false }
  assert.deepEqual(await adapter.handle(frame("poll")), cues("003"))
  assert.deepEqual(await adapter.handle(frame("poll")), cues())

  epoch = 9
  survey = true
  pending = false
  answered = false
  assert.deepEqual(
    await adapter.handle(frame("digit", { digit: "4" })),
    cues("007"),
  )
  assert.equal(answers().length, 3)
  assert.deepEqual(await adapter.handle(frame("hangup")), hangup)
  assert.deepEqual(requests.at(-1), {
    action: "hangup",
    gameId,
    rosterPlayerId,
    phone: caller,
    callId: "aa-sip:" + answer.callId,
  })
  assert.deepEqual(await adapter.handle(frame("digit", { digit: "1" })), hangup)
})

test("suppresses an in-flight admission response after hangup and retries uncertain cleanup", async () => {
  let giveJoin
  let notifyJoin
  let hangups = 0
  const waiting = new Promise((resolve) => {
    notifyJoin = resolve
  })
  const adapter = createCallAdapter({
    backend: (payload) => {
      if (payload.action === "join_or_poll") {
        notifyJoin()
        return new Promise((resolve) => {
          giveJoin = resolve
        })
      }
      assert.equal(payload.rosterPlayerId, rosterPlayerId)
      hangups += 1
      return Promise.resolve(
        hangups === 1 ? { status: 0, ok: false } : success({}),
      )
    },
  })
  const frame = makeFrameFactory()
  await adapter.handle(frame("start"))
  const admission = enterCode(adapter, frame)
  await waiting
  const end = frame("hangup")
  const first = adapter.handle(end)
  giveJoin(joined())
  assert.deepEqual(await admission, hangup)
  assert.equal(await first, null)
  assert.deepEqual(await adapter.handle(end), hangup)
  assert.deepEqual(await adapter.handle(end), hangup)
  assert.equal(hangups, 2)
})

test("a redial does not let delayed events from the previous bound call affect the new call", async () => {
  const requests = []
  const adapter = createCallAdapter({
    backend: async (payload) => {
      requests.push(payload)
      return joined()
    },
  })
  const first = makeFrameFactory()
  const second = makeFrameFactory()
  await adapter.handle(first("start"))
  await enterCode(adapter, first)
  await adapter.handle(second("start"))
  await enterCode(adapter, second)
  assert.deepEqual(await adapter.handle(first("digit", { digit: "1" })), hangup)
  assert.deepEqual(await adapter.handle(first("hangup")), hangup)
  assert.equal(requests.length, 2)
  assert.deepEqual(await adapter.handle(second("poll")), cues())
  assert.equal(requests.at(-1).callId, "aa-sip:" + second("poll").callId)
})

test("rejects withheld callers and stops a conflict before accepting or sending an answer", async () => {
  const requests = []
  const adapter = createCallAdapter({
    backend: async (payload) => {
      requests.push(payload)
      return payload.action === "hangup"
        ? success({})
        : joined({ inviteCode: "999999" })
    },
  })
  const withheld = makeFrameFactory({ caller: null })
  assert.deepEqual(await adapter.handle(withheld("start")), hangup)
  assert.equal(requests.length, 0)

  const frame = makeFrameFactory()
  await adapter.handle(frame("start"))
  assert.deepEqual(await enterCode(adapter, frame), hangup)
  assert.deepEqual(await adapter.handle(frame("digit", { digit: "5" })), hangup)
  assert.deepEqual(await adapter.handle(frame("hangup")), hangup)
  assert.deepEqual(
    requests.map(({ action }) => action),
    ["join_or_poll", "hangup"],
  )
  assert.equal(requests[1].gameId, gameId)

  const invalid = frame("digit", { digit: "1\n" })
  assert.equal(readCallFrame(invalid, did), null)
})

test("frees all 1,000 active slots immediately after a full call tier closes", async () => {
  const adapter = createCallAdapter({
    backend: async () =>
      assert.fail("code collection must not access the backend"),
  })
  const firstTier = Array.from({ length: 1_000 }, () => makeFrameFactory())
  const secondTier = Array.from({ length: 1_000 }, () => makeFrameFactory())
  const attemptedStart = secondTier[0]("start")

  const firstStarts = await Promise.all(
    firstTier.map((frame) => adapter.handle(frame("start"))),
  )
  assert.ok(firstStarts.every(({ cues }) => cues?.[0] === "000"))
  assert.deepEqual(await adapter.handle(attemptedStart), hangup)
  await Promise.all(firstTier.map((frame) => adapter.handle(frame("hangup"))))
  assert.deepEqual(await adapter.handle(firstTier[0]("start")), hangup)

  const secondStarts = await Promise.all(
    secondTier.map((frame) => adapter.handle(frame("start"))),
  )
  assert.ok(secondStarts.every(({ cues }) => cues?.[0] === "000"))
  assert.deepEqual(await adapter.handle(firstTier[0]("poll")), hangup)
  assert.deepEqual(await adapter.handle(firstTier[0]("hangup")), hangup)
})

test("retains pending game cleanup when replay tombstones turn over", async () => {
  const cleanupRequests = []
  const adapter = createCallAdapter({
    now: () => 0,
    backend: async (payload) => {
      if (payload.action === "join_or_poll") return joined()
      cleanupRequests.push(payload)
      return cleanupRequests.length === 1
        ? { status: 0, ok: false }
        : success({})
    },
  })
  const admitted = makeFrameFactory()
  const firstStart = admitted("start")
  await adapter.handle(firstStart)
  await enterCode(adapter, admitted)
  const end = admitted("hangup")
  assert.equal(await adapter.handle(end), null)

  let lastStart
  for (let batch = 0; batch < 16; batch += 1) {
    const calls = Array.from({ length: 1_000 }, () => makeFrameFactory())
    const starts = calls.map((frame) => frame("start"))
    lastStart = starts.at(-1)
    const results = await Promise.all(
      starts.map((frame) => adapter.handle(frame)),
    )
    assert.ok(results.every(({ cues }) => cues?.[0] === "000"))
    await Promise.all(calls.map((frame) => adapter.handle(frame("hangup"))))
  }
  assert.deepEqual(await adapter.handle(lastStart), hangup)
  assert.deepEqual(await adapter.handle(firstStart), hangup)
  assert.deepEqual(
    await adapter.handle({ ...end, caller: "+447700900002" }),
    hangup,
  )
  assert.equal(cleanupRequests.length, 1)
  assert.deepEqual(await adapter.handle(end), hangup)
  assert.equal(cleanupRequests.length, 2)
  assert.deepEqual(cleanupRequests[1], cleanupRequests[0])
})

test("requires explicit safe configuration and uses authenticated local HTTP", async (t) => {
  const configEnv = {
    TADA_AA_SIP_ENABLED: "1",
    TADA_AA_SIP_DID: did,
    TADA_AA_SIP_TOKEN: token,
    TADA_PILOT_SECRET: pilotSecret,
  }
  assert.equal(readConfig({}), null)
  assert.throws(() =>
    readConfig({ ...configEnv, TADA_ACTIVE_GAME_ID: "forced-room" }),
  )
  assert.throws(() =>
    readConfig({
      ...configEnv,
      TADA_RAZZIA_API_URL:
        "http://127.0.0.1.example.test/api/games/pilot-phone",
    }),
  )
  assert.throws(() =>
    readConfig({ ...configEnv, TADA_AA_SIP_TOKEN: pilotSecret }),
  )

  const requests = []
  const backend = http.createServer(async (req, res) => {
    assert.equal(req.url, "/api/games/pilot-phone")
    assert.equal(req.headers["x-tada-pilot-secret"], pilotSecret)
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    requests.push(JSON.parse(Buffer.concat(chunks)))
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify(joined().data))
  })
  backend.listen(0, "127.0.0.1")
  await once(backend, "listening")
  t.after(() => backend.close())
  const service = createServer(
    readConfig({
      ...configEnv,
      TADA_RAZZIA_API_URL: `http://127.0.0.1:${backend.address().port}/api/games/pilot-phone`,
    }),
  )
  service.listen(0, "127.0.0.1")
  await once(service, "listening")
  t.after(() => service.close())
  const base = `http://127.0.0.1:${service.address().port}`
  const frame = makeFrameFactory()
  const send = (input, authorization = "Bearer " + token) =>
    fetch(base + "/v1/aa-sip/call", {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify(input),
    })

  assert.deepEqual(await fetch(base + "/health").then((res) => res.json()), {
    status: "ready",
  })
  assert.equal(
    (await send(frame("start"), "Bearer " + pilotSecret)).status,
    401,
  )
  assert.equal(
    (await send(frame("start", { did: "+441632960002" }))).status,
    400,
  )
  assert.equal(
    (await send(frame("start", { extra: "x".repeat(1200) }))).status,
    413,
  )
  assert.deepEqual(
    await send(frame("start")).then((res) => res.json()),
    cues("000"),
  )
  assert.equal(requests.length, 0)
  for (const digit of inviteCode) {
    const accepted = await send(frame("digit", { digit }))
    assert.equal(accepted.status, 200)
    await accepted.json()
  }
  assert.equal(requests.length, 1)
  assert.equal(requests[0].inviteCode, inviteCode)
  assert.equal(requests[0].dialedNumber, undefined)
})

test("plays a terminal cue after the last rejected room code", async () => {
  const requests = []
  const adapter = createCallAdapter({
    backend: async (payload) => {
      requests.push(payload)
      return { status: 404, ok: false, data: { error: "errors:game.notFound" } }
    },
  })
  const frame = makeFrameFactory()
  assert.deepEqual(await adapter.handle(frame("start")), cues("000"))
  assert.deepEqual(await enterCode(adapter, frame, "000001"), cues("006"))
  assert.deepEqual(await enterCode(adapter, frame, "000002"), cues("006"))
  assert.deepEqual(await enterCode(adapter, frame, "000003"), cues("008"))
  assert.deepEqual(await adapter.handle(frame("poll")), hangup)
  assert.deepEqual(await adapter.handle(frame("hangup")), hangup)
  assert.equal(requests.length, 3)
})

for (const [name, factory] of [
  ["pilot", createCallAdapter],
  ["deployed A&A", require("../aa-sip-runtime/aa-sip-adapter.cjs").createCallAdapter],
]) {
  test(name + " multiselect collects digits, confirms once, clears on epoch and preserves single voting", async () => {
    const answers = []
    let epoch = 7
    let answered = false
    let multi = true
    const current = () => ({
      epoch,
      isMultipleSelection: multi,
      answeredCurrentQuestion: answered,
    })
    const adapter = factory({
      backend: async (payload) => {
        if (payload.action === "answer") {
          answers.push(payload)
          answered = true
          return success({
            accepted: true,
            correct: true,
            rosterPlayerId,
            state: state(current()),
          })
        }
        if (payload.action === "hangup") return success({})
        return joined(current())
      },
    })
    const frame = makeFrameFactory()
    const press = (digit) => adapter.handle(frame("digit", { digit }))
    await adapter.handle(frame("start"))
    await enterCode(adapter, frame)
    await press("1")
    await press("3")
    await press("3")
    assert.equal(answers.length, 0)
    await press("0")
    assert.equal(answers.length, 0)
    const confirm = frame("digit", { digit: "#" })
    await adapter.handle(confirm)
    await adapter.handle(confirm)
    assert.equal(answers.length, 1)
    assert.deepEqual(answers[0].answerIndexes, [0, 2])
    assert.equal(answers[0].epoch, 7)
    assert.equal(answers[0].answerIndex, undefined)
    epoch = 8
    answered = false
    await press("4")
    epoch = 9
    await press("#")
    assert.equal(answers.length, 1)
    await press("2")
    await press("*")
    await press("#")
    assert.equal(answers.length, 1)
    await press("5")
    await press("#")
    assert.deepEqual(answers[1].answerIndexes, [4])
    assert.equal(answers[1].epoch, 9)
    epoch = 10
    answered = false
    multi = false
    await press("2")
    assert.equal(answers[2].answerIndex, 1)
    assert.equal(answers[2].answerIndexes, undefined)
    await adapter.handle(frame("hangup"))
  })
}
