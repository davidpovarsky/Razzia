import datetime
import hashlib
import json
import os
import pathlib
import subprocess
import sys
import threading
import shutil

ROOT = pathlib.Path(os.environ.get('TADAZZ_RELEASE_ROOT', '/mnt/development/projects/tadazz-integrated-release-20261201'))
assert ROOT.name in ['tadazz-integrated-release-20261201', 'tadazz-site-release-20261201']
BASE = pathlib.Path('/mnt/development/projects/tadazz-stripe-gbp-20261201')
STAGE = ROOT / '.integration-qa'
OLD = BASE / '.stripe-qa'
TOOLS = OLD / 'docker-tools/docker'
HOST = 'unix:///mnt/development/tadazz-stripe-run-b88900b/docker.sock'
DOCKER = ['sudo', '-n', str(TOOLS / 'docker'), '--host', HOST]
MODE = sys.argv[1]
ATTEMPT = sys.argv[2] if len(sys.argv) > 2 else 'r1'
PROJECT = sys.argv[3] if len(sys.argv) > 3 else ''
assert PROJECT in ['', 'chromium', 'webkit']
assert MODE in ['probe', 'runtime', 'sequence', 'homepage', 'staged']
REVISION = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
EVIDENCE = pathlib.Path('/evidence/integration-20261201-' + MODE + '-' + ATTEMPT + ('-' + PROJECT if PROJECT else ''))
EVIDENCE.mkdir(mode=0o700, exist_ok=False)
shutil.copytree(STAGE / 'ordinary-web' if MODE == 'staged' else ROOT / 'packages/web/dist', EVIDENCE / 'site')
worker = json.loads((OLD / 'worker-image-receipt.json').read_text())['image']
qa = json.loads(subprocess.check_output([*DOCKER, 'image', 'inspect', 'tadazz:stripe-operator-qa-complete-b88900b']))[0]['Id']
sequence = MODE == 'sequence'
suffix = hashlib.sha256((MODE + ATTEMPT + PROJECT).encode()).hexdigest()[:8]
config_path = ('/evidence/package-staging-presentation-' + REVISION[:12] + '-' + suffix
    if sequence else '/evidence/package-staging-integration-' + MODE + '-20261201-' + ATTEMPT + ('-' + PROJECT if PROJECT else ''))
store = pathlib.Path(config_path) / 'extensions/packages'
store.mkdir(parents=True, mode=0o700, exist_ok=False)
tls = pathlib.Path(config_path) / 'runtime-tls'
tls.mkdir(mode=0o700)
subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', str(tls / 'runtime.key'), '-out', str(tls / 'runtime.crt'),
    '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'],
    check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
(tls / 'runtime.key').chmod(0o600)
config_name = 'playwright.package-sequence.config.ts' if sequence else 'playwright.package-runtime.config.ts'
config = f'''import base from "/cleanup/packages/e2e/{config_name}";
export default {{...base,testDir:"/cleanup/packages/e2e/tests",
outputDir:"{EVIDENCE}/results",retries:0,
reporter:[["list"],["json",{{outputFile:"{EVIDENCE}/report.json"}}]],
use:{{...base.use,trace:"off",video:"off"}}
{',testMatch:["integrated-homepage.spec.ts","integrated-release.spec.ts"]' if MODE == 'homepage' else ''}
}};
'''
if MODE == 'staged':
    fixture = EVIDENCE / 'fixture'
    shutil.copytree('/evidence/stripe-tzila-config-env', fixture)
    config = f'''import base from "/cleanup/packages/e2e/playwright.release-candidate.config.ts";
const common={{CONFIG_PATH:"{fixture}",TADAZZ_REMOTE_QA:"1",TADAZZ_ACCOUNTS_ENABLED:"false",
MANAGER_PASSWORD:"e2e-password",TADA_PILOT_SECRET:"e2e-tzila-pilot-isolated",SOCKET_PORT:"4258",
JWT_SECRET:"e2e-stripe-staged-secret-at-least-32-chars",GAME_SPEED:"1"}};
export default {{...base,testDir:"/cleanup/packages/e2e/tests",testMatch:["release-candidate-tzila.spec.ts"],retries:0,
outputDir:"{EVIDENCE}/results",reporter:[["list"],["json",{{outputFile:"{EVIDENCE}/report.json"}}]],
use:{{...base.use,video:"off",trace:"off",screenshot:"only-on-failure"}},
webServer:[
{{command:"node --import tsx src/index.ts",cwd:"/cleanup/packages/socket",url:"http://127.0.0.1:4258/api/health",reuseExistingServer:false,timeout:120000,env:common}},
{{command:"node --experimental-strip-types node_modules/vite/bin/vite.js preview --configLoader runner --port 4259 --strictPort",cwd:"/cleanup/packages/web",url:"http://127.0.0.1:4259",reuseExistingServer:false,timeout:120000,env:{{...common,WEB_PORT:"4259"}}}}
]}};'''
(EVIDENCE / 'config.mts').write_text(config)
stop = threading.Event()

