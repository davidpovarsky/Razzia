import { test } from "node:test"
import assert from "node:assert/strict"
import { createHmac, randomBytes } from "node:crypto"
import { mkdtempSync, rmSync, statSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import {
  SupportPolicy,
  POLICY_SCHEMA_VERSION,
  policyConfigFromEnv,
} from "./policy.mjs"
import { SupportIdentity, IDENTITY_SCHEMA_VERSION } from "./identity.mjs"
import { ChannelStore, CHANNEL_STORE_SCHEMA_VERSION } from "./channel-store.mjs"
import { isSensitiveRequest, isReturnToGame, reply } from "./knowledge.mjs"
import { SupportRuntime } from "./runtime.mjs"
import { mockSupportAnswer } from "./test-support.mjs"
import { AlertWorker } from "./outbox.mjs"
import { skippedUnconfiguredTransport } from "./transports.mjs"
import { crispReply } from "./ingress.mjs"
import { transcriber, validOpenAiModel } from "./model.mjs"
import { sign } from "./protocol.mjs"
import { createSupportServer } from "./server.mjs"
import { resolveSupportConfig } from "./main.mjs"

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0)
const KEY = "synthetic-test-secret-01234567890123456789"
const SESSION_ID = "session_12345678-1234-1234-1234-123456789012"
const WEBSITE_ID = "1fd2a6d8-82de-4d91-a0aa-8fe14d51a81d"

