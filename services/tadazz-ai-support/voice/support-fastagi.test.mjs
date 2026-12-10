import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { createServer } from "node:http"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawn, execFileSync } from "node:child_process"
import { createConnection } from "node:net"
import { SupportPolicy } from "../policy.mjs"
import { SupportIdentity } from "../identity.mjs"
import { ChannelStore } from "../channel-store.mjs"
import { SupportRuntime } from "../runtime.mjs"
import { AlertWorker } from "../outbox.mjs"
import { createSupportServer } from "../server.mjs"

const FASTAGI_SCRIPT = fileURLToPath(
  new URL("./support-fastagi.py", import.meta.url),
)
const PROMPTS_JSON = fileURLToPath(
  new URL("./prompts.json", import.meta.url),
)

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

async function runFastAgiSession(port, envLines, responder) {
  return new Promise((resolvePromise, reject) => {
    const cmds = []
    const sock = createConnection({ host: "127.0.0.1", port })
    let buf = ""
    sock.setTimeout(5000)
    sock.on("connect", () => {
      sock.write(`${envLines.join("\n")}\n\n`)
    })
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8")
      let idx
      while ((idx = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (!line) continue
        cmds.push(line)
        const reply = responder(line)
        if (reply !== null) {
          sock.write(`${reply}\n`)
        }
      }
    })
    sock.on("end", () => resolvePromise(cmds))
    sock.on("error", reject)
    sock.on("timeout", () => {
      sock.destroy()
      reject(new Error("FastAGI client timeout"))
    })
  })
}