def broker():
    with (EVIDENCE / 'broker.log').open('x') as log:
        while not stop.is_set():
            subprocess.run(['sudo', '-n', 'env',
                'PATH=' + str(TOOLS) + ':/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
                'DOCKER_HOST=' + HOST, 'python3', str(BASE / 'scripts/qa/package-build-worker.py'),
                str(store), '--image', worker], stdout=log, stderr=subprocess.STDOUT)
            stop.wait(2)

thread = threading.Thread(target=broker)
if MODE not in ['homepage', 'staged']:
    thread.start()
argv = [*DOCKER, 'run', '--rm', '--name', 'tadazz-integrated-qa-' + MODE + '-' + ATTEMPT + ('-' + PROJECT if PROJECT else ''),
    '--user', f'{os.getuid()}:{os.getgid()}',
    '--tmpfs', f'/cleanup/packages/e2e/test-results:rw,uid={os.getuid()},gid={os.getgid()},mode=0700',
    '-e', 'HOME=/tmp', '--network=none', '--memory=' + os.environ.get('TADAZZ_QA_MEMORY', '5g'),
    '--pids-limit=2048', '--shm-size=512m', '--cap-drop=ALL',
    '--security-opt=no-new-privileges', '--mount', 'type=bind,src=/evidence,dst=/evidence',
    '--mount', f'type=bind,src={EVIDENCE}/site,dst=/cleanup/packages/web/dist,readonly',
    '-w', '/cleanup/packages/e2e', '-e', 'TADAZZ_REMOTE_QA=1',
    '-e', 'TADAZZ_INLINE_GAME_PREVIEW_ENABLED=true',
    '-e', 'TADAZZ_APPLICATION_PREVIEW_DIR=/cleanup/packages/web/dist/tadazz-application-runtime',
    '-e', 'TADAZZ_PACKAGE_QA_CONFIG_PATH=' + config_path,
    '-e', 'TADAZZ_PACKAGE_QA_EVIDENCE=' + ('/evidence/browser' if sequence else str(EVIDENCE)),
    '-e', 'TADAZZ_PACKAGE_PRESENTATION_SHA=' + REVISION,
    '-e', 'TADAZZ_PACKAGE_PRESENTATION_SOURCE_RUN=tadazz-codex-' + REVISION[:12] + '-' + suffix]
if sequence:
    argv += ['--mount', f'type=bind,src={EVIDENCE},dst=/evidence/browser']
files = ['packages/e2e/package.json', 'packages/e2e/tests/managed-clients.spec.ts', 'packages/e2e/tests/package-runtime.spec.ts',
    'packages/e2e/tests/package-runtime-load.spec.ts', 'extensions/src/server/billing/stripe/client.ts',
    'extensions/src/server/billing/stripe/service.ts', 'extensions/src/core/show-library/application-preview-build.json',
    'extensions/src/presentation/package-runtime/projection.ts', 'extensions/src/presentation/package-runtime/lobby-access.ts',
    'extensions/src/presentation/index.ts', 'packages/web/src/features/game/components/tadazz-show/PackageStage.tsx',
    'packages/e2e/tests/release-candidate-tzila.spec.ts']
