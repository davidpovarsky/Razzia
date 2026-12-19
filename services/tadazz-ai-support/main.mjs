import { mkdirSync, statSync, chmodSync } from "node:fs"
import { resolve, join } from "node:path"
import { pathToFileURL } from "node:url"
import { SupportPolicy, policyConfigFromEnv } from "./policy.mjs"
import { SupportIdentity } from "./identity.mjs"
import { ChannelStore } from "./channel-store.mjs"
import { SupportRuntime } from "./runtime.mjs"
import { AlertWorker } from "./outbox.mjs"
import {
  resendTransport,
  metaTemplateTransport,
  skippedUnconfiguredTransport,
} from "./transports.mjs"
import { transcriber } from "./model.mjs"
import { groundedResponder } from "./answers.mjs"
import { voiceSynthesizer } from "./voice-synthesis.mjs"
import { signedPost } from "./protocol.mjs"
import { crispOwnership, crispReply, metaReply } from "./ingress.mjs"
import { validPublicCrispModel } from "./public-crisp.mjs"
import { createSupportServer } from "./server.mjs"

const META_KEYS = [
  "TAS_META_TOKEN",
  "TAS_META_PHONE_ID",
  "TAS_META_BUSINESS_ID",
  "TAS_META_APP_SECRET",
  "TAS_META_VERIFY_TOKEN",
  "TAS_META_VERSION",
  "TAS_META_TEMPLATE",
  "TAS_OWNER_A_WHATSAPP",
  "TAS_OWNER_B_WHATSAPP",
]

const RESEND_KEYS = [
  "TAS_RESEND_API_KEY",
  "TAS_RESEND_SIGNING_SECRET",
  "TAS_EMAIL_FROM",
  "TAS_OWNER_A_EMAIL",
  "TAS_OWNER_B_EMAIL",
]

const CRISP_KEYS = [
  "TAS_CRISP_WEBSITE_ID",
  "TAS_CRISP_IDENTIFIER",
  "TAS_CRISP_KEY",
  "TAS_CRISP_SIGNING_SECRET",
]

function parseIntEnv(env, key, { fallback, min = 0, max = 3650 }) {
  const raw = env[key]

  if (raw === undefined || raw === "") {
    return fallback
  }

  const val = Number(raw)

  if (!Number.isSafeInteger(val) || val < min || val > max) {
    throw Error(`Invalid integer configuration: ${key}`)
  }

  return val
}

