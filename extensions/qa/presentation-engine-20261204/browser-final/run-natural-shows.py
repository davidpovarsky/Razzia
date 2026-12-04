from pathlib import Path
import subprocess,os,json,time,sys,datetime
r=Path(__file__).resolve().parent
manifest=Path(os.environ['QA_SERVER_MANIFEST'])
candidate=json.loads(manifest.read_text())
attempt=os.environ['QA_ATTEMPT']
prefix=r/('natural-matrix-'+attempt)
lock=Path(str(prefix)+'.lock')
fd=os.open(lock,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,'w') as f:json.dump({'pid':os.getpid(),'startedAt':time.time()},f)
state={'revision':candidate['revision'],'startedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'workers':4,'scope':'16 complete public shows using original session.play; no seeks or clock mutation','pending':[],'running':[],'completed':[]}
def save():
 Path(str(prefix)+'-progress.json').write_text(json.dumps(state,indent=2))
gate=Path(os.environ.get('QA_AFTER_MATRIX',str(r/'matrix-candidate-1504.json')))
wait_started=time.time()
while not gate.exists():
 state['waitingFor']=str(gate);save()
 if time.time()-wait_started>2400:raise RuntimeError('preceding owned matrix has not completed')
 time.sleep(10)
state.pop('waitingFor',None)
games=sorted(candidate['publicSources'],key=lambda x:-x['questions'])
queue=[{'game':g['id'],'browser':b} for g in games for b in ['chromium','webkit']]
state['pending']=queue.copy();running=[]
node='/opt/homebrew/bin/node'
while queue or running:
 while queue and len(running)<4:
  item=queue.pop(0);state['pending']=queue.copy()
  env=dict(os.environ,QA_GAME=item['game'],QA_BROWSER=item['browser'],QA_EXPECT_REVISION=candidate['revision'])
  logpath=r/('natural-'+attempt+'-'+item['browser']+'-'+item['game']+'.log')
  log=logpath.open('w')
  proc=subprocess.Popen([node,str(r/'natural-full-show.mjs')],cwd=r,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
  running.append({'item':item,'process':proc,'log':log,'started':time.time()})
  state['running'].append(dict(item,pid=proc.pid,startedAt=time.time(),log=str(logpath)))
  save()
 for entry in running[:]:
  p=entry['process']
  if p.poll() is None and time.time()-entry['started']>7200:
   p.terminate();entry['timedOut']=True
  if p.poll() is None:continue
  entry['log'].close();running.remove(entry)
  item=entry['item'];file=r/('natural-'+attempt+'-'+item['browser']+'-'+item['game'])/'result.json'
  value=json.loads(file.read_text()) if file.exists() else {}
  receipt=dict(item,exit=p.returncode,passed=bool(value.get('passed')),result=str(file),assertions=len(value.get('assertions',[])),transitions=len(value.get('trace',{}).get('transitions',[])),completed=bool(value.get('completed')),seconds=round(time.time()-entry['started'],2),timedOut=entry.get('timedOut',False))
  state['completed'].append(receipt)
  state['running']=[x for x in state['running'] if x['pid']!=p.pid]
  print(json.dumps(receipt),flush=True);save()
 time.sleep(2)
state['finishedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat()
state['passed']=len(state['completed'])==len(games)*2 and all(x['passed'] and x['exit']==0 for x in state['completed'])
Path(str(prefix)+'.json').write_text(json.dumps(state,indent=2));save()
print(json.dumps({'passed':state['passed'],'jobs':len(state['completed']),'revision':state['revision']}),flush=True)
sys.exit(0 if state['passed'] else 1)
