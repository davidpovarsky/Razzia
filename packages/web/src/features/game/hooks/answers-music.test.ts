import { describe, expect, it, vi } from "vitest"
import { MEDIA_TYPES } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import { nextMusicState } from "./useAnswersMusic"
import { getErrorMessages } from "../../quizz/utils/errors"

vi.mock("use-sound", () => ({ default: vi.fn() }))
type State = Parameters<typeof nextMusicState>[0]
const voting = (type: string) =>
  ({name: STATUS.SELECT_ANSWER, data: {media: {type}}} as State)
const waiting = (text: string) => ({name: STATUS.WAIT, data: {text}} as State)
describe("classic room answer audio", () => {
  it("keeps existing playback only for answer waits", () => {
    const active = nextMusicState(voting(MEDIA_TYPES.IMAGE), false)
    expect(active).toBe(true)
    expect(nextMusicState(waiting("game:waitingForAnswers"), active)).toBe(true)
    expect(nextMusicState(waiting("game:waitingForPlayers"), active)).toBe(false)
    expect(nextMusicState(null, active)).toBe(false)
  })
  it.each([MEDIA_TYPES.VIDEO, MEDIA_TYPES.AUDIO])("does not start audio after %s", (type) => {
    const muted = nextMusicState(voting(type), true)
    expect(muted).toBe(false)
    expect(nextMusicState(waiting("game:waitingForAnswers"), muted)).toBe(false)
  })
  it("deduplicates multiple editor issues without reading DOM refs", () => {
    const issue = {message: "errors:quizz.noSolution", ref: {message: "errors:notAField"}}
    expect(getErrorMessages({a: issue, b: issue}, ((k: string) => k) as Parameters<typeof getErrorMessages>[1])).toEqual(["errors:quizz.noSolution"])
  })
})
