#!/usr/bin/env python3
import json,os,signal,subprocess,sys,time,shutil,socket,urllib.parse
from pathlib import Path
mode,source,sha,out,runner,*extra=sys.argv[1:]
output=Path(out);output.parent.mkdir(parents=True,exist_ok=True)
assert not output.exists(),"Fresh output required"
available=int(next(l.split()[1] for l in Path("/proc/meminfo").read_text().splitlines() if l.startswith("MemAvailable:")))*1024
assert available>=3*1024**3,"Measured available memory below 3 GiB"
disk_free=shutil.disk_usage(output.parent).free
assert disk_free>=2*1024**3,"Measured free disk below 2 GiB"
known_ports=[45430]
def probe_ports(ports):
 result=[]
 for port in sorted(set(ports)):
  with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as s:
   s.settimeout(.25)
   result.append({"port":port,"closed":s.connect_ex(("127.0.0.1",port))!=0})
 return result
initial_ports=probe_ports(known_ports)
assert all(x["closed"] for x in initial_ports),"Owned port is already in use"
log=output.parent/(output.name+".log")
env=os.environ.copy();env["PLAYWRIGHT_BROWSERS_PATH"]=os.environ["TADAZZ_NATIVE_BROWSER_CACHE"];env["NODE_OPTIONS"]="--max-old-space-size=512"
command=[os.environ["TADAZZ_NATIVE_NODE"],runner,mode,source,sha,out,*extra]
start=time.monotonic();peak=0;reason=None;owned={};cleanup_signals=[]
def snapshot():
 table={}
 for p in Path("/proc").iterdir():
  if not p.name.isdigit():continue
  try:
   f=(p/"stat").read_text().rsplit(")",1)[1].split()
   table[int(p.name)]={"ppid":int(f[1]),"group":int(f[2]),"start":int(f[19]),"rss":int(f[21])*os.sysconf("SC_PAGE_SIZE"),"state":f[0]}
  except (OSError,ValueError,IndexError):pass
 return table
def discover(pid,table):
 result={pid};change=True
 while change:
  prior=len(result)
  result.update(p for p,f in table.items() if f["ppid"] in result or f["group"]==pid)
  change=len(result)>prior
 return result
def remember(table):
 for pid in discover(process.pid,table):
  if pid in table:owned.setdefault(pid,table[pid]["start"])
def survivors():
 table=snapshot()
 return [pid for pid,identity in owned.items() if pid in table and table[pid]["start"]==identity]
def terminate_owned(sig):
 current=snapshot()
 for pid,identity in list(owned.items()):
  if pid in current and current[pid]["start"]==identity:
   try:
    os.kill(pid,sig)
    cleanup_signals.append({"pid":pid,"start":identity,"signal":sig.name})
   except ProcessLookupError:pass
def grace(seconds):
 deadline=time.monotonic()+seconds
 while survivors() and time.monotonic()<deadline:
  process.poll()
  time.sleep(.1)
with log.open("w") as handle:
 process=subprocess.Popen(command,cwd=source,stdout=handle,stderr=subprocess.STDOUT,env=env,start_new_session=True)
 try:
  while process.poll() is None:
   table=snapshot();remember(table)
   rss=sum(f["rss"] for pid,f in table.items() if pid in owned and owned[pid]==f["start"])
   peak=max(peak,rss)
   total=sum(p.stat().st_size for p in output.rglob("*") if p.is_file()) if output.exists() else 0
   if time.monotonic()-start>150:reason="150 second process deadline"
   elif rss>1024**3:reason="1 GiB owned-process RSS budget"
   elif total+log.stat().st_size>80*1024**2:reason="80 MiB output budget"
   elif shutil.disk_usage(output.parent).free<1024**3:reason="1 GiB remaining disk floor"
   if reason:break
   time.sleep(.5)
 finally:
  remember(snapshot())
  process.poll()
  if process.returncode is not None:grace(2)
  if survivors():
   if reason is None:reason="Owned processes required forced cleanup"
   terminate_owned(signal.SIGTERM)
   grace(4)
  if survivors():
   terminate_owned(signal.SIGKILL)
   grace(2)
remaining=survivors()
try:returncode=process.wait(timeout=1)
except subprocess.TimeoutExpired:returncode=None
ports=list(known_ports)
endpoint_file=output/"RUNTIME_ENDPOINTS.json"
if endpoint_file.exists():
 for value in json.loads(endpoint_file.read_text()).values():
  if isinstance(value,str):
   port=urllib.parse.urlparse(value).port
   if port:ports.append(port)
closure_ports=[probe_ports(ports)]
time.sleep(.2)
closure_ports.append(probe_ports(ports))
normal_closure=not remaining and not cleanup_signals and all(x["closed"] for rows in closure_ports for x in rows)
report={"command":command,"initialAvailableBytes":available,"initialFreeDiskBytes":disk_free,"finalFreeDiskBytes":shutil.disk_usage(output.parent).free,"elapsedSeconds":round(time.monotonic()-start,3),"peakOwnedRssBytes":peak,"budgetStop":reason,"returncode":returncode,"ownedPidStartIdentities":[{"pid":p,"start":s} for p,s in sorted(owned.items())],"remainingOwnedPids":remaining,"cleanupSignals":cleanup_signals,"initialPorts":initial_ports,"closurePortProbes":closure_ports,"normalClosure":normal_closure,"log":str(log),"output":str(output)}
(output.parent/(output.name+"-RESOURCE_REPORT.json")).write_text(json.dumps(report,indent=2)+"\n")
print(json.dumps(report))
sys.exit(0 if returncode==0 and not reason and normal_closure else 1)
