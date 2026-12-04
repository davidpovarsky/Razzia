from pathlib import Path
import subprocess,json,os,sys
r=Path(__file__).resolve().parents[3];e=r/'.wave-host-opening-evidence';e.mkdir(exist_ok=True);checks=[]
def run(name,cmd,env=None):
 with (e/(name+'.log')).open('w') as f:result=subprocess.run(cmd,cwd=r,stdout=f,stderr=subprocess.STDOUT,env=env)
 item={'gate':name,'exit':result.returncode};checks.append(item);(e/'gates.json').write_text(json.dumps(checks,indent=2));print(json.dumps(item),flush=True);return result.returncode
if '--browser-only' not in sys.argv:
 assert run('web-types',['node','node_modules/typescript/bin/tsc','-p','packages/web/tsconfig.app.json','--noEmit'])==0
 assert run('lint',['node_modules/.bin/oxlint','packages/web/src/features/game/components/PlatformGameOpening.tsx','packages/web/src/features/game/components/ManagerControlToolbar.tsx','packages/web/src/features/game/components/tadazz-show/TadazzShowView.tsx'])==0
run('browser-before',['node','extensions/qa/host-opening-ack-20261204/browser-check.mjs'],{**os.environ,'TADAZZ_QA_BASELINE':'1'})
assert run('browser-after',['node','extensions/qa/host-opening-ack-20261204/browser-check.mjs'],{**os.environ,'TADAZZ_QA_BASELINE':'0'})==0
assert run('native-two-round',['python3','extensions/qa/host-opening-ack-20261204/run-live-flow.py'])==0
print('ALL_CANDIDATE_GATES_PASSED',flush=True)
