"use strict"

const { createHash } = require("node:crypto")
const {
  CUES,
  createSession,
  event,
  syncServerState,
  prepareMultiAnswer,
} = require("./tada-audio-logic.cjs")

const HANGUP = Object.freeze({ action: "hangup" })
const CONTINUE = Object.freeze({ action: "continue", cues: Object.freeze([]) })
const E164 = /^\+[1-9][0-9]{7,14}$/
const CALLER_NUMBER =
  /^(?:\+[1-9][0-9]{7,14}|00[1-9][0-9]{7,14}|0[2345789][0-9]{7,8}|0[12378][0-9]{9}|[1-9][0-9]{9,14})$/
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const EVENT_TYPES = new Set(["start", "poll", "digit", "hangup"])
const CODE_TIMEOUT_MS = 120_000
const IDLE_TIMEOUT_MS = 120_000
const CLOSED_TTL_MS = 600_000
const MAX_ACTIVE_CALLS = 1_000
const MAX_CLOSED_CALLS = 16_000
const MAX_CLEANUP_TARGETS = 2 * MAX_ACTIVE_CALLS
const MAX_ACTION_RECEIPTS = 2_048
const MAX_CODE_ATTEMPTS = 3
const INVALID_CODE_CUE = "006"
const UNAVAILABLE_CUE = "008"
const ANSWER_RECEIVED_CUE = "007"

function continueWith(...cues) {
  return cues.length ? { action: "continue", cues } : CONTINUE
}

function readCallFrame(input, expectedDid) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return null
  }

  const { event: callEvent, callId, eventId, did, caller, digit } = input

  if (
    !EVENT_TYPES.has(callEvent) ||
    typeof callId !== "string" ||
    callId.length !== 36 ||
    !UUID.test(callId) ||
    typeof eventId !== "string" ||
    eventId.length !== 36 ||
    !UUID.test(eventId) ||
    did !== expectedDid ||
    (caller !== null &&
      (typeof caller !== "string" ||
        caller.trim() !== caller ||
        !CALLER_NUMBER.test(caller))) ||
    (callEvent === "digit"
      ? typeof digit !== "string" ||
        digit.length !== 1 ||
        !/^[0-9*#]$/.test(digit)
      : digit !== undefined)
  ) {
    return null
  }

  return {
    event: callEvent,
    callId: callId.toLowerCase(),
    eventId: eventId.toLowerCase(),
    caller,
    digit,
  }
}

function callBinding(data) {
  const { gameId, inviteCode } = data?.state ?? {}

  if (
    data?.ok !== true ||
    data.joined !== true ||
    typeof data.rosterPlayerId !== "string" ||
    !data.rosterPlayerId ||
    data.rosterPlayerId.length > 64 ||
    typeof gameId !== "string" ||
    !gameId ||
    gameId.length > 64 ||
    typeof inviteCode !== "string" ||
    inviteCode.length !== 6 ||
    !/^[0-9]{6}$/.test(inviteCode) ||
    typeof data.phoneE164 !== "string" ||
    data.phoneE164.trim() !== data.phoneE164 ||
    !E164.test(data.phoneE164)
  ) {
    return null
  }

  return {
    gameId,
    inviteCode,
    rosterPlayerId: data.rosterPlayerId,
    phone: data.phoneE164,
  }
}

