import { mkdirSync, statSync, chmodSync } from "node:fs"
import { resolve, join } from "node:path"
import { SupportPolicy } from "./policy.mjs"
import { SupportIdentity } from "./identity.mjs"
import { ChannelStore } from "./channel-store.mjs"
import { SupportRuntime } from "./runtime.mjs"
import { AlertWorker } from "./outbox.mjs"
import { resendTransport, metaTemplateTransport } from "./transports.mjs"
import { topicSelector, transcriber } from "./model.mjs"
import { signedPost } from "./protocol.mjs"
import { crispReply, metaReply } from "./ingress.mjs"
import { createSupportServer } from "./server.mjs"
process.umask(0o077)
const { env } = process
const flag = (k) => env[k] === "true"
const active = flag("TAS_ENABLED") && flag("TAS_APPROVED_PILOT")
const flags = {
  web: active && flag("TAS_CRISP_ENABLED"),
  whatsapp: active && flag("TAS_WHATSAPP_ENABLED"),
  voice: active && flag("TAS_VOICE_ENABLED"),
}
const any = Object.values(flags).some(Boolean)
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
mkdirSync(data, { recursive: true, mode: 0o700 })

if ((statSync(data).mode & 0o077) !== 0) {
  throw Error("Data directory must be private")
}

const key = secret("TAS_STORAGE_SECRET"),
  bridge = secret("TAS_SITE_KEY"),
  gateway = secret("TAS_GATEWAY_KEY"),
  operator = secret("TAS_OPERATOR_KEY")

if (new Set([key, bridge, gateway, operator]).size !== 4) {
  throw Error("Separate secrets required")
}

if (any) {
  for (const k of [
    "TAS_AUTHORITY_URL",
    "TAS_RESEND_API_KEY",
    "TAS_RESEND_SIGNING_SECRET",
    "TAS_EMAIL_FROM",
    "TAS_OWNER_A_EMAIL",
    "TAS_OWNER_B_EMAIL",
    "TAS_META_TOKEN",
    "TAS_META_PHONE_ID",
    "TAS_META_BUSINESS_ID",
    "TAS_META_APP_SECRET",
    "TAS_META_VERIFY_TOKEN",
    "TAS_META_VERSION",
    "TAS_META_TEMPLATE",
    "TAS_OWNER_A_WHATSAPP",
    "TAS_OWNER_B_WHATSAPP",
  ]) {
    need(k)
  }

  if (flags.web) {
    for (const k of [
      "TAS_CRISP_WEBSITE_ID",
      "TAS_CRISP_IDENTIFIER",
      "TAS_CRISP_KEY",
      "TAS_CRISP_SIGNING_SECRET",
    ]) {
      need(k)
    }
  }

  if (flags.voice || flag("TAS_MODEL_ENABLED")) {
    need("TAS_OPENAI_KEY")
  }

  if (flag("TAS_MODEL_ENABLED")) {
    need("TAS_OPENAI_MODEL")
  }
}

const policy = new SupportPolicy(join(data, "support.sqlite"), { enabled: any })
const identity = new SupportIdentity(
  join(data, "identity.sqlite"),
  Buffer.from(key),
  Date.now,
)
const store = new ChannelStore(policy, key)
for (const f of ["support.sqlite", "identity.sqlite"]) {
  chmodSync(join(data, f), 0o600)
}
const authority = (p) =>
  signedPost({
    url: env.TAS_AUTHORITY_URL,
    role: "authority",
    key: bridge,
    body: { accountId: p.accountId, gameId: p.gameId },
  })
const runtime = new SupportRuntime({
  policy,
  identity,
  store,
  authority,
  selector:
    active && flag("TAS_MODEL_ENABLED")
      ? topicSelector({
          enabled: true,
          key: env.TAS_OPENAI_KEY,
          model: env.TAS_OPENAI_MODEL,
        })
      : undefined,
  transcribe: flags.voice
    ? transcriber({ enabled: true, key: env.TAS_OPENAI_KEY })
    : undefined,
  flags,
})
const meta = {
  enabled: any,
  appSecret: env.TAS_META_APP_SECRET,
  businessAccountId: env.TAS_META_BUSINESS_ID,
  phoneNumberId: env.TAS_META_PHONE_ID,
  verifyToken: env.TAS_META_VERIFY_TOKEN,
  token: env.TAS_META_TOKEN,
  graphVersion: env.TAS_META_VERSION,
}
const crisp = {
  enabled: flags.web,
  websiteId: env.TAS_CRISP_WEBSITE_ID,
  identifier: env.TAS_CRISP_IDENTIFIER,
  key: env.TAS_CRISP_KEY,
  signingSecret: env.TAS_CRISP_SIGNING_SECRET,
}
const alerts = new AlertWorker(policy, {
  email: resendTransport({
    enabled: any,
    key: env.TAS_RESEND_API_KEY,
    from: env.TAS_EMAIL_FROM,
    contacts: {
      owner_a: env.TAS_OWNER_A_EMAIL,
      owner_b: env.TAS_OWNER_B_EMAIL,
    },
  }),
  whatsapp: metaTemplateTransport({
    ...meta,
    template: env.TAS_META_TEMPLATE,
    language: env.TAS_META_TEMPLATE_LANGUAGE ?? "en_GB",
    contacts: {
      owner_a: env.TAS_OWNER_A_WHATSAPP,
      owner_b: env.TAS_OWNER_B_WHATSAPP,
    },
  }),
})
const { server, tick } = createSupportServer({
  runtime,
  store,
  alerts,
  keys: { site: bridge, gateway, operator },
  crisp,
  meta,
  resend: { enabled: any, signingSecret: env.TAS_RESEND_SIGNING_SECRET },
  send: {
    web: crispReply(crisp),
    whatsapp: metaReply({ ...meta, enabled: flags.whatsapp }),
  },
})
const port = Number(env.TAS_PORT ?? 18778)

if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) {
  throw Error("Invalid port")
}

server.listen(port, "127.0.0.1", () =>
  console.log(
    `Tadazz support listening on loopback; channels ${JSON.stringify(flags)}`,
  ),
)
const timer = setInterval(() => {
  if (any) {
    tick().catch(() => console.error("Support worker failure"))
  }
}, 1000)
let alertRunning = false
const alertTimer = setInterval(async () => {
  if (!any || alertRunning) {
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
  server.close(() => {
    identity.close()
    policy.close()
  })
}
process.once("SIGTERM", close)
process.once("SIGINT", close)
