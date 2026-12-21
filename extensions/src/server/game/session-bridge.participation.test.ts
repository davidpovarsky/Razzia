import { describe, expect, it } from "vitest"
import type { Player } from "@razzia/common/types/game"
import { RoundManager } from "@razzia/socket/services/game/round-manager"
import {
  createSessionDelegate,
  type SessionBridgeContext,
} from "./session-bridge"
import type { ExtensionGameSession } from "./session"

type Participant = Pick<Player, "id" | "connected">
interface MembershipAnswer {
  readonly playerId: string
}

// Pure method/projection fixture. It uses the original RoundManager membership
// methods with only their read-only answer input populated. No Game, Socket.IO,
// filesystem, provider or lifecycle acceptance is claimed by these controls.
function membershipRound(answers: MembershipAnswer[]): RoundManager {
  const round = Object.create(RoundManager.prototype) as RoundManager

  Object.defineProperty(round, "playersAnswers", { value: answers })

  return round
}

function createParticipationProjection(
  round: SessionBridgeContext["round"],
  participants: Participant[],
) {
  // The delegate reads extras while constructing its closures. The
  // selected projection reads only players and the round membership methods.
  const context = {
    extensionSession: { extras: null } as ExtensionGameSession,
    round,
    players: () => participants as Player[],
  } as SessionBridgeContext
  const project = createSessionDelegate(context).getParticipation

  if (!project) {
    throw new Error("Participation projection is unavailable")
  }

  return project
}

function projectParticipation(
  round: RoundManager,
  participants: Participant[],
) {
  return createParticipationProjection(round, participants)()
}

interface SemanticCase {
  name: string
  participants: Participant[]
  answerIds: string[]
  expected: { connected: number; answered: number }
}

const semanticCases: SemanticCase[] = [
  {
    name: "empty roster and answers",
    participants: [],
    answerIds: [],
    expected: { connected: 0, answered: 0 },
  },
  {
    name: "connected roster with no answers",
    participants: [{ id: "a", connected: true }],
    answerIds: [],
    expected: { connected: 1, answered: 0 },
  },
  {
    name: "answered disconnected participant is excluded",
    participants: [{ id: "a", connected: false }],
    answerIds: ["a"],
    expected: { connected: 0, answered: 0 },
  },
  {
    name: "mixed connected and answered membership",
    participants: [
      { id: "a", connected: true },
      { id: "b", connected: true },
      { id: "c", connected: false },
    ],
    answerIds: ["a", "c"],
    expected: { connected: 2, answered: 1 },
  },
  {
    name: "duplicate answer IDs preserve boolean membership",
    participants: [
      { id: "a", connected: true },
      { id: "b", connected: true },
    ],
    answerIds: ["a", "a", "b", "b"],
    expected: { connected: 2, answered: 2 },
  },
  {
    name: "empty string ID retains exact string equality",
    participants: [
      { id: "", connected: true },
      { id: "a", connected: true },
    ],
    answerIds: [""],
    expected: { connected: 2, answered: 1 },
  },
  {
    name: "case and Unicode IDs remain distinct",
    participants: [
      { id: "A", connected: true },
      { id: "a", connected: true },
      { id: "א", connected: true },
    ],
    answerIds: ["a", "א"],
    expected: { connected: 3, answered: 2 },
  },
  {
    name: "repeated participant IDs retain participant cardinality",
    participants: [
      { id: "a", connected: true },
      { id: "a", connected: true },
    ],
    answerIds: ["a"],
    expected: { connected: 2, answered: 2 },
  },
]

describe("native participation projection", () => {
  it.each(semanticCases)("$name", ({ participants, answerIds, expected }) => {
    const round = membershipRound(answerIds.map((playerId) => ({ playerId })))
    const connected = participants.filter(
      (participant) => participant.connected,
    )
    const originalAnswered = connected.filter((participant) =>
      round.hasPlayerAnswered(participant.id),
    ).length

    expect(projectParticipation(round, participants)).toEqual(expected)
    expect(originalAnswered).toBe(expected.answered)
  })

  it("refreshes answer and connection membership on every projection", () => {
    const answers: MembershipAnswer[] = [{ playerId: "a" }]
    const participants: Participant[] = [
      { id: "a", connected: true },
      { id: "b", connected: true },
    ]
    const round = membershipRound(answers)
    const project = createParticipationProjection(round, participants)

    expect(project()).toEqual({
      connected: 2,
      answered: 1,
    })
    answers.push({ playerId: "b" })
    expect(project()).toEqual({
      connected: 2,
      answered: 2,
    })
    participants[0].connected = false
    expect(project()).toEqual({
      connected: 1,
      answered: 1,
    })
  })

  it("bounds answer-ID inspections to linear work for a fully answered roster", () => {
    const ids = Array.from({ length: 128 }, (_, index) => `player-${index}`)
    let answerIdReads = 0
    const answers = ids.map((id) => ({
      get playerId() {
        answerIdReads += 1

        return id
      },
    }))
    const participants = ids.map((id) => ({ id, connected: true }))
    const round = membershipRound(answers)

    expect(projectParticipation(round, participants)).toEqual({
      connected: ids.length,
      answered: ids.length,
    })
    // This bounds actual primitive input inspections, not a chosen helper name
    // or wall-clock duration. Any equivalent linear membership strategy fits.
    expect(answerIdReads).toBeLessThanOrEqual(
      answers.length + participants.length,
    )
  })
})