function sampleWav() {
  const pcm = Buffer.alloc(1600)
  const h = Buffer.alloc(44)
  h.write("RIFF", 0)
  h.writeUInt32LE(36 + pcm.length, 4)
  h.write("WAVEfmt ", 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(8000, 24)
  h.writeUInt32LE(16000, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write("data", 36)
  h.writeUInt32LE(pcm.length, 40)

  return Buffer.concat([h, pcm])
}

function baseEnv(overrides = {}) {
  return {
    TAS_ENABLED: "true",
    TAS_APPROVED_PILOT: "true",
    TAS_CRISP_ENABLED: "true",
    TAS_WHATSAPP_ENABLED: "false",
    TAS_VOICE_ENABLED: "false",
    TAS_MODEL_ENABLED: "false",
    TAS_DATA_DIR: "/tmp/tas-test-dir",
    TAS_PORT: "18778",
    TAS_STORAGE_SECRET: "a".repeat(32),
    TAS_SITE_KEY: "b".repeat(32),
    TAS_GATEWAY_KEY: "c".repeat(32),
    TAS_OPERATOR_KEY: "d".repeat(32),
    TAS_AUTHORITY_URL: "http://127.0.0.1:3000/api/internal/support/authority",
    TAS_CRISP_WEBSITE_ID: WEBSITE_ID,
    TAS_CRISP_IDENTIFIER: "crisp-id",
    TAS_CRISP_KEY: "crisp-key",
    TAS_CRISP_SIGNING_SECRET: "crisp-signing-secret-1234",
    TAS_RESEND_API_KEY: "re_test_key",
    TAS_RESEND_SIGNING_SECRET: "whsec_dGVzdHNlY3JldGtleTEyMzQ1Njc4OTAxMjM0NTY=",
    TAS_EMAIL_FROM: "support@tadazz.com",
    TAS_OWNER_A_EMAIL: "david@example.com",
    TAS_OWNER_B_EMAIL: "goldy@example.com",
    ...overrides,
  }
}

test("1. Channel decoupling: Crisp + Resend starts cleanly without Meta creds; partial Meta fails closed", () => {
  const cfg = resolveSupportConfig(baseEnv())
  assert.equal(cfg.flags.web, true)
  assert.equal(cfg.flags.whatsapp, false)
  assert.equal(cfg.emailAlertsActive, true)
  assert.equal(cfg.metaAlertsActive, false)

  // Partial Meta config must fail closed
  assert.throws(
    () => resolveSupportConfig(baseEnv({ TAS_META_TOKEN: "partial-only" })),
    /Missing configuration: TAS_META_PHONE_ID/,
  )

  // Zero alert channels fails closed
  assert.throws(
    () => resolveSupportConfig(baseEnv({ TAS_RESEND_ENABLED: "false" })),
    /At least one owner alert channel/,
  )
})

test("1b. Channel decoupling: Resend email delivers immediately while unconfigured WhatsApp is marked skipped_unconfigured", async (t) => {
  const now = NOW
  const policy = new SupportPolicy(":memory:", { enabled: true }, () => now)
  t.after(() => policy.close())

  policy.incident({
    principal: { verified: true, accountId: "acc-1", gameId: "game-1" },
    severity: "P0",
    code: "phone_failure",
    evidence: "verified",
    correlationId: "c-1",
  })

  const sentEmails = []
  const worker = new AlertWorker(
    policy,
    {
      email: (a) => {
        sentEmails.push(a)

        return Promise.resolve({
          kind: "accepted",
          receipt: `em-${sentEmails.length}`,
        })
      },
      whatsapp: skippedUnconfiguredTransport(),
    },
    { clock: () => now },
  )

  const count = await worker.runBatch(4)
  assert.equal(count, 4)
  assert.equal(sentEmails.length, 2)

  const rows = policy.db
    .prepare(
      "SELECT channel, state, error_code FROM alert_outbox ORDER BY channel, recipient",
    )
    .all()
  assert.deepEqual(
    rows.filter((r) => r.channel === "email").map((r) => r.state),
    ["accepted", "accepted"],
  )
  assert.deepEqual(
    rows.filter((r) => r.channel === "whatsapp").map((r) => r.state),
    ["skipped_unconfigured", "skipped_unconfigured"],
  )
  assert.equal(
    policy.db
      .prepare("SELECT COUNT(*) AS n FROM alert_outbox WHERE state='dead'")
      .get().n,
    0,
  )
})

test("2. Env-configurable pilot caps and strict validation", () => {
  const overrides = policyConfigFromEnv({
    TAS_DAILY_BUDGET_USD: "12.5",
    TAS_MONTHLY_BUDGET_USD: "100",
    TAS_EMERGENCY_DAILY_USD: "2.5",
    TAS_EMERGENCY_MONTHLY_USD: "15",
    TAS_VOICE_DAILY_MIN: "10",
    TAS_VOICE_MONTHLY_MIN: "30",
    TAS_TEXT_DAILY_TURNS: "25",
    TAS_TEXT_MONTHLY_TURNS: "80",
  })
  assert.deepEqual(overrides, {
    globalDailyMicroUsd: 12_500_000,
    globalMonthlyMicroUsd: 100_000_000,
    emergencyDailyReserveMicroUsd: 2_500_000,
    emergencyMonthlyReserveMicroUsd: 15_000_000,
    voiceDailySoftSeconds: 600,
    voiceMonthlySoftSeconds: 1800,
    textDailySoftTurns: 25,
    textMonthlySoftTurns: 80,
  })
  assert.throws(() => policyConfigFromEnv({ TAS_DAILY_BUDGET_USD: "-5" }))
  assert.throws(() => policyConfigFromEnv({ TAS_VOICE_DAILY_MIN: "abc" }))
})

test("2b. P0 emergencyIncidentId is wired in runtime so P0 reserve is reachable for affected scope only", async (t) => {
  const now = NOW
  const clock = () => now
  const policy = new SupportPolicy(
    ":memory:",
    {
      enabled: true,
      globalDailyMicroUsd: 100_000,
      emergencyDailyReserveMicroUsd: 40_000,
      textReserveMicroUsdPerTurn: 60_000,
    },
    clock,
  )
  const identity = new SupportIdentity(":memory:", randomBytes(32), clock)
  const store = new ChannelStore(policy, KEY, clock)
  t.after(() => {
    identity.close()
    policy.close()
  })

  const authority = (p) =>
    new Promise((resolveResult) => {
      resolveResult({
        entitlement: {
          ...p,
          active: true,
          checkedAt: now,
          expiresAt: now + 3600_000,
        },
        diagnostic: { available: true, liveRooms: 0, failures: {} },
      })
    })
  const rt = new SupportRuntime({
    respond: mockSupportAnswer,
    synthesize: () =>
      new Promise((resolveResult) => {
        resolveResult(sampleWav())
      }),
    policy,
    identity,
    store,
    authority,
    flags: { web: true },
    clock,
  })

  // Spend normal daily cap (60,000 of 60,000 normal cap; 40,000 emergency reserve remains)
  const issue1 = await rt.issue({
    accountId: "accA",
    gameId: "g1",
    channel: "web",
  })
  await rt.handle({
    channel: "web",
    actor: "s1",
    eventId: "l1",
    text: `TADAZZ SUPPORT ${issue1.code}`,
  })
  assert.equal(
    (
      await rt.handle({
        channel: "web",
        actor: "s1",
        eventId: "m1",
        text: "phone help",
      })
    ).topic,
    "phone",
  )

  // Normal account B cannot touch the emergency reserve
  const issueB = await rt.issue({
    accountId: "accB",
    gameId: "g2",
    channel: "web",
  })
  await rt.handle({
    channel: "web",
    actor: "s2",
    eventId: "l2",
    text: `TADAZZ SUPPORT ${issueB.code}`,
  })
  const resB = await rt.handle({
    channel: "web",
    actor: "s2",
    eventId: "m2",
    text: "phone help",
  })
  assert.equal(resB.topic, "limit")

  // Now create a verified P0 incident for accA/g1 -> accA can draw from P0 emergency reserve!
  policy.config.textReserveMicroUsdPerTurn = 30_000
  policy.incident({
    principal: { verified: true, accountId: "accA", gameId: "g1" },
    severity: "P0",
    code: "phone_failure",
    evidence: "verified",
    correlationId: "p0-active",
  })
  const resA2 = await rt.handle({
    channel: "web",
    actor: "s1",
    eventId: "m3",
    text: "join question",
  })
  assert.equal(resA2.topic, "join")
})

test("2c. Voice single-charge fix: voiceTurn reserves cost ONCE and settleUsage settles real cost", async (t) => {
  const now = NOW
  const clock = () => now
  const policy = new SupportPolicy(":memory:", { enabled: true }, clock)
  const identity = new SupportIdentity(":memory:", randomBytes(32), clock)
  const store = new ChannelStore(policy, KEY, clock)
  t.after(() => {
    identity.close()
    policy.close()
  })

  let capturedLang = null
  const rt = new SupportRuntime({
    respond: mockSupportAnswer,
    synthesize: () =>
      new Promise((resolveResult) => {
        resolveResult(sampleWav())
      }),
    policy,
    identity,
    store,
    flags: { voice: true },
    clock,
    authority: (p) =>
      new Promise((resolveResult) => {
        resolveResult({
          entitlement: {
            ...p,
            active: true,
            checkedAt: now,
            expiresAt: now + 3600_000,
          },
          diagnostic: { available: true, liveRooms: 0, failures: {} },
        })
      }),
    transcribe: (_wav, opts) =>
      new Promise((resolveResult) => {
        capturedLang = opts?.lang

        resolveResult("how to use phone keypad")
      }),
  })

  const { code } = await rt.issue({
    accountId: "vAcc",
    gameId: "vGame",
    channel: "voice",
  })
  assert.equal((await rt.beginVoice("call-1", code)).ok, true)

  const beforeTurn = policy.rollingUsage(86400_000, now, "vAcc")
  const turnRes = await rt.voiceTurn({
    actor: "call-1",
    eventId: "t1",
    wav: sampleWav(),
    lang: "he",
  })
  assert.equal(turnRes.topic, "phone")
  assert.equal(capturedLang, "he")

  const afterTurn = policy.rollingUsage(86400_000, now, "vAcc")
  // Must charge textReserveMicroUsdPerTurn ONCE (10_000), not twice (20_000)!
  assert.equal(
    afterTurn.cost - beforeTurn.cost,
    policy.config.textReserveMicroUsdPerTurn,
  )
  assert.equal(afterTurn.turns, 1)

  // Settling voice duration only settles the voice reservation row, preserving the turn row
  assert.equal(rt.endVoice("call-1", 30), true)
  const afterEnd = policy.rollingUsage(86400_000, now, "vAcc")
  assert.equal(afterEnd.voice, 30)
  assert.equal(afterEnd.cost, 30 * 1000 + 10_000)

  // Real settleUsage updates the turn reservation once
  const turnRow = policy.db
    .prepare("SELECT id FROM usage_reservations WHERE text_turns=1")
    .get()
  assert.equal(
    policy.settleUsage({ reservationId: turnRow.id, actualMicroUsd: 250 }),
    true,
  )
  assert.equal(
    policy.settleUsage({ reservationId: turnRow.id, actualMicroUsd: 100 }),
    false,
  )
  assert.equal(policy.rollingUsage(86400_000, now, "vAcc").cost, 30_250)
})

test("2d. Budget 80% and 100% owner alerts are emitted and deduped", (t) => {
  const now = NOW
  const policy = new SupportPolicy(
    ":memory:",
    {
      enabled: true,
      globalDailyMicroUsd: 100_000,
      emergencyDailyReserveMicroUsd: 10_000,
      textReserveMicroUsdPerTurn: 40_000,
    },
    () => now,
  )
  t.after(() => policy.close())

  // 40% -> no budget alert
  assert.equal(policy.reserve("a", now, { cost: 40_000 }), "allowed")
  assert.equal(
    policy.db
      .prepare("SELECT COUNT(*) AS n FROM incidents WHERE code LIKE 'budget_%'")
      .get().n,
    0,
  )

  // 80% -> emits P1 budget_daily_80 once
  assert.equal(policy.reserve("a", now, { cost: 40_000 }), "allowed")
  const inc80 = policy.db
    .prepare(
      "SELECT severity, code FROM incidents WHERE code='budget_daily_80'",
    )
    .all()
  assert.equal(inc80.length, 1)
  assert.equal(inc80[0].severity, "P1")

  // Additional spend still below 100% does not duplicate budget_daily_80
  assert.equal(policy.reserve("a", now, { cost: 5_000 }), "allowed")
  assert.equal(
    policy.db
      .prepare(
        "SELECT COUNT(*) AS n FROM incidents WHERE code='budget_daily_80'",
      )
      .get().n,
    1,
  )

  // Hit 100% (under emergency) -> emits P0 budget_daily_100 once
  assert.equal(
    policy.reserve("a", now, { cost: 15_000, trustedEmergency: true }),
    "allowed",
  )
  const inc100 = policy.db
    .prepare(
      "SELECT severity, code FROM incidents WHERE code='budget_daily_100'",
    )
    .all()
  assert.equal(inc100.length, 1)
  assert.equal(inc100[0].severity, "P0")
})

test("3. Outbox receipt race: delivery webhook arriving while sending/in_flight settles immediately", async (t) => {
  const now = NOW
  const policy = new SupportPolicy(":memory:", { enabled: true }, () => now)
  t.after(() => policy.close())
  policy.incident({
    principal: { verified: true, accountId: "a", gameId: "g" },
    severity: "P0",
    code: "join_failure",
    evidence: "verified",
    correlationId: "race-1",
  })

  const worker = new AlertWorker(
    policy,
    {
      email: () =>
        new Promise((resolveResult) => {
          // Provider delivery webhook fires BEFORE transport returns accepted!
          const acceptedEarly = worker.receipt({
            channel: "email",
            receipt: "early-rcpt-1",
            delivered: true,
            providerAuthenticated: true,
          })
          assert.equal(acceptedEarly, true)

          resolveResult({ kind: "accepted", receipt: "early-rcpt-1" })
        }),
      whatsapp: skippedUnconfiguredTransport(),
    },
    { clock: () => now },
  )

  await worker.runOne()
  const row = policy.db
    .prepare(
      "SELECT state, receipt, delivery_at FROM alert_outbox WHERE receipt='early-rcpt-1'",
    )
    .get()
  assert.equal(row.state, "delivered")
  assert.equal(row.delivery_at, now)
})

test("3b. Bounded P0 unacknowledged reminders: max 2 reminders at 10m intervals; ack stops them", async (t) => {
  let now = NOW
  const policy = new SupportPolicy(":memory:", { enabled: true }, () => now)
  t.after(() => policy.close())
  const { incidentId } = policy.incident({
    principal: { verified: true, accountId: "a", gameId: "g" },
    severity: "P0",
    code: "phone_failure",
    evidence: "verified",
    correlationId: "rem-1",
  })

  const sentKeys = []
  const worker = new AlertWorker(
    policy,
    {
      email: (a) =>
        new Promise((resolveResult) => {
          sentKeys.push({ key: a.idempotencyKey, rem: a.reminderCount })

          resolveResult({ kind: "accepted", receipt: `em-${sentKeys.length}` })
        }),
      whatsapp: skippedUnconfiguredTransport(),
    },
    {
      clock: () => now,
      options: { reminderIntervalMs: 10 * 60_000, maxReminders: 2 },
    },
  )

  // Initial send: 2 emails + 2 skipped whatsapp
  await worker.runBatch(4)
  assert.equal(sentKeys.length, 2)
  assert.equal(sentKeys[0].rem, 0)

  // Before 10m -> no reminder
  now += 9 * 60_000
  assert.equal(await worker.runBatch(4), 0)

  // At 10m -> Reminder 1 (only email rows re-queued; whatsapp stays skipped_unconfigured)
  now += 2 * 60_000
  assert.equal(await worker.runBatch(4), 2)
  assert.equal(sentKeys.length, 4)
  assert.equal(sentKeys[2].rem, 1)
  assert.notEqual(sentKeys[2].key, sentKeys[0].key)

  // At +10m -> Reminder 2
  now += 10 * 60_000
  assert.equal(await worker.runBatch(4), 2)
  assert.equal(sentKeys.length, 6)
  assert.equal(sentKeys[4].rem, 2)

  // At +10m -> max 2 reached, no Reminder 3!
  now += 10 * 60_000
  assert.equal(await worker.runBatch(4), 0)
  assert.equal(sentKeys.length, 6)
  assert.equal(
    policy.db
      .prepare("SELECT reminder_count FROM incidents WHERE id=?")
      .get(incidentId).reminder_count,
    2,
  )
})

test("3c. Crisp bot-echo prevention (fingerprint & content) + non-text attachment localized replies", async (t) => {
  const now = NOW
  const clock = () => now
  const policy = new SupportPolicy(":memory:", { enabled: true }, clock)
  const identity = new SupportIdentity(":memory:", randomBytes(32), clock)
  const store = new ChannelStore(policy, KEY, clock)
  t.after(() => {
    identity.close()
    policy.close()
  })

  const rt = new SupportRuntime({
    respond: mockSupportAnswer,
    synthesize: () =>
      new Promise((resolveResult) => {
        resolveResult(sampleWav())
      }),
    policy,
    identity,
    store,
    clock,
    flags: { web: true, whatsapp: true },
    authority: (p) =>
      new Promise((resolveResult) => {
        resolveResult({
          entitlement: {
            ...p,
            active: true,
            checkedAt: now,
            expiresAt: now + 3600_000,
          },
          diagnostic: { available: true, liveRooms: 0, failures: {} },
        })
      }),
  })
  const alerts = new AlertWorker(policy, {}, { clock })
  const crisp = { enabled: true, websiteId: WEBSITE_ID, signingSecret: KEY }
  const sentWeb = []
  const sentWa = []
  const { server, tick } = createSupportServer({
    runtime: rt,
    store,
    alerts,
    keys: { site: KEY, gateway: `${KEY}g`, operator: `${KEY}o` },
    crisp,
    meta: {
      enabled: true,
      appSecret: KEY,
      businessAccountId: "biz1",
      phoneNumberId: "123456",
    },
    clock,
    send: {
      web: (_actor, text) =>
        new Promise((resolveResult) => {
          sentWeb.push(text)

          resolveResult(true)
        }),
      whatsapp: (_actor, text) =>
        new Promise((resolveResult) => {
          sentWa.push(text)

          resolveResult(true)
        }),
    },
  })

  await new Promise((r) => {
    server.listen(0, "127.0.0.1", r)
  })
  t.after(
    () =>
      new Promise((r) => {
        server.close(r)
      }),
  )
  const base = `http://127.0.0.1:${server.address().port}`

  const postCrisp = (payload) =>
    new Promise((resolveResult) => {
      const raw = Buffer.from(JSON.stringify(payload))
      const ts = String(now)
      const sig = createHmac("sha256", KEY)
        .update(`[${ts};`)
        .update(raw)
        .update("]")
        .digest("hex")

      resolveResult(
        fetch(`${base}/webhooks/crisp`, {
          method: "POST",
          body: raw,
          headers: {
            "x-crisp-request-timestamp": ts,
            "x-crisp-signature": sig,
          },
        }),
      )
    })

  // Pair Crisp session
  const { code } = await rt.issue({
    accountId: "acc1",
    gameId: "g1",
    channel: "web",
  })
  assert.equal(
    (
      await postCrisp({
        website_id: WEBSITE_ID,
        event: "message:send",
        data: {
          website_id: WEBSITE_ID,
          session_id: SESSION_ID,
          from: "user",
          origin: "chat",
          type: "text",
          content: `TADAZZ SUPPORT ${code}`,
          fingerprint: 101,
        },
      })
    ).status,
    200,
  )
  await tick()
  assert.equal(sentWeb.length, 1)

  // Crisp echoes back the bot message with origin STRIPPED ("chat") -> MUST NOT trigger takeover!
  assert.equal(
    (
      await postCrisp({
        website_id: WEBSITE_ID,
        event: "message:send",
        data: {
          website_id: WEBSITE_ID,
          session_id: SESSION_ID,
          from: "operator",
          origin: "chat",
          type: "text",
          content: sentWeb[0],
          fingerprint: 999999,
        },
      })
    ).status,
    200,
  )
  assert.equal(store.binding("web", SESSION_ID).human, false)

  // Non-text Crisp image attachment (Hebrew user) -> intake + Hebrew reply!
  store.setLang("web", SESSION_ID, "he")
  assert.equal(
    (
      await postCrisp({
        website_id: WEBSITE_ID,
        event: "message:send",
        data: {
          website_id: WEBSITE_ID,
          session_id: SESSION_ID,
          from: "user",
          origin: "chat",
          type: "file",
          content: { name: "screenshot.png" },
          fingerprint: 102,
        },
      })
    ).status,
    200,
  )
  await tick()
  assert.equal(sentWeb.length, 2)
  assert.match(sentWeb[1], /קבצים מצורפים/)
  assert.equal(
    policy.db
      .prepare(
        "SELECT COUNT(*) AS n FROM tas_intake WHERE reason='unsupported_attachment'",
      )
      .get().n,
    1,
  )

  // Genuine human operator reply DOES trigger takeover!
  assert.equal(
    (
      await postCrisp({
        website_id: WEBSITE_ID,
        event: "message:send",
        data: {
          website_id: WEBSITE_ID,
          session_id: SESSION_ID,
          from: "operator",
          origin: "chat",
          type: "text",
          content: "Hi, David here stepping in!",
          fingerprint: 103,
        },
      })
    ).status,
    200,
  )
  assert.equal(store.binding("web", SESSION_ID).human, true)

  // WhatsApp non-text attachment -> intake + EN localized reply
  const waRaw = Buffer.from(
    JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "biz1",
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "123456" },
                messages: [
                  {
                    from: "447700900123",
                    id: "wamid.img1",
                    timestamp: String(Math.floor(now / 1000)),
                    type: "image",
                  },
                ],
              },
            },
          ],
        },
      ],
    }),
  )
  const waSig = `sha256=${createHmac("sha256", KEY).update(waRaw).digest("hex")}`
  assert.equal(
    (
      await fetch(`${base}/webhooks/whatsapp`, {
        method: "POST",
        body: waRaw,
        headers: { "x-hub-signature-256": waSig },
      })
    ).status,
    200,
  )
  await tick()
  assert.equal(sentWa.length, 1)
  assert.match(sentWa[0], /Attachments/)
})