input_pins = {}
for name in files:
    if not (ROOT / name).is_file():
        continue
    frozen = EVIDENCE / 'inputs' / name
    frozen.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ROOT / name, frozen)
    input_pins[name] = hashlib.sha256(frozen.read_bytes()).hexdigest()
    argv += ['--mount', f'type=bind,src={frozen},dst=/cleanup/{name},readonly']
if MODE == 'homepage':
    argv += ['--mount', f'type=bind,src={ROOT}/extensions/src/site/tests/browser/homepage-show-preview.spec.ts,dst=/cleanup/packages/e2e/tests/integrated-homepage.spec.ts,readonly']
    argv += ['--mount', f'type=bind,src={ROOT}/extensions/src/site/tests/browser/integrated-release.spec.ts,dst=/cleanup/packages/e2e/tests/integrated-release.spec.ts,readonly']
if os.environ.get('TADAZZ_QA_HEADED') == '1':
    display_runner = EVIDENCE / 'display-runner.cjs'
    display_runner.write_text("""const fs=require('fs'),cp=require('child_process');
const log=fs.openSync('/tmp/qa-xvfb.log','wx');
const display=cp.spawn('/usr/bin/Xvfb',[':99','-screen','0','1920x1080x24','-nolisten','tcp'],{stdio:['ignore',log,log]});
(async()=>{for(let n=0;!fs.existsSync('/tmp/.X11-unix/X99');n++){if(n>100||display.exitCode!==null)throw Error('Xvfb failed');await new Promise(r=>setTimeout(r,50));}
const result=cp.spawnSync(process.execPath,['node_modules/@playwright/test/cli.js',...process.argv.slice(2),'--headed'],{env:{...process.env,DISPLAY:':99'},stdio:'inherit'});
display.kill('SIGTERM');process.exit(result.status??1);})().catch(e=>{console.error(e);display.kill('SIGTERM');process.exit(1)});
""")
    argv += ['--entrypoint', 'node', qa, str(display_runner), 'test', '--config', str(EVIDENCE / 'config.mts')]
else:
    argv += ['--entrypoint', 'node', qa, 'node_modules/@playwright/test/cli.js', 'test', '--config', str(EVIDENCE / 'config.mts')]
if MODE == 'homepage' or (MODE == 'probe' and not PROJECT):
    argv += ['--project=chromium']
elif PROJECT:
    argv += ['--project=' + PROJECT]
if MODE == 'probe':
    argv += ['--grep', 'managed client code opens only assigned canonical games']
elif os.environ.get('TADAZZ_QA_GREP'):
    argv += ['--grep', os.environ['TADAZZ_QA_GREP']]
started = datetime.datetime.now(datetime.timezone.utc).isoformat()
try:
    with (EVIDENCE / 'browser.log').open('x') as log:
        result = subprocess.run(argv, stdout=log, stderr=subprocess.STDOUT)
    receipt = {'mode': MODE, 'source': REVISION, 'startedUTC': started,
        'completedUTC': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'exitCode': result.returncode, 'qaImage': qa, 'workerImage': worker,
        'network': 'none', 'productionModified': False, 'argv': argv,
        'immutableInputSHA256': input_pins}
    if (EVIDENCE / 'report.json').is_file():
        report = json.loads((EVIDENCE / 'report.json').read_text())
        receipt['stats'] = report.get('stats')
        receipt['reportSHA256'] = hashlib.sha256((EVIDENCE / 'report.json').read_bytes()).hexdigest()
    (EVIDENCE / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({k: v for k, v in receipt.items() if k != 'argv'}), flush=True)
finally:
    stop.set()
    if thread.is_alive():
        thread.join(timeout=55)
        assert not thread.is_alive(), 'Worker finishing; inspect before continuing'
