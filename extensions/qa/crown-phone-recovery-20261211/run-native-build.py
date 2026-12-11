from pathlib import Path
import os,sys,json,hashlib,subprocess,signal,time
w=Path("/mnt/development/projects/tadazz-design-big12-phone-recovery-20261211-a98c060f")
out=Path("/mnt/development/projects/tadazz-design-crown-public-evidence-a98c060f")
artifact=w/"extensions/dist/application-preview"
head="bfa62cdff0b226f8e1931746e9f07c68f340f1f3"
def git(*args):return subprocess.check_output(["git","-C",str(w),*args],text=True,timeout=12).strip()
assert git("rev-parse","HEAD")==head
assert git("status","--porcelain","--untracked-files=no")==""
available=int(next(x.split()[1] for x in Path("/proc/meminfo").read_text().splitlines() if x.startswith("MemAvailable:")))*1024
assert available>=3*1024**3
import shutil
assert shutil.disk_usage(w).free>1024**3
env=os.environ.copy();env["NODE_OPTIONS"]="--max-old-space-size=768"
cmd=["/usr/local/bin/node",str(w/"extensions/qa/build-application-preview.mjs")]
start=time.monotonic();peak=0;reason=None
with (out/"native-build-after.log").open("w") as log:
 proc=subprocess.Popen(cmd,cwd=w/"extensions",env=env,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
 while proc.poll() is None:
  rss=0
  for p in Path("/proc").iterdir():
   if not p.name.isdigit():continue
   try:
    fields=(p/"stat").read_text().rsplit(")",1)[1].split()
    if int(fields[2])==proc.pid:rss+=int(fields[21])*os.sysconf("SC_PAGE_SIZE")
   except (OSError,ValueError,IndexError):pass
  peak=max(peak,rss)
  size=sum(p.stat().st_size for p in artifact.rglob("*") if p.is_file()) if artifact.exists() else 0
  if rss>2*1024**3:reason="2GiB owned RSS"
  elif time.monotonic()-start>180:reason="180s finite build deadline"
  elif size>150*1024**2:reason="150MiB output bound"
  if reason:
   os.killpg(proc.pid,signal.SIGTERM)
   try:proc.wait(timeout=5)
   except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL)
   break
  time.sleep(.5)
report={"sourceCommit":head,"command":cmd,"seconds":round(time.monotonic()-start,3),"peakOwnedRssBytes":peak,"budgetStop":reason,"returncode":proc.wait(),"sourceHeadAfter":git("rev-parse","HEAD"),"trackedChangesAfter":git("diff","HEAD","--name-only").splitlines(),"artifactRoot":str(artifact)}
if proc.returncode == 0 and (artifact/"verification.json").exists():report["verification"]=json.loads((artifact/"verification.json").read_text())
(out/"native-build-resource-after.json").write_text(json.dumps(report,indent=2)+"\n")
print(json.dumps(report))
sys.exit(0 if report["returncode"]==0 and not reason else 1)