test("3d. Crisp tier plugin default and website fallback", async () => {
  const tiers = []
  const fake = (_url, opt) =>
    new Promise((resolveResult) => {
      tiers.push(opt.headers["X-Crisp-Tier"])

      resolveResult(new Response(JSON.stringify({ error: false })))
    })
  await crispReply(
    { enabled: true, websiteId: WEBSITE_ID, identifier: "i", key: "k" },
    fake,
  )(SESSION_ID, "hello")
  await crispReply(
    {
      enabled: true,
      tier: "website",
      websiteId: WEBSITE_ID,
      identifier: "i",
      key: "k",
    },
    fake,
  )(SESSION_ID, "hello")
  assert.deepEqual(tiers, ["plugin", "website"])
})

test("5. Model slug validation, ASR model override & language hint", async () => {
  assert.equal(validOpenAiModel("gpt-5.4-mini"), true)
  assert.equal(validOpenAiModel("o3-mini"), true)
  assert.equal(validOpenAiModel("o4-mini"), true)
  assert.equal(validOpenAiModel("chatgpt-4o-latest"), true)
  assert.equal(validOpenAiModel("../evil"), false)
  assert.equal(validOpenAiModel("claude-3"), false)

  let seenModel = null
  let seenLang = null
  const asr = transcriber(
    { enabled: true, key: "sk-test", model: "gpt-4o-transcribe" },
    (_url, opt) =>
      new Promise((resolveResult) => {
        seenModel = opt.body.get("model")
        seenLang = opt.body.get("language")

        resolveResult(
          new Response(JSON.stringify({ text: "שלום" }), { status: 200 }),
        )
      }),
  )
  assert.equal(await asr(sampleWav(), { lang: "he" }), "שלום")
  assert.equal(seenModel, "gpt-4o-transcribe")
  assert.equal(seenLang, "he")
})

