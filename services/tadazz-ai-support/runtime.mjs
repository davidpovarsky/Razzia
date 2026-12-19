import {
  classify,
  language,
  urgent,
  reply,
  isSensitiveRequest,
  isReturnToGame,
  isSupportRefusal,
  isSupportContinuation,
} from "./knowledge.mjs"
import { safeId } from "./protocol.mjs"
import { validWav, redact } from "./model.mjs"
import { retrieveSupportFacts, validSupportAnswer } from "./answers.mjs"
import { validReplyWav } from "./voice-synthesis.mjs"
import { validNativeUi } from "./native-ui.mjs"
import { PublicCrisp } from "./public-crisp.mjs"
const nativeClientCancelled = (native, signal) =>
  Boolean(native && signal?.aborted && signal.reason?.name !== "TimeoutError")
const blocks = new Set(["phone", "join", "billing", "save", "audio", "launch"])
const BLOCKED_CALLER_IDS = new Set([
  "anonymous",
  "withheld",
  "private",
  "unavailable",
  "unknown",
  "restricted",
  "blocked",
  "out of area",
  "payphone",
])
function validPhone(phone) {
  if (typeof phone !== "string") {
    return false
  }

  const trimmed = phone.trim()

  if (
    !trimmed ||
    trimmed.length > 32 ||
    BLOCKED_CALLER_IDS.has(trimmed.toLowerCase()) ||
    !/^\+?[\d\s()-]{6,32}$/.test(trimmed)
  ) {
    return false
  }

  const digits = trimmed.replace(/\D/g, "")

  return digits.length >= 7 && digits.length <= 15
}
const result = (topic, lang, more = {}) => ({
  topic,
  text: reply(topic, lang),
  ...more,
})

