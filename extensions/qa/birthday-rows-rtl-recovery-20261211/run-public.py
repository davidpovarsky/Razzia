from pathlib import Path
import os,sys,json,hashlib,subprocess,signal,time,socket,urllib.request,shutil
root=Path('/mnt/development/projects/tadazz-design-big12-phone-recovery-20261211-a98c060f')
base=Path('/mnt/development/projects/tadazz-design-phone-answers-evidence-a98c060f')
harness=base/'harness-public-v1'
label=sys.argv[1];assert label.startswith('public-pass-') and label.replace('-','').isalnum()
out=base/label;assert not out.exists();out.mkdir()
sha='cf35d5f5880f0b003b022b1a77e2f10513f3f3ec'
config=root/'extensions/.site-test-config'
def git(*args):return subprocess.check_output(['git','-C',str(root),*args],text=True,timeout=15).strip()
def ports():
 result={}
 for port in [45420,45421]:
  with socket.socket() as s:s.settimeout(.2);result[str(port)]=s.connect_ex(('127.0.0.1',port))==0
 return result
processes=[];logs=[];peak=0;start=time.monotonic();budget=None
report={'sourceCommit':sha,'backend':'actual existing extensions/qa/site-fixture-server.ts','fixture':'actual MarketingSite + global ActivityPrivacy with real session module and no injected state','nativeBuildReceipt':str(base/'native-build-resource-after.json')}
def spawn(name,args,env,cwd):
 f=(out/(name+'.log')).open('w');logs.append(f)
 p=subprocess.Popen(args,cwd=cwd,env=env,stdout=f,stderr=subprocess.STDOUT,start_new_session=True);processes.append(p);return p
def observe():
 global peak,budget
 groups={p.pid for p in processes};rss=0
 for p in Path('/proc').iterdir():
  if not p.name.isdigit():continue
  try:
   fields=(p/'stat').read_text().rsplit(')',1)[1].split()
   if int(fields[2]) in groups:rss+=int(fields[21])*os.sysconf('SC_PAGE_SIZE')
  except (OSError,ValueError,IndexError):pass
 peak=max(peak,rss)
 if rss>2*1024**3:budget='2GiB owned RSS'
 elif time.monotonic()-start>240:budget='240s finite job'
 elif sum(p.stat().st_size for p in out.rglob('*') if p.is_file())>150*1024**2:budget='150MiB output'
 if budget:raise RuntimeError(budget)
def ready():
 end=time.monotonic()+40
 while time.monotonic()<end:
  observe()
  if any(p.poll() is not None for p in processes):raise RuntimeError('Owned API exited')
  try:
   with urllib.request.urlopen('http://127.0.0.1:45421/api/health',timeout=1) as r:
    if r.status==200:return
  except Exception:time.sleep(.2)
 raise RuntimeError('API readiness timeout')
owned=False
try:
 assert git('rev-parse','HEAD')==sha
 assert set(git('diff','HEAD','--name-only').splitlines())=={'extensions/src/core/show-library/application-preview-build.json'}
 assert not any(ports().values()) and not config.exists()
 browser_processes=[]
 for p in Path('/proc').iterdir():
  if not p.name.isdigit():continue
  try:
   command=(p/'cmdline').read_bytes().replace(b'\0',b' ').decode(errors='replace')
   if any(part in command for part in ['chrome-headless-shell','pw_run.sh','MiniBrowser','Playwright.sh']) and 'script.py' not in command:browser_processes.append(int(p.name))
  except OSError:pass
 assert not browser_processes,'Another browser owns the serial lane: '+str(browser_processes)

 available=int(next(x.split()[1] for x in Path('/proc/meminfo').read_text().splitlines() if x.startswith('MemAvailable:')))*1024
 report['availableMemoryBefore']=available
 assert available>=3*1024**3,'Insufficient fresh memory for owned 2GiB job'
 assert shutil.disk_usage(root).free>1024**3
 config.mkdir(mode=0o700);owned=True
 (config/'public-preview-owner.json').write_text(json.dumps({'source':sha,'label':label,'owner':'agent-design-public-preview-a98c060f'}))
 env={k:v for k,v in os.environ.items() if k in ['HOME','USER','LANG','LC_ALL']}
 env.update({'PATH':'/usr/local/bin:/usr/bin:/bin','CI':'1','PLAYWRIGHT_BROWSERS_PATH':'/mnt/development/tooling/tadazz/ms-playwright','NODE_OPTIONS':'--max-old-space-size=768','CONFIG_PATH':str(config),'SOCKET_PORT':'45421','WEB_PORT':'45420','TADAZZ_SITE_ENABLED':'true','TADAZZ_ACCOUNTS_ENABLED':'true','TADAZZ_PACKAGE_INSTALLER_ENABLED':'true','TADAZZ_PACKAGE_RUNTIME_ENABLED':'true','TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED':'true','TADAZZ_INLINE_GAME_PREVIEW_ENABLED':'true','TADAZZ_ACTIVITY_ENABLED':'true','TADAZZ_ACTIVITY_ENVIRONMENT':'test','TADAZZ_BILLING_ENABLED':'false','TADAZZ_STRIPE_ENABLED':'false','TADAZZ_MCP_SERVICE_ENABLED':'false','JWT_SECRET':'isolated-design-public-preview-at-least-32-characters','RESEND_API_KEY':'local-test-mail-only','TADAZZ_AUTH_EMAIL_FROM':'test@example.invalid','GAME_SPEED':'10','TADAZZ_APPLICATION_PREVIEW_DIR':str(root/'extensions/dist/application-preview')})
 env['TADAZZ_QA_CAPTURE_LABEL']='after'
 env.update({'TADAZZ_ACTIVITY_BROWSER_ENABLED':'true','TADAZZ_ACTIVITY_HMAC_KEY':os.urandom(32).hex()})
 spawn('api',['/usr/local/bin/node','--import','tsx','qa/site-fixture-server.ts'],env,root/'extensions');ready()
 p=spawn('browser',['/usr/local/bin/node',str(harness/'native-check.mjs'),str(root),sha,str(out/'capture'),str(harness/'fixture.tsx')],env,root/'extensions')
 while p.poll() is None:observe();time.sleep(.3)
 report['browserReturncode']=p.wait();report['status']='PASS_PENDING_VISUAL' if p.returncode==0 else 'FAILED'
except Exception as e:report['status']='FAILED_OR_BLOCKED';report['error']=str(e)
finally:
 for p in processes:
  if p.poll() is None:
   try:os.killpg(p.pid,signal.SIGTERM)
   except ProcessLookupError:pass
 for p in processes:
  try:p.wait(timeout=5)
  except subprocess.TimeoutExpired:
   os.killpg(p.pid,signal.SIGKILL);p.wait(timeout=3)
 for f in logs:f.close()
 report.update({'seconds':round(time.monotonic()-start,3),'peakOwnedRssBytes':peak,'budgetStop':budget,'portsAfter':ports(),'sourceHeadAfter':git('rev-parse','HEAD'),'trackedChangesAfter':git('diff','HEAD','--name-only').splitlines()})
 if owned and not any(report['portsAfter'].values()):
  marker=json.loads((config/'public-preview-owner.json').read_text());assert marker['source']==sha and marker['label']==label
  config.rename(out/'synthetic-state')
 (out/'resource-receipt.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report))
sys.exit(0 if report['status']=='PASS_PENDING_VISUAL' else 1)
