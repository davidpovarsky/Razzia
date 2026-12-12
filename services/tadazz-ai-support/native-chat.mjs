import { createHash } from "node:crypto"
import { safeId } from "./protocol.mjs"
import { supportCitations } from "./answers.mjs"

const actorFor = (accountId, gameId) =>
  `native.${createHash("sha256")
    .update(`${accountId}\0${gameId}`)
    .digest("hex")}`
const denied = (code = "unavailable") => ({ ok: false, code })

// Called only by the signed site boundary. This is the existing web policy
// channel, with a distinct actor namespace and a separate default-off flag.
export function createNativeChat(runtime) {
  const inflight = new Map()
  const principal = (body) => ({
    verified: true,
    accountId: body.accountId,
    gameId: body.gameId,
  })
  const authorized = async (body, signal) => {
    if (
      !runtime.enabled("native") ||
      !safeId(body.accountId) ||
      !safeId(body.gameId)
    ) {
      return null
    }

    const authority = await runtime.auth(principal(body), signal)

    return !signal?.aborted &&
      authority?.entitlement?.verified === true &&
      authority.entitlement.active === true &&
      Number.isSafeInteger(authority.entitlement.expiresAt) &&
      authority.entitlement.expiresAt > runtime.clock()
      ? authority
      : null
  }
  const snapshot = (body) => {
    const actor = actorFor(body.accountId, body.gameId)
    const binding = runtime.store.binding("web", actor)

    if (!binding) {
      return { ok: true, handoff: false, history: [] }
    }

    if (
      binding.principal.accountId !== body.accountId ||
      binding.principal.gameId !== body.gameId
    ) {
      return denied()
    }

    return {
      ok: true,
      handoff: binding.human,
      history: binding.human ? [] : runtime.context("web", actor, binding),
    }
  }

  return {
    async state(body, { signal } = {}) {
      if (!(await authorized(body, signal))) {
        return denied()
      }

      return snapshot(body)
    },
    end(body, options = {}) {
      return new Promise((resolve) => {
        const { signal } = options

        if (
          !runtime.enabled("native") ||
          !safeId(body.accountId) ||
          !safeId(body.gameId) ||
          signal?.aborted
        ) {
          resolve(denied())

          return
        }

        const actor = actorFor(body.accountId, body.gameId)
        inflight.get(actor)?.abort()
        const binding = runtime.store.binding("web", actor)

        if (binding?.human) {
          resolve({ ok: true, handoff: true })

          return
        }

        if (
          binding &&
          binding.principal.accountId === body.accountId &&
          binding.principal.gameId === body.gameId
        ) {
          if (binding.sessionId) {
            runtime.policy.end({
              principal: binding.principal,
              sessionId: binding.sessionId,
            })
          }

          runtime.forget("web", actor, binding.sessionId)
          runtime.policy.db
            .prepare(
              "UPDATE tas_bindings SET expires=? WHERE actor=? AND account=? AND game=?",
            )
            .run(
              runtime.clock(),
              runtime.store.actor("web", actor),
              body.accountId,
              body.gameId,
            )
        }

        resolve({ ok: true })
      })
    },
    handoff(body, options = {}) {
      return new Promise((resolve) => {
        const { signal } = options

        if (
          !runtime.enabled("native") ||
          !safeId(body.accountId) ||
          !safeId(body.gameId) ||
          signal?.aborted
        ) {
          resolve(denied())

          return
        }

        const actor = actorFor(body.accountId, body.gameId)
        inflight.get(actor)?.abort()
        let binding = runtime.store.binding("web", actor)

        if (!binding) {
          // The signed authenticated site may request human help before any AI
          // admission. Persist custody without creating a budgeted AI session.
          if (
            !runtime.store.bind({
              channel: "web",
              actor,
              principal: principal(body),
              tier: "verified_web",
              expiresAt: runtime.clock() + 30 * 60000,
            })
          ) {
            resolve(denied())

            return
          }

          binding = runtime.store.binding("web", actor)
        }

        if (
          !binding ||
          binding.principal.accountId !== body.accountId ||
          binding.principal.gameId !== body.gameId
        ) {
          resolve(denied())

          return
        }

        runtime.report("web", actor, {
          b: binding,
          topic: "human",
          why: "requested_human",
        })
        runtime.forget("web", actor, binding.sessionId)
        runtime.store.takeover("web", actor)
        resolve({ ok: true, handoff: true })
      })
    },
    async turn(
      body,
      { signal: callerSignal, onProgress = () => undefined } = {},
    ) {
      const {
        accountId,
        gameId,
        eventId,
        text,
        lang = "en",
        navigationTargetIds = [],
      } = body

      if (
        !safeId(accountId) ||
        !safeId(gameId) ||
        !safeId(eventId) ||
        typeof text !== "string" ||
        !text.trim() ||
        text.length > 2000 ||
        !Array.isArray(navigationTargetIds) ||
        navigationTargetIds.length > 64 ||
        navigationTargetIds.some(
          (id) =>
            typeof id !== "string" || !/^[a-z][a-z0-9.-]{1,100}$/u.test(id),
        )
      ) {
        return denied("invalid-request")
      }

      const actor = actorFor(accountId, gameId)

      if (
        inflight.has(actor) ||
        inflight.size >= runtime.policy.config.maxSessions
      ) {
        return denied("busy")
      }

      const cancelled = new AbortController()
      const signal = callerSignal
        ? AbortSignal.any([callerSignal, cancelled.signal])
        : cancelled.signal
      inflight.set(actor, cancelled)

      try {
        onProgress("diagnostic")
        const authority = await authorized(body, signal)

        if (!authority) {
          return denied()
        }

        let binding = runtime.store.binding("web", actor)

        if (binding?.human) {
          return { ok: true, handoff: true }
        }

        if (!binding) {
          if (
            !runtime.store.bind({
              channel: "web",
              actor,
              principal: principal(body),
              tier: "verified_web",
              expiresAt: Math.min(
                authority.entitlement.expiresAt,
                runtime.clock() + 30 * 60000,
              ),
            })
          ) {
            return denied()
          }

          binding = runtime.store.binding("web", actor)
        }

        if (
          !binding ||
          binding.principal.accountId !== accountId ||
          binding.principal.gameId !== gameId
        ) {
          return denied()
        }

        const answer = await runtime.handle({
          channel: "web",
          actor,
          eventId,
          text,
          lang,
          signal,
          native: { navigationTargetIds, onProgress },
        })

        if (!answer || signal?.aborted) {
          return denied("no-answer")
        }

        if (answer.handoff) {
          onProgress("handoff")
        }

        return {
          ok: true,
          handoff: answer.handoff === true,
          answer: {
            text: answer.text,
            generated: answer.generated === true,
            uncertain: answer.uncertain === true,
            verificationRequired: answer.verificationRequired === true,
            citations: supportCitations(answer.sourceIds ?? [], lang),
            navigationTargetIds: answer.navigationTargetIds ?? [],
            openUi: answer.openUi ?? null,
          },
        }
      } finally {
        inflight.delete(actor)
      }
    },
  }
}
