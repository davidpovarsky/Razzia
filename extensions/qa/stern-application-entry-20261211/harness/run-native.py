#!/usr/bin/env python3
"""One finite local native rendering job. Monitors only its own descendant group."""
import json, os, signal, subprocess, sys, time
from pathlib import Path
before,after,head,out,fixture,runner=sys.argv[1:]
output=Path(out);output.parent.mkdir(parents=True,exist_ok=True)
log=output.parent/(output.name+".log")
env=os.environ.copy()
env["PLAYWRIGHT_BROWSERS_PATH"]="/mnt/development/tooling/tadazz/ms-playwright"
env["NODE_OPTIONS"]="--max-old-space-size=640"
command=["/usr/local/bin/node",runner,before,after,head,out,fixture]
start=time.monotonic();peak=0;reason=None
with log.open("w") as handle:
 process=subprocess.Popen(command,stdout=handle,stderr=subprocess.STDOUT,env=env,start_new_session=True)
 try:
  while process.poll() is None:
   own_rss=0
   for proc in Path("/proc").iterdir():
    if not proc.name.isdigit():continue
    try:
     fields=(proc/"stat").read_text().rsplit(")",1)[1].split()
     if int(fields[2])==process.pid:
      own_rss+=int(fields[21])*os.sysconf("SC_PAGE_SIZE")
    except (OSError,ValueError,IndexError):continue
   peak=max(peak,own_rss)
   total=sum(p.stat().st_size for p in output.rglob("*") if p.is_file()) if output.exists() else 0
   if time.monotonic()-start>240:reason="240 second process deadline"
   elif own_rss>2*1024**3:reason="2 GiB owned process memory budget"
   elif total>150*1024**2:reason="150 MiB evidence budget"
   if reason:
    os.killpg(process.pid,signal.SIGTERM)
    try:process.wait(timeout=5)
    except subprocess.TimeoutExpired:os.killpg(process.pid,signal.SIGKILL)
    break
   time.sleep(1)
 finally:
  if process.poll() is None:
   os.killpg(process.pid,signal.SIGTERM)
   try:process.wait(timeout=5)
   except subprocess.TimeoutExpired:os.killpg(process.pid,signal.SIGKILL)
report={"command":command,"elapsedSeconds":round(time.monotonic()-start,3),"peakOwnedRssBytes":peak,"budgetStop":reason,"returncode":process.wait(),"log":str(log),"output":str(output)}
(output.parent/(output.name+"-RESOURCE_REPORT.json")).write_text(json.dumps(report,indent=2)+"\n")
print(json.dumps(report))
sys.exit(0 if report["returncode"]==0 and not reason else 1)
