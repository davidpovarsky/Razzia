#!/usr/bin/env python3
import argparse,datetime,hashlib,json,os,pathlib,shutil,socket,subprocess,time

ROOT=pathlib.Path('/mnt/development/projects/tadazz-home-cover-design-494bee86-20261210')
EVIDENCE=pathlib.Path('/mnt/development/projects/tadazz-home-cover-evidence-494bee86-20261210')
UNIT='tadazz-home-cover-494bee86-v1.service'
FIXED_CGROUP='/system.slice/'+UNIT
BINDING=EVIDENCE/'harness-prep-v1/SOURCE_BINDING.json'
NODE='/opt/nodejs/bin/node'
RUN=EVIDENCE/'native-runtime-v1'
LIMIT=128*1024*1024

def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def sha(p):return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def run(argv):return subprocess.run(argv,capture_output=True,text=True,check=False)
def write(p,d):
 p=pathlib.Path(p);assert not p.exists(),str(p)
 p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(d,indent=2)+'\n')
def checkpoint(p,d):
 p=pathlib.Path(p);tmp=p.with_suffix(p.suffix+'.tmp')
 tmp.write_text(json.dumps(d,indent=2)+'\n');tmp.replace(p)
def unit_state():
 p=run(['systemctl','show',UNIT,'--property=LoadState,ActiveState,SubState,MainPID,ControlPID,ControlGroup,InvocationID,ExecMainStatus,Result,RuntimeMaxUSec,TimeoutStopUSec,MemoryMax,MemorySwapMax,CPUQuotaPerSecUSec,TasksMax,KillMode,PrivateNetwork,NoNewPrivileges'])
 return dict(line.split('=',1) for line in p.stdout.splitlines() if '=' in line)
def identity(pid):
 p=pathlib.Path('/proc')/str(pid)
 try:
  fields=(p/'stat').read_text().rsplit(')',1)[1].split()
  return {'pid':int(pid),'start_ticks':int(fields[19]),'cmdline':(p/'cmdline').read_bytes().replace(b'\0',b' ').decode(errors='replace')[:1024],'cgroup':(p/'cgroup').read_text().strip(),'network_namespace':os.readlink(p/'ns/net')}
 except (OSError,ProcessLookupError,IndexError,ValueError):return None
def cgroup_pids():
 p=pathlib.Path('/sys/fs/cgroup'+FIXED_CGROUP)
 if not p.exists():return []
 ids=set()
 for q in [p/'cgroup.procs',*p.glob('*/cgroup.procs')]:
  try:ids.update(int(x) for x in q.read_text().split())
  except OSError:pass
 return sorted(ids)
def remember(known):
 for pid in cgroup_pids():
  found=identity(pid)
  if found:known[str(pid)+':'+str(found['start_ticks'])]=found
 checkpoint(RUN/'SEEN_IDENTITIES.json',{'at':now(),'fixed_cgroup':FIXED_CGROUP,'identities':list(known.values())})
def verify():
 b=json.loads(BINDING.read_text())
 assert run(['git','-C',str(ROOT),'rev-parse','HEAD']).stdout.strip()==b['head']
 assert run(['git','-C',str(ROOT),'status','--porcelain']).stdout.strip()==''
 for x in b['pins']:
  p=pathlib.Path(x['path']);assert p.stat().st_size==x['bytes'] and sha(p)==x['sha256'],x['path']
 return b
def usage():
 if not RUN.exists():return 0
 return sum(p.stat().st_size for p in RUN.rglob('*') if p.is_file())
def report_port():
 for name in ['RESULT.json','progress.json']:
  try:return json.loads((RUN/'browser'/name).read_text()).get('port')
  except (OSError,ValueError):pass
 return None
def namespace_holders(namespace):
 found=[]
 if not namespace:return found
 for p in pathlib.Path('/proc').iterdir():
  if not p.name.isdigit():continue
  try:
   if os.readlink(p/'ns/net')==namespace:found.append(int(p.name))
  except OSError:pass
 return found
def capture():
 started=json.loads((RUN/'BODY_STARTED.json').read_text())
 seen=json.loads((RUN/'SEEN_IDENTITIES.json').read_text())['identities']
 dispatch=json.loads((RUN/'DISPATCH.json').read_text())
 expected_invocation=started['unit'].get('InvocationID')
 assert expected_invocation
 if dispatch['unit'].get('InvocationID'):assert dispatch['unit']['InvocationID']==expected_invocation
 probes=[]
 for _ in range(2):
  state=unit_state();current_invocation=state.get('InvocationID')
  known=[]
  for original in seen:
   actual=identity(original['pid'])
   known.append({'original':original,'actual':actual,'original_identity_absent':actual is None or actual['start_ticks']!=original['start_ticks']})
  holders=namespace_holders(started['identity']['network_namespace'])
  probes.append({'at':now(),'unit':state,'same_or_removed_invocation':not current_invocation or current_invocation==expected_invocation,'fixed_cgroup':FIXED_CGROUP,'fixed_cgroup_exists':pathlib.Path('/sys/fs/cgroup'+FIXED_CGROUP).exists(),'cgroup_pids':cgroup_pids(),'known_identities':known,'network_namespace':started['identity']['network_namespace'],'namespace_holders':holders,'port':report_port(),'output_bytes':usage()})
  time.sleep(1.2)
 ok=all(x['same_or_removed_invocation'] and x['unit'].get('MainPID','0')=='0' and x['unit'].get('ControlPID','0')=='0' and not x['cgroup_pids'] and not x['fixed_cgroup_exists'] and all(k['original_identity_absent'] for k in x['known_identities']) and not x['namespace_holders'] for x in probes)
 receipt={'status':'PHYSICALLY_CLOSED' if ok else 'NOT_CLOSED','unit':UNIT,'invocation':expected_invocation,'probes':probes,'acceptance_inferred':False,'port_probe_scope':'owned private network namespace removed; internal port closure recorded separately when controller completed'}
 write(RUN/'PHYSICAL_CLOSURE.json',receipt)
 print(json.dumps({'receipt':str(RUN/'PHYSICAL_CLOSURE.json'),'sha256':sha(RUN/'PHYSICAL_CLOSURE.json'),'status':receipt['status']}))
 return 0 if ok else 1
