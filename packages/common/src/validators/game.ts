import {
  ANSWER_TIMER_SECONDS,
  AUTO_ADVANCE_DELAY,
} from "@razzia/common/constants"
import {
  inviteCodeValidator,
  usernameValidator,
} from "@razzia/common/validators/auth"
import z from "zod"

export const createGameValidator = z.object({
  quizzId: z.string().min(1, "errors:quizz.notFound"),
  requestId: z.uuid().optional(),
  mode: z.enum(["live", "practice"]).optional(),
  resumeActive: z.boolean().optional(),
})

export const checkGameValidator = z.object({
  inviteCode: inviteCodeValidator,
})

export const joinGameValidator = z.object({
  inviteCode: inviteCodeValidator,
  username: usernameValidator.optional(),
  phone: z.string().max(40).optional(),
  source: z.enum(["web", "phone"]).optional(),
})

const delayValidator = z
  .number()
  .int()
  .min(AUTO_ADVANCE_DELAY.MIN, "errors:game.invalidAutoAdvanceDelay")
  .max(AUTO_ADVANCE_DELAY.MAX, "errors:game.invalidAutoAdvanceDelay")

export const gameSettingsSchema = z.object({
  generatedUsernames: z.boolean(),
  answersOnly: z.boolean(),
  phoneInviteOnly: z.boolean().optional(),
  allowUnregisteredPlayers: z.boolean().optional(),
  endOnAllAnswered: z.boolean().optional(),
  answerTimerSeconds: z
    .number()
    .int()
    .min(ANSWER_TIMER_SECONDS.MIN_CONFIGURED)
    .max(ANSWER_TIMER_SECONDS.MAX)
    .optional(),
  autoAdvance: z.object({
    enable: z.boolean(),
    responsesDelay: delayValidator,
    leaderboardDelay: delayValidator,
  }),
})

export const gameSettingsValidator = gameSettingsSchema.partial()
