"use strict"
const CUES = Object.freeze({
  intro: "000",
  join: "001",
  correct: "002",
  wrong: "003",
  neutral: "004",
  silence: "005",
})
const live = new Map()

// Yemot read field 10 permits explicit one-key choices, including # and *.
// Keep the empty-input value as None: idle timeouts must never be treated as #.
const AUDIO_READ = (cue, key, timeout = 30, multiSelect = false) =>
  "read=f-/9/" +
  cue +
  "=" +
  key +
  ",,1,1," +
  timeout +
  ",No,no,no,," +
  (multiSelect ? "12345*#" : "") +
  ",,Ok,None,,no"

const introRead = (key, joined = true) =>
  joined
    ? "read=f-/9/000.f-/9/001.f-/9/005=" +
      key +
      ",,1,1,30,No,no,no,,,,Ok,None,,no"
    : "read=f-/9/000.f-/9/005=" + key + ",,1,1,30,No,no,no,,,,Ok,None,,no"

function createSession(meta = {}) {
  return {
    stage: "awaiting_game",
    joinedConfirmed: false,
    rosterPlayerId: meta.rosterPlayerId || null,
    phoneRaw: meta.phoneRaw || null,
    answered: false,
    questionEpoch: null,
    isMultipleSelection: false,
    multiEpoch: null,
    multiGame: null,
    multiSelected: [],
    acceptingAnswers: false,
    answersCount: 5,
    lastDeliveredVerdictEpoch: 0,
    pendingVerdictCue: null,
    seq: 0,
    handled: new Set(),
    lastSeen: Date.now(),
  }
}

function nextKey(s) {
  return "td" + ++s.seq
}

function isDigit(v) {
  return typeof v === "string" && /^[0-9]$/.test(v)
}

function syncServerState(s, serverState) {
  if (!serverState || typeof serverState !== "object") return
  if (serverState.rosterPlayerId) {
    s.rosterPlayerId = serverState.rosterPlayerId
  }
  const st = serverState.state || serverState
  s.isMultipleSelection = st.isMultipleSelection === true
  if (typeof st.epoch === "number" && st.epoch >= 1) {
    if (s.questionEpoch !== st.epoch) {
      s.questionEpoch = st.epoch
      s.answered = Boolean(st.answeredCurrentQuestion)
    } else if (st.answeredCurrentQuestion) {
      s.answered = true
    }
  }
  if (typeof st.acceptingAnswers === "boolean") {
    s.acceptingAnswers = st.acceptingAnswers
  }
  if (
    typeof st.answersCount === "number" &&
    st.answersCount >= 2 &&
    st.answersCount <= 5
  ) {
    s.answersCount = st.answersCount
  }
  if (
    st.lastVerdict &&
    typeof st.lastVerdict.epoch === "number" &&
    st.lastVerdict.epoch > (s.lastDeliveredVerdictEpoch || 0)
  ) {
    s.lastDeliveredVerdictEpoch = st.lastVerdict.epoch
    s.pendingVerdictCue = st.lastVerdict.correct ? CUES.correct : CUES.wrong
  }
}

