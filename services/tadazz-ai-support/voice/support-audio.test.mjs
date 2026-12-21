import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

function run(t, lines) {
  const folder = mkdtempSync(join(tmpdir(), "tas-reply-audio-"))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const header = [
    "import base64, importlib.util, os, pathlib, stat, struct, sys",
    "spec=importlib.util.spec_from_file_location('reply_audio',sys.argv[1])",
    "mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)",
    "root=pathlib.Path(sys.argv[2])",
    "pcm=b'\\0'*1600",
    "wav=b'RIFF'+struct.pack('<I',36+len(pcm))+b'WAVEfmt '+struct.pack('<IHHIIHH',16,1,1,8000,16000,2,16)+b'data'+struct.pack('<I',len(pcm))+pcm",
    "answer={'generated':True,'audio':{'mimeType':'audio/wav','data':base64.b64encode(wav).decode()}}",
  ]

  return execFileSync(
    "python3",
    [
      "-B",
      "-c",
      [...header, ...lines].join("\n"),
      fileURLToPath(new URL("./support-audio.py", import.meta.url)),
      folder,
    ],
    { encoding: "utf8", timeout: 3000, maxBuffer: 65536 },
  )
}

test("generated reply plays private per-call PCM and removes it immediately", (t) => {
  const output = run(t, [
    "class Fake:",
    " def cmd(self,command):",
    "  assert command.startswith('STREAM FILE ')",
    "  path=pathlib.Path(command.split(' ')[2]+'.wav')",
    "  assert path.parent==root and path.read_bytes()==wav",
    "  assert stat.S_IMODE(path.stat().st_mode)==0o600",
    "  return '200 result=0'",
    "result,stop=mod.play_response(Fake(),'he',answer,root)",
    "assert result=='200 result=0' and stop is False",
    "assert list(root.iterdir())==[]",
    "print('ok')",
  ])
  assert.equal(output.trim(), "ok")
})

test("hangup during generated playback still removes the temporary WAV", (t) => {
  const output = run(t, [
    "class Fake:",
    " def cmd(self,command): raise EOFError('synthetic hangup')",
    "try: mod.play_response(Fake(),'en',answer,root)",
    "except EOFError: pass",
    "else: raise AssertionError('hangup must propagate')",
    "assert list(root.iterdir())==[]",
    "print('ok')",
  ])
  assert.equal(output.trim(), "ok")
})

test("gateway rejects invalid encoding, foreign format, paths and oversized reply audio", (t) => {
  const output = run(t, [
    "bad=[{'mimeType':'audio/wav','data':'###'},",
    " {'mimeType':'audio/mp3','data':answer['audio']['data']},",
    " {'mimeType':'audio/wav','data':answer['audio']['data'],'path':'/tmp/other'},",
    " {'mimeType':'audio/wav','data':'A'*853393}]",
    "changed=bytearray(wav);struct.pack_into('<I',changed,24,16000)",
    "bad.append({'mimeType':'audio/wav','data':base64.b64encode(changed).decode()})",
    "for audio in bad:",
    " try: mod.decode_reply_audio({'generated':True,'audio':audio})",
    " except ValueError: pass",
    " else: raise AssertionError('malformed audio accepted')",
    "assert list(root.iterdir())==[]",
    "print('ok')",
  ])
  assert.equal(output.trim(), "ok")
})

test("legacy knowledge topic cannot choose a recorded answer; deterministic refusal remains available", (t) => {
  const output = run(t, [
    "class Fake:",
    " def __init__(self):self.topics=[]",
    " def prompt(self,lang,topic,escape_digits=''):",
    "  self.topics.append(topic);return '200 result=0'",
    "fake=Fake()",
    "_,stop=mod.play_response(fake,'he',{'topic':'phone'},root)",
    "assert stop is True and fake.topics==['human']",
    "_,stop=mod.play_response(fake,'he',{'topic':'scope'},root)",
    "assert stop is False and fake.topics==['human','scope']",
    "assert list(root.iterdir())==[]",
    "print('ok')",
  ])
  assert.equal(output.trim(), "ok")
})
