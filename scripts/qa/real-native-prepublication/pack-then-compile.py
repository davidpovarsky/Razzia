from pathlib import Path
import datetime,hashlib,json,os,shutil,socket,subprocess,time,sys
from common import HERE,read,controls,verify_source,verify_inputs
from receiver_support import verify_decoder
out=Path(sys.argv[1]).resolve()
admission=read(HERE/"plan.json")
assert admission["enabled"] is True, "HELD source proposal"
prepared=json.loads((out/"PREPARED_PLAN.json").read_text())
script=HERE/"compile-two.py"
assert hashlib.sha256(script.read_bytes()).hexdigest()==admission["compileControllerSha256"]
assert os.geteuid()==0
assert not (out/"COMPILE_PLAN.json").exists() and not (out/"COMPILE_RECEIPT.json").exists()
assert not (out/"PACK_RECEIPT.json").exists()
source=Path(prepared["sourceRoot"]);candidate=Path(prepared["candidateSourceRoot"])
assert subprocess.check_output(["git","-c","safe.directory="+str(source),"rev-parse","HEAD"],cwd=source,text=True).strip()==prepared["sourceHead"]
assert subprocess.check_output(["git","-c","safe.directory="+str(source),"rev-parse","HEAD"],cwd=candidate,text=True).strip()==prepared["candidateCommit"]
assert not subprocess.check_output(["git","-c","safe.directory="+str(candidate),"status","--porcelain"],cwd=candidate,text=True)
store=Path(prepared["store"])
assert not [p for p in store.glob("*/jobs/*/request.json") if not (p.parent/"result.json").exists()]
for item in prepared["packages"]:
 assert not Path(item["path"]).exists() and not Path(item["job"]).exists()
ram=int(next(x.split()[1] for x in Path("/proc/meminfo").read_text().splitlines() if x.startswith("MemAvailable:")))*1024
assert ram>=3*1024**3 and shutil.disk_usage(out).free>=2*1024**3
for port in (45430,45431):
 with socket.socket() as s:
  s.settimeout(.2);assert s.connect_ex(("127.0.0.1",port))!=0
for proc in Path("/proc").iterdir():
 if not proc.name.isdigit():continue
 try:exe=Path(os.readlink(proc/"exe")).name.lower()
 except OSError:continue
 assert not any(x in exe for x in ("chrome","chromium","webkit","minibrowser")),str(proc)
dep=json.loads((out/"DEPENDENCY_PREFLIGHT.json").read_text())
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
for pin in dep["pins"]:assert sha(source/pin["path"])==pin["sha256"],pin["path"]
receiver=prepared["receiver"]
verify_source(source);verify_inputs(receiver["inputManifest"],receiver["inputManifestSha256"]);verify_decoder(receiver["decoderAttestation"],receiver["decoderAttestationSha256"])
started=time.monotonic()
receipt={"atUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"candidateCommit":prepared["candidateCommit"],"parentUnit":prepared["unit"],"runtimeAdmissionSha256":sha(HERE/"plan.json"),"packages":[],"passed":False,"officialPacker":True,"noBrowser":True}
try:
 for item in prepared["packages"]:
  log=out/(item["id"]+"-pack.log")
  with log.open("x") as output:
   result=subprocess.run(item["command"],cwd=source,env={**os.environ,"NODE_OPTIONS":"--max-old-space-size=512"},stdout=output,stderr=subprocess.STDOUT,timeout=25)
  row={"id":item["id"],"command":item["command"],"returnCode":result.returncode,"log":str(log),"logSha256":sha(log)}
  receipt["packages"].append(row)
  assert result.returncode==0,"Official package authoring pack failed"
  archive=Path(item["path"])
  row.update(bytes=archive.stat().st_size,sha256=sha(archive))
  item.update(bytes=row["bytes"],sha256=row["sha256"])
 for pin in dep["pins"]:assert sha(source/pin["path"])==pin["sha256"],pin["path"]
 receipt["passed"]=True
except BaseException as error:
 receipt["error"]=repr(error)
 raise
finally:
 receipt["seconds"]=round(time.monotonic()-started,3)
 (out/"PACK_RECEIPT.json").write_text(json.dumps(receipt,indent=2)+"\n")
prepared["packReceiptSha256"]=sha(out/"PACK_RECEIPT.json")
prepared["serialAdmissionSha256"]=sha(HERE/"plan.json")
(out/"COMPILE_PLAN.json").write_text(json.dumps(prepared,indent=2)+"\n")
# Preserve the systemd MainPID identity required by the unchanged root controller.
os.execv("/usr/bin/python3",["/usr/bin/python3","-B",str(script),str(out)])