test("5b. Zombie voice slot reaper unblocks account after grace window without losing reservation", (t) => {
  let now = NOW
  const policy = new SupportPolicy(
    ":memory:",
    { enabled: true, voiceClosingGraceSeconds: 180 },
    () => now,
  )
  t.after(() => policy.close())
  const p = { verified: true, accountId: "zAcc", gameId: "zGame" }
  const ent = () => ({
    verified: true,
    active: true,
    accountId: "zAcc",
    gameId: "zGame",
    checkedAt: now,
    expiresAt: now + 3600_000,
  })
  const s = policy.admit({ principal: p, entitlement: ent(), channel: "voice" })
  assert.equal(s.ok, true)

  // Idle timeout moves session to closing
  now += 45_000
  assert.equal(policy.pendingVoiceDisconnects().length, 1)
  // Still inside 180s grace window -> locked
  now += 179_000
  assert.equal(
    policy.admit({ principal: p, entitlement: ent(), channel: "voice" }).code,
    "existing_session",
  )

  // Past 180s grace window -> zombie slot reaped, reservation preserved/settled, account unblocked!
  now += 2_000
  assert.equal(policy.pendingVoiceDisconnects().length, 0)
  assert.equal(
    policy.db.prepare("SELECT state FROM sessions WHERE id=?").get(s.sessionId)
      .state,
    "reaped",
  )
  assert.equal(
    policy.db
      .prepare("SELECT settled FROM usage_reservations WHERE session_id=?")
      .get(s.sessionId).settled,
    1,
  )
  // Can open a web session now (slot unblocked)
  assert.equal(
    policy.admit({ principal: p, entitlement: ent(), channel: "web" }).ok,
    true,
  )
})