export class SupportRuntime {
  constructor({
    policy,
    identity,
    store,
    authority,
    phoneLookup,
    respond,
    synthesize,
    transcribe,
    flags = {},
    publicCrispEnabled = false,
    verifiedCrispEnabled = true,
    crispOwnership,
    clock = Date.now,
  }) {
    Object.assign(this, {
      policy,
      identity,
      store,
      authority,
      phoneLookup,
      respond,
      synthesize,
      transcribe,
      flags,
      verifiedCrispEnabled,
      clock,
    })
    this.publicCrisp =
      publicCrispEnabled && this.enabled("web")
        ? new PublicCrisp({ policy, store, respond, ownership: crispOwnership, clock })
        : null
    this.contexts = new Map()
    this.policy.db.exec(
      "CREATE TABLE IF NOT EXISTS tas_voice_turns(session TEXT NOT NULL,event TEXT NOT NULL,PRIMARY KEY(session,event));",
    )
  }
  forget(channel, actor, sessionId) {
    const owner = this.store.actor(channel, actor)

    if (sessionId !== undefined) {
      this.contexts.delete(`${owner}:${sessionId}`)

      return
    }

    for (const [key, value] of this.contexts) {
      if (value.owner === owner) {
        this.contexts.delete(key)
      }
    }
  }
  pruneContexts() {
    this.publicCrisp?.maintain()
    for (const [key, value] of this.contexts) {
      const current =
        value.expires > this.clock() &&
        this.policy.db
          .prepare(
            "SELECT 1 FROM tas_bindings b JOIN sessions s ON s.id=b.session WHERE b.actor=? AND b.session=? AND b.human=0 AND b.expires>? AND s.state='open' AND s.deadline>?",
          )
          .get(value.owner, value.sessionId, this.clock(), this.clock())

      if (!current) {
        this.contexts.delete(key)
      }
    }
  }
  context(channel, actor, binding) {
    this.pruneContexts()

    return (
      this.contexts.get(
        `${this.store.actor(channel, actor)}:${binding.sessionId}`,
      )?.messages ?? []
    )
  }
  remember(
    channel,
    actor,
    { binding, deadline, text, answer, topic = "knowledge" },
  ) {
    const owner = this.store.actor(channel, actor)
    const key = `${owner}:${binding.sessionId}`
    const messages = [
      ...this.context(channel, actor, binding),
      { role: "user", text: redact(text).slice(0, 400) },
      { role: "assistant", text: redact(answer).slice(0, 400) },
    ].slice(-4)
    this.contexts.set(key, {
      owner,
      sessionId: binding.sessionId,
      topic,
      expires: Math.min(binding.expires, deadline),
      messages,
    })

    while (this.contexts.size > this.policy.config.maxSessions) {
      this.contexts.delete(this.contexts.keys().next().value)
    }
  }
  ownedBinding(channel, actor, binding) {
    const current = this.store.binding(channel, actor)

    return binding &&
      current &&
      !current.human &&
      current.sessionId === binding.sessionId &&
      current.principal.accountId === binding.principal.accountId &&
      current.principal.gameId === binding.principal.gameId
      ? current
      : null
  }
  timedOutHandoff(channel, actor, { binding, topic, lang, signal }) {
    const current = this.ownedBinding(channel, actor, binding)

    if (!signal?.aborted || !current) {
      return null
    }

    this.report(channel, actor, {
      b: binding,
      topic,
      why: "dynamic_response_timeout",
    })
    this.forget(channel, actor)
    this.store.takeover(channel, actor)

    return result("human", lang, { handoff: true })
  }
  async currentTurn(
    channel,
    actor,
    { binding, deadline, signal, native = false },
  ) {
    const fresh = await this.auth(binding.principal, signal)

    if (nativeClientCancelled(native, signal)) {
      return null
    }

    const after = this.store.binding(channel, actor)
    const session = this.policy.db
      .prepare("SELECT state,deadline FROM sessions WHERE id=?")
      .get(binding.sessionId)

    if (
      signal?.aborted ||
      !after ||
      after.human ||
      after.sessionId !== binding.sessionId ||
      after.principal.accountId !== binding.principal.accountId ||
      after.principal.gameId !== binding.principal.gameId ||
      !fresh?.entitlement?.active ||
      !Number.isSafeInteger(fresh.entitlement.expiresAt) ||
      session?.state !== "open" ||
      this.clock() >=
        Math.min(deadline, session.deadline, fresh.entitlement.expiresAt)
    ) {
      this.forget(channel, actor, binding.sessionId)

      return null
    }

    return fresh
  }
  enabled(channel) {
    return this.flags[channel] === true
  }
  usesPublicCrisp(channel, actor) {
    return Boolean(
      channel === "web" &&
      this.publicCrisp &&
      (!this.verifiedCrispEnabled || !this.store.binding(channel, actor)),
    )
  }
  async auth(principal, signal) {
    try {
      signal?.throwIfAborted()
      const x = await this.authority(principal, { signal })

      if (
        x?.entitlement?.accountId !== principal.accountId ||
        x?.entitlement?.gameId !== principal.gameId
      ) {
        return null
      }

      return x
    } catch {
      return null
    }
  }
  async issue({ accountId, gameId, channel }) {
    if (
      !this.enabled(channel) ||
      (channel === "web" && !this.verifiedCrispEnabled) ||
      !safeId(accountId) ||
      !safeId(gameId)
    ) {
      return { ok: false }
    }

    const principal = { verified: true, accountId, gameId },
      a = await this.auth(principal)

    if (!a?.entitlement?.active) {
      return { ok: false }
    }

    return this.identity.issue({
      principal,
      entitlement: a.entitlement,
      channel,
    })
  }
  async link(channel, actor, code) {
    const r = this.identity.redeem({
      channel,
      actor,
      code,
      providerAuthenticated: true,
    })

    if (!r.ok) {
      return false
    }

    const a = await this.auth(r.principal)

    if (!a?.entitlement?.active) {
      return false
    }

    // Credential expiry bounds redeem, not the conversation itself.
    const expires = Math.min(
      a.entitlement.expiresAt,
      this.clock() + (channel === "voice" ? 720000 : 30 * 60000),
    )

    return this.store.bind({
      channel,
      actor,
      principal: r.principal,
      expiresAt: expires,
      tier: "verified_web",
    })
  }
  report(channel, actor, { b, topic: _topic, why } = {}) {
    this.store.intake(channel, actor, why)

    return b
  }
  escalate(b, a, { topic, text } = {}) {
    if (!b || !blocks.has(topic)) {
      return null
    }

    const d = a?.diagnostic
    const validEvidence = d?.available === true && d?.failures?.[topic] > 0
    const live = d?.liveRooms > 0
    // No model-generated severity. Suspected blocking live issue can be escalated
    // on outage, but only for a previously verified binding and serious wording.
    const blocking =
      /\b(fail|failed|cannot|can't|not working|disconnect|rejected|stuck|frozen|crash|no one|everyone)\b|לא עובד|לא מצליח|נכשל|מתנתק|תקוע|נדחה|קרס|אף אחד/iu.test(
        text,
      )
    const suspected = blocking && urgent(text) && (live || !d?.available)

    if (!blocking || (!validEvidence && !suspected)) {
      return null
    }

    const severity = live || suspected ? "P0" : "P1"
    const code = `${topic}_failure`,
      correlationId = String(Math.floor(this.clock() / 900000))

    return this.policy.incident({
      principal: b.principal,
      severity,
      code,
      evidence: validEvidence ? "verified" : "suspected_live_failure",
      correlationId,
    }).incidentId
  }
  async handle({
    channel,
    actor,
    eventId,
    text,
    lang: preferred,
    preReservedId = null,
    signal,
    native = null,
    kind = "message",
  }) {
    const lang =
      preferred === "he" || preferred === "en"
        ? preferred
        : language(text ?? "")

    if (
      native
        ? channel !== "web" || !this.enabled("native")
        : !this.enabled(channel)
    ) {
      return null
    }

    if (
      !safeId(actor) ||
      !safeId(eventId) ||
      (kind !== "unsupported" && (typeof text !== "string" || text.length > 2000))
    ) {
      return null
    }

    if (kind === "unsupported") {
      return !native && this.usesPublicCrisp(channel, actor)
        ? this.publicCrisp.handle({ actor, eventId, lang, signal, kind })
        : null
    }

    const pairing = /^TADAZZ SUPPORT ([A-Za-z0-9_-]{43})$/i.exec(text.trim())
    const mayPair = channel !== "web" || this.verifiedCrispEnabled

    if (pairing && mayPair && channel !== "voice" && !native) {
      if (await this.link(channel, actor, pairing[1])) {
        this.store.setLang?.(channel, actor, lang)

        return result("linked", lang)
      }

      // An invalid pairing code never enters the public knowledge model.
      this.store.intake(channel, actor, "link_failed")

      return result("denied", lang)
    }

    if (!native && this.usesPublicCrisp(channel, actor)) {
      return this.publicCrisp.handle({ actor, eventId, text, lang, signal, kind })
    }

    let b = !native && !mayPair ? null : this.store.binding(channel, actor)

    if (!b && channel === "whatsapp" && this.phoneLookup) {
      const normalizedPhone = actor.startsWith("+") ? actor : `+${actor}`

      if (validPhone(normalizedPhone)) {
        try {
          const res = await this.phoneLookup({
            phone: normalizedPhone,
            channel: "whatsapp",
          })
          const accountId = res?.accountId ?? res?.entitlement?.accountId
          const gameId = res?.gameId ?? res?.entitlement?.gameId

          if (
            res?.eligible === true &&
            res?.entitlement?.active === true &&
            safeId(accountId) &&
            safeId(gameId) &&
            Number.isSafeInteger(res.entitlement.expiresAt)
          ) {
            const expiresAt = Math.min(
              res.entitlement.expiresAt,
              this.clock() + 30 * 60000,
            )
            this.store.bind({
              channel: "whatsapp",
              actor,
              principal: {
                verified: true,
                accountId,
                gameId,
              },
              expiresAt,
              tier: "caller_id_general",
            })
            b = this.store.binding(channel, actor)
          }
        } catch {
          // Fail closed to unverified
        }
      }
    }

    if (!b) {
      this.store.intake(channel, actor, "unverified")

      return channel === "web" ? null : result("denied", lang)
    }

    if (b.human) {
      return null
    }

    this.store.setLang?.(channel, actor, lang)

    if (b.tier === "caller_id_general" && isSensitiveRequest(text)) {
      return result("extra_verify", lang)
    }

    let c = classify(text)
    native?.onProgress?.("lookup")
    const currentEvidence = retrieveSupportFacts(text, lang)

    // A known factual article can cover product areas outside the legacy seven
    // topics; the existing deterministic refusal predicate always wins.
    if (c.intent === "off_topic" && !isSupportRefusal(text)) {
      if (currentEvidence.length) {
        c = { intent: "support", topic: "knowledge" }
      } else if (
        b.sessionId &&
        isSupportContinuation(text) &&
        this.context(channel, actor, b).length
      ) {
        const previous = this.contexts.get(
          `${this.store.actor(channel, actor)}:${b.sessionId}`,
        )
        c = { intent: "clarification", topic: previous?.topic ?? "clarify" }
      }
    }

    if (c.intent === "handoff") {
      this.report(channel, actor, {
        b,
        topic: "human",
        why: "requested_human",
      })
      this.forget(channel, actor)
      this.store.takeover(channel, actor)

      return result("human", lang, { handoff: true })
    }

    const a = await this.auth(b.principal, signal)

    if (!this.ownedBinding(channel, actor, b)) {
      this.forget(channel, actor, b.sessionId)

      return null
    }

    // A closed native drawer is not an instruction to transfer human custody.
    if (nativeClientCancelled(native, signal)) {
      return null
    }

    // Credible outage can be reported even if AI authority unavailable.
    if (!a?.entitlement?.active) {
      const incident = !a
        ? this.escalate(b, null, {
            topic: c.topic,
            text,
          })
        : null
      this.report(channel, actor, {
        b,
        topic: c.topic,
        why: "authority_or_licence",
      })
      this.forget(channel, actor)
      this.store.takeover(channel, actor)

      return result(incident ? "human" : "denied", lang, {
        incidentId: incident,
        handoff: true,
      })
    }

    const incident = this.escalate(b, a, {
      topic: c.topic,
      text,
    })

    if (incident) {
      this.report(channel, actor, {
        b,
        topic: c.topic,
        why: "incident",
      })
      this.forget(channel, actor)
      this.store.takeover(channel, actor)

      return result("human", lang, { incidentId: incident, handoff: true })
    }

    const emergencyIncidentId = this.policy.activeEmergencyIncident(b.principal)

    const prev = b.sessionId
      ? this.policy.db
          .prepare("SELECT state FROM sessions WHERE id=?")
          .get(b.sessionId)
      : null

    if (!b.sessionId || prev?.state === "expired") {
      if (channel === "voice") {
        this.forget(channel, actor)
        this.store.takeover(channel, actor)

        return result("limit", lang, { handoff: true })
      }

      const s = this.policy.admit({
        principal: b.principal,
        entitlement: a.entitlement,
        channel,
        emergencyIncidentId,
      })

      if (!s.ok) {
        this.report(channel, actor, {
          b,
          topic: c.topic,
          why: s.code,
        })
        this.forget(channel, actor)
        this.store.takeover(channel, actor)

        return result("limit", lang, { handoff: true })
      }

      if (!this.store.setSession(channel, actor, s.sessionId)) {
        this.policy.end({ principal: b.principal, sessionId: s.sessionId })

        return null
      }

      b = this.store.binding(channel, actor)
    }

    if (!b?.sessionId) {
      return null
    }

    const t = this.policy.turn({
      principal: b.principal,
      entitlement: a.entitlement,
      sessionId: b.sessionId,
      eventId,
      intent: c.intent,
      inputChars: text.length,
      emergencyIncidentId,
      preReservedId,
    })

    if (t.code === "duplicate") {
      return null
    }

    if (!t.ok) {
      if (t.code === "scope_refusal") {
        return result("scope", lang)
      }

      this.report(channel, actor, {
        b,
        topic: c.topic,
        why: t.code,
      })
      this.forget(channel, actor)
      this.store.takeover(channel, actor)

      return result("limit", lang, { handoff: true })
    }

    const { topic } = c
    const history = this.context(channel, actor, b)
    const evidence = currentEvidence.length
      ? currentEvidence
      : retrieveSupportFacts(
          `${text} ${history
            .filter((item) => item.role === "user")
            .map((item) => item.text)
            .join(" ")}`,
          lang,
          { clarification: c.intent === "clarification" },
        )
    const scopedEvidence = native
      ? evidence.map((entry) => ({
          ...entry,
          navigationTargetIds: entry.navigationTargetIds.filter((id) =>
            native.navigationTargetIds.includes(id),
          ),
        }))
      : evidence
    let answer = null
    let actualUsageMicroUsd = null

    if (this.respond && scopedEvidence.length && !signal?.aborted) {
      try {
        native?.onProgress?.("compose")
        answer = await this.respond(text, {
          evidence: scopedEvidence,
          lang,
          channel,
          tier: b.tier,
          history,
          signal,
          native: Boolean(native),
          maxCostMicroUsd: this.policy.config.textReserveMicroUsdPerTurn,
          onUsage: (cost) => {
            actualUsageMicroUsd = cost
          },
        })
      } catch {
        // Keep the conservative reservation; failure becomes human intake below.
      }
    }

    // A voice reservation also covers transcription/synthesis. Never settle it
    // down to the language-model portion alone; the existing call reserve stays.
    if (
      channel !== "voice" &&
      t.reservationId &&
      actualUsageMicroUsd !== null
    ) {
      this.policy.settleUsage({
        reservationId: t.reservationId,
        actualMicroUsd: actualUsageMicroUsd,
      })
    }

    const fresh = await this.currentTurn(channel, actor, {
      binding: b,
      deadline: t.deadline,
      signal,
      native: Boolean(native),
    })

    if (!fresh) {
      if (nativeClientCancelled(native, signal)) {
        return null
      }

      return this.timedOutHandoff(channel, actor, {
        binding: b,
        topic,
        lang,
        signal,
      })
    }

    // Repeat failure report after two support turns rather than endless advice.
    const row = this.policy.db
      .prepare("SELECT turns FROM sessions WHERE id=?")
      .get(b.sessionId)

    if (
      row?.turns >= 3 &&
      /\b(still|again|didn't|not working)\b|עדיין|שוב|לא עובד/iu.test(text)
    ) {
      const incidentId = blocks.has(topic)
        ? this.policy.incident({
            principal: b.principal,
            severity: fresh.diagnostic?.liveRooms > 0 ? "P0" : "P1",
            code: `${topic}_unresolved`,
            evidence: "customer_reported_unresolved",
            correlationId: String(Math.floor(this.clock() / 900000)),
          }).incidentId
        : null
      this.report(channel, actor, {
        b,
        topic,
        why: "unresolved",
      })
      this.forget(channel, actor)
      this.store.takeover(channel, actor)

      return result("human", lang, { handoff: true, incidentId })
    }

    if (
      !validSupportAnswer(answer, scopedEvidence, {
        channel,
        native: Boolean(native),
      }) ||
      answer.handoff
    ) {
      this.report(channel, actor, {
        b,
        topic,
        why: "grounded_answer_unavailable",
      })
      this.forget(channel, actor)
      this.store.takeover(channel, actor)

      return result("human", lang, { handoff: true })
    }

    let audio = undefined

    if (channel === "voice") {
      try {
        audio = await this.synthesize?.(answer.text, { lang, signal })
      } catch {
        audio = null
      }

      if (
        !(await this.currentTurn(channel, actor, {
          binding: b,
          deadline: t.deadline,
          signal,
        }))
      ) {
        return this.timedOutHandoff(channel, actor, {
          binding: b,
          topic,
          lang,
          signal,
        })
      }

      if (!validReplyWav(audio)) {
        this.report(channel, actor, {
          b,
          topic,
          why: "dynamic_speech_unavailable",
        })
        this.forget(channel, actor)
        this.store.takeover(channel, actor)

        return result("human", lang, { handoff: true })
      }
    }

    if (!this.ownedBinding(channel, actor, b)) {
      this.forget(channel, actor, b.sessionId)

      return null
    }

    this.remember(channel, actor, {
      binding: b,
      deadline: t.deadline,
      text,
      answer: answer.text,
      topic,
    })

    return {
      topic,
      text: answer.text,
      generated: true,
      sourceIds: answer.sourceIds,
      uncertain: answer.uncertain,
      verificationRequired: answer.verificationRequired,
      navigationTargetIds: answer.navigationTargetIds,
      ...(native
        ? {
            openUi: validNativeUi(answer.openUi, answer.navigationTargetIds)
              ? answer.openUi
              : null,
          }
        : {}),
      ...(audio
        ? { audio: { mimeType: "audio/wav", data: audio.toString("base64") } }
        : {}),
    }
  }
  async checkVoiceEligible({ caller, lineLanguage } = {}) {
    if (!this.enabled("voice") || !this.phoneLookup || !validPhone(caller)) {
      return { eligible: false }
    }

    try {
      const res = await this.phoneLookup({
        phone: caller.trim(),
        channel: "voice",
        lineLanguage,
      })

      return {
        eligible: Boolean(
          res?.eligible === true && res?.entitlement?.active === true,
        ),
      }
    } catch {
      return { eligible: false }
    }
  }
  async beginVoiceCaller({ actor, caller, lang } = {}) {
    if (
      !this.enabled("voice") ||
      !safeId(actor) ||
      !this.phoneLookup ||
      !validPhone(caller)
    ) {
      return { ok: false }
    }

    let res = null

    try {
      res = await this.phoneLookup({
        phone: caller.trim(),
        channel: "voice",
        lineLanguage: lang,
      })
    } catch {
      return { ok: false }
    }

    const accountId = res?.accountId ?? res?.entitlement?.accountId
    const gameId = res?.gameId ?? res?.entitlement?.gameId

    if (
      res?.eligible !== true ||
      res?.entitlement?.active !== true ||
      res?.entitlement?.verified !== true ||
      !safeId(accountId) ||
      !safeId(gameId) ||
      res.entitlement.accountId !== accountId ||
      res.entitlement.gameId !== gameId ||
      !Number.isSafeInteger(res.entitlement.expiresAt)
    ) {
      return { ok: false }
    }

    const principal = { verified: true, accountId, gameId }
    const expiresAt = Math.min(res.entitlement.expiresAt, this.clock() + 720000)

    if (
      !this.store.bind({
        channel: "voice",
        actor,
        principal,
        expiresAt,
        tier: "caller_id_general",
      })
    ) {
      return { ok: false }
    }

    if (lang === "he" || lang === "en") {
      this.store.setLang?.("voice", actor, lang)
    }

    const b = this.store.binding("voice", actor)

    if (!b) {
      return { ok: false }
    }

    const emergencyIncidentId = this.policy.activeEmergencyIncident(b.principal)
    const s = this.policy.admit({
      principal: b.principal,
      entitlement: res.entitlement,
      channel: "voice",
      emergencyIncidentId,
    })

    if (!s.ok) {
      this.report("voice", actor, {
        b,
        topic: "phone",
        why: s.code,
      })
      this.forget("voice", actor)
      this.store.takeover("voice", actor)

      return { ok: false, humanIntake: true }
    }

    if (!this.store.setSession("voice", actor, s.sessionId)) {
      this.policy.end({ principal: b.principal, sessionId: s.sessionId })

      return { ok: false }
    }

    return { ok: true, tier: "caller_id_general", deadline: s.deadline }
  }
  async beginVoice(actor, code) {
    if (
      !this.enabled("voice") ||
      !safeId(actor) ||
      !(await this.link("voice", actor, code))
    ) {
      return { ok: false }
    }

    const b = this.store.binding("voice", actor),
      a = b && (await this.auth(b.principal))

    if (!b || !a?.entitlement?.active) {
      return { ok: false }
    }

    const emergencyIncidentId = this.policy.activeEmergencyIncident(b.principal)
    const s = this.policy.admit({
      principal: b.principal,
      entitlement: a.entitlement,
      channel: "voice",
      emergencyIncidentId,
    })

    if (!s.ok) {
      this.report("voice", actor, {
        b,
        topic: "phone",
        why: s.code,
      })
      this.forget("voice", actor)
      this.store.takeover("voice", actor)

      return { ok: false, humanIntake: true }
    }

    if (!this.store.setSession("voice", actor, s.sessionId)) {
      this.policy.end({ principal: b.principal, sessionId: s.sessionId })

      return { ok: false }
    }

    return { ok: true, deadline: s.deadline }
  }
  async voiceTurn({ actor, eventId, wav, lang }) {
    if (
      !this.enabled("voice") ||
      !safeId(actor) ||
      !safeId(eventId) ||
      !validWav(wav)
    ) {
      return null
    }

    const b = this.store.binding("voice", actor)
    // Covers authority, ASR, generated answer, speech and final authority recheck.
    const remaining = Math.min(
      13000,
      (b?.expires ?? this.clock()) - this.clock(),
    )
    const signal = AbortSignal.timeout(Math.max(1, remaining))
    const a = b && (await this.auth(b.principal, signal))

    if (b && !this.ownedBinding("voice", actor, b)) {
      this.forget("voice", actor, b.sessionId)

      return null
    }

    if (!b || b.human || !a?.entitlement?.active || !b.sessionId) {
      if (b) {
        this.forget("voice", actor)
        this.store.takeover("voice", actor)
      }

      return result("limit", lang, { handoff: true })
    }

    const emergencyIncidentId = this.policy.activeEmergencyIncident(b.principal)
    let preReservedId = null

    // Reserve turn/ASR cost ONCE before transcription and pass preReservedId
    // into handle()->policy.turn() to prevent double-charging.
    const ok = this.policy.tx(() => {
      const now = this.clock()
      this.policy.expire(now)
      const s = this.policy.db
        .prepare(
          "SELECT * FROM sessions WHERE id=? AND state='open' AND channel='voice'",
        )
        .get(b.sessionId)

      if (
        !s ||
        s.account !== b.principal.accountId ||
        s.game !== b.principal.gameId ||
        s.deadline <= now ||
        s.turns >= this.policy.config.maxTextPerSession
      ) {
        return false
      }

      if (
        this.policy.db
          .prepare("SELECT 1 FROM tas_voice_turns WHERE session=? AND event=?")
          .get(s.id, eventId)
      ) {
        return false
      }

      if (
        this.policy.db
          .prepare("SELECT count(*) AS n FROM tas_voice_turns WHERE session=?")
          .get(s.id).n >= 30
      ) {
        return false
      }

      const res = this.policy.reserveEntry(s.account, now, {
        voice: 0,
        turns: 0,
        cost: this.policy.config.textReserveMicroUsdPerTurn,
        trustedEmergency: Boolean(emergencyIncidentId),
        sessionId: s.id,
      })

      if (res.code !== "allowed") {
        return false
      }

      preReservedId = res.reservationId

      this.policy.db
        .prepare("INSERT INTO tas_voice_turns VALUES(?,?)")
        .run(s.id, eventId)
      this.policy.db
        .prepare("UPDATE sessions SET last_seen=? WHERE id=?")
        .run(now, s.id)

      return true
    })

    if (!ok) {
      this.forget("voice", actor)
      this.store.takeover("voice", actor)

      return result("limit", lang, { handoff: true })
    }

    const text = await this.transcribe?.(wav, { lang, signal })

    if (!this.ownedBinding("voice", actor, b)) {
      this.forget("voice", actor, b.sessionId)

      return null
    }

    if (!text || signal.aborted) {
      this.report("voice", actor, {
        b,
        topic: "phone",
        why: "transcription_unavailable",
      })
      this.forget("voice", actor)
      this.store.takeover("voice", actor)

      return result("human", lang, { handoff: true })
    }

    if (isReturnToGame(text)) {
      return result("return_to_game", lang, {
        returnToGame: true,
        handoff: false,
      })
    }

    if (b.tier === "caller_id_general" && isSensitiveRequest(text)) {
      return result("extra_verify", lang, { handoff: false })
    }

    return this.handle({
      channel: "voice",
      actor,
      eventId,
      text,
      lang,
      preReservedId,
      signal,
    })
  }
  endVoice(actor, actualSeconds) {
    this.forget("voice", actor)
    // Voice hook is trusted and signed, not a customer API.
    const hash = this.store.actor("voice", actor)
    const b = this.policy.db
      .prepare(
        "SELECT account,game,session FROM tas_bindings WHERE actor=? AND channel=?",
      )
      .get(hash, "voice")

    if (!b?.session) {
      return false
    }

    return this.policy.confirmVoiceEnded({
      principal: { verified: true, accountId: b.account, gameId: b.game },
      sessionId: b.session,
      providerConfirmed: true,
      actualSeconds,
    })
  }
}
