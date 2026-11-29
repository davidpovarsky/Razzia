#!/usr/bin/env python3
"""Start only the pinned lane's synthetic source-renderer fixture on loopback 4332."""
import argparse,os,pathlib,signal,socket,subprocess,time,urllib.request
from qa_settings import *
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--run',required=True);p.add_argument('--replace-owned',action='store_true');args=p.parse_args();require_owner()
run=run_directory(args.run);build=load(run/'build-receipt.json')
assert build['success'] and build['sourceStableExceptGeneratedManifest']
verify_source(load(run/'source-after.json'))
active=load(QA/'current-active.json')
assert active['success'] and active['run']==args.run and active['owner']==OWNER and active['root']==str(ROOT)
assert active['buildReceiptSha256']==digest(run/'build-receipt.json')
fixture=ROOT/'extensions/qa/approved-themes/renderer-fixture.html'
assert fixture.is_file(),'Renderer fixture must be complete before source freeze'
port=4332;owner=OWNER+'-source-fixture';active_path=QA/'fixture-active.json'
url='http://127.0.0.1:'+str(port)+'/@fs/'+str(fixture)
def owned(record):
 proc=pathlib.Path('/proc')/str(record['pid'])
 if not proc.exists():return False
 if (proc/'stat').read_text().split()[2]=='Z':return False
 assert (proc/'cwd').resolve()==ROOT/'packages/web','Fixture PID cwd mismatch'
 assert ('TADAZZ_QA_OWNER='+owner).encode()+b'\0' in (proc/'environ').read_bytes(),'Fixture PID ownership mismatch'
 return True
def stop(record):
 if owned(record):
  os.kill(record['pid'],signal.SIGTERM)
  deadline=time.monotonic()+10
  while owned(record):
   if time.monotonic()>deadline:raise RuntimeError('Owned source fixture did not stop')
   time.sleep(.1)
if active_path.exists():
 old=load(active_path)
 assert args.replace_owned,'Fixture receipt exists; inspect and explicitly replace owned runtime'
 assert old['root']==str(ROOT) and old['owner']==owner
 stop(old)
with socket.socket() as s:s.bind(('127.0.0.1',port))
env=environment(run);env['TADAZZ_QA_OWNER']=owner
argv=[NODE,'--experimental-strip-types','node_modules/vite/bin/vite.js','--config',str(OPS/'fixture.vite.config.mts'),'--host','127.0.0.1','--port',str(port),'--strictPort']
record={'run':args.run,'root':str(ROOT),'owner':owner,'url':url,'port':port,'started':time.time(),
        'buildReceiptSha256':digest(run/'build-receipt.json'),'sourceAfterSha256':digest(run/'source-after.json'),
        'configSha256':digest(OPS/'fixture.vite.config.mts'),'syntheticSourceFixture':True,'productionChanged':False,'success':False}
try:
 with (run/'fixture-runtime.log').open('a') as log:
  proc=subprocess.Popen(argv,cwd=ROOT/'packages/web',env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
 record['pid']=proc.pid;write_json(active_path,record);write_json(run/'source-fixture-runtime.json',record)
 deadline=time.monotonic()+45
 while True:
  try:
   with urllib.request.urlopen(url,timeout=5) as response:
    assert response.status==200
    body=response.read()
    assert b'renderer-fixture.tsx' in body,'Unexpected fixture response'
   break
  except Exception:
   if proc.poll() is not None:raise RuntimeError('Source fixture stopped; inspect fixture-runtime.log')
   if time.monotonic()>deadline:raise RuntimeError('Source fixture startup timeout')
   time.sleep(.3)
 verify_source(load(run/'source-after.json'))
 record.update(success=True,finished=time.time(),servedHtmlSha256=hashlib.sha256(body).hexdigest())
except BaseException as error:
 record['failure']=str(error)
 if record.get('pid'):stop(record)
 raise
finally:
 write_json(active_path,record);write_json(run/'source-fixture-runtime.json',record)
 print(json.dumps(record),flush=True)
