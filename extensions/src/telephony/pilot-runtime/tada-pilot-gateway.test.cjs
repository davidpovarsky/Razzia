"use strict"
const test = require("node:test")
const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const http = require("node:http")

test("three persistent calls vote once on each question without an intervening timeout poll", async () => {
  let epoch = 1
  let accepting = true
  const votes = new Map()
  const submissions = []
  const state = (callId) => ({
    gameId: "same-live-room",
    epoch,
    acceptingAnswers: accepting,
    answeredCurrentQuestion: votes.has(epoch + ":" + callId),
    answersCount: 5,
    isSurvey: true,
  })
  const backend = http.createServer((req, res) => {
    assert.equal(
      req.headers["x-tada-pilot-secret"],
      process.env.TADA_PILOT_INTERNAL_SECRET,
    )
    let raw = ""
    req.on("data", (data) => (raw += data))
    req.on("end", () => {
      const body = JSON.parse(raw)
      let accepted = false
      if (body.action === "answer") {
        accepted =
          accepting &&
          body.epoch === epoch &&
          !votes.has(epoch + ":" + body.callId)
        submissions.push({ epoch, promptEpoch: body.epoch, accepted })
        if (accepted) votes.set(epoch + ":" + body.callId, body.answerIndex)
      }
      res.setHeader("content-type", "application/json")
      res.end(
        JSON.stringify({
          ok: true,
          joined: true,
          rosterPlayerId: body.callId,
          accepted,
          isSurvey: true,
          state: state(body.callId),
        }),
      )
    })
  })
  await new Promise((r) => backend.listen(0, "127.0.0.1", r))
  process.env.TADA_PILOT_SECRET = "gateway-persistent-calls-regression-secret"
  process.env.TADA_PILOT_INTERNAL_SECRET =
    "gateway-separate-internal-regression-secret"
  process.env.TADA_RAZZIA_API_URL = "http://127.0.0.1:" + backend.address().port
  const { server } = require("./tada-pilot-gateway.cjs")
  assert.ok(
    server.keepAliveTimeout > 120_000,
    "gateway outlives the proxy idle connection lifetime",
  )
  assert.ok(server.headersTimeout > server.keepAliveTimeout)
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  const call = async (index, params = {}) => {
    const response = await fetch(
      "http://127.0.0.1:" +
        server.address().port +
        "/yemot/" +
        process.env.TADA_PILOT_SECRET,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          ApiCallId: "persistent-caller-" + index,
          ApiPhone: "+1202555012" + index,
          ApiDID: "443306131984",
          ...params,
        }),
      },
    )
    assert.equal(response.status, 200)
    return response.text()
  }
  const keys = ["td1", "td1", "td1"]
  try {
    for (let i = 0; i < 3; i++) await call(i)
    for (epoch = 1; epoch <= 10; epoch++) {
      for (let i = 0; i < 3; i++) {
        const response = await call(i, {
          [keys[i]]: String(((epoch + i) % 5) + 1),
        })
        keys[i] = response.match(/=(td\d+),/)[1]
      }
      assert.equal(
        [...votes.keys()].filter((k) => k.startsWith(epoch + ":")).length,
        3,
        "all first presses accepted on question " + epoch,
      )
      // Another press in this question remains a duplicate.
      const duplicate = await call(0, { [keys[0]]: "5" })
      keys[0] = duplicate.match(/=(td\d+),/)[1]
      assert.equal(
        [...votes.keys()].filter((k) => k.startsWith(epoch + ":")).length,
        3,
      )
    }
    accepting = false
    await call(0, { [keys[0]]: "1" })
    assert.equal(votes.size, 30)
    assert.equal(submissions.filter((x) => x.accepted).length, 30)
  } finally {
    await new Promise((r) => server.close(r))
    await new Promise((r) => backend.close(r))
  }
})

