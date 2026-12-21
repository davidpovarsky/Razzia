"use strict"

// Synthetic in-memory pilot-phone backend behind the unmodified A&A adapter.
const { createServer } = require("node:http")
const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")

const rooms = new Map([
  [
    process.env.TADAZZ_QA_FIXTURE_CODE || "123456",
    {
      id: "fixture-alpha",
      answer: 4,
      players: new Map(),
    },
  ],
  ["654321", { id: "fixture-beta", answer: 2, players: new Map() }],
])
const roomById = new Map(
  [...rooms].map(([code, room]) => [room.id, { code, room }]),
)
const counters = {
  joins: 0,
  reconnects: 0,
  polls: 0,
  accepted: 0,
  correct: 0,
  wrong: 0,
  duplicateAnswers: 0,
  hangups: 0,
  bindingErrors: 0,
  failures: 0,
}
const pollHistogram = [0, 0, 0, 0, 0, 0, 0]
const timeBounds = [1, 2, 5, 10, 25, 100]
let active = 0
let peakActive = 0

function reply(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" })
  res.end(JSON.stringify(body))
}

function state(room, code, player) {
  return {
    ok: true,
    joined: true,
    rosterPlayerId: player.id,
    phoneE164: player.phone,
    state: {
      gameId: room.id,
      inviteCode: code,
      epoch: 1,
      acceptingAnswers: true,
      answersCount: 5,
      isSupportedOnPstn: true,
      answeredCurrentQuestion: player.answered,
      points: player.points,
    },
  }
}

function report() {
  return {
    ...counters,
    peakActive,
    pollHistogram: { upToMs: timeBounds, counts: pollHistogram },
    rooms: [...rooms].map(([code, room]) => {
      const players = [...room.players.values()]

      return {
        id: room.id,
        code,
        roster: players.length,
        active: players.filter((player) => player.callId).length,
        answered: players.filter((player) => player.answered).length,
        points: players.reduce((sum, player) => sum + player.points, 0),
      }
    }),
  }
}

async function route(req, res) {
  const started = performance.now()

  if (req.method === "GET" && req.url === "/qa/receipt") {
    return reply(res, 200, report())
  }

  if (req.method !== "POST" || req.url !== "/api/games/pilot-phone") {
    return reply(res, 404, {})
  }

  if (req.headers["x-tada-pilot-secret"] !== process.env.TADA_PILOT_SECRET) {
    return reply(res, 401, {})
  }

  const chunks = []
  for await (const chunk of req) {
    chunks.push(chunk)
  }
  const frame = JSON.parse(Buffer.concat(chunks))
  const { phone } = frame
  const records = frame.inviteCode
    ? { code: frame.inviteCode, room: rooms.get(frame.inviteCode) }
    : roomById.get(frame.gameId)

  if (!records?.room) {
    return reply(res, 404, { error: "errors:game.notFound" })
  }

  const { code, room } = records
  let player = room.players.get(phone)

  if (frame.action === "join_or_poll" && frame.inviteCode) {
    if (!player) {
      player = { id: randomUUID(), phone, answered: false, points: 0 }
      room.players.set(phone, player)
      counters.joins += 1
    } else {
      counters.reconnects += 1
    }

    if (!player.callId) {
      active += 1
      peakActive = Math.max(active, peakActive)
    }

    player.callId = frame.callId

    return reply(res, 200, state(room, code, player))
  }

  if (
    !player ||
    frame.rosterPlayerId !== player.id ||
    frame.callId !== player.callId
  ) {
    counters.bindingErrors += 1

    return reply(res, 403, {})
  }

  if (frame.action === "hangup") {
    counters.hangups += 1
    active -= 1
    player.callId = null

    return reply(res, 200, { ok: true })
  }

  if (frame.action === "join_or_poll") {
    counters.polls += 1
    const latency = performance.now() - started
    const bucket = timeBounds.findIndex((ms) => latency <= ms)
    pollHistogram[bucket < 0 ? timeBounds.length : bucket] += 1

    return reply(res, 200, state(room, code, player))
  }

  if (frame.action === "answer") {
    assert.equal(frame.epoch, 1)
    assert.ok(
      Number.isInteger(frame.answerIndex) &&
        frame.answerIndex >= 0 &&
        frame.answerIndex < 5,
    )
    const accepted = !player.answered
    const correct = frame.answerIndex === room.answer

    if (accepted) {
      counters.accepted += 1
      counters[correct ? "correct" : "wrong"] += 1
      player.answered = true
      player.points += correct ? 1 : 0
    } else {
      counters.duplicateAnswers += 1
    }

    return reply(res, 200, { ...state(room, code, player), accepted, correct })
  }

  return reply(res, 400, {})
}

createServer((req, res) => {
  route(req, res).catch(() => {
    counters.failures += 1

    if (!res.headersSent) {
      reply(res, 500, {})
    }
  })
}).listen(3019, "127.0.0.1")