export function resolveSupportConfig(env = process.env) {
  const flag = (k) => env[k] === "true"
  const active = flag("TAS_ENABLED") && flag("TAS_APPROVED_PILOT")
  const verifiedCrispEnabled = env.TAS_CRISP_VERIFIED_ENABLED !== "false"
  const publicCrispEnabled = active && flag("TAS_CRISP_ENABLED") && flag("TAS_PUBLIC_CRISP_ENABLED")
  const flags = {
    web: (active && flag("TAS_CRISP_ENABLED") && verifiedCrispEnabled) || publicCrispEnabled,
    native: active && flag("TAS_NATIVE_ENABLED"),
    whatsapp: active && flag("TAS_WHATSAPP_ENABLED"),
    voice: active && flag("TAS_VOICE_ENABLED"),
  }
  const privateChannels = (flags.web && verifiedCrispEnabled) || flags.native || flags.voice || flags.whatsapp
  const any = privateChannels || publicCrispEnabled
  if (publicCrispEnabled && (!flag("TAS_MODEL_ENABLED") || !validPublicCrispModel(env.TAS_OPENAI_MODEL))) {
    throw Error("Public Crisp requires an approved low-cost model")
  }
  const need = (k) => {
    const v = env[k]

    if (!v) {
      throw Error(`Missing configuration: ${k}`)
    }

    return v
  }
  const secret = (k) => {
    const v = need(k)

    if (v.length < 32) {
      throw Error(`Secret too short: ${k}`)
    }

    return v
  }

  const data = resolve(need("TAS_DATA_DIR"))
  const key = secret("TAS_STORAGE_SECRET"),
    bridge = secret("TAS_SITE_KEY"),
    gateway = secret("TAS_GATEWAY_KEY"),
    operator = secret("TAS_OPERATOR_KEY")

  if (new Set([key, bridge, gateway, operator]).size !== 4) {
    throw Error("Separate secrets required")
  }

  const anyMetaSet = [
    "TAS_META_TOKEN",
    "TAS_META_PHONE_ID",
    "TAS_META_BUSINESS_ID",
    "TAS_META_APP_SECRET",
    "TAS_META_VERIFY_TOKEN",
  ].some((k) => Boolean(env[k]))

  const metaAlertsActive =
    privateChannels && (flags.whatsapp || flag("TAS_WHATSAPP_ALERTS_ENABLED") || anyMetaSet)
  const emailAlertsActive = privateChannels && env.TAS_RESEND_ENABLED !== "false"

  if (privateChannels) {
    need("TAS_AUTHORITY_URL")

    if (!emailAlertsActive && !metaAlertsActive) {
      throw Error(
        "At least one owner alert channel (Resend email or Meta WhatsApp) must be configured",
      )
    }

    if (emailAlertsActive) {
      for (const k of RESEND_KEYS) {
        need(k)
      }
    }

    if (metaAlertsActive) {
      for (const k of META_KEYS) {
        need(k)
      }
    }

  }

  if (flags.web) {
    for (const k of CRISP_KEYS) {
      need(k)
    }
  }

  if (any) {
    if (flags.voice || flag("TAS_MODEL_ENABLED")) {
      need("TAS_OPENAI_KEY")
    }

    if (flag("TAS_MODEL_ENABLED")) {
      need("TAS_OPENAI_MODEL")
    }
  }

  const port = Number(env.TAS_PORT ?? 18778)

  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) {
    throw Error("Invalid port")
  }

  const crispTier = env.TAS_CRISP_TIER === "website" ? "website" : "plugin"
  const policyOverrides = policyConfigFromEnv(env)
  const retention = {
    operationalDays: parseIntEnv(env, "TAS_OPERATIONAL_RETENTION_DAYS", {
      fallback: 30,
      min: 1,
      max: 365,
    }),
    auditDays: parseIntEnv(env, "TAS_AUDIT_RETENTION_DAYS", {
      fallback: 90,
      min: 31,
      max: 3650,
    }),
  }
  const reminders = {
    reminderIntervalMs:
      parseIntEnv(env, "TAS_P0_REMINDER_INTERVAL_MIN", {
        fallback: 10,
        min: 1,
        max: 1440,
      }) * 60_000,
    maxReminders: parseIntEnv(env, "TAS_P0_REMINDER_MAX", {
      fallback: 2,
      min: 0,
      max: 10,
    }),
  }

  return {
    active,
    any,
    flags,
    publicCrispEnabled,
    verifiedCrispEnabled,
    emailAlertsActive,
    metaAlertsActive,
    data,
    port,
    secrets: { key, bridge, gateway, operator },
    policyConfig: { enabled: any, ...policyOverrides },
    retention,
    reminders,
    authorityUrl: env.TAS_AUTHORITY_URL,
    phoneLookupUrl:
      env.TAS_PHONE_LOOKUP_URL ||
      (env.TAS_AUTHORITY_URL
        ? env.TAS_AUTHORITY_URL.replace(/\/authority$/, "/phone-lookup")
        : ""),
    openai: {
      modelEnabled: active && flag("TAS_MODEL_ENABLED"),
      key: env.TAS_OPENAI_KEY,
      model: env.TAS_OPENAI_MODEL,
      asrModel: env.TAS_OPENAI_ASR_MODEL || "gpt-transcribe",
      tts: {
        enabled: active && flag("TAS_RUNTIME_TTS_ENABLED"),
        approved: flag("TAS_RUNTIME_TTS_APPROVED"),
        model: env.TAS_RUNTIME_TTS_MODEL,
        voices: {
          he: env.TAS_RUNTIME_TTS_VOICE_HE,
          en: env.TAS_RUNTIME_TTS_VOICE_EN,
        },
      },
    },
    crisp: {
      enabled: flags.web,
      tier: crispTier,
      websiteId: env.TAS_CRISP_WEBSITE_ID,
      identifier: env.TAS_CRISP_IDENTIFIER,
      key: env.TAS_CRISP_KEY,
      signingSecret: env.TAS_CRISP_SIGNING_SECRET,
    },
    meta: {
      enabled: metaAlertsActive,
      customerEnabled: flags.whatsapp,
      appSecret: env.TAS_META_APP_SECRET,
      businessAccountId: env.TAS_META_BUSINESS_ID,
      phoneNumberId: env.TAS_META_PHONE_ID,
      verifyToken: env.TAS_META_VERIFY_TOKEN,
      token: env.TAS_META_TOKEN,
      graphVersion: env.TAS_META_VERSION,
      template: env.TAS_META_TEMPLATE,
      language: env.TAS_META_TEMPLATE_LANGUAGE ?? "en_GB",
      contacts: {
        owner_a: env.TAS_OWNER_A_WHATSAPP,
        owner_b: env.TAS_OWNER_B_WHATSAPP,
      },
    },
    resend: {
      enabled: emailAlertsActive,
      key: env.TAS_RESEND_API_KEY,
      signingSecret: env.TAS_RESEND_SIGNING_SECRET,
      from: env.TAS_EMAIL_FROM,
      contacts: {
        owner_a: env.TAS_OWNER_A_EMAIL,
        owner_b: env.TAS_OWNER_B_EMAIL,
      },
    },
  }
}