async function createSharedYemotFixture(
  t,
  { supportEnabled = "1", supportHandler, questionState, answerHandler } = {},
) {
  const supportKey = "yemot-support-gateway-hmac-secret-0123456789"
  const supportCalls = []
  const razziaCalls = []

  const backend = http.createServer((req, res) => {
    let raw = ""
    req.on("data", (d) => (raw += d))
    req.on("end", () => {
      const body = JSON.parse(raw)
      razziaCalls.push(body)
      res.setHeader("content-type", "application/json")
      res.end(
        JSON.stringify({
          ok: true,
          joined: true,
          rosterPlayerId: "player-" + body.callId,
          state: {
            gameId: "room-" + body.inviteCode,
            inviteCode: body.inviteCode,
            epoch: 1,
            acceptingAnswers: true,
            answeredCurrentQuestion: false,
            answersCount: 4,
            ...(questionState?.() ?? {}),
          },
          ...(body.action === "answer" ? answerHandler?.(body) ?? {} : {}),
        }),
      )
    })
  })
  await new Promise((r) => backend.listen(0, "127.0.0.1", r))
  t.after(() => new Promise((r) => backend.close(r)))

  const supportServer = http.createServer((req, res) => {
    const chunks = []
    req.on("data", (d) => chunks.push(d))
    req.on("end", async () => {
      const raw = Buffer.concat(chunks)
      // Verify protocol.mjs HMAC-SHA256 gateway signature
      const ts = req.headers["x-tas-time"]
      const nonce = req.headers["x-tas-nonce"]
      const sig = req.headers["x-tas-signature"]
      const expected = crypto
        .createHmac("sha256", supportKey)
        .update(
          `tadazz-support-v1\ngateway\nPOST\n${req.url}\n${ts}\n${nonce}\n`,
        )
        .update(raw)
        .digest("hex")
      assert.equal(sig, expected)
      const body = JSON.parse(raw.toString("utf8"))
      supportCalls.push({ path: req.url, body })

      let response
      if (supportHandler) {
        response = await supportHandler(req.url, body)
      } else if (req.url === "/internal/voice/eligible") {
        response = { eligible: true }
      } else if (req.url === "/internal/voice/begin-caller") {
        response = { ok: true, deadline: Date.now() + 600_000 }
      } else if (req.url === "/internal/voice/end") {
        response = { ok: true }
      } else {
        response = { ok: false }
      }
      if (response === "stall") {
        await new Promise((r) => setTimeout(r, 800))
        if (!res.destroyed) res.destroy()
        return
      }
      res.setHeader("content-type", "application/json")
      res.end(JSON.stringify(response))
    })
  })
  await new Promise((r) => supportServer.listen(0, "127.0.0.1", r))
  t.after(() => new Promise((r) => supportServer.close(r)))

  const savedEnv = { ...process.env }
  t.after(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k]
    }
    Object.assign(process.env, savedEnv)
  })

  process.env.TADA_PILOT_SECRET = "yemot-shared-line-route-secret-0123456789"
  process.env.TADA_PILOT_INTERNAL_SECRET =
    "yemot-shared-line-internal-secret-012345"
  process.env.TADA_RAZZIA_API_URL = "http://127.0.0.1:" + backend.address().port
  process.env.TADA_YEMOT_GLOBAL_JOIN = "1"
  process.env.TADA_YEMOT_SUPPORT_ENABLED = supportEnabled
  process.env.TADA_YEMOT_SUPPORT_URL =
    "http://127.0.0.1:" + supportServer.address().port
  process.env.TADA_YEMOT_SUPPORT_GATEWAY_KEY = supportKey

  delete require.cache[require.resolve("./tada-audio-logic.cjs")]
  delete require.cache[require.resolve("./tada-pilot-gateway.cjs")]
  const { server } = require("./tada-pilot-gateway.cjs")
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  t.after(() => new Promise((r) => server.close(r)))

  const post = async (params) => {
    const res = await fetch(
      "http://127.0.0.1:" +
        server.address().port +
        "/yemot/" +
        process.env.TADA_PILOT_SECRET,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(params),
      },
    )
    assert.equal(res.status, 200)
    return res.text()
  }

  return { post, supportCalls, razziaCalls, supportServer }
}

