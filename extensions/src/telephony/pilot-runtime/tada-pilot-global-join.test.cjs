"use strict"
const test = require("node:test")
const assert = require("node:assert/strict")
const http = require("node:http")
const { once } = require("node:events")

test("global Yemot lines select language and join only the entered active room", async (t) => {
  const rooms = new Map([
    ["012345", "room-a"],
    ["654321", "room-b"],
  ])
  const players = new Map()
  const closedRooms = new Set()
  const requests = []
  const signatures = new Set()
  const backend = http.createServer(async (req, res) => {
    let raw = ""
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    requests.push(body)
    signatures.add(req.headers["x-tada-pilot-secret"])
    const send = (code, data) => {
      res.writeHead(code, { "content-type": "application/json" })
      res.end(JSON.stringify(data))
    }
    const code =
      body.inviteCode ??
      [...rooms].find(([, room]) => room === body.gameId)?.[0]
    const room = rooms.get(code)
    if (!room) {
      const previous = players.get(body.gameId + ":" + body.phone)
      const closed =
        closedRooms.has(body.gameId) && previous?.callId === body.callId
      return send(404, {
        error: "errors:game.notFound",
        ...(closed ? { reason: "room_closed" } : {}),
      })
    }
    const key = room + ":" + body.phone
    const player = players.get(key) ?? {
      score: 0,
      id: "player-" + players.size,
    }
    if (body.action === "hangup") {
      if (player.callId === body.callId) player.connected = false
      return send(200, { ok: true })
    }
    if (body.action === "join_or_poll" && !body.rosterPlayerId) {
      player.callId = body.callId
      player.connected = true
      players.set(key, player)
    }
    if (player.callId !== body.callId) {
      return send(403, { reason: "stale_call" })
    }
    if (body.action === "answer" && player.score === 0) player.score = 100
    send(200, {
      ok: true,
      joined: true,
      accepted: body.action === "answer",
      correct: true,
      rosterPlayerId: player.id,
      state: {
        gameId: room,
        inviteCode: code,
        epoch: 1,
        acceptingAnswers: true,
        answeredCurrentQuestion: player.score > 0,
        answersCount: 4,
      },
    })
  })
  backend.listen(0, "127.0.0.1")
  await once(backend, "listening")
  t.after(() => new Promise((resolve) => backend.close(resolve)))

  const secret = "yemot-global-fixture-authentication-secret"
  const origin = "http://127.0.0.1:"
  process.env.TADA_PILOT_SECRET = secret
  process.env.TADA_RAZZIA_API_URL = origin + backend.address().port
  process.env.TADA_YEMOT_GLOBAL_JOIN = "1"
  const { server } = require("./tada-pilot-gateway.cjs")
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const statusUrl = origin + server.address().port + "/activity/status"
  assert.equal((await fetch(statusUrl)).status, 404)
  const initialStatus = await (
    await fetch(statusUrl, {
      headers: { "x-tada-pilot-secret": secret },
    })
  ).json()
  assert.equal(initialStatus.activeGatewaySessions, 0)
  assert.equal(initialStatus.runtimeStateEmpty, true)
  assert.equal(initialStatus.providerActiveCalls, null)

  const callback = async (ApiCallId, ApiDID, extra = {}, token = secret) => {
    const result = await fetch(
      origin + server.address().port + "/yemot/" + token,
      {
        method: "POST",
        body: new URLSearchParams({
          ApiCallId,
          ApiDID,
          ApiPhone: "+12025550112",
          ...extra,
        }),
      },
    )
    return { status: result.status, body: await result.text() }
  }
  const press = async (...args) => (await callback(...args)).body
  const uk = "443306131984"
  const il = "0772263533"

  assert.equal(
    (await callback("test-missing-auth", uk, {}, "invalid")).status,
    404,
  )
  assert.equal(
    await press("test-unknown-did", uk, { ApiRealDID: "0770000000" }),
    "hangup",
  )
  assert.match(
    await press("test-uk-call-001", il, { ApiRealDID: "+" + uk }),
    /^read=f-\/9\/910=gameCode1,,6,/,
  )
  assert.match(
    await press("test-il-call-001", il),
    /^read=f-\/9\/900=gameCode1,,6,/,
  )
  assert.equal(requests.length, 0)

  assert.match(
    await press("test-uk-call-001", uk, { gameCode1: "012" }),
    /^read=f-\/9\/911=gameCode2,/,
  )
  assert.equal(requests.length, 0)
  assert.match(
    await press("test-uk-call-001", uk, { gameCode2: "000001" }),
    /^read=f-\/9\/911=gameCode3,/,
  )
  assert.equal(players.size, 0)
  const [englishJoin, hebrewJoin] = await Promise.all([
    press("test-uk-call-001", uk, { gameCode3: "012345", td1: "1" }),
    press("test-il-call-001", il, { gameCode1: "654321" }),
  ])
  assert.match(englishJoin, /^read=f-\/9\/001=td1,/)
  assert.match(hebrewJoin, /^read=f-\/9\/001=td1,/)
  assert.equal(players.size, 2)
  assert.equal(
    requests.some((body) => body.action === "answer"),
    false,
  )
  assert.deepEqual([...signatures], [secret])

  const playerA = players.get("room-a:+12025550112")
  const playerB = players.get("room-b:+12025550112")
  assert.match(
    await press("test-uk-call-001", uk, { td1: "2" }),
    /^read=f-\/9\/002=td2,/,
  )
  assert.doesNotMatch(
    await press("test-uk-call-001", uk, { td1: "2" }),
    /f-\/9\/001/,
  )
  assert.equal(playerA.score, 100)
  assert.equal(playerB.score, 0)
  assert.equal(requests.filter(({ action }) => action === "answer").length, 1)

  assert.match(await press("test-uk-call-002", uk), /^read=f-\/9\/910/)
  assert.match(
    await press("test-uk-call-002", uk, { gameCode1: "012345" }),
    /^read=f-\/9\/001/,
  )
  assert.equal(playerA.score, 100)
  await press("test-uk-call-001", uk, { hangup: "yes" })
  assert.equal(playerA.connected, true)
  await press("test-uk-call-002", uk, { hangup: "yes" })
  assert.equal(playerA.connected, false)
  assert.equal(playerB.connected, true)

  rooms.delete("654321")
  assert.equal(
    await press("test-il-call-001", il, { td1: "2" }),
    "id_list_message=f-/9/902",
  )
  // Explicit closure of a previously joined room: a new PIN is necessary;
  // a stale keypad response or a stale PIN parameter cannot vote or join.
  rooms.set("123456", "room-c")
  rooms.set("234567", "room-d")
  const transition = "test-transition-001"
  assert.match(await press(transition, uk), /gameCode1/)
  assert.match(await press(transition, uk, { gameCode1: "123456" }), /001=td1/)
  rooms.delete("123456")
  closedRooms.add("room-c")
  assert.match(await press(transition, uk, { td1: "2" }), /910=gameCode3/)
  const countBeforeStale = requests.length
  assert.match(
    await press(transition, uk, { gameCode1: "123456" }),
    /gameCode3/,
  )
  assert.equal(requests.length, countBeforeStale)
  assert.match(
    await press(transition, uk, { gameCode3: "234567", td1: "2" }),
    /001=td2/,
  )
  assert.equal(players.get("room-d:+12025550112").score, 0)
  const answerCount = requests.filter(
    ({ action }) => action === "answer",
  ).length
  await press(transition, uk, { td1: "2" })
  assert.equal(
    requests.filter(({ action }) => action === "answer").length,
    answerCount,
  )
  await press(transition, uk, { td2: "2" })
  assert.equal(players.get("room-d:+12025550112").score, 100)
  await press(transition, uk, { hangup: "yes" })
  const count = requests.length
  await press("test-abandon-code", uk)
  await press("test-abandon-code", uk, { hangup: "yes" })
  assert.equal(requests.length, count)
  assert.equal(
    requests.some(
      (body) => body.dialedNumber || !(body.gameId || body.inviteCode),
    ),
    false,
  )
})