test("6. Schema migrations (PRAGMA user_version), full retention maintain() & operator GDPR export/delete", async (t) => {
  let now = NOW
  const clock = () => now
  const policy = new SupportPolicy(":memory:", { enabled: true }, clock)
  const identity = new SupportIdentity(":memory:", randomBytes(32), clock)
  assert.equal(
    policy.db.prepare("PRAGMA user_version").get().user_version,
    POLICY_SCHEMA_VERSION,
  )
  const store = new ChannelStore(policy, KEY, clock)
  t.after(() => {
    identity.close()
    policy.close()
  })

  assert.equal(
    policy.db.prepare("PRAGMA user_version").get().user_version,
    CHANNEL_STORE_SCHEMA_VERSION,
  )
  assert.equal(
    identity.db.prepare("PRAGMA user_version").get().user_version,
    IDENTITY_SCHEMA_VERSION,
  )

  const rt = new SupportRuntime({
    respond: mockSupportAnswer,
    synthesize: () =>
      new Promise((resolveResult) => {
        resolveResult(sampleWav())
      }),
    policy,
    identity,
    store,
    clock,
    flags: { web: true },
    authority: (p) =>
      new Promise((resolveResult) => {
        resolveResult({
          entitlement: {
            ...p,
            active: true,
            checkedAt: now,
            expiresAt: now + 3600_000,
          },
          diagnostic: { available: true, liveRooms: 0, failures: {} },
        })
      }),
  })
  const alerts = new AlertWorker(policy, {}, { clock })

  // Populate data for accDel and accKeep
  const c1 = await rt.issue({
    accountId: "accDel",
    gameId: "g1",
    channel: "web",
  })
  const c2 = await rt.issue({
    accountId: "accKeep",
    gameId: "g2",
    channel: "web",
  })
  await rt.handle({
    channel: "web",
    actor: "a1",
    eventId: "e1",
    text: `TADAZZ SUPPORT ${c1.code}`,
  })
  await rt.handle({
    channel: "web",
    actor: "a2",
    eventId: "e2",
    text: `TADAZZ SUPPORT ${c2.code}`,
  })
  await rt.handle({
    channel: "web",
    actor: "a1",
    eventId: "e3",
    text: "phone help",
  })
  await rt.handle({
    channel: "web",
    actor: "a2",
    eventId: "e4",
    text: "join help",
  })
  store.intake("web", "a1", "requested_human")
  policy.incident({
    principal: { verified: true, accountId: "accDel", gameId: "g1" },
    severity: "P1",
    code: "save_failure",
    evidence: "verified",
    correlationId: "gdpr-1",
  })

  // Test HTTP GDPR endpoints with strict operator auth
  const { server } = createSupportServer({
    runtime: rt,
    store,
    alerts,
    keys: { site: KEY, gateway: `${KEY}g`, operator: `${KEY}o` },
    clock,
  })
  await new Promise((r) => {
    server.listen(0, "127.0.0.1", r)
  })
  t.after(
    () =>
      new Promise((r) => {
        server.close(r)
      }),
  )
  const base = `http://127.0.0.1:${server.address().port}`

  const req = (path, { key, role }, body) => {
    const raw = Buffer.from(JSON.stringify(body))

    return fetch(base + path, {
      method: "POST",
      body: raw,
      headers: sign(key, { role, path, raw, now }),
    })
  }

  // Non-operator key rejected (404)
  assert.equal(
    (
      await req(
        "/operator/privacy/export",
        { key: KEY, role: "site" },
        {
          accountId: "accDel",
        },
      )
    ).status,
    404,
  )

  // Operator export succeeds and contains only accDel (never code digests!)
  const expRes = await req(
    "/operator/privacy/export",
    { key: `${KEY}o`, role: "operator" },
    {
      accountId: "accDel",
    },
  )
  assert.equal(expRes.status, 200)
  const expJson = await expRes.json()
  assert.equal(expJson.ok, true)
  assert.equal(expJson.export.accountId, "accDel")
  assert.equal(expJson.export.sessions.length, 1)
  assert.equal(expJson.export.incidents.length, 1)
  assert.equal(expJson.export.identity.codes.length, 1)
  assert.equal("digest" in expJson.export.identity.codes[0], false)

  // Operator delete removes accDel across both DBs while keeping accKeep intact
  const delRes = await req(
    "/operator/privacy/delete",
    { key: `${KEY}o`, role: "operator" },
    {
      accountId: "accDel",
    },
  )
  assert.equal(delRes.status, 200)
  const delJson = await delRes.json()
  assert.equal(delJson.ok, true)
  assert.equal(delJson.deleted.sessions, 1)
  assert.equal(delJson.deleted.incidents, 1)
  assert.equal(delJson.deleted.codes, 1)
  assert.equal(
    policy.db
      .prepare("SELECT COUNT(*) AS n FROM sessions WHERE account='accDel'")
      .get().n,
    0,
  )
  assert.equal(
    policy.db
      .prepare("SELECT COUNT(*) AS n FROM sessions WHERE account='accKeep'")
      .get().n,
    1,
  )

  // Test full retention maintain() after 100 days
  policy.incident({
    principal: { verified: true, accountId: "accKeep", gameId: "g2" },
    severity: "P0",
    code: "phone_failure",
    evidence: "verified",
    correlationId: "ret-1",
  })
  const incId = policy.db.prepare("SELECT id FROM incidents LIMIT 1").get().id
  alerts.acknowledge({
    incidentId: incId,
    owner: "owner_a",
    authenticatedOperator: true,
  })
  now += 100 * 86400_000
  const stats = store.maintain({ operationalDays: 30, auditDays: 90, identity })
  assert.ok(stats.sessions >= 1)
  assert.ok(stats.incidents >= 1)
  assert.ok(stats.alertOutbox >= 4)
  assert.ok(stats.operatorAck >= 1)
  assert.ok(stats.usageReservations >= 1)
  assert.ok(stats.identity.codes >= 1)
})

