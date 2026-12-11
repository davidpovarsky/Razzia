import datetime,hashlib,json,os,re,signal,subprocess,time,sys
from common import verify_source,verify_inputs
from receiver_support import verify_decoder
from pathlib import Path
import stat
out=Path(sys.argv[1]).resolve()
plan=json.loads((out/"COMPILE_PLAN.json").read_text())
source=Path(plan["sourceRoot"]);candidate=Path(plan["candidateSourceRoot"]);store=Path(plan["store"])
preflight=json.loads((out/"DEPENDENCY_PREFLIGHT.json").read_text())
pins=plan["compilerParityPins"]
start=time.monotonic();worker=None;owned={};peak=0
receipt={"startedUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"candidateCommit":plan["candidateCommit"],"compilerSource":str(source),"scope":"official guarded package builder only; no API, install, browser, account, or production acceptance","packages":[],"childUnits":owned,"passed":False}
sha=lambda data:hashlib.sha256(data).hexdigest()
def save():
 receipt["elapsedSeconds"]=round(time.monotonic()-start,3)
 receipt["peakCombinedOwnedMemoryBytes"]=peak
 p=out/"COMPILE_RECEIPT.json";tmp=out/("COMPILE_RECEIPT."+str(os.getpid())+".tmp")
 with tmp.open("x") as f:json.dump(receipt,f,indent=2);f.write("\n")
 os.replace(tmp,p)
def identity(pid):
 try:return {"pid":int(pid),"starttime":(Path("/proc")/str(pid)/"stat").read_text().rsplit(")",1)[1].split()[19]}
 except (FileNotFoundError,ProcessLookupError):return None
def state(unit):
 fields=["MainPID","ActiveState","SubState","ControlGroup","MemoryMax","MemoryCurrent","MemoryPeak","TasksMax","RuntimeMaxUSec","PrivateNetwork","NoNewPrivileges","User","RootDirectory","InvocationID"]
 r=subprocess.run(["systemctl","show",unit,*["--property="+x for x in fields]],text=True,capture_output=True,timeout=3)
 s=dict(line.split("=",1) for line in r.stdout.splitlines() if "=" in line)
 assert r.returncode in (0,1) and all(x in s for x in fields),"Incomplete child unit observation"
 return s
def memory(group):
 p=Path("/sys/fs/cgroup")/group.lstrip("/")/"memory.current"
 try:return int(p.read_text())
 except (FileNotFoundError,ValueError):return 0
def verify_current_inputs():
 assert subprocess.check_output(["git","-c","safe.directory="+str(source),"rev-parse","HEAD"],cwd=source,text=True).strip()==plan["sourceHead"]
 assert subprocess.check_output(["git","-c","safe.directory="+str(source),"rev-parse","HEAD"],cwd=candidate,text=True).strip()==plan["candidateCommit"]
 for p in pins:
  assert sha((source/p["path"]).read_bytes())==p["currentSha"]==sha((candidate/p["path"]).read_bytes()),p["path"]
 for p in preflight["pins"]:
  assert sha((source/p["path"]).read_bytes())==p["sha256"],p["path"]
 receiver=plan["receiver"];verify_source(source);verify_inputs(receiver["inputManifest"],receiver["inputManifestSha256"]);verify_decoder(receiver["decoderAttestation"],receiver["decoderAttestationSha256"])
def pending():
 return [p for p in store.glob("*/jobs/*/request.json") if not (p.parent/"result.json").exists()]
def observe():
 global peak
 if worker and worker.poll() is None:
  children=Path("/proc")/str(worker.pid)/"task"/str(worker.pid)/"children"
  for pid in children.read_text().split() if children.exists() else []:
   try:args=(Path("/proc")/pid/"cmdline").read_bytes().split(b"\0")
   except FileNotFoundError:continue
   if not args or Path(os.fsdecode(args[0])).name!="systemd-run":continue
   for arg in args:
    if not arg.startswith(b"--unit="):continue
    unit=os.fsdecode(arg).split("=",1)[1]
    unit=unit if unit.endswith(".service") else unit+".service"
    assert re.fullmatch(r"tadazz-parity-build-[a-f0-9]{32}\.service",unit)
    s=state(unit)
    if s.get("ActiveState")!="active" or not int(s.get("MainPID","0")):continue
    if unit not in owned:
     assert s["MemoryMax"]=="805306368" and s["TasksMax"]=="48"
     assert s["RuntimeMaxUSec"]=="45s" and s["PrivateNetwork"]=="yes" and s["NoNewPrivileges"]=="yes"
     assert s["User"]=="nobody" and s["RootDirectory"].startswith(str(Path(plan["compileTmp"]))+"/tadazz-parity-builder-")
     assert s["ControlGroup"].startswith("/system.slice/tadazz-parity-build-")
     owned[unit]={"observed":s,"identity":identity(s["MainPID"]),"spawnedBy":identity(worker.pid),"peakMemoryBytes":0}
    owned[unit]["peakMemoryBytes"]=max(owned[unit]["peakMemoryBytes"],memory(s["ControlGroup"]))
 total=memory(receipt["parentUnit"]["ControlGroup"])+sum(memory(v["observed"]["ControlGroup"]) for v in owned.values())
 peak=max(peak,total)
 assert total<=1073741824,"1 GiB combined owned-memory budget exceeded"
 assert time.monotonic()-start<130,"130 second internal deadline exceeded"
 fs=os.statvfs(out)
 assert fs.f_bavail*fs.f_frsize>=1024**3,"Remaining disk below1GiB"
 save()
def interrupt(sig,frame):raise RuntimeError("Owned canonical compile interrupted: "+str(sig))
for sig in [signal.SIGTERM,signal.SIGINT]:signal.signal(sig,interrupt)
try:
 assert os.geteuid()==0
 assert re.fullmatch(r"/mnt/development/projects/tadazz-external-parity-[a-z0-9-]+",str(source))
 assert source.resolve()==source and store==source/".parity-evidence/config/extensions/packages"
 verify_current_inputs()
 assert not pending(),"Other pending native compilation exists"
 ram=int(next(l.split()[1] for l in Path("/proc/meminfo").read_text().splitlines() if l.startswith("MemAvailable:")))*1024
 disk=os.statvfs(out);free=disk.f_bavail*disk.f_frsize
 assert ram>=3*1024**3 and free>=2*1024**3
 receipt["resourcesBefore"]={"availableRamBytes":ram,"freeDiskBytes":free}
 receipt["parentUnit"]=state(plan["unit"])
 assert receipt["parentUnit"]["PrivateNetwork"]=="yes" and receipt["parentUnit"]["MemoryMax"]=="1073741824"
 assert int(receipt["parentUnit"]["MainPID"])==os.getpid()
 (Path(plan["compileTmp"])).mkdir(exist_ok=False)
 env=dict(os.environ,PATH=str(Path(plan["node"]).parent)+":/usr/bin:/bin",TMPDIR=str(Path(plan["compileTmp"])))
 for item in plan["packages"]:
  assert not pending(),"Do not compile somebody else's pending job"
  assert time.monotonic()-start<75,"Insufficient remaining time for a new target"
  archive=Path(item["path"]);data=archive.read_bytes()
  assert sha(data)==item["sha256"]
  job=Path(item["job"])
  assert store in job.parents and not job.exists()
  job.mkdir(parents=True)
  with archive.open("rb") as inp,(job/"source.tadazz").open("xb") as copy:copy.write(inp.read())
  assert (job/"source.tadazz").stat().st_nlink==1 and archive.stat().st_nlink==1
  (job/"source.tadazz").chmod(0o444)
  request={"uploadId":job.name,"sourceDigest":item["sha256"],"themes":[{"id":item["id"],"entry":"theme/src/entry.tsx"}]}
  (job/"request.json").write_text(json.dumps(request)+"\n")
  row={"id":item["id"],"version":item["version"],"sourceCommit":plan["candidateCommit"],"archive":str(archive),"archiveSha256":item["sha256"],"job":str(job),"passed":False}
  receipt["packages"].append(row);save()
  with (out/(item["id"]+"-worker.log")).open("w") as log:
   worker=subprocess.Popen(["/usr/bin/python3",str(source/"scripts/qa/package-build-worker-systemd.py"),"--source-root",str(source),"--store",str(store),"--watch-seconds","0"],cwd=source,env=env,stdout=log,stderr=subprocess.STDOUT)
   row["workerIdentity"]=identity(worker.pid)
   while worker.poll() is None:
    observe();time.sleep(.12)
   assert worker.returncode==0,"Native guarded worker process failed"
  proof=json.loads((job/"qa-sandbox-proof.json").read_text())
  unit=proof["unit"]+".service"
  assert unit in owned,"Actual child caps were not observed"
  assert proof["exitCode"]==0 and proof["sourceDigest"]==item["sha256"],proof.get("diagnostic")
  assert proof["readOnlySource"] and proof["privateRoot"] and proof["privateNetwork"]
  assert proof["uid"]==65534 and proof["memoryMax"]==805306368 and proof["runtimeMaxSeconds"]==45 and proof["tasksMax"]==48
  assert proof["sdkSha256"]==sha((candidate/"extensions/src/presentation/package-runtime/sdk.tsx").read_bytes())
  assert proof["builderSha256"]==sha((candidate/"extensions/qa/package-builder.ts").read_bytes())
  result=json.loads((job/"result.json").read_text())
  bundle=(job/"bundle.json").read_bytes()
  assert result["sourceDigest"]==item["sha256"] and result["mediaValidated"] is True and result["outputDigest"]==sha(bundle)
  baseline=next(p for p in plan["baselinePackages"] if p["id"]==item["id"])
  actual=json.loads(bundle)[item["id"]]
  if sha(actual["js"].encode())!=baseline["jsSha256"]:
   diagnostic={"kind":"FAILED_HISTORICAL_JS_PARITY_EVIDENCE","complete":False,"observedJsSha256":sha(actual["js"].encode()),"expectedJsSha256":baseline["jsSha256"],"observedBundleSha256":sha(bundle),"observedCssSha256":sha(actual["css"].encode()),"observedAssetsCanonicalSha256":sha(json.dumps(actual.get("assets"),sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()),"files":[],"applicationAcceptance":False}
   row["failedOutputEvidence"]=diagnostic
   try:
    save()
    observe()
    retained=out/(item["id"]+"-failed-output")
    retained.mkdir(mode=0o700)
    os.chown(retained,plan["receiver"]["uid"],plan["receiver"]["gid"])
    for name,maximum in [("result.json",65536),("bundle.json",8000000),("qa-sandbox-proof.json",65536)]:
     original=job/name;before=original.lstat()
     assert stat.S_ISREG(before.st_mode) and before.st_nlink==1 and before.st_size<=maximum,"Unexpected diagnostic source"
     data=original.read_bytes();after=original.lstat()
     assert (before.st_dev,before.st_ino,before.st_size,before.st_mtime_ns)==(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns) and len(data)==before.st_size,"Diagnostic source changed"
     if name=="bundle.json":assert data==bundle and sha(data)==result["outputDigest"]
     elif name=="result.json":assert json.loads(data)==result
     else:assert json.loads(data)==proof
     target=retained/name
     fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
     with os.fdopen(fd,"wb") as output:
      os.fchown(output.fileno(),plan["receiver"]["uid"],plan["receiver"]["gid"])
      output.write(data);output.flush();os.fsync(output.fileno())
     copied=target.lstat()
     assert stat.S_ISREG(copied.st_mode) and copied.st_nlink==1 and target.read_bytes()==data
     assert copied.st_uid==plan["receiver"]["uid"] and copied.st_gid==plan["receiver"]["gid"] and stat.S_IMODE(copied.st_mode)==0o600
     diagnostic["files"].append({"name":name,"path":str(target),"bytes":len(data),"sha256":sha(data),"sealerReadable":True})
    diagnostic["complete"]=True
    observe()
   except Exception as error:
    diagnostic["complete"]=False;diagnostic["retentionError"]=repr(error)
   try:save()
   except Exception as error:diagnostic["saveError"]=repr(error)
  assert sha(actual["js"].encode())==baseline["jsSha256"],"CSS-only edit unexpectedly changed compiled JavaScript"
  assert sha(json.dumps(actual.get("assets"),sort_keys=True,separators=(",",":"),ensure_ascii=False).encode())==baseline["assetsCanonicalSha256"],"Unintended original asset output change"
  assert sha(actual["css"].encode())!=baseline["cssSha256"],"Expected corrected CSS output change missing"
  row.update(passed=True,bundle=str(job/"bundle.json"),bundleSha256=sha(bundle),bundleBytes=len(bundle),proof=str(job/"qa-sandbox-proof.json"),proofSha256=sha((job/"qa-sandbox-proof.json").read_bytes()),nativeUnit=unit,jsIdenticalToBaseline=True,assetsIdenticalToBaseline=True,cssIdenticalToBaseline=False,cssSha256=sha(actual["css"].encode()))
  save()
 verify_current_inputs()
 receipt["sourceAndDependencyPinsUnchanged"]=True
 receipt["passed"]=len(receipt["packages"])==2 and all(p["passed"] for p in receipt["packages"])
except Exception as error:
 receipt["error"]=str(error)
finally:
 signal.signal(signal.SIGTERM,signal.SIG_IGN);signal.signal(signal.SIGINT,signal.SIG_IGN)
 receipt["cleanupErrors"]=[]
 for unit,value in owned.items():
  try:
   s=state(unit)
   if s.get("ActiveState") in ["active","activating","deactivating"]:
    receipt["forcedCleanup"]=True;receipt["passed"]=False
    assert s.get("InvocationID")==value["observed"]["InvocationID"],"Child ownership changed; no stop"
    receipt.setdefault("cleanupActions",[]).append({"unit":unit,"reason":"owned-child-active-after-worker","InvocationID":s["InvocationID"]})
    stopped=subprocess.run(["systemctl","stop",unit],capture_output=True,timeout=5)
    assert stopped.returncode==0,"Owned child stop failed"
   group=Path("/sys/fs/cgroup")/value["observed"]["ControlGroup"].lstrip("/")
   members=(group/"cgroup.procs").read_text().split() if (group/"cgroup.procs").exists() else []
   value["closed"]=not members and identity(value["identity"]["pid"])!=value["identity"]
   if not value["closed"]:receipt["passed"]=False
  except BaseException as error:
   value["closed"]=False;receipt["passed"]=False
   receipt["cleanupErrors"].append({"unit":unit,"error":repr(error)})
 if worker and worker.poll() is None:
  receipt["forcedCleanup"]=True;receipt["passed"]=False
  receipt.setdefault("cleanupActions",[]).append({"pid":worker.pid,"reason":"owned-worker-still-running"})
  try:
   assert identity(worker.pid)==row["workerIdentity"],"Worker ownership changed; no signal"
   worker.terminate()
   try:worker.wait(timeout=3)
   except subprocess.TimeoutExpired:
    assert identity(worker.pid)==row["workerIdentity"],"Worker ownership changed; no kill"
    worker.kill();worker.wait(timeout=2)
  except BaseException as error:receipt["cleanupErrors"].append({"worker":worker.pid,"error":repr(error)})
 receipt.setdefault("forcedCleanup",False)
 receipt["workerClosed"]=worker is None or worker.poll() is not None
 receipt["allObservedChildrenClosed"]=all(v["closed"] for v in owned.values())
 receipt["endedUtc"]=datetime.datetime.now(datetime.timezone.utc).isoformat()
 save()
 print(json.dumps({"passed":receipt["passed"],"receipt":str(out/"COMPILE_RECEIPT.json"),"error":receipt.get("error"),"packages":len(receipt["packages"])}),flush=True)
raise SystemExit(0 if receipt["passed"] else 1)