test("Yemot shared-line: 15s idle timeout ('' or 'None') and 1# route licensed caller to AI support, and * returns to game", async (t) => {
  const { post, supportCalls, razziaCalls } = await createSharedYemotFixture(t)

  // 1. 15s idle timeout (gameCode1=None) on Hebrew line (0772263533 -> 903)
  const p1 = await post({
    ApiCallId: "yemot-idle-call-1",
    ApiPhone: "0501234567",
    ApiDID: "0772263533",
  })
  assert.equal(p1, "read=f-/9/903=gameCode1,,6,1,15,No,no,no,,,,Ok,None,,no")

  const p2 = await post({
    ApiCallId: "yemot-idle-call-1",
    ApiPhone: "0501234567",
    ApiDID: "0772263533",
    gameCode1: "None",
  })
  assert.equal(
    p2,
    "read=f-/9/904=supportAction1,,1,1,15,No,no,no,,,,Ok,None,,no",
  )
  assert.equal(
    supportCalls.filter((c) => c.path === "/internal/voice/begin-caller")
      .length,
    1,
  )

  // Press * in support -> returns to game join with 905.900 and fresh gameCode2!
  const p3 = await post({
    ApiCallId: "yemot-idle-call-1",
    ApiPhone: "0501234567",
    ApiDID: "0772263533",
    gameCode1: "None",
    supportAction1: "*",
  })
  assert.equal(
    p3,
    "read=f-/9/905.f-/9/900=gameCode2,,6,1,15,No,no,no,,,,Ok,None,,no",
  )
  assert.equal(
    supportCalls.filter((c) => c.path === "/internal/voice/end").length,
    1,
  )

  // Now enter 6-digit room code 123456 -> joins game!
  const p4 = await post({
    ApiCallId: "yemot-idle-call-1",
    ApiPhone: "0501234567",
    ApiDID: "0772263533",
    gameCode1: "None",
    supportAction1: "*",
    gameCode2: "123456",
  })
  assert.ok(p4.includes("f-/9/001"))
  assert.equal(razziaCalls.at(-1).inviteCode, "123456")

  // 2. 1# shortcut (gameCode1=1) on English line (443306131984 -> 913 -> 914)
  const e1 = await post({
    ApiCallId: "yemot-one-pound-call-2",
    ApiPhone: "+447700900123",
    ApiDID: "443306131984",
  })
  assert.equal(e1, "read=f-/9/913=gameCode1,,6,1,15,No,no,no,,,,Ok,None,,no")

  const e2 = await post({
    ApiCallId: "yemot-one-pound-call-2",
    ApiPhone: "+447700900123",
    ApiDID: "443306131984",
    gameCode1: "1",
  })
  assert.equal(
    e2,
    "read=f-/9/914=supportAction1,,1,1,15,No,no,no,,,,Ok,None,,no",
  )

  // 3. Empty string "" timeout also routes to support
  await post({
    ApiCallId: "yemot-empty-call-3",
    ApiPhone: "0509998877",
    ApiDID: "0772263533",
  })
  const em2 = await post({
    ApiCallId: "yemot-empty-call-3",
    ApiPhone: "0509998877",
    ApiDID: "0772263533",
    gameCode1: "",
  })
  assert.equal(
    em2,
    "read=f-/9/904=supportAction1,,1,1,15,No,no,no,,,,Ok,None,,no",
  )
})

test("Yemot shared-line: 123456 joins game and 2-5 partial digits retry room code (never support)", async (t) => {
  const { post, supportCalls, razziaCalls } = await createSharedYemotFixture(t)

  // 123456 joins game directly
  const a1 = await post({
    ApiCallId: "yemot-room-123456",
    ApiPhone: "0501234567",
    ApiDID: "0772263533",
  })
  assert.equal(a1, "read=f-/9/903=gameCode1,,6,1,15,No,no,no,,,,Ok,None,,no")

  const a2 = await post({
    ApiCallId: "yemot-room-123456",
    ApiPhone: "0501234567",
    ApiDID: "0772263533",
    gameCode1: "123456",
  })
  assert.ok(a2.includes("f-/9/001"))
  assert.equal(razziaCalls.at(-1).inviteCode, "123456")
  assert.equal(
    supportCalls.filter((c) => c.path === "/internal/voice/begin-caller")
      .length,
    0,
  )

  // Partial 2-5 digits ('12', '4567') retry with 901 and NEVER route to support
  await post({
    ApiCallId: "yemot-partial-digits",
    ApiPhone: "0501234568",
    ApiDID: "0772263533",
  })
  const b2 = await post({
    ApiCallId: "yemot-partial-digits",
    ApiPhone: "0501234568",
    ApiDID: "0772263533",
    gameCode1: "12",
  })
  assert.equal(b2, "read=f-/9/901=gameCode2,,6,1,15,No,no,no,,,,Ok,None,,no")

  const b3 = await post({
    ApiCallId: "yemot-partial-digits",
    ApiPhone: "0501234568",
    ApiDID: "0772263533",
    gameCode1: "12",
    gameCode2: "45678",
  })
  assert.equal(b3, "read=f-/9/901=gameCode3,,6,1,15,No,no,no,,,,Ok,None,,no")
  assert.equal(
    supportCalls.filter((c) => c.path === "/internal/voice/begin-caller")
      .length,
    0,
  )
})