test("6b. deployment/backup-restore.sh online backup, 0600 permissions, verify & restore roundtrip", (t) => {
  const work = mkdtempSync(join(tmpdir(), "tas-backup-test-"))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const dataDir = join(work, "data")
  const backupDir = join(work, "backup")
  const restoreDir = join(work, "restored")
  const script = resolve("deployment/backup-restore.sh")

  // Create real populated SQLite DBs
  execFileSync("mkdir", ["-p", dataDir])
  const policy = new SupportPolicy(join(dataDir, "support.sqlite"), {
    enabled: true,
  })
  const identity = new SupportIdentity(
    join(dataDir, "identity.sqlite"),
    randomBytes(32),
  )
  policy.incident({
    principal: { verified: true, accountId: "bAcc", gameId: "bGame" },
    severity: "P0",
    code: "join_failure",
    evidence: "verified",
    correlationId: "bak-1",
  })
  policy.close()
  identity.close()

  // Run backup & verify
  execFileSync("bash", [script, "backup", dataDir, backupDir])
  assert.equal(statSync(backupDir).mode & 0o777, 0o700)
  assert.equal(statSync(join(backupDir, "support.sqlite")).mode & 0o777, 0o600)
  assert.equal(statSync(join(backupDir, "identity.sqlite")).mode & 0o777, 0o600)
  assert.ok(existsSync(join(backupDir, "SHA256SUMS")))

  execFileSync("bash", [script, "verify", backupDir])
  execFileSync("bash", [script, "restore", backupDir, restoreDir])
  assert.equal(statSync(join(restoreDir, "support.sqlite")).mode & 0o777, 0o600)

  // Refuses overwrite without --force
  assert.throws(() =>
    execFileSync("bash", [script, "restore", backupDir, restoreDir]),
  )
  // Allows overwrite with --force
  execFileSync("bash", [script, "restore", backupDir, restoreDir, "--force"])

  // Verify restored data intact
  const restoredDb = new DatabaseSync(join(restoreDir, "support.sqlite"))
  t.after(() => restoredDb.close())
  assert.equal(
    restoredDb.prepare("SELECT code FROM incidents WHERE account='bAcc'").get()
      .code,
    "join_failure",
  )
})

test("7. ChannelStore tier column migration, idempotency, upgrade & downgrade protection", (t) => {
  const now = NOW
  const clock = () => now
  const policy = new SupportPolicy(":memory:", { enabled: true }, clock)
  t.after(() => policy.close())

  // Simulate legacy tas_bindings table without tier column at schema version 2
  policy.db.exec(
    "CREATE TABLE tas_bindings(actor TEXT PRIMARY KEY,channel TEXT NOT NULL,account TEXT NOT NULL,game TEXT NOT NULL,expires INTEGER NOT NULL,session TEXT,human INTEGER NOT NULL DEFAULT 0,lang TEXT NOT NULL DEFAULT 'en')",
  )
  policy.db.exec("PRAGMA user_version = 2")

  const _store = new ChannelStore(policy, KEY, clock)
  const cols = new Set(
    policy.db
      .prepare("PRAGMA table_info(tas_bindings)")
      .all()
      .map((c) => c.name),
  )
  assert.equal(cols.has("tier"), true)
  assert.equal(
    policy.db.prepare("PRAGMA user_version").get().user_version,
    CHANNEL_STORE_SCHEMA_VERSION,
  )

  // Re-initializing ChannelStore is idempotent
  const store2 = new ChannelStore(policy, KEY, clock)
  assert.equal(
    policy.db.prepare("PRAGMA user_version").get().user_version,
    CHANNEL_STORE_SCHEMA_VERSION,
  )

  const principal = { verified: true, accountId: "accTier", gameId: "gameTier" }
  assert.equal(
    store2.bind({
      channel: "whatsapp",
      actor: "447700900555",
      principal,
      expiresAt: now + 600_000,
      tier: "caller_id_general",
    }),
    true,
  )
  assert.equal(
    store2.binding("whatsapp", "447700900555").tier,
    "caller_id_general",
  )
  assert.equal(
    store2.setSession("whatsapp", "447700900555", "sess-preserve-1"),
    true,
  )

  // Upgrading caller_id_general -> verified_web preserves active session and updates tier
  assert.equal(
    store2.bind({
      channel: "whatsapp",
      actor: "447700900555",
      principal,
      expiresAt: now + 900_000,
      tier: "verified_web",
    }),
    true,
  )
  const upgraded = store2.binding("whatsapp", "447700900555")
  assert.equal(upgraded.tier, "verified_web")
  assert.equal(upgraded.sessionId, "sess-preserve-1")

  // Downgrading verified_web -> caller_id_general is rejected
  assert.equal(
    store2.bind({
      channel: "whatsapp",
      actor: "447700900555",
      principal,
      expiresAt: now + 900_000,
      tier: "caller_id_general",
    }),
    false,
  )
  assert.equal(store2.binding("whatsapp", "447700900555").tier, "verified_web")
})

test("7b. Knowledge guards: isSensitiveRequest & isReturnToGame (EN + HE)", () => {
  // General troubleshooting remains allowed
  assert.equal(isSensitiveRequest("check my game licence status"), false)
  assert.equal(isSensitiveRequest("players cannot join"), false)
  assert.equal(isSensitiveRequest("audio is not playing on host screen"), false)
  assert.equal(isSensitiveRequest("השחקנים לא מצליחים להצטרף למשחק"), false)

  // Sensitive EN & HE requests trigger extra_verify
  for (const s of [
    "what is my email",
    "I want a refund",
    "please cancel subscription",
    "change password for my account",
    "delete my account",
    "export my data",
    "show my credit card",
    "send me my invoice",
    "מה האימייל שלי",
    "אני רוצה החזר כספי",
    "שנה סיסמה",
    "מחק חשבון",
    "שלח לי חשבונית",
    "פרטי כרטיס אשראי",
    "תראה לי פרטים אישיים",
  ]) {
    assert.equal(isSensitiveRequest(s), true, `Expected sensitive: ${s}`)
  }

  // Return-to-game EN & HE phrases
  for (const r of [
    "return to game",
    "back to game",
    "join the game",
    "enter room code",
    "חזרה למשחק",
    "לחזור למשחק",
    "להצטרף למשחק",
    "קוד חדר",
  ]) {
    assert.equal(isReturnToGame(r), true, `Expected return_to_game: ${r}`)
  }
  assert.equal(isReturnToGame("players cannot join the game"), false)
  assert.equal(isReturnToGame("how to join the game"), false)
  assert.match(reply("extra_verify", "en"), /extra verification/i)
  assert.match(reply("extra_verify", "he"), /אימות נוסף/)
  assert.match(reply("return_to_game", "en"), /game join menu/i)
  assert.match(reply("return_to_game", "he"), /לתפריט ההצטרפות למשחק/)
})

