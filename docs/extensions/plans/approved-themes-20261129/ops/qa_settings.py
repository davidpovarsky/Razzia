import hashlib,json,os,pathlib,re,subprocess,time,sys
if sys.flags.optimize:raise RuntimeError('Optimization disables required assertions')

ROOT=pathlib.Path('/mnt/development/projects/tadazz-approved-themes-20261129')
QA=ROOT/'.approved-qa'
OPS=ROOT/'docs/extensions/plans/approved-themes-20261129/ops'
NODE='/usr/local/bin/node'
FRONT_PORT=4330
BACK_PORT=4331
CONFIG=ROOT/'packages/e2e/.config'
OWNER='tadazz-approved-themes-20261129'
def digest(path):
 h=hashlib.sha256()
 with pathlib.Path(path).open('rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 return h.hexdigest()
def write_json(path,value,private=False):
 path=pathlib.Path(path);path.parent.mkdir(parents=True,exist_ok=True)
 temp=path.with_suffix(path.suffix+'.pending')
 fd=os.open(temp,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600 if private else 0o644)
 with os.fdopen(fd,'w') as f:json.dump(value,f,sort_keys=True,indent=2);f.write('\n')
 os.replace(temp,path)
 if private:os.chmod(path,0o600)
def load(path):return json.loads(pathlib.Path(path).read_text())
def source_snapshot():
 names=subprocess.check_output(['git','ls-files','-co','--exclude-standard','-z'],cwd=ROOT).decode().split('\0')
 excluded={'node_modules','dist','.site-test-config','.config','__pycache__','evidence','.approved-qa','.approved-assets','.audit-runtime','.editor-qa'}
 return {name:digest(ROOT/name) for name in sorted(set(names)) if name and not (name.startswith('.') and name.endswith('.log')) and (ROOT/name).is_file() and not set(pathlib.PurePosixPath(name).parts)&excluded}
def verify_source(expected):
 actual=source_snapshot()
 changes=[p for p in sorted(set(actual)|set(expected)) if actual.get(p)!=expected.get(p)]
 if changes:raise RuntimeError('Source changed after build: '+repr(changes))
def run_directory(name):
 if not re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9._-]{0,60}',name):raise ValueError('Invalid run name')
 return QA/name
def environment(run):
 env=os.environ.copy()
 env.update({'PLAYWRIGHT_BROWSERS_PATH':'/mnt/development/tooling/tadazz/ms-playwright','NODE_OPTIONS':'--max-old-space-size=2048','RAYON_NUM_THREADS':'2',
 'CONFIG_PATH':str(CONFIG),'SOCKET_PORT':str(BACK_PORT),'WEB_PORT':str(FRONT_PORT),
 'TADAZZ_SITE_ENABLED':'true','TADAZZ_ACCOUNTS_ENABLED':'true',
 'TADAZZ_PACKAGE_INSTALLER_ENABLED':'true','TADAZZ_PACKAGE_RUNTIME_ENABLED':'true',
 'TADAZZ_INLINE_GAME_PREVIEW_ENABLED':'true','TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED':'true',
 'JWT_SECRET':'isolated-approved-themes-qa-secret-at-least-32-characters',
 'MANAGER_PASSWORD':'approved-themes-e2e-password','RESEND_API_KEY':'local-test-mail-only',
 'TADAZZ_AUTH_EMAIL_FROM':'test@example.invalid','GAME_SPEED':'1',
 'TADAZZ_SITE_DIST_DIR':str(run/'web'),'TADAZZ_APPLICATION_PREVIEW_DIR':str(run/'web/tadazz-application-runtime'),
 'TADAZZ_NATIVE_HOST_DIST_DIR':str(run/'native'),'TADAZZ_QA_OWNER':OWNER})
 return env
def resource_snapshot():
 disk=os.statvfs(ROOT);rootdisk=os.statvfs('/')
 mem={}
 for line in pathlib.Path('/proc/meminfo').read_text().splitlines():
  if line.split(':')[0] in ['MemAvailable','SwapFree']:mem[line.split(':')[0]+'Bytes']=int(line.split()[1])*1024
 return {'at':time.time(),'developmentFreeBytes':disk.f_bavail*disk.f_frsize,'rootFreeBytes':rootdisk.f_bavail*rootdisk.f_frsize,**mem}

def require_owner():
 if os.geteuid()!=ROOT.stat().st_uid:raise RuntimeError('Run as worktree owner ubuntu')

APPROVED_MEDIA_SHA256='8ad3afaec1d48f32313fd978bdfc04abc670815d9dcdf7aec9db64a1101ad41f'
