#!/usr/bin/env python3
import argparse,os,pathlib,signal,socket,subprocess,time,urllib.request
from qa_settings import *
p=argparse.ArgumentParser();p.add_argument('--run',required=True);p.add_argument('--replace-owned',action='store_true');args=p.parse_args();require_owner()
run=run_directory(args.run);build=load(run/'build-receipt.json')
assert build['success'] and build['sourceStableExceptGeneratedManifest']
verify_source(load(run/'source-after.json'))
assert digest(run/'web/index.html')==build['candidateIndexSha256']
assert digest(run/'native/index.cjs')==build['nativeHostSha256']
assert digest(ROOT/'extensions/src/mcp-app/widget/dist/full-show-artifact.json')==build['widgetArtifactSha256']
active_path=QA/'current-active.json'
def process_owned(pid,expected_cwd):
 proc=pathlib.Path('/proc')/str(pid)
 if not (proc/'cmdline').exists():return False
 if (proc/'stat').read_text().split()[2]=='Z':return False
 env=(proc/'environ').read_bytes()
 if ('TADAZZ_QA_OWNER='+OWNER).encode()+b'\0' not in env:raise RuntimeError('PID not owned by this QA run')
 if (proc/'cwd').resolve()!=expected_cwd:raise RuntimeError('PID cwd changed')
 return True
def stop_owned(record):
 for key,cwd in [('backendPid',ROOT/'extensions'),('previewPid',ROOT/'packages/web')]:
  pid=record.get(key)
  if pid and process_owned(pid,cwd):os.kill(pid,signal.SIGTERM)
 deadline=time.monotonic()+10
 while any(record.get(k) and process_owned(record[k],c) for k,c in [('backendPid',ROOT/'extensions'),('previewPid',ROOT/'packages/web')]):
  if time.monotonic()>deadline:raise RuntimeError('Owned prior processes did not stop')
  time.sleep(.1)
if active_path.exists():
 old=load(active_path)
 if not args.replace_owned:raise RuntimeError('Prior runtime receipt exists; use --replace-owned after inspection')
 assert old.get('root')==str(ROOT) and old.get('owner')==OWNER
 stop_owned(old)
for port in [FRONT_PORT,BACK_PORT]:
 with socket.socket() as s:
  s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
  s.bind(('127.0.0.1',port))
env=environment(run);CONFIG.mkdir(parents=True,exist_ok=True)
record={'started':time.time(),'run':args.run,'root':str(ROOT),'owner':OWNER,'frontendPort':FRONT_PORT,'backendPort':BACK_PORT,
'output':str(run/'web'),'buildReceiptSha256':digest(run/'build-receipt.json'),'productionChanged':False,
'configPath':str(CONFIG),'success':False,'runtimeEndpoints':[]}
try:
 for name,argv,cwd,key in [
 ('backend',[NODE,'--import','tsx','qa/site-fixture-server.ts'],ROOT/'extensions','backendPid'),
 ('preview',[NODE,'--experimental-strip-types','node_modules/vite/bin/vite.js','preview','--config','../../extensions/site.vite.config.ts','--outDir',str(run/'web'),'--host','127.0.0.1','--port',str(FRONT_PORT),'--strictPort'],ROOT/'packages/web','previewPid')]:
  with (run/(name+'-runtime.log')).open('a') as log:
   proc=subprocess.Popen(argv,cwd=cwd,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
  record[key]=proc.pid;write_json(run/'runtime.json',record);write_json(active_path,record)
 def get(path):
  with urllib.request.urlopen('http://127.0.0.1:'+str(FRONT_PORT)+path,timeout=5) as response:return response.status,response.read()
 deadline=time.monotonic()+45
 while True:
  try:
   status,data=get('/api/health');assert status==200 and json.loads(data)=={'status':'ok'}
   break
  except Exception:
   if time.monotonic()>deadline:raise RuntimeError('Candidate health failed')
   time.sleep(.4)
 status,data=get('/');assert hashlib.sha256(data).hexdigest()==build['candidateIndexSha256']
 status,data=get('/api/auth/mode');assert json.loads(data)=={'accountsEnabled':True}
 for item in load(ROOT/'extensions/src/core/show-library/application-preview-build.json')['files']:
  status,data=get('/api/extensions/preview/public-runtime/'+item['sha256']+'/'+item['name'])
  assert len(data)==item['bytes'] and hashlib.sha256(data).hexdigest()==item['sha256']
  record['runtimeEndpoints'].append({'name':item['name'],'status':status,'bytes':len(data),'sha256':item['sha256']})
 record.update(success=True,finished=time.time(),candidateIndexSha256=build['candidateIndexSha256'])
 write_json(run/'runtime.json',record);write_json(active_path,record)
 subprocess.run(['python3',str(OPS/'prepare-fixtures.py')],check=True)
 record['syntheticFixturesPrepared']=True
except BaseException as error:
 record['failure']=str(error)
 stop_owned(record)
 raise
finally:
 write_json(run/'runtime.json',record);write_json(active_path,record)
 print(json.dumps({k:v for k,v in record.items() if k not in ['runtimeEndpoints']}),flush=True)