test("7c. WhatsApp auto-recognition, sensitive guard, pairing upgrade, and unrecognized/expired rejections", async (t) => {
  const now = NOW
  const clock = () => now
  const policy = new SupportPolicy(":memory:", { enabled: true }, clock)
  const identity = new SupportIdentity(":memory:", randomBytes(32), clock)
  const store = new ChannelStore(policy, KEY, clock)
  t.after(() => {
    identity.close()
    policy.close()
  })

  const lookupCalls = []
  const directory = {
    "+447700900111": {
      eligible: true,
      verificationTier: "caller_id_general",
      accountId: "waAcc1",
      gameId: "waGame1",
      entitlement: {
        verified: true,
        active: true,
        accountId: "waAcc1",
        gameId: "waGame1",
        checkedAt: now,
        expiresAt: now + 3600_000,
      },
      diagnostic: { available: true, liveRooms: 0, failures: {} },
    },
    "+447700900222": {
      eligible: false,
      verificationTier: "none",
      accountId: "waAccExp",
      gameId: "waGameExp",
      entitlement: {
        verified: true,
        active: false,
        accountId: "waAccExp",
        gameId: "waGameExp",
        checkedAt: now,
        expiresAt: now - 1000,
      },
      diagnostic: { available: true, liveRooms: 0, failures: {} },
    },
  }

  let selectorCalls = 0
  const rt = new SupportRuntime({
    synthesize: () =>
      new Promise((resolveResult) => {
        resolveResult(sampleWav())
      }),
    policy,
    identity,
    store,
    clock,
    flags: { whatsapp: true },
    authority: (p) =>
      new Promise((resolveResult) => {
        resolveResult({
          entitlement: {
            ...p,
            active: p.accountId === "waAcc1",
            checkedAt: now,
            expiresAt: now + 3600_000,
          },
          diagnostic: { available: true, liveRooms: 0, failures: {} },
        })
      }),
    phoneLookup: (args) =>
      new Promise((resolveResult) => {
        lookupCalls.push(args)

        resolveResult(directory[args.phone] ?? { eligible: false })
      }),
    respond: (text, context) =>
      new Promise((resolveResult) => {
        selectorCalls += 1

        resolveResult(mockSupportAnswer(text, context))
      }),
  })

  // 1. Licensed customer gets general technical help on FIRST turn without pairing code!
  const first = await rt.handle({
    channel: "whatsapp",
    actor: "447700900111",
    eventId: "wa-1",
    text: "players cannot join my room",
  })
  assert.equal(first.topic, "join")
  assert.equal(lookupCalls.length, 1)
  assert.deepEqual(lookupCalls[0], {
    phone: "+447700900111",
    channel: "whatsapp",
  })
  assert.equal(
    store.binding("whatsapp", "447700900111").tier,
    "caller_id_general",
  )
  assert.equal(selectorCalls, 1)

  // 2. Sensitive request on caller_id_general is blocked with extra_verify (EN + HE) without calling selector!
  const sensEn = await rt.handle({
    channel: "whatsapp",
    actor: "447700900111",
    eventId: "wa-2",
    text: "what is my email and send me my invoice",
  })
  assert.equal(sensEn.topic, "extra_verify")
  assert.match(sensEn.text, /extra verification/i)
  assert.equal(selectorCalls, 1)

  const sensHe = await rt.handle({
    channel: "whatsapp",
    actor: "447700900111",
    eventId: "wa-3",
    text: "אני רוצה החזר כספי וחשבונית",
  })
  assert.equal(sensHe.topic, "extra_verify")
  assert.match(sensHe.text, /אימות נוסף/)
  assert.equal(selectorCalls, 1)

  // 3. Pairing with TADAZZ SUPPORT <code> upgrades tier to verified_web while keeping active session
  const { code } = await rt.issue({
    accountId: "waAcc1",
    gameId: "waGame1",
    channel: "whatsapp",
  })
  const linked = await rt.handle({
    channel: "whatsapp",
    actor: "447700900111",
    eventId: "wa-4",
    text: `TADAZZ SUPPORT ${code}`,
  })
  assert.equal(linked.topic, "linked")
  assert.equal(store.binding("whatsapp", "447700900111").tier, "verified_web")

  // After upgrade to verified_web, billing/refund question is no longer blocked by extra_verify
  const afterUpgrade = await rt.handle({
    channel: "whatsapp",
    actor: "447700900111",
    eventId: "wa-5",
    text: "I want a refund for my payment",
  })
  assert.equal(afterUpgrade.topic, "billing")
  assert.equal(selectorCalls, 2)

  // 4. Expired licence phone rejected cleanly
  const expRes = await rt.handle({
    channel: "whatsapp",
    actor: "447700900222",
    eventId: "wa-exp-1",
    text: "players cannot join",
  })
  assert.equal(expRes.topic, "denied")
  assert.equal(store.binding("whatsapp", "447700900222"), null)

  // 5. Unrecognized phone rejected cleanly
  const unkRes = await rt.handle({
    channel: "whatsapp",
    actor: "447700900999",
    eventId: "wa-unk-1",
    text: "players cannot join",
  })
  assert.equal(unkRes.topic, "denied")
  assert.equal(store.binding("whatsapp", "447700900999"), null)
})

