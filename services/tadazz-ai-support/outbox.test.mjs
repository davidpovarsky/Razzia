import { test } from "node:test"
import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { SupportPolicy } from "./policy.mjs"
import { AlertWorker } from "./outbox.mjs"
import {
  resendTransport,
  metaTemplateTransport,
  verifyMetaSignature,
  receiptKey,
} from "./transports.mjs"
function f(t, transports = {}) {
  let now = Date.UTC(2026, 11, 7, 12)
  const policy = new SupportPolicy(":memory:", {}, () => now)
  t.after(() => policy.close())
  const { incidentId } = policy.incident({
    principal: { verified: true, accountId: "a", gameId: "g" },
    severity: "P0",
    code: "room_failed",
    evidence: "verified",
    correlationId: "1",
  })

  return {
    policy,
    incidentId,
    worker: new AlertWorker(policy, transports, { clock: () => now }),
    advance: (n) => {
      now += n

      return now
    },
  }
}
async function repeat(count, action) {
  if (count <= 0) {
    return
  }

  await action()
  await repeat(count - 1, action)
}
test("4 independent deliveries; accepted is not delivered", async (t) => {
  const seen = []
  const transport = (a) =>
    Promise.try(() => {
      seen.push(a)

      return { kind: "accepted", receipt: `r${seen.length}` }
    })
  const x = f(t, { email: transport, whatsapp: transport })
  await repeat(4, async () => {
    assert.equal(await x.worker.runOne(), true)
  })
  assert.equal(await x.worker.runOne(), false)
  assert.equal(new Set(seen.map((a) => a.idempotencyKey)).size, 4)
  assert.equal(
    x.policy.db
      .prepare("SELECT COUNT(*) AS n FROM alert_outbox WHERE state='accepted'")
      .get().n,
    4,
  )
  assert.equal(
    x.worker.receipt({
      channel: "email",
      receipt: "r1",
      delivered: true,
      providerAuthenticated: false,
    }),
    false,
  )
  assert.equal(
    x.worker.receipt({
      channel: "email",
      receipt: "r1",
      delivered: true,
      providerAuthenticated: true,
    }),
    true,
  )
  assert.equal(
    x.worker.receipt({
      channel: "email",
      receipt: "r1",
      delivered: true,
      providerAuthenticated: true,
    }),
    false,
  )
})
test("retry keeps stable idempotency key", async (t) => {
  let first = true
  const keys = []
  const transport = (a) =>
    Promise.try(() => {
      keys.push(a.idempotencyKey)

      if (first) {
        first = false

        return { kind: "retry" }
      }

      return { kind: "accepted", receipt: `r${keys.length}` }
    })
  const x = f(t, { email: transport, whatsapp: transport })
  await repeat(4, async () => {
    await x.worker.runOne()
  })
  assert.equal(await x.worker.runOne(), false)
  x.advance(15000)
  await x.worker.runOne()
  assert.equal(keys[0], keys[4])
})
test("no configured transport never reports sent", async (t) => {
  const x = f(t)
  await x.worker.runOne()
  assert.equal(
    x.policy.db
      .prepare("SELECT COUNT(*) AS n FROM alert_outbox WHERE state='dead'")
      .get().n,
    1,
  )
})
test("stale worker lease cannot settle reclaimed record", (t) => {
  const x = f(t),
    a = x.worker.claim()
  x.advance(60000)
  const b = x.worker.claim()
  assert.equal(a.incident, b.incident)
  assert.equal(x.worker.settle(a, { kind: "accepted", receipt: "old" }), false)
  assert.equal(x.worker.settle(b, { kind: "accepted", receipt: "new" }), true)
})
test("ack requires authenticated known operator", (t) => {
  const x = f(t)
  assert.equal(
    x.worker.acknowledge({
      incidentId: x.incidentId,
      owner: "owner_a",
      authenticatedOperator: false,
    }),
    false,
  )
  assert.equal(
    x.worker.acknowledge({
      incidentId: x.incidentId,
      owner: "attacker",
      authenticatedOperator: true,
    }),
    false,
  )
  assert.equal(
    x.worker.acknowledge({
      incidentId: x.incidentId,
      owner: "owner_a",
      authenticatedOperator: true,
    }),
    true,
  )
})
const args = {
  recipient: "owner_a",
  incidentId: "inc-1",
  severity: "P0",
  code: "join_failure",
  idempotencyKey: "key-1",
}
test("disabled email transport never calls network", async () => {
  const t = resendTransport({ enabled: false }, () => {
    throw Error("network must not be called")
  })
  assert.equal((await t(args)).kind, "permanent")
})
test("Resend adapter uses owner allowlist and idempotency", async () => {
  let called = 0
  const t = resendTransport(
    {
      enabled: true,
      key: "synthetic",
      from: "support@example.com",
      contacts: { owner_a: "a@example.com" },
    },
    (url, opt) =>
      Promise.try(() => {
        called += 1
        assert.equal(url, "https://api.resend.com/emails")
        assert.equal(opt.headers["Idempotency-Key"], "key-1")
        assert.deepEqual(JSON.parse(opt.body).to, ["a@example.com"])

        return new Response(JSON.stringify({ id: "resend-1" }), { status: 200 })
      }),
  )
  assert.equal((await t({ ...args, recipient: "x" })).kind, "permanent")
  assert.deepEqual(await t(args), { kind: "accepted", receipt: "resend-1" })
  assert.equal(called, 1)
})
test("Meta sends approved template only and hashes receipt", async () => {
  const t = metaTemplateTransport(
    {
      enabled: true,
      token: "synthetic",
      phoneNumberId: "123456",
      graphVersion: "v99.0",
      template: "urgent_support",
      language: "en_GB",
      contacts: { owner_a: "+441234567890" },
    },
    (url, opt) =>
      Promise.try(() => {
        assert.equal(JSON.parse(opt.body).type, "template")
        assert.equal(JSON.parse(opt.body).to, "441234567890")

        return new Response(
          JSON.stringify({ messages: [{ id: "wamid.ab+/=" }] }),
          { status: 200 },
        )
      }),
  )
  assert.deepEqual(await t(args), {
    kind: "accepted",
    receipt: receiptKey("wamid.ab+/="),
  })
})
test("signed Meta webhooks authenticate raw bytes", () => {
  const raw = Buffer.from('{"test":1}'),
    sig = `sha256=${createHmac("sha256", "synthetic").update(raw).digest("hex")}`
  assert.equal(verifyMetaSignature(raw, sig, "synthetic"), true)
  assert.equal(
    verifyMetaSignature(Buffer.from('{"test":2}'), sig, "synthetic"),
    false,
  )
  assert.equal(verifyMetaSignature(raw, "bad", "synthetic"), false)
})
test("parallel dispatch leases four distinct destinations", async (t) => {
  const seen = []
  const send = (a) =>
    Promise.try(() => {
      seen.push(`${a.recipient}:${a.idempotencyKey}`)

      return { kind: "accepted", receipt: `r${seen.length}` }
    })
  const x = f(t, { email: send, whatsapp: send })
  assert.equal(await x.worker.runBatch(), 4)
  assert.equal(new Set(seen).size, 4)
})