function event(s, keyValue, current, options = {}) {
  s.lastSeen = Date.now()
  const preKeyAnswered = s.answered

  if (options && options.serverState) {
    syncServerState(s, options.serverState)
  }

  const readAudio = (cue, key) =>
    AUDIO_READ(cue, key, 30, s.isMultipleSelection && s.acceptingAnswers)

  if (!s.seq) {
    s.seq = 1
    const joinConfirmed =
      options && typeof options.joinedConfirmed === "boolean"
        ? options.joinedConfirmed
        : true
    s.joinedConfirmed = joinConfirmed
    return {
      cue: CUES.intro,
      body: introRead("td1", joinConfirmed),
      event: joinConfirmed ? "join_audio" : "intro_awaiting_join",
    }
  }

  // If caller was not joined on initial intro, and server now confirms join, play 001 once
  if (options && options.joinedConfirmed === true && !s.joinedConfirmed) {
    s.joinedConfirmed = true
    return {
      cue: CUES.join,
      body: readAudio(CUES.join, "td" + s.seq),
      event: "join_confirmed_audio",
    }
  }

  const previous = "td" + s.seq
  const rawVal =
    current && typeof current.get === "function"
      ? current.get(previous)
      : undefined

  // Treat missing parameter or Yemot timeout value 'None' / '' as no digit entered
  if (
    !current ||
    !current.has(previous) ||
    rawVal === "" ||
    rawVal === "None"
  ) {
    if (s.pendingVerdictCue) {
      const vCue = s.pendingVerdictCue
      s.pendingVerdictCue = null
      return {
        cue: vCue,
        body: readAudio(vCue, previous),
        event:
          vCue === CUES.correct
            ? "delayed_verdict_correct"
            : "delayed_verdict_wrong",
      }
    }
    return {
      cue: CUES.silence,
      body: readAudio(CUES.silence, previous),
      event: "await_input",
    }
  }

  const value = rawVal
  if (s.handled.has(previous)) {
    return {
      cue: CUES.silence,
      body: readAudio(CUES.silence, nextKey(s)),
      event: "replayed_key_ignored",
    }
  }
  s.handled.add(previous)

  const maxAnswers = s.answersCount || 5
  const valid =
    (isDigit(value) &&
      /^[1-5]$/.test(value) &&
      Number.parseInt(value, 10) <= maxAnswers) ||
    (value === "#" && typeof keyValue === "function")
  if (!valid) {
    return {
      cue: CUES.neutral,
      body: readAudio(CUES.neutral, nextKey(s)),
      event: "invalid_key",
    }
  }

  if (preKeyAnswered || !s.questionEpoch) {
    return {
      cue: CUES.neutral,
      body: readAudio(CUES.neutral, nextKey(s)),
      event: "inactive_or_duplicate",
    }
  }

  const judge = typeof keyValue === "function" ? keyValue : null
  const outcome = judge ? judge(value, s.questionEpoch) : null

  if (outcome && outcome.accepted) {
    s.answered = true

    // If question is a survey, produce neutral acknowledgement only, never right/wrong
    if (outcome.isSurvey) {
      s.pendingVerdictCue = null
      return {
        cue: CUES.neutral,
        body: readAudio(CUES.neutral, nextKey(s)),
        event: "survey_answer",
      }
    }

    // If the game delays revealing whether the answer is right/wrong until question close,
    // play neutral acknowledgement now and deliver 002/003 once verdict is revealed.
    if (outcome.verdictPending || typeof outcome.correct !== "boolean") {
      return {
        cue: CUES.neutral,
        body: readAudio(CUES.neutral, nextKey(s)),
        event: "accepted_pending_verdict",
      }
    }

    s.lastDeliveredVerdictEpoch = s.questionEpoch
    s.pendingVerdictCue = null
    const cue = outcome.correct ? CUES.correct : CUES.wrong
    return {
      cue,
      body: readAudio(cue, nextKey(s)),
      event: outcome.correct ? "correct" : "wrong",
    }
  }

  if (!s.acceptingAnswers) {
    return {
      cue: CUES.neutral,
      body: readAudio(CUES.neutral, nextKey(s)),
      event: "inactive_or_duplicate",
    }
  }

  if (!judge) {
    return {
      cue: CUES.neutral,
      body: readAudio(CUES.neutral, nextKey(s)),
      event: "no_authoritative_judge",
    }
  }

  return {
    cue: CUES.neutral,
    body: readAudio(CUES.neutral, nextKey(s)),
    event: "server_rejected",
  }
}

// Multi-answer digits are accumulated only within the authoritative question
// epoch. Only an explicit hash confirms; zero and idle timeouts never submit.
// Duplicate digits are idempotent; star clears the buffer.
function prepareMultiAnswer(session, state, digit) {
  const active =
    state?.isMultipleSelection === true &&
    state?.isSupportedOnPstn === true &&
    state?.acceptingAnswers === true &&
    state?.answeredCurrentQuestion === false &&
    Number.isSafeInteger(state.epoch) &&
    state.epoch > 0 &&
    Number.isSafeInteger(state.answersCount) &&
    state.answersCount >= 2 &&
    state.answersCount <= 5

  if (
    !active ||
    session.multiEpoch !== state?.epoch ||
    session.multiGame !== state?.gameId
  ) {
    session.multiEpoch = active ? state.epoch : null
    session.multiGame = active ? state.gameId : null
    session.multiSelected = []
  }

  if (!active || typeof digit !== "string") return null
  if (digit === "*") {
    session.multiSelected = []
    return null
  }
  if (/^[1-5]$/.test(digit) && Number(digit) <= state.answersCount) {
    const index = Number(digit) - 1
    if (!session.multiSelected.includes(index)) session.multiSelected.push(index)
    return null
  }
  if (digit === "#" && session.multiSelected.length) {
    const answerIndexes = [...session.multiSelected].sort((a, b) => a - b)
    session.multiSelected = []
    return { answerIndexes }
  }
  return null
}

function newQuestion(s, epoch) {
  if (!Number.isSafeInteger(epoch) || epoch < 1) throw new Error("bad epoch")
  if (s.questionEpoch === epoch) return false
  s.questionEpoch = epoch
  s.answered = false
  s.acceptingAnswers = true
  return true
}

module.exports = {
  CUES,
  AUDIO_READ,
  introRead,
  createSession,
  syncServerState,
  prepareMultiAnswer,
  event,
  newQuestion,
  live,
}