test("7d. Voice /internal/voice/eligible, /internal/voice/begin-caller, return_to_game & extra_verify over signed HTTP", async (t) => {
  const now = NOW
  const clock = () => now
  const policy = new SupportPolicy(":memory:", { enabled: true }, clock)
  const identity = new SupportIdentity(":memory:", randomBytes(32), clock)
  const store = new ChannelStore(policy, KEY, clock)
  t.after(() => {
    identity.close()
    policy.close()
  })

  let nextTranscript = "how to use phone keypad"
  const phoneDirectory = {
    "+447700900333": {
      eligible: true,
      verificationTier: "caller_id_general",
      accountId: "vCallerAcc",
      gameId: "vCallerGame",
      entitlement: {
        verified: true,
        active: true,
        accountId: "vCallerAcc",
        gameId: "vCallerGame",
        checkedAt: now,
        expiresAt: now + 3600_000,
      },
      diagnostic: { available: true, liveRooms: 0, failures: {} },
    },
    "+447700900444": {
      eligible: false,
      verificationTier: "none",
      accountId: "vExpiredAcc",
      gameId: "vExpiredGame",
      entitlement: {
        verified: true,
        active: false,
        accountId: "vExpiredAcc",
        gameId: "vExpiredGame",
        checkedAt: now,
        expiresAt: now - 1000,
      },
    },
  }

  let lookupCount = 0
  const rt = new SupportRuntime({
    respond: mockSupportAnswer,
    synthesize: () =>
      new Promise((resolveResult) => {
        resolveResult(sampleWav())
      }),
    policy,
    identity,
    store,
    clock,
    flags: { voice: true },
    authority: (p) =>
      new Promise((resolveResult) => {
        resolveResult({
          entitlement: {
            ...p,
            active: p.accountId === "vCallerAcc",
            checkedAt: now,
            expiresAt: now + 3600_000,
          },
          diagnostic: { available: true, liveRooms: 0, failures: {} },
        })
      }),
    phoneLookup: (args) =>
      new Promise((resolveResult) => {
        lookupCount += 1

        resolveResult(phoneDirectory[args.phone] ?? { eligible: false })
      }),
    transcribe: () =>
      new Promise((resolveResult) => {
        resolveResult(nextTranscript)
      }),
  })

  const alerts = new AlertWorker(policy, {}, { clock })
  const { server } = createSupportServer({
    runtime: rt,
    store,
    alerts,
    keys: { site: KEY, gateway: `${KEY}g`, operator: `${KEY}o` },
    clock,
  })
  await new Promise((r) => {
    server.listen(0, "127.0.0.1", r)
  })
  t.after(
    () =>
      new Promise((r) => {
        server.close(r)
      }),
  )
  const base = `http://127.0.0.1:${server.address().port}`

  const postGateway = (path, body) => {
    const raw = Buffer.from(JSON.stringify(body))

    return fetch(base + path, {
      method: "POST",
      body: raw,
      headers: sign(`${KEY}g`, { role: "gateway", path, raw, now }),
    })
  }

  // Wrong role rejected (404)
  {
    const raw = Buffer.from(JSON.stringify({ caller: "+447700900333" }))
    const bad = await fetch(`${base}/internal/voice/eligible`, {
      method: "POST",
      body: raw,
      headers: sign(KEY, {
        role: "site",
        path: "/internal/voice/eligible",
        raw,
        now,
      }),
    })
    assert.equal(bad.status, 404)
  }

  // /internal/voice/eligible: licensed vs expired vs unrecognized vs anonymous
  const eligLicensed = await (
    await postGateway("/internal/voice/eligible", {
      caller: "+447700900333",
      lineLanguage: "en",
    })
  ).json()
  assert.deepEqual(eligLicensed, { eligible: true })

  const eligNoLang = await (
    await postGateway("/internal/voice/eligible", { caller: "+447700900333" })
  ).json()
  assert.deepEqual(eligNoLang, { eligible: true })

  const eligExpired = await (
    await postGateway("/internal/voice/eligible", {
      caller: "+447700900444",
      lineLanguage: "en",
    })
  ).json()
  assert.deepEqual(eligExpired, { eligible: false })

  const eligUnknown = await (
    await postGateway("/internal/voice/eligible", {
      caller: "+447700900999",
      lineLanguage: "he",
    })
  ).json()
  assert.deepEqual(eligUnknown, { eligible: false })

  const beforeAnon = lookupCount
  const [anonymous, withheld, privateCaller, emptyCaller] = [
    "anonymous",
    "withheld",
    "private",
    "",
  ]

  async function checkAnonymousCaller(anon) {
    const res = await (
      await postGateway("/internal/voice/eligible", {
        caller: anon,
        lineLanguage: "en",
      })
    ).json()
    assert.deepEqual(res, { eligible: false })
  }

  await checkAnonymousCaller(anonymous)
  await checkAnonymousCaller(withheld)
  await checkAnonymousCaller(privateCaller)
  await checkAnonymousCaller(emptyCaller)
  assert.equal(lookupCount, beforeAnon)

  // /internal/voice/begin-caller: rejected for expired, unrecognized, anonymous
  assert.equal(
    (
      await (
        await postGateway("/internal/voice/begin-caller", {
          actor: "call-exp",
          caller: "+447700900444",
          lang: "en",
        })
      ).json()
    ).ok,
    false,
  )
  assert.equal(
    (
      await (
        await postGateway("/internal/voice/begin-caller", {
          actor: "call-unk",
          caller: "+447700900999",
          lang: "en",
        })
      ).json()
    ).ok,
    false,
  )
  assert.equal(
    (
      await (
        await postGateway("/internal/voice/begin-caller", {
          actor: "call-anon",
          caller: "anonymous",
          lang: "en",
        })
      ).json()
    ).ok,
    false,
  )

  // /internal/voice/begin-caller: licensed succeeds without 10-digit code!
  const beginRes = await (
    await postGateway("/internal/voice/begin-caller", {
      actor: "call-auto-1",
      caller: "+447700900333",
      lang: "he",
    })
  ).json()
  assert.equal(beginRes.ok, true)
  assert.equal(beginRes.tier, "caller_id_general")
  assert.ok(Number.isSafeInteger(beginRes.deadline))
  assert.equal(store.binding("voice", "call-auto-1").tier, "caller_id_general")
  assert.equal(store.binding("voice", "call-auto-1").lang, "he")

  const audio = sampleWav().toString("base64")

  // Turn 1: General troubleshooting works in caller_id_general tier
  nextTranscript = "how to use phone keypad"
  const turn1 = await (
    await postGateway("/internal/voice/turn", {
      actor: "call-auto-1",
      eventId: "vt-1",
      audio,
      lang: "en",
    })
  ).json()
  assert.deepEqual(turn1, {
    topic: "phone",
    handoff: false,
    generated: true,
    audio: { mimeType: "audio/wav", data: sampleWav().toString("base64") },
  })

  // Turn 2: Sensitive request blocked with extra_verify (handoff: false)
  nextTranscript = "what is my email and delete my account"
  const turn2 = await (
    await postGateway("/internal/voice/turn", {
      actor: "call-auto-1",
      eventId: "vt-2",
      audio,
      lang: "en",
    })
  ).json()
  assert.deepEqual(turn2, { topic: "extra_verify", handoff: false })

  // Turn 3: Hebrew return_to_game returns { topic: "return_to_game", handoff: false, returnToGame: true }
  nextTranscript = "חזרה למשחק"
  const turn3 = await (
    await postGateway("/internal/voice/turn", {
      actor: "call-auto-1",
      eventId: "vt-3",
      audio,
      lang: "he",
    })
  ).json()
  assert.deepEqual(turn3, {
    topic: "return_to_game",
    handoff: false,
    returnToGame: true,
  })
})

test("7e. resolveSupportConfig derives phoneLookupUrl from authorityUrl and honors TAS_PHONE_LOOKUP_URL", () => {
  const derived = resolveSupportConfig(baseEnv())
  assert.equal(
    derived.phoneLookupUrl,
    "http://127.0.0.1:3000/api/internal/support/phone-lookup",
  )

  const overridden = resolveSupportConfig(
    baseEnv({
      TAS_PHONE_LOOKUP_URL: "http://127.0.0.1:4000/custom/phone-lookup",
    }),
  )
  assert.equal(
    overridden.phoneLookupUrl,
    "http://127.0.0.1:4000/custom/phone-lookup",
  )
})