p=argparse.ArgumentParser();p.add_argument('action',choices=['plan','launch','body','capture']);p.add_argument('--grant',default='')
a=p.parse_args()
if a.action=='capture':raise SystemExit(capture())
if a.action=='body':
 own=identity(os.getpid());assert own and own['cgroup'].split(':')[-1]==FIXED_CGROUP
 state=unit_state();assert state.get('ControlGroup')==FIXED_CGROUP and state.get('InvocationID')
 write(RUN/'BODY_STARTED.json',{'at':now(),'identity':own,'unit':state,'fixed_cgroup':FIXED_CGROUP})
 expected={'RuntimeMaxUSec':'55s','TimeoutStopUSec':'5s','MemoryMax':'2147483648','MemorySwapMax':'0','CPUQuotaPerSecUSec':'1s','TasksMax':'512','KillMode':'control-group','PrivateNetwork':'yes','NoNewPrivileges':'yes'}
 assert all(state.get(k)==v for k,v in expected.items()),{'expected':expected,'actual':state}
 known={str(own['pid'])+':'+str(own['start_ticks']):own};remember(known)
b=verify()
if a.action=='plan':
 print(json.dumps({'status':'PREFLIGHT_ONLY_PASS','head':b['head'],'pins':len(b['pins']),'unit':unit_state(),'work_seconds':50,'runtime_seconds':55,'stop_seconds':5,'memory_bytes':2147483648,'cpu_quota':'100%','tasks_max':512,'browser_started':False}));raise SystemExit()
if a.action=='launch':
 assert a.grant,'Explicit current coordination grant ID is required'
 assert not RUN.exists(),'Single use; retain previous results'
 state=unit_state();assert state.get('LoadState')=='not-found' and state.get('MainPID','0')=='0',state
 assert not pathlib.Path('/sys/fs/cgroup'+FIXED_CGROUP).exists()
 mem=int(next(x.split()[1] for x in pathlib.Path('/proc/meminfo').read_text().splitlines() if x.startswith('MemAvailable:')))*1024
 disk=shutil.disk_usage(ROOT).free
 assert mem>=4*1024**3 and disk>=3*1024**3,(mem,disk)
 RUN.mkdir()
 write(RUN/'ADMISSION.json',{'at':now(),'grant':a.grant,'head':b['head'],'binding_sha256':sha(BINDING),'memory_available':mem,'disk_free':disk,'unit_before':state,'matrix':b['matrix'],'standing_services_not_modified':True})
 cmd=['systemd-run','--unit='+UNIT,'--property=MemoryMax=2G','--property=MemorySwapMax=0','--property=CPUQuota=100%','--property=TasksMax=512','--property=RuntimeMaxSec=55','--property=TimeoutStopSec=5','--property=KillMode=control-group','--property=PrivateNetwork=yes','--property=NoNewPrivileges=yes','--property=WorkingDirectory='+str(ROOT),'--setenv=PLAYWRIGHT_BROWSERS_PATH=/mnt/development/tooling/tadazz/ms-playwright','--setenv=PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1','/usr/bin/python3',str(pathlib.Path(__file__).resolve()),'body']
 r=run(cmd);write(RUN/'DISPATCH.json',{'command':cmd,'exit':r.returncode,'stdout':r.stdout,'stderr':r.stderr,'unit':unit_state()})
 print(json.dumps({'exit':r.returncode,'unit':unit_state(),'evidence':str(RUN)}));raise SystemExit(r.returncode)
if a.action=='body':
 started=time.monotonic()
 argv=[NODE,str(ROOT/'extensions/qa/home-covers-20261210/native-check.mjs'),'source='+str(ROOT),'output='+str(RUN/'browser'),'binding='+str(BINDING)]
 with (RUN/'runtime.log').open('w') as log:
  child=subprocess.Popen(argv,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT)
  write(RUN/'CHILD_STARTED.json',{'at':now(),'pid':child.pid,'identity':identity(child.pid),'command':argv})
  forced=[]
  while child.poll() is None:
   remember(known)
   if usage()>LIMIT or time.monotonic()-started>51:
    forced.append('SIGTERM');child.terminate()
    try:child.wait(timeout=2)
    except subprocess.TimeoutExpired:forced.append('SIGKILL');child.kill();child.wait(timeout=1)
    break
   time.sleep(.1)
 remember(known)
 port=report_port();port_closed=None
 if port:
  sock=socket.socket();sock.settimeout(.5)
  try:code=sock.connect_ex(('127.0.0.1',port));port_closed=code!=0
  finally:sock.close()
 write(RUN/'INTERNAL_PORT_PROBE.json',{'at':now(),'namespace':own['network_namespace'],'port':port,'closed':port_closed,'observed_after_node_exit':True})
 write(RUN/'PROCESS_RESULT.json',{'exit':child.returncode,'elapsed_seconds':time.monotonic()-started,'forced_signals':forced,'output_bytes':usage(),'source_head':b['head']})
 raise SystemExit(child.returncode or (1 if forced else 0))
