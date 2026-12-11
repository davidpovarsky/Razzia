import React, { useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { ThemeSandboxHost } from "@qa/source/extensions/src/presentation/package-runtime/ThemeSandboxHost.tsx"
import { runtimeSnapshotSchema, type RuntimeSnapshot } from "@qa/source/extensions/src/core/packages/protocol.ts"

const params = new URLSearchParams(location.search)
const runtimeUrl = params.get("runtime")
const theme = params.get("theme") || ""
if (!runtimeUrl || !["number-quest-original", "staff-party-original", "time-travellers-original"].includes(theme)) {
  throw new Error("Explicit original package runtime and known theme are required")
}

type Case = {
  scene: string
  locale?: "en" | "he"
  stress?: boolean
  edited?: boolean
  motion?: boolean
  paused?: boolean
  elapsed?: number
  identity?: string
  leaderboardLongHeading?: boolean
}
const names: Record<string, [string, string]> = {
  "number-quest-original": ["Number Quest", "מסע המספרים"],
  "staff-party-original": ["Staff Party", "מסיבת צוות"],
  "time-travellers-original": ["Time Travellers", "נוסעים בזמן"],
}
let serial = 0
function snapshotFor(c: Case): RuntimeSnapshot {
  const he = c.locale === "he"
  const localized = (en: string, hebrew: string) => he ? hebrew : en
  const title = names[theme][he ? 1 : 0]
  const leaders = [
    {rank: 1, label: c.stress ? localized("QA — Alexandra and the wonderful extended team", "בדיקה — אלכסנדרה וצוות המשתתפים בעלי השמות הארוכים") : localized("QA Team Aqua", "צוות בדיקה תכלת"), score: c.stress ? 9876543 : 18200},
    {rank: 2, label: localized("QA Team Coral", "צוות בדיקה אלמוג"), score: c.stress ? 9876542 : 16700},
    {rank: 3, label: localized("QA Team Yellow", "צוות בדיקה צהוב"), score: c.stress ? 8765432 : 14900},
    {rank: 4, label: localized("QA Team Lavender", "צוות בדיקה סגול"), score: 12600},
    {rank: 5, label: localized("QA Team Emerald", "צוות בדיקה ירוק"), score: 9800},
  ]
  const answerLabels = c.stress
    ? [
        localized("QA — An intentionally long answer that wraps across several lines", "בדיקה — תשובה ארוכה במיוחד שנועדה לבדוק קריאות ושבירת שורות במסך צר"),
        localized("QA — A second complete answer", "בדיקה — תשובה שנייה מלאה וברורה"),
        localized("QA — A third possible answer", "בדיקה — אפשרות שלישית"),
        localized("QA — The final answer", "בדיקה — התשובה האחרונה"),
      ]
    : [localized("QA — First answer", "בדיקה — התשובה הראשונה"), localized("QA — Second answer", "בדיקה — התשובה השנייה"), localized("QA — Third answer", "בדיקה — התשובה השלישית"), localized("QA — Fourth answer", "בדיקה — התשובה הרביעית")]
  const phases: Record<string, RuntimeSnapshot["phase"]> = {
    opening: "opening", lobby: "lobby", round: "interlude", question: "voting",
    results: "results", leaderboard: "leaderboard", winner: "closing", closing: "closing",
  }
  if (!(c.scene in phases)) throw new Error("Unknown original scene")
  const s: RuntimeSnapshot = {
    roomId: "qa-original-package-synthetic-only",
    questionId: c.identity ?? (c.scene === "results" ? "qa-question" : "qa-" + c.scene),
    epoch: 1,
    sequence: ++serial,
    role: "manager",
    phase: phases[c.scene],
    locale: c.locale || "en",
    reducedMotion: !c.motion,
    title: c.scene === "opening" && c.edited ? localized("QA — Our editable game night", "בדיקה — ערב המשחקים שלנו עם כותרת חיה") : title,
    question: c.stress
      ? localized("QA — Which answer best fits this deliberately long question while keeping all choices readable?", "בדיקה — איזו תשובה מתאימה לשאלה הארוכה הזאת, כאשר כל האפשרויות צריכות להישאר ברורות וקריאות?")
      : localized("QA — Which answer matches the clue?", "בדיקה — איזו תשובה מתאימה לרמז?"),
    questionType: "single",
    questionNumber: 12,
    questionCount: 34,
    answers: answerLabels.map((label, i) => ({
      id: "qa-answer-" + i, label,
      ...(c.scene === "results" ? {percent: [15, 55, 20, 10][i], votes: [3, 11, 4, 2][i], correct: i === 1} : {}),
    })),
    leaders,
    personalResult: null,
    serverTime: Date.UTC(2026, 11, 11, 12),
    deadline: null,
    remainingMs: 25000,
    paused: c.paused ?? true,
    canAnswer: false,
    labels: {submit: localized("Submit", "שליחה"), waiting: localized("Waiting for the host", "ממתינים למנחה"), results: localized("Results", "תוצאות")},
    phaseElapsedMs: c.elapsed ?? 3000,
    scene: {roundNumber: 2},
    fullShow: {voteCount: 20},
  }
  if (c.scene === "opening" && c.edited) s.scene = {subtitle: localized("QA — A live subtitle that can be edited", "בדיקה — כותרת משנה חיה שניתנת לעריכה")}
  if (c.scene === "lobby") {
    s.joinCode = "123456"
    s.joinUrl = "https://tadazz.com/game"
    s.joinPhoneNumber = "+972-3-555-0100"
    s.lobby = {joinMode: "both", joinPrimary: "web", showPin: true, showQr: true, playerDisplay: "connected", animateConnections: false}
    s.roster = leaders.map((leader, i) => ({id: "qa-player-" + i, label: leader.label, connected: true}))
  }
  if (c.scene === "round") {
    s.cardKind = "transition"
    s.cardTitle = localized("QA — The next round", "בדיקה — הסיבוב הבא")
    s.scene = {roundNumber: 2, subtitle: localized("A new challenge begins", "אתגר חדש מתחיל")}
  }
  if (c.scene === "leaderboard" && c.leaderboardLongHeading) {
    s.cardTitle = localized("QA — Final standings for every participant with a deliberately long readable heading", "בדיקה — טבלת המובילים הסופית של כל המשתתפים עם כותרת ארוכה במיוחד שצריכה להישאר קריאה")
    s.scene = {...s.scene, subtitle: localized("Every full team name and final score must remain reachable", "כל שמות הקבוצות המלאים והניקוד הסופי צריכים להישאר נגישים")}
  }
  if (c.scene === "results") s.revealStage = "correct"
  if (c.scene === "winner") {
    s.cardKind = "finale"
    s.finalLeaderboard = true
  }
  if (c.scene === "closing") {
    s.cardKind = "closing"
    s.finalLeaderboard = false
    s.cardTitle = localized("QA — Thanks for playing", "בדיקה — תודה ששיחקתם")
    s.scene = {subtitle: localized("Until our next game together", "נתראה במשחק הבא שלנו")}
  }
  return runtimeSnapshotSchema.parse(s)
}

let renderCase: (c: Case) => number = () => {throw new Error("Fixture not mounted")}
const events: {kind: string, sequence?: number}[] = []
let state = snapshotFor({scene: "opening", locale: "en"})
function App() {
  const [snapshot, setSnapshot] = useState(state)
  renderCase = (c: Case) => {
    state = snapshotFor(c)
    flushSync(() => setSnapshot(state))
    events.push({kind: "snapshot", sequence: state.sequence})
    return state.sequence
  }
  return <main id="stage" aria-label="Original package QA; synthetic test data">
    <ThemeSandboxHost url={runtimeUrl!} snapshot={snapshot}
      minimumSnapshotMetadataVersion={3}
      onAnswer={() => events.push({kind: "answer"})}
      onReady={() => {events.push({kind: "authenticated-ready"}); document.body.dataset.ready = "yes"}}
      onFallback={() => {events.push({kind: "fallback"}); document.body.dataset.failed = "yes"}}
      fallback={<div data-fixture-fallback>Original package runtime is unavailable</div>}
      title={"QA native runtime: " + theme} />
  </main>
}
Object.assign(window, {
  originalPackagesQA: {
    syntheticData: true,
    customerData: false,
    theme,
    render: (c: Case) => renderCase(c),
    snapshot: () => state,
    events: () => events.slice(),
  },
})
createRoot(document.getElementById("root")!).render(<App />)
