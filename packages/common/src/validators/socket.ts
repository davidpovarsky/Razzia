import { EVENTS, MAX_ANSWERS } from "@razzia/common/constants"
import { z } from "zod"

const gameMessageValidator = z.object({ gameId: z.string().min(1) })
export const hostControlRevisionValidator = z
  .number()
  .int()
  .nonnegative()
  .optional()
const hostProgressValidator = gameMessageValidator.extend({
  hostControlRevision: hostControlRevisionValidator,
})

const answerKeysValidator = z
  .array(z.number())
  .max(MAX_ANSWERS)
  .refine((keys) => new Set(keys).size === keys.length)

export const clientEventValidators = {
  [EVENTS.MANAGER.RECONNECT]: gameMessageValidator,
  [EVENTS.MANAGER.LEAVE]: gameMessageValidator,
  [EVENTS.MANAGER.KICK_PLAYER]: gameMessageValidator.extend({
    playerId: z.string().min(1),
  }),
  [EVENTS.MANAGER.START_GAME]: hostProgressValidator,
  [EVENTS.MANAGER.ADVANCE]: hostProgressValidator,
  [EVENTS.MANAGER.SET_LOCK]: gameMessageValidator.extend({
    locked: z.boolean(),
  }),
  [EVENTS.PLAYER.LOGIN]: z.object({ ticket: z.string().min(1) }),
  [EVENTS.PLAYER.RECONNECT]: gameMessageValidator,
  [EVENTS.PLAYER.LEAVE]: gameMessageValidator,
  [EVENTS.PLAYER.SELECTED_ANSWER]: gameMessageValidator.extend({
    data: z
      .object({
        answerKeys: answerKeysValidator,
        epoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
        questionId: z.string().min(1).optional(),
      })
      .refine(
        ({ epoch, questionId }) =>
          (epoch === undefined) === (questionId === undefined),
        "Answer epoch and questionId must be supplied together",
      ),
  }),
  [EVENTS.SPECTATOR.JOIN]: gameMessageValidator,
  [EVENTS.SPECTATOR.LEAVE]: gameMessageValidator,
  [EVENTS.EXTENSIONS.COMMAND]: z.object({
    v: z.literal(1),
    gameId: z.string().min(1),
    action: z.enum([
      "RESOLVE_STORY_TIE",
      "SHOW_LEADERBOARD",
      "SKIP_INTERLUDE",
      "REVEAL_MEDIA",
      "ASSIGN_TEAM",
      "END_ANSWER_TIMER",
      "ADJUST_ANSWER_TIMER",
      "PAUSE_GAME",
      "RESUME_GAME",
      "NEXT_SCREEN",
      "PREVIOUS_SCREEN",
      "SKIP_QUESTION",
      "VIEW_HISTORY",
      "REPLAY_FROM_CHECKPOINT",
      "END_OR_SKIP_INTERLUDE",
      "ADVANCE_TIMELINE_SCENE",
      "SKIP_TIMELINE_SCENE",
      "JUMP_TIMELINE",
    ]),
    payload: z.unknown().optional(),
    hostControlRevision: hostControlRevisionValidator,
    requestId: z.string().min(1),
  }),
}
