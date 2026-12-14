import datetime,hashlib,json,os,re,signal,subprocess,time
from pathlib import Path
out=Path(__file__).resolve().parent
plan=json.loads((out/"COMPILE_PLAN.json").read_text())
source=Path(plan["sourceRoot"]);candidate=Path(plan["candidateSourceRoot"]);store=Path(plan["store"])
preflight=json.loads((out/"DEPENDENCY_PREFLIGHT.json").read_text())
locator=json.loads(Path("/mnt/development/projects/agent-evidence/tadazz-design-recovery-a98c060f/original-packages/native-runtime-handoff.json").read_text())
pins=json.loads(Path(locator["currentSdkParityReceipt"]).read_text())["checks"]
start=time.monotonic();worker=None;owned={};peak=0
receipt={"startedUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"candidateCommit":plan["candidateCommit"],"compilerSource":str(source),"scope":"official guarded package builder only; no API, install, browser, account, or production acceptance","packages":[],"childUnits":owned,"passed":False}
sha=lambda data:hashlib.sha256(data).hexdigest()
def save():
 receipt["elapsedSeconds"]=round(time.monotonic()-start,3)
 receipt["peakCombinedOwnedMemoryBytes"]=peak
 (out/"COMPILE_RECEIPT.json").write_text(json.dumps(receipt,indent=2)+"\n")
def identity(pid):
 try:return {"pid":int(pid),"starttime":(Path("/proc")/str(pid)/"stat").read_text().rsplit(")",1)[1].split()[19]}
 except (FileNotFoundError,ProcessLookupError):return None
def state(unit):
 fields=["MainPID","ActiveState","SubState","ControlGroup","MemoryMax","MemoryCurrent","MemoryPeak","TasksMax","RuntimeMaxUSec","PrivateNetwork","NoNewPrivileges","User","RootDirectory"]
 r=subprocess.run(["systemctl","show",unit,*["--property="+x for x in fields]],text=True,capture_output=True,timeout=3)
 return dict(line.split("=",1) for line in r.stdout.splitlines() if "=" in line)
def memory(group):
 p=Path("/sys/fs/cgroup")/group.lstrip("/")/"memory.current"
 try:return int(p.read_text())
 except (FileNotFoundError,ValueError):return 0
def verify_inputs():
 assert subprocess.check_output(["git","rev-parse","HEAD"],cwd=source,text=True).strip()==plan["sourceHead"]
 assert subprocess.check_output(["git","rev-parse","HEAD"],cwd=candidate,text=True).strip()==plan["candidateCommit"]
 for p in pins:
  assert sha((source/p["path"]).read_bytes())==p["currentSha"]==sha((candidate/p["path"]).read_bytes()),p["path"]
 for p in preflight["pins"]:
  assert sha((source/p["path"]).read_bytes())==p["sha256"],p["path"]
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
     assert s["User"]=="nobody" and s["RootDirectory"].startswith(str(out/"compile-tmp")+"/tadazz-parity-builder-")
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
 verify_inputs()
 assert not pending(),"Other pending native compilation exists"
 ram=int(next(l.split()[1] for l in Path("/proc/meminfo").read_text().splitlines() if l.startswith("MemAvailable:")))*1024
 disk=os.statvfs(out);free=disk.f_bavail*disk.f_frsize
 assert ram>=3*1024**3 and free>=2*1024**3
 receipt["resourcesBefore"]={"availableRamBytes":ram,"freeDiskBytes":free}
 receipt["parentUnit"]=state(plan["unit"])
 assert receipt["parentUnit"]["PrivateNetwork"]=="yes" and receipt["parentUnit"]["MemoryMax"]=="1073741824"
 assert int(receipt["parentUnit"]["MainPID"])==os.getpid()
 (out/"compile-tmp").mkdir(exist_ok=False)
 env=dict(os.environ,PATH="/opt/nodejs/bin:/usr/bin:/bin",TMPDIR=str(out/"compile-tmp"))
 for item in plan["packages"]:
  assert not pending(),"Do not compile somebody else's pending job"
  assert time.monotonic()-start<75,"Insufficient remaining time for a new target"
  archive=Path(item["path"]);data=archive.read_bytes()
  assert sha(data)==item["sha256"]
  job=Path(item["job"])
  assert store in job.parents and not job.exists()
  job.mkdir(parents=True)
  os.link(archive,job/"source.tadazz")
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
  old=next(p for p in json.loads((out/"BASELINE_LOCATOR.json").read_text())["packages"] if p["id"]==item["id"])
  baseline=json.loads(Path(old["retainedNativeBundle"]).read_text())[item["id"]]
  actual=json.loads(bundle)[item["id"]]
  assert actual["js"]!=baseline["js"],"Expected lobby-copy JavaScript change absent"
  assert actual.get("assets")==baseline.get("assets"),"Unintended original asset output change"
  assert actual["css"]==baseline["css"],"Unintended CSS output change"
  row.update(passed=True,bundle=str(job/"bundle.json"),bundleSha256=sha(bundle),bundleBytes=len(bundle),proof=str(job/"qa-sandbox-proof.json"),proofSha256=sha((job/"qa-sandbox-proof.json").read_bytes()),nativeUnit=unit,jsChanged=True,assetsIdenticalToBaseline=True,cssIdenticalToBaseline=True,cssSha256=sha(actual["css"].encode()))
  save()
 verify_inputs()
 receipt["sourceAndDependencyPinsUnchanged"]=True
 receipt["passed"]=len(receipt["packages"])==3 and all(p["passed"] for p in receipt["packages"])
except Exception as error:
 receipt["error"]=str(error)
finally:
 signal.signal(signal.SIGTERM,signal.SIG_IGN);signal.signal(signal.SIGINT,signal.SIG_IGN)
 for unit,value in owned.items():
  s=state(unit)
  if s.get("ActiveState") in ["active","activating","deactivating"]:
   subprocess.run(["systemctl","stop",unit],capture_output=True,timeout=5)
  group=Path("/sys/fs/cgroup")/value["observed"]["ControlGroup"].lstrip("/")
  members=(group/"cgroup.procs").read_text().split() if (group/"cgroup.procs").exists() else []
  value["closed"]=not members and identity(value["identity"]["pid"])!=value["identity"]
  if not value["closed"]:receipt["passed"]=False
 if worker and worker.poll() is None:
  worker.terminate()
  try:worker.wait(timeout=3)
  except subprocess.TimeoutExpired:worker.kill();worker.wait(timeout=2)
 receipt["workerClosed"]=worker is None or worker.poll() is not None
 receipt["allObservedChildrenClosed"]=all(v["closed"] for v in owned.values())
 receipt["endedUtc"]=datetime.datetime.now(datetime.timezone.utc).isoformat()
 save()
 print(json.dumps({"passed":receipt["passed"],"receipt":str(out/"COMPILE_RECEIPT.json"),"error":receipt.get("error"),"packages":len(receipt["packages"])}),flush=True)
raise SystemExit(0 if receipt["passed"] else 1)