export function startSupportService(env = process.env) {
  process.umask(0o077)
  const cfg = resolveSupportConfig(env)

  mkdirSync(cfg.data, { recursive: true, mode: 0o700 })

  if ((statSync(cfg.data).mode & 0o077) !== 0) {
    throw Error("Data directory must be private")
  }

  const policy = new SupportPolicy(
    join(cfg.data, "support.sqlite"),
    cfg.policyConfig,
  )
  const identity = new SupportIdentity(
    join(cfg.data, "identity.sqlite"),
    Buffer.from(cfg.secrets.key),
    Date.now,
  )
  const store = new ChannelStore(policy, cfg.secrets.key)
  for (const f of ["support.sqlite", "identity.sqlite"]) {
    chmodSync(join(cfg.data, f), 0o600)
  }

  const authority = cfg.authorityUrl
    ? (p, { signal } = {}) =>
        signedPost({
          url: cfg.authorityUrl,
          role: "authority",
          key: cfg.secrets.bridge,
          body: { accountId: p.accountId, gameId: p.gameId },
          signal,
        })
    : undefined

  const phoneLookup = cfg.phoneLookupUrl
    ? (body) =>
        signedPost({
          url: cfg.phoneLookupUrl,
          role: "authority",
          key: cfg.secrets.bridge,
          body,
        })
    : undefined

  const runtime = new SupportRuntime({
    policy,
    identity,
    store,
    authority,
    phoneLookup,
    respond: cfg.openai.modelEnabled
      ? groundedResponder({
          enabled: true,
          key: cfg.openai.key,
          model: cfg.openai.model,
        })
      : undefined,
    synthesize: voiceSynthesizer({ ...cfg.openai.tts, key: cfg.openai.key }),
    transcribe: cfg.flags.voice
      ? transcriber({
          enabled: true,
          key: cfg.openai.key,
          model: cfg.openai.asrModel,
        })
      : undefined,
    flags: cfg.flags,
    publicCrispEnabled: cfg.publicCrispEnabled,
    verifiedCrispEnabled: cfg.verifiedCrispEnabled,
    crispOwnership: cfg.publicCrispEnabled ? crispOwnership(cfg.crisp) : undefined,
  })

  const unconfiguredChannels = []

  if (!cfg.emailAlertsActive) {
    unconfiguredChannels.push("email")
  }

  if (!cfg.metaAlertsActive) {
    unconfiguredChannels.push("whatsapp")
  }

  const alerts = new AlertWorker(
    policy,
    {
      email: cfg.emailAlertsActive
        ? resendTransport(cfg.resend)
        : skippedUnconfiguredTransport(),
      whatsapp: cfg.metaAlertsActive
        ? metaTemplateTransport(cfg.meta)
        : skippedUnconfiguredTransport(),
    },
    {
      clock: Date.now,
      options: {
        ...cfg.reminders,
        unconfiguredChannels,
      },
    },
  )

  const { server, tick } = createSupportServer({
    runtime,
    store,
    alerts,
    keys: {
      site: cfg.secrets.bridge,
      gateway: cfg.secrets.gateway,
      operator: cfg.secrets.operator,
    },
    crisp: cfg.crisp,
    meta: cfg.meta,
    resend: {
      enabled: cfg.resend.enabled,
      signingSecret: cfg.resend.signingSecret,
    },
    retention: cfg.retention,
    send: {
      web: crispReply(cfg.crisp),
      whatsapp: metaReply({ ...cfg.meta, enabled: cfg.flags.whatsapp }),
    },
  })

  server.listen(cfg.port, "127.0.0.1", () =>
    console.log(
      `Tadazz support listening on loopback; channels ${JSON.stringify(cfg.flags)} alerts ${JSON.stringify({ email: cfg.emailAlertsActive, whatsapp: cfg.metaAlertsActive })}`,
    ),
  )

  const timer = setInterval(() => {
    if (cfg.any) {
      tick().catch(() => console.error("Support worker failure"))
    }
  }, 1000)

  let alertRunning = false
  const alertTimer = setInterval(async () => {
    if (!cfg.any || alertRunning) {
      return
    }

    alertRunning = true

    try {
      await alerts.runBatch()
    } catch {
      console.error("Support alert worker failure")
    } finally {
      alertRunning = false
    }
  }, 1000)

  function close() {
    clearInterval(timer)
    clearInterval(alertTimer)
    runtime.contexts.clear()
    server.close(() => {
      identity.close()
      policy.close()
    })
  }

  process.once("SIGTERM", close)
  process.once("SIGINT", close)

  return { server, tick, alerts, runtime, store, policy, identity, close }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startSupportService(process.env)
}