function createCallAdapter({ backend, now = Date.now }) {
  const calls = new Map()
  const closedCalls = new Map()
  const cleanupTargets = new Map()
  const callerQueues = new Map()
  const rosterCalls = new Map()

  function serialize(call, operation) {
    const previous = callerQueues.get(call.callerKey) ?? Promise.resolve()
    const next = previous.then(operation)
    const tail = next.catch(() => undefined)
    callerQueues.set(call.callerKey, tail)

    return next.finally(() => {
      if (callerQueues.get(call.callerKey) === tail) {
        callerQueues.delete(call.callerKey)
      }
    })
  }

  function closeCall(call) {
    if (call.closedAt !== undefined) {
      return HANGUP
    }

    call.ending = true
    call.closedAt = now()
    calls.delete(call.callId)
    closedCalls.set(call.callId, call.closedAt)

    if (closedCalls.size > MAX_CLOSED_CALLS) {
      closedCalls.delete(closedCalls.keys().next().value)
    }

    if (call.cleanup) {
      call.closedCleanup = {
        callId: call.callId,
        backendId: call.backendId,
        caller: call.caller,
        callerKey: call.callerKey,
        cleanup: call.cleanup,
        closedAt: call.closedAt,
      }
      cleanupTargets.set(call.callId, call.closedCleanup)
    } else {
      cleanupTargets.delete(call.callId)
    }

    if (rosterCalls.get(call.rosterKey) === call) {
      rosterCalls.delete(call.rosterKey)
    }

    return HANGUP
  }

  async function cleanup(target) {
    if (cleanupTargets.get(target.callId) !== target) {
      return HANGUP
    }

    const res = await backend({
      action: "hangup",
      callId: target.backendId,
      ...target.cleanup,
    })

    if (res.status === 404 || (res.ok && res.data?.ok === true)) {
      if (cleanupTargets.get(target.callId) === target) {
        cleanupTargets.delete(target.callId)
      }

      return HANGUP
    }

    return null
  }

  function playUnavailable(call) {
    // Keep the event receipt until hangup so the gateway can play it once.
    call.terminal = true

    return continueWith(UNAVAILABLE_CUE)
  }

  async function tryInviteCode(call, inviteCode) {
    // Reserve cleanup space before asking the local API to mutate a game.
    if (cleanupTargets.size >= MAX_CLEANUP_TARGETS) {
      return closeCall(call)
    }

    call.cleanup = { inviteCode, phone: call.caller }
    cleanupTargets.set(call.callId, call)
    const res = await backend({
      action: "join_or_poll",
      callId: call.backendId,
      ...call.cleanup,
    })

    // A valid room at its paid participant cap is not an invalid PIN.
    if (res.status === 403 && res.data?.reason === "participant_limit") {
      call.cleanup = null
      cleanupTargets.delete(call.callId)

      return playUnavailable(call)
    }

    if (
      (res.status === 404 && res.data?.error === "errors:game.notFound") ||
      (res.status === 403 &&
        ["phone_invite_only", "locked", "caller_admission_denied"].includes(
          res.data?.reason,
        ))
    ) {
      call.cleanup = null
      cleanupTargets.delete(call.callId)
      call.codeAttempts += 1

      if (call.ending) {
        return closeCall(call)
      }

      return call.codeAttempts >= MAX_CODE_ATTEMPTS
        ? playUnavailable(call)
        : continueWith(INVALID_CODE_CUE)
    }

    const binding = res.ok ? callBinding(res.data) : null

    if (!binding) {
      return closeCall(call)
    }

    call.binding = binding
    call.cleanup = {
      gameId: binding.gameId,
      rosterPlayerId: binding.rosterPlayerId,
      phone: binding.phone,
    }

    if (call.ending || binding.inviteCode !== inviteCode) {
      return closeCall(call)
    }

    call.rosterKey = JSON.stringify([binding.gameId, binding.rosterPlayerId])
    const oldCall = rosterCalls.get(call.rosterKey)

    if (oldCall && oldCall !== call) {
      // The backend has already rebound the roster entry to the new call.
      oldCall.cleanup = null
      closeCall(oldCall)
    }

    rosterCalls.set(call.rosterKey, call)

    call.audio = createSession()
    event(call.audio, null, null, {
      joinedConfirmed: true,
      serverState: res.data,
    })

    return continueWith(CUES.join)
  }

  async function collectCode(call, frame) {
    if (now() - call.startedAt >= CODE_TIMEOUT_MS) {
      return playUnavailable(call)
    }

    if (frame.event === "poll") {
      return CONTINUE
    }

    if (frame.digit === "*" || frame.digit === "#") {
      call.code = ""

      return frame.digit === "*"
        ? continueWith(CUES.intro)
        : continueWith(INVALID_CODE_CUE)
    }

    call.code += frame.digit

    if (call.code.length < 6) {
      return CONTINUE
    }

    const inviteCode = call.code
    call.code = ""

    return await tryInviteCode(call, inviteCode)
  }

  async function playGame(call, frame) {
    const payload = { callId: call.backendId, ...call.cleanup }
    const poll = await backend({ action: "join_or_poll", ...payload })

    if (call.ending) {
      return HANGUP
    }

    if (poll.status === 404) {
      return playUnavailable(call)
    }

    if ([401, 403].includes(poll.status)) {
      return closeCall(call)
    }

    if (!poll.ok) {
      return frame.event === "digit" ? continueWith(CUES.neutral) : CONTINUE
    }

    const binding = callBinding(poll.data)

    if (
      !binding ||
      binding.gameId !== call.binding.gameId ||
      binding.rosterPlayerId !== call.binding.rosterPlayerId ||
      binding.phone !== call.binding.phone
    ) {
      return closeCall(call)
    }

    const { state } = poll.data
    const { audio } = call
    syncServerState(audio, poll.data)

    if (typeof state.answeredCurrentQuestion === "boolean") {
      audio.answered = state.answeredCurrentQuestion
    }

    let outcome = null
    const digits = new Map()
    const multiAnswer = prepareMultiAnswer(
      audio,
      state,
      frame.event === "digit" ? frame.digit : undefined,
    )

    if (frame.event === "digit") {
      digits.set(`td${audio.seq}`, frame.digit)
      const answerIndex = Number(frame.digit) - 1

      if (
        multiAnswer || (
        state.isMultipleSelection !== true &&
        /^[1-5]$/.test(frame.digit) &&
        state.acceptingAnswers === true &&
        state.isSupportedOnPstn === true &&
        state.answeredCurrentQuestion === false &&
        Number.isSafeInteger(state.epoch) &&
        state.epoch > 0 &&
        Number.isSafeInteger(state.answersCount) &&
        answerIndex < state.answersCount &&
        state.answersCount >= 2 &&
        state.answersCount <= 5)
      ) {
        const res = await backend({
          action: "answer",
          ...payload,
          ...(multiAnswer ?? { answerIndex }),
          epoch: state.epoch,
        })

        if (call.ending) {
          return HANGUP
        }

        if ([401, 403, 404].includes(res.status)) {
          return closeCall(call)
        }

        if (
          res.ok &&
          res.data?.ok === true &&
          res.data.rosterPlayerId === call.binding.rosterPlayerId &&
          res.data.state?.gameId === call.binding.gameId
        ) {
          outcome = res.data
        }
      }
    }

    const judge = outcome
      ? () => ({
          accepted: outcome.accepted === true,
          correct: outcome.correct,
          verdictPending: outcome.verdictPending === true,
          isSurvey: outcome.isSurvey === true,
        })
      : null
    const result = event(audio, judge, digits, {
      joinedConfirmed: true,
      serverState: outcome || poll.data,
    })

    if (outcome?.accepted === true) {
      if (result.cue === CUES.correct || result.cue === CUES.wrong) {
        return continueWith(ANSWER_RECEIVED_CUE, result.cue)
      }

      return continueWith(ANSWER_RECEIVED_CUE)
    }

    return result.cue === CUES.silence ? CONTINUE : continueWith(result.cue)
  }

  function handle(frame) {
    const at = now()
    let call = calls.get(frame.callId)

    if (!call) {
      const target = cleanupTargets.get(frame.callId)

      if (target) {
        return frame.event === "hangup" && frame.caller === target.caller
          ? serialize(target, () => cleanup(target))
          : HANGUP
      }

      if (
        frame.event !== "start" ||
        !frame.caller ||
        closedCalls.has(frame.callId) ||
        calls.size >= MAX_ACTIVE_CALLS
      ) {
        return HANGUP
      }

      call = {
        callId: frame.callId,
        // The call ID namespace is separate from Yemot's raw-ID hash.
        backendId: `aa-sip:${frame.callId}`,
        caller: frame.caller,
        // Formatting aliases share a queue. A suffix collision only orders unrelated calls.
        callerKey: createHash("sha256")
          .update(frame.caller.slice(-8))
          .digest("hex"),
        startId: frame.eventId,
        startedAt: at,
        lastSeen: at,
        code: "",
        codeAttempts: 0,
        receipts: new Map(),
      }
      calls.set(frame.callId, call)
    }

    if (call.caller !== frame.caller) {
      return HANGUP
    }

    if (frame.event === "hangup") {
      call.ending = true
    } else if (call.ending) {
      return HANGUP
    }

    call.lastSeen = at

    return serialize(call, async () => {
      if (frame.event === "hangup") {
        closeCall(call)

        return call.closedCleanup ? cleanup(call.closedCleanup) : HANGUP
      }

      if (call.ending) {
        return HANGUP
      }

      if (frame.event === "start") {
        return frame.eventId === call.startId && !call.binding
          ? continueWith(CUES.intro)
          : HANGUP
      }

      if (frame.eventId === call.startId) {
        return HANGUP
      }

      const receipt =
        call.receipts.get(frame.eventId) ??
        (call.pollReceipt?.eventId === frame.eventId ? call.pollReceipt : null)

      if (receipt) {
        return receipt.event === frame.event && receipt.digit === frame.digit
          ? receipt.reply
          : HANGUP
      }

      if (
        frame.event === "digit" &&
        call.receipts.size >= MAX_ACTION_RECEIPTS
      ) {
        return closeCall(call)
      }

      if (call.terminal) {
        return HANGUP
      }

      const reply = call.binding
        ? await playGame(call, frame)
        : await collectCode(call, frame)

      if (call.ending) {
        return HANGUP
      }

      const nextReceipt = {
        eventId: frame.eventId,
        event: frame.event,
        digit: frame.digit,
        reply,
      }

      if (frame.event === "poll") {
        call.pollReceipt = nextReceipt
      } else {
        call.receipts.set(frame.eventId, nextReceipt)
      }

      return reply
    })
  }

  function reap() {
    const at = now()
    for (const [callId, closedAt] of closedCalls) {
      if (at - closedAt >= CLOSED_TTL_MS) {
        closedCalls.delete(callId)
      }
    }
    for (const call of calls.values()) {
      if (callerQueues.has(call.callerKey)) {
        continue
      }

      if (call.ending || at - call.lastSeen >= IDLE_TIMEOUT_MS) {
        closeCall(call)
      }
    }
    for (const target of cleanupTargets.values()) {
      if (target.closedAt === undefined) {
        continue
      }

      if (at - target.closedAt >= CLOSED_TTL_MS) {
        cleanupTargets.delete(target.callId)
      } else if (!callerQueues.has(target.callerKey)) {
        void serialize(target, () => cleanup(target)).catch(() => undefined)
      }
    }
  }

  // Read-only operational facts. Provider channel counts still come from the
  // dedicated Asterisk instance; this reports only the adapter's own state.
  function snapshot() {
    return {
      activeAdapterCalls: calls.size,
      boundAdapterCalls: rosterCalls.size,
      pendingCallbacks: callerQueues.size,
      cleanupTargets: cleanupTargets.size,
      runtimeStateEmpty:
        calls.size === 0 &&
        callerQueues.size === 0 &&
        cleanupTargets.size === 0,
      providerActiveCalls: null,
    }
  }

  function activityContext(callId) {
    const binding = calls.get(callId)?.binding

    return binding ? { gameId: binding.gameId } : {}
  }

  return { handle, reap, snapshot, activityContext }
}

module.exports = { createCallAdapter, E164, HANGUP, readCallFrame }