test("support-fastagi.py: loopback call tracks elapsed seconds internally and plays localized fallback on HTTP outage", async (t) => {
  const work = mkdtempSync(join(tmpdir(), "tas-fastagi-"))
  t.after(() => rmSync(work, { recursive: true, force: true }))

  const key = "synthetic-fastagi-key-01234567890123456789"
  const policy = new SupportPolicy(":memory:", { enabled: true }, () => Date.now())
  const identity = new SupportIdentity(":memory:", randomBytes(32), () => Date.now())
  const store = new ChannelStore(policy, key, () => Date.now())
  t.after(() => {
    identity.close()
    policy.close()
  })

  const rt = new SupportRuntime({
    policy,
    identity,
    store,
    flags: { voice: true },
    authority: async (p) => ({
      entitlement: { ...p, active: true, checkedAt: Date.now(), expiresAt: Date.now() + 3600_000 },
      diagnostic: { available: true, liveRooms: 0, failures: {} },
    }),
    transcribe: async () => "human",
  })
  const alerts = new AlertWorker(policy, {})
  const { server } = createSupportServer({
    runtime: rt,
    store,
    alerts,
    keys: { site: key, gateway: key, operator: `${key}o` },
  })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  t.after(() => new Promise((r) => server.close(r)))
  const httpPort = server.address().port

  const { code } = await rt.issue({ accountId: "fastAcc", gameId: "fastGame", channel: "voice" })

  const proc = spawn(
    "python3",
    [
      "-c",
      `
import importlib.util, sys
from pathlib import Path
spec = importlib.util.spec_from_file_location("fastagi", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
conf = {"base_url": sys.argv[2], "gateway_key": sys.argv[3]}
srv = mod.SupportFastAGIServer(("127.0.0.1", 0), conf=conf, prompts_dir=Path(sys.argv[4]), tmp_dir=sys.argv[4], skip_manifest_check=True)
print(srv.server_address[1], flush=True)
srv.serve_forever()
`,
      FASTAGI_SCRIPT,
      `http://127.0.0.1:${httpPort}`,
      key,
      work,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  )
  t.after(() => proc.kill("SIGTERM"))

  const agiPort = await new Promise((resolvePort, reject) => {
    let out = ""
    proc.stdout.on("data", (d) => {
      out += d.toString()
      const line = out.trim().split("\n")[0]
      if (/^\d+$/.test(line)) resolvePort(Number(line))
    })
    proc.on("exit", (c) => reject(new Error(`FastAGI exited early: ${c}`)))
  })

  // 1. Happy path: welcome (2=he) -> DTMF code -> turn -> handoff -> internal elapsed seconds sent to /internal/voice/end
  const cmds = await runFastAgiSession(
    agiPort,
    ["agi_network_script: support", "agi_uniqueid: call.1001"],
    (cmd) => {
      if (cmd.startsWith("GET DATA ") && cmd.includes("/welcome")) {
        return "200 result=2"
      }
      if (cmd.startsWith("GET DATA ") && cmd.includes("/code")) {
        return `200 result=${code}`
      }
      if (cmd.startsWith("RECORD FILE ")) {
        const stem = cmd.split(" ")[2]
        writeFileSync(`${stem}.wav`, sampleWav())

        return "200 result=0 (dtmf)"
      }

      return "200 result=0"
    },
  )

  assert.ok(cmds.some((c) => c.startsWith("STREAM FILE ") && c.includes("/he/linked")))
  assert.ok(cmds.some((c) => c.startsWith("STREAM FILE ") && c.includes("/he/human")))

  // Verify FastAGI reported /internal/voice/end automatically (session closed without CDR(billsec)!)
  await new Promise((r) => setTimeout(r, 150))
  const sess = policy.db.prepare("SELECT state FROM sessions WHERE account='fastAcc'").get()
  assert.equal(sess.state, "closed")

  // 2. Outage path: stop HTTP server and verify FastAGI plays localized Hebrew fallback prompt (/he/human)
  await new Promise((r) => server.close(r))
  const outageCmds = await runFastAgiSession(
    agiPort,
    ["agi_network_script: support", "agi_uniqueid: call.1002"],
    (cmd) => {
      if (cmd.startsWith("GET DATA ") && cmd.includes("/welcome")) {
        return "200 result=2"
      }
      if (cmd.startsWith("GET DATA ") && cmd.includes("/code")) {
        return "200 result=0000000000"
      }

      return "200 result=0"
    },
  )
  assert.ok(
    outageCmds.some((c) => c.startsWith("STREAM FILE ") && c.includes("/he/human")),
  )
})

test("support-fastagi.py: verify_manifest validates all 40 prompts and caller mode supports begin-caller and * return-to-game", async (t) => {
  const work = mkdtempSync(join(tmpdir(), "tas-fastagi-caller-"))
  t.after(() => rmSync(work, { recursive: true, force: true }))

  const prompts = JSON.parse(readFileSync(PROMPTS_JSON, "utf8"))
  const manifestFiles = []
  const wav = sampleWav()
  const sha = createHash("sha256").update(wav).digest("hex")
  for (const lang of ["en", "he"]) {
    mkdirSync(join(work, lang), { recursive: true })
    for (const topic of Object.keys(prompts[lang])) {
      writeFileSync(join(work, lang, `${topic}.wav`), wav)
      manifestFiles.push({ lang, topic, sha256: sha, transcript: prompts[lang][topic], text: prompts[lang][topic] })
    }
  }
  writeFileSync(
    join(work, "review-manifest.json"),
    JSON.stringify({ approved: true, files: manifestFiles }, null, 2),
  )

  const verified = execFileSync(
    "python3",
    [
      "-c",
      `
import importlib.util, sys
from pathlib import Path
spec = importlib.util.spec_from_file_location("fastagi", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
assert mod.verify_manifest(Path(sys.argv[2])) is True
print("MANIFEST_OK")
`,
      FASTAGI_SCRIPT,
      work,
    ],
    { encoding: "utf8" },
  )
  assert.equal(verified.trim(), "MANIFEST_OK")

  const seen = []
  const mockSupport = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"))
    seen.push({ path: req.url, body })
    res.setHeader("content-type", "application/json")
    if (req.url === "/internal/voice/begin-caller") {
      res.end(JSON.stringify({ ok: true, deadline: Date.now() + 600_000 }))
    } else if (req.url === "/internal/voice/end") {
      res.end(JSON.stringify({ ok: true }))
    } else {
      res.end(JSON.stringify({ topic: "extra_verify", handoff: false }))
    }
  })
  await new Promise((r) => mockSupport.listen(0, "127.0.0.1", r))
  t.after(() => new Promise((r) => mockSupport.close(r)))

  const key = "synthetic-fastagi-key-01234567890123456789"
  const proc = spawn(
    "python3",
    [
      "-c",
      `
import importlib.util, sys
from pathlib import Path
spec = importlib.util.spec_from_file_location("fastagi", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
conf = {"base_url": sys.argv[2], "gateway_key": sys.argv[3]}
srv = mod.SupportFastAGIServer(("127.0.0.1", 0), conf=conf, prompts_dir=Path(sys.argv[4]), tmp_dir=sys.argv[4], skip_manifest_check=False)
print(srv.server_address[1], flush=True)
srv.serve_forever()
`,
      FASTAGI_SCRIPT,
      `http://127.0.0.1:${mockSupport.address().port}`,
      key,
      work,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  )
  t.after(() => proc.kill("SIGTERM"))

  const agiPort = await new Promise((resolvePort, reject) => {
    let out = ""
    proc.stdout.on("data", (d) => {
      out += d.toString()
      const line = out.trim().split("\n")[0]
      if (/^\d+$/.test(line)) resolvePort(Number(line))
    })
    proc.on("exit", (c) => reject(new Error(`FastAGI exited early: ${c}`)))
  })

  const cmds = await runFastAgiSession(
    agiPort,
    [
      "agi_network_script: caller",
      "agi_uniqueid: call.caller.1",
      "agi_callerid: +442079460002",
      "agi_callingpres: 0",
    ],
    (cmd) => {
      if (cmd.startsWith("GET DATA ") && cmd.includes("/lang_select")) {
        return "200 result=2"
      }
      if (cmd.startsWith("STREAM FILE ") && cmd.includes("/he/support_greeting")) {
        return "200 result=42"
      }
      return "200 result=0"
    },
  )

  assert.equal(seen[0].path, "/internal/voice/begin-caller")
  assert.deepEqual(seen[0].body, {
    actor: "call.caller.1",
    caller: "+442079460002",
    lang: "he",
  })
  assert.ok(seen.some((e) => e.path === "/internal/voice/end"))
  assert.ok(cmds.some((c) => c.includes("/he/return_to_game")))
  assert.ok(cmds.includes("SET VARIABLE TAS_RETURN_TO_GAME 1"))
})