test("Yemot shared-line: anonymous, unrecognized, expired, and support-down callers get normal game join unchanged", async (t) => {
  let mode = "unrecognized"
  const { post, supportCalls } = await createSharedYemotFixture(t, {
    supportHandler: async (path) => {
      if (path !== "/internal/voice/eligible") return { ok: false }
      if (mode === "unrecognized") return { eligible: false }
      if (mode === "expired")
        return { eligible: false, reason: "no_active_paid_licence" }
      if (mode === "stall") return "stall"
      return { eligible: true }
    },
  })

  // 1. Anonymous / empty caller -> normal 900 prompt, zero support requests
  const anon = await post({
    ApiCallId: "yemot-anon-caller",
    ApiPhone: "",
    ApiDID: "0772263533",
  })
  assert.equal(anon, "read=f-/9/900=gameCode1,,6,1,15,No,no,no,,,,Ok,None,,no")
  assert.equal(supportCalls.length, 0)

  // 2. Unrecognized caller -> normal 900 prompt
  mode = "unrecognized"
  const unrec = await post({
    ApiCallId: "yemot-unrec-caller",
    ApiPhone: "0501112222",
    ApiDID: "0772263533",
  })
  assert.equal(unrec, "read=f-/9/900=gameCode1,,6,1,15,No,no,no,,,,Ok,None,,no")

  // 3. Expired licence -> normal 910 prompt on EN line
  mode = "expired"
  const exp = await post({
    ApiCallId: "yemot-expired-caller",
    ApiPhone: "+447700900222",
    ApiDID: "443306131984",
  })
  assert.equal(exp, "read=f-/9/910=gameCode1,,6,1,15,No,no,no,,,,Ok,None,,no")

  // 4. Support slow/timeout -> fails open within <=400ms to normal 900 prompt
  mode = "stall"
  const t0 = Date.now()
  const down = await post({
    ApiCallId: "yemot-down-caller",
    ApiPhone: "0503334444",
    ApiDID: "0772263533",
  })
  assert.equal(down, "read=f-/9/900=gameCode1,,6,1,15,No,no,no,,,,Ok,None,,no")
  assert.ok(
    Date.now() - t0 < 750,
    "fail-open eligibility check must be bounded",
  )
})

test("Yemot multiselect confirms only on hash and uses the newest question epoch", async (t) => {
  let epoch = 1
  let answered = false
  const { post, razziaCalls } = await createSharedYemotFixture(t, {
    supportEnabled: "0",
    questionState: () => ({
      gameId: "room-123456",
      inviteCode: "123456",
      epoch,
      isMultipleSelection: true,
      isSupportedOnPstn: true,
      answeredCurrentQuestion: answered,
    }),
    answerHandler: () => {
      answered = true
      return { accepted: true, verdictPending: true }
    },
  })
  const base = {
    ApiCallId: "multi-select-call",
    ApiPhone: "+972501234567",
    ApiDID: "443306131984",
  }
  let response = await post(base)
  let key = response.match(/=(gameCode\d+),/)?.[1]
  assert.ok(key)
  response = await post({ ...base, [key]: "123456" })
  const press = async (digit) => {
    key = response.match(/=(td\d+),/)?.[1]
    assert.ok(key)
    response = await post({ ...base, [key]: digit })
  }
  const answers = () => razziaCalls.filter((call) => call.action === "answer")
  await press("1")
  assert.equal(response.split(",")[9], "12345*#")
  assert.equal(response.split(",")[12], "None")
  await press("3")
  await press("0")
  await press("None")
  assert.equal(answers().length, 0)
  await press("#")
  assert.equal(answers().length, 1)
  assert.deepEqual(answers()[0].answerIndexes, [0, 2])
  assert.equal(answers()[0].answerIndex, undefined)
  await press("#")
  assert.equal(answers().length, 1)
  epoch = 2
  answered = false
  await press("2")
  epoch = 3
  await press("#")
  assert.equal(answers().length, 1)
  await press("4")
  await press("#")
  assert.deepEqual(answers()[1].answerIndexes, [3])
  assert.equal(answers()[1].epoch, 3)
})
