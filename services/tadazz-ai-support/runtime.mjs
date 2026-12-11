import {
  classify,
  language,
  urgent,
  reply,
  isSensitiveRequest,
  isReturnToGame,
} from "./knowledge.mjs"
import { safeId } from "./protocol.mjs"
import { validWav } from "./model.mjs"
import { createHash } from "node:crypto"
import { supportHistory, projectSupportFacts } from "./grounded-answer.mjs"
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
function approvedLinks(authority, tier) {
  const map = new Map()
  if (!Array.isArray(authority?.navigation) || authority.navigation.length > 80)
    return map
  for (const t of authority.navigation) {
    if (
      typeof t?.targetId !== "string" ||
      !/^[a-z][a-z0-9.-]{1,100}$/.test(t.targetId) ||
      (tier !== "verified_web" && !t.targetId.startsWith("public.")) ||
      typeof t.url !== "string" ||
      t.url.length > 600 ||
      !t.url.startsWith("https://tadazz.com/")
    )
      continue
    try {
      const url = new URL(t.url)
      if (url.origin === "https://tadazz.com" && !url.username && !url.password)
        map.set(t.targetId, url.href)
    } catch {}
  }
  return map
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
    selector,
    answerer,
    studioEnabled = false,
    transcribe,
    flags = {},
    clock = Date.now,
  }) {
    Object.assign(this, {
      policy,
      identity,
      store,
      authority,
      phoneLookup,
      selector,
      answerer,
      studioEnabled,
      transcribe,
      flags,
      clock,
    })
    this.history = supportHistory({ clock })
    this.studioBusy = new Set()
    this.policy.db.exec(
      "CREATE TABLE IF NOT EXISTS tas_voice_turns(session TEXT NOT NULL,event TEXT NOT NULL,PRIMARY KEY(session,event));",
    )
  }
  clearHistoryForAccount(accountId) {
    if (!safeId(accountId)) return
    for (const row of this.policy.db
      .prepare("SELECT id FROM sessions WHERE account=?")
      .all(accountId)) {
      this.history.clear(row.id)
    }
  }
  enabled(channel) {
    return this.flags[channel] === true
  }
  async auth(principal) {
    try {
      const x = await this.authority(principal)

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
    if (!this.enabled(channel) || !safeId(accountId) || !safeId(gameId)) {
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
    studio = false,
    allowedTargets = [],
  }) {
    const lang =
      preferred === "he" || preferred === "en"
        ? preferred
        : language(text ?? "")

    if (!this.enabled(channel)) {
      return null
    }

    if (
      !safeId(actor) ||
      !safeId(eventId) ||
      typeof text !== "string" ||
      text.length > 2000
    ) {
      return null
    }

    const pairing = /^TADAZZ SUPPORT ([A-Za-z0-9_-]{43})$/i.exec(text.trim())

    if (studio && pairing) return null
    if (pairing && channel !== "voice") {
      if (await this.link(channel, actor, pairing[1])) {
        this.store.setLang?.(channel, actor, lang)

        return result("linked", lang)
      }

      // A public/anonymous Crisp conversation stays in the human inbox.
      this.store.intake(channel, actor, "link_failed")

      return result("denied", lang)
    }

    let b = this.store.binding(channel, actor)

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
    if (
      this.answerer &&
      channel !== "voice" &&
      c.intent === "off_topic" &&
      !/ignore|instruction|prompt|jailbreak|act as|write |translate |התעלם|הוראות|פרומפט|כתוב|תרגם/iu.test(
        text,
      )
    ) {
      if (
        /\b(excel|xlsx|spreadsheet|timer|countdown|template|leaderboard|roster|font|animation|pricing|checklist)\b|אקסל|טיימר|תזמון|ייבוא|יבוא|אנימציה|גופן|דירוג|משחקים מוכנים|מחירים/iu.test(
          text,
        )
      ) {
        c = { intent: "support", topic: "editor" }
      } else if (
        b.sessionId &&
        this.history.get(b.sessionId).length &&
        /^(and (where|how|what) (is it|do i (do|find|open) (it|that))|where is (it|that)|what next|ואיפה זה|איפה זה|ואיך עושים את זה|איך עושים את זה|מה עכשיו)[? .!]*$/iu.test(
          text.trim(),
        )
      ) {
        c = { intent: "clarification", topic: "clarify" }
      }
    }

    if (c.intent === "handoff") {
      this.report(channel, actor, {
        b,
        topic: "human",
        why: "requested_human",
      })
      this.store.takeover(channel, actor)

      return result("human", lang, { handoff: true })
    }

    const a = await this.auth(b.principal)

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
      this.store.takeover(channel, actor)

      return result("limit", lang, { handoff: true })
    }

    let { topic } = c
    let generated = null

    if (this.answerer && channel !== "voice") {
      let actualUsageMicroUsd = null
      generated = await this.answerer({
        text,
        lang,
        history: this.history.get(b.sessionId),
        facts: projectSupportFacts(a, b.tier),
        allowedTargets: studio
          ? allowedTargets
          : [...approvedLinks(a, b.tier).keys()],
        onUsage: (value) => {
          actualUsageMicroUsd = value
        },
      }).catch(() => null)
      if (t.reservationId && actualUsageMicroUsd !== null) {
        this.policy.settleUsage({
          reservationId: t.reservationId,
          actualMicroUsd: actualUsageMicroUsd,
        })
      }
    } else if (this.selector) {
      let actualUsageMicroUsd = null
      const selected = await this.selector(text, {
        onUsage: (microUsd) => {
          actualUsageMicroUsd = microUsd
        },
      })

      if (t.reservationId && actualUsageMicroUsd !== null) {
        this.policy.settleUsage({
          reservationId: t.reservationId,
          actualMicroUsd: actualUsageMicroUsd,
        })
      }

      if (selected === "human") {
        this.report(channel, actor, {
          b,
          topic: c.topic,
          why: "requested_human",
        })
        this.store.takeover(channel, actor)

        return result("human", lang, { handoff: true })
      }

      if (selected === "scope") {
        topic = "scope"
      } else if (selected === "clarify") {
        topic = "clarify"
      } else if (selected && (blocks.has(selected) || selected === "editor")) {
        topic = selected
      }
    }

    // Re-check after inference, avoid bot response after takeover or session closure.
    const fresh = await this.auth(b.principal),
      after = this.store.binding(channel, actor)

    if (
      !after ||
      after.human ||
      after.sessionId !== b.sessionId ||
      after.principal.accountId !== b.principal.accountId ||
      after.principal.gameId !== b.principal.gameId ||
      !fresh?.entitlement?.active ||
      this.clock() >= t.deadline
    ) {
      return null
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
      this.store.takeover(channel, actor)

      return result("human", lang, { handoff: true, incidentId })
    }

    if (this.answerer && channel !== "voice") {
      if (!generated || generated.handoff) {
        this.report(channel, actor, {
          b,
          topic,
          why: "grounded_answer_unavailable",
        })
        this.store.takeover(channel, actor)
        this.history.clear(b.sessionId)
        return result("human", lang, { handoff: true })
      }
      this.history.add(b.sessionId, text, generated.text)
      let answer = studio
        ? generated.text
        : [
            generated.text,
            ...generated.steps.map((s, i) => `${i + 1}. ${s}`),
            ...generated.checklist.map((s) => "• " + s),
          ]
            .join("\n")
            .slice(0, 1500)
      if (!studio) {
        const links = approvedLinks(fresh, b.tier)
        for (const id of generated.targetIds) {
          const url = links.get(id)
          if (url && answer.length + url.length + 2 <= 1900)
            answer += "\n" + url
        }
      }
      return {
        topic,
        text: answer,
        generated: true,
        targetIds: generated.targetIds,
        steps: generated.steps,
        checklist: generated.checklist,
        choices: generated.choices,
      }
    }
    return result(topic, lang)
  }
  async studioTurn({
    accountId,
    gameId,
    conversationId,
    eventId,
    text,
    lang,
    allowedTargets = [],
  }) {
    if (
      !this.studioEnabled ||
      !this.answerer ||
      !this.enabled("web") ||
      !safeId(accountId) ||
      !safeId(gameId) ||
      !safeId(conversationId) ||
      !safeId(eventId) ||
      typeof text !== "string" ||
      !text.trim() ||
      text.length > 2000 ||
      !["he", "en"].includes(lang) ||
      !Array.isArray(allowedTargets) ||
      allowedTargets.length > 80 ||
      allowedTargets.some(
        (id) => typeof id !== "string" || !/^[a-z][a-z0-9.-]{1,100}$/.test(id),
      )
    )
      return { ok: false }
    // A first-party conversation is namespaced and bound to the verified
    // account/game; it is not an externally supplied Crisp session ID.
    const actor =
      "studio-" +
      createHash("sha256")
        .update(JSON.stringify([accountId, gameId, conversationId]))
        .digest("hex")
    if (this.studioBusy.has(actor) || this.studioBusy.size >= 8)
      return { ok: false }
    this.studioBusy.add(actor)
    try {
      const principal = { verified: true, accountId, gameId }
      const a = await this.auth(principal)
      if (!a?.entitlement?.active || a.entitlement.verified !== true)
        return { ok: false }
      let b = this.store.binding("web", actor)
      if (!b) {
        const expiresAt = Math.min(
          a.entitlement.expiresAt,
          this.clock() + 30 * 60000,
        )
        if (
          !this.store.bind({
            channel: "web",
            actor,
            principal,
            expiresAt,
            tier: "verified_web",
          })
        )
          return { ok: false }
        b = this.store.binding("web", actor)
      }
      if (
        !b ||
        b.human ||
        b.principal.accountId !== accountId ||
        b.principal.gameId !== gameId
      )
        return { ok: false }
      const r = await this.handle({
        channel: "web",
        actor,
        eventId,
        text,
        lang,
        studio: true,
        allowedTargets,
      })
      if (!r) return { ok: false }
      return {
        ok: true,
        text: r.text,
        generated: r.generated === true,
        handoff: Boolean(r.handoff),
        targetIds: r.targetIds ?? [],
        steps: r.steps ?? [],
        checklist: r.checklist ?? [],
        choices: r.choices ?? [],
      }
    } finally {
      this.studioBusy.delete(actor)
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

    const b = this.store.binding("voice", actor),
      a = b && (await this.auth(b.principal))

    if (!b || b.human || !a?.entitlement?.active || !b.sessionId) {
      if (b) {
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
      this.store.takeover("voice", actor)

      return result("limit", lang, { handoff: true })
    }

    const text = await this.transcribe?.(wav, { lang })

    if (!text) {
      this.report("voice", actor, {
        b,
        topic: "phone",
        why: "transcription_unavailable",
      })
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
    })
  }
  endVoice(actor, actualSeconds) {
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
