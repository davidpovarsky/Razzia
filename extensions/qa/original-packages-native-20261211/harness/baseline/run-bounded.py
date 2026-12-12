#!/usr/bin/env python3
import json,os,signal,subprocess,sys,time,shutil
from pathlib import Path
mode,source,sha,out,runner,*extra=sys.argv[1:]
output=Path(out);output.parent.mkdir(parents=True,exist_ok=True)
assert not output.exists(),"Fresh output required"
available=int(next(l.split()[1] for l in Path("/proc/meminfo").read_text().splitlines() if l.startswith("MemAvailable:")))*1024
assert available>=3*1024**3,"Measured available memory below 3 GiB"
disk_free=shutil.disk_usage(output.parent).free
assert disk_free>=2*1024**3,"Measured free disk below 2 GiB"
log=output.parent/(output.name+".log")
env=os.environ.copy();env["PLAYWRIGHT_BROWSERS_PATH"]="/mnt/development/tooling/tadazz/ms-playwright";env["NODE_OPTIONS"]="--max-old-space-size=512"
command=["/usr/local/bin/node",runner,mode,source,sha,out,*extra]
start=time.monotonic();peak=0;reason=None;owned={}
def snapshot():
 table={}
 for p in Path("/proc").iterdir():
  if not p.name.isdigit():continue
  try:
   f=(p/"stat").read_text().rsplit(")",1)[1].split()
   table[int(p.name)]={"ppid":int(f[1]),"group":int(f[2]),"start":int(f[19]),"rss":int(f[21])*os.sysconf("SC_PAGE_SIZE")}
  except (OSError,ValueError,IndexError):pass
 return table
def discover(pid,table):
 result={pid};change=True
 while change:
  prior=len(result)
  result.update(p for p,f in table.items() if f["ppid"] in result or f["group"]==pid)
  change=len(result)>prior
 return result
def terminate_owned(sig):
 current=snapshot()
 for pid,identity in list(owned.items()):
  if pid in current and current[pid]["start"]==identity:
   try:os.kill(pid,sig)
   except ProcessLookupError:pass
with log.open("w") as handle:
 process=subprocess.Popen(command,stdout=handle,stderr=subprocess.STDOUT,env=env,start_new_session=True)
 try:
  while process.poll() is None:
   table=snapshot();pids=discover(process.pid,table)
   for pid in pids:
    if pid in table:owned[pid]=table[pid]["start"]
   rss=sum(f["rss"] for pid,f in table.items() if pid in owned and owned[pid]==f["start"])
   peak=max(peak,rss)
   total=sum(p.stat().st_size for p in output.rglob("*") if p.is_file()) if output.exists() else 0
   if time.monotonic()-start>150:reason="150 second process deadline"
   elif rss>1024**3:reason="1 GiB owned-process RSS budget"
   elif total+log.stat().st_size>80*1024**2:reason="80 MiB output budget"
   elif shutil.disk_usage(output.parent).free<1024**3:reason="1 GiB remaining disk floor"
   if reason:
    terminate_owned(signal.SIGTERM)
    try:process.wait(timeout=4)
    except subprocess.TimeoutExpired:terminate_owned(signal.SIGKILL)
    break
   time.sleep(.5)
 finally:
  if process.poll() is None:
   terminate_owned(signal.SIGTERM)
   try:process.wait(timeout=4)
   except subprocess.TimeoutExpired:terminate_owned(signal.SIGKILL)
table=snapshot();remaining=[pid for pid,identity in owned.items() if pid in table and table[pid]["start"]==identity]
report={"command":command,"initialAvailableBytes":available,"initialFreeDiskBytes":disk_free,"finalFreeDiskBytes":shutil.disk_usage(output.parent).free,"elapsedSeconds":round(time.monotonic()-start,3),"peakOwnedRssBytes":peak,"budgetStop":reason,"returncode":process.wait(),"remainingOwnedPids":remaining,"log":str(log),"output":str(output)}
(output.parent/(output.name+"-RESOURCE_REPORT.json")).write_text(json.dumps(report,indent=2)+"\n")
print(json.dumps(report))
sys.exit(0 if report["returncode"]==0 and not reason else 1)
