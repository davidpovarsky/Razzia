import { bodyLimit } from "hono/body-limit"
import { zValidator } from "@hono/zod-validator"
import { BillingError } from "@razzia/extensions/server"
import { quizzValidator } from "@razzia/common/validators/quizz"
import { apiFactory } from "@razzia/socket/api/factory"
import { requireManager } from "@razzia/socket/api/middleware"
import { i18nHook } from "@razzia/socket/api/validation"
import {
  deleteQuizz,
  getQuizzById,
  getQuizzMeta,
  saveQuizz,
  updateQuizz,
} from "@razzia/socket/services/config"
import { StatusCodes } from "http-status-codes"
import { activityForRequest } from "../../services/activity-instrumentation"

const routes = apiFactory
  .createApp()
  .use(bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => c.json({ error: "errors:quizz.tooLarge" }, 413),
  }))
  .use(requireManager)
  .get("/", (c) => c.json({ quizz: getQuizzMeta() }))
  .get("/:id", (c) => c.json(getQuizzById(c.req.param("id"))))
  .post("/", zValidator("json", quizzValidator, i18nHook), (c) => {
    const input = c.req.valid("json")
    const result = saveQuizz(input)
    activityForRequest("editor.created", c, {
      quizId: result.id,
      outcome: "success",
      dedupKey: `created:${result.id}`,
      metadata: { itemCount: input.questions.length },
    })

    return c.json(result, StatusCodes.CREATED)
  })
  .patch("/:id", zValidator("json", quizzValidator, i18nHook), (c) => {
    const input = c.req.valid("json")
    const result = updateQuizz(c.req.param("id"), input)
    activityForRequest("editor.saved", c, {
      quizId: result.id,
      outcome: "success",
      metadata: { itemCount: input.questions.length },
    })

    return c.json(result)
  })
  .delete("/:id", (c) => {
    try {
      deleteQuizz(c.req.param("id"))

      return c.body(null, StatusCodes.NO_CONTENT)
    } catch (error) {
      if (error instanceof BillingError) {
        return c.json({ error: error.message }, error.status)
      }

      throw error
    }
  })

export const quizz = routes
