#!/usr/bin/env python3
"""CI host adaptation of reviewed six-stage controller b1228f46678958ba.

The original commands, builder pins, budgets and acceptance remain intact.
Only a separately reviewed exact source and compute-only activation may arm it.
No product/browser/release acceptance is inferred from this build.
"""
import argparse
import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import time
import pwd
import ci_contract as contract

HERE = Path(__file__).resolve().parent
REPO = None
ARTIFACTS = None
NODE = None
BROWSERS = None
TOOLCHAIN = None
TOOLCHAIN_SHA256 = None
MANIFEST = 'extensions/src/core/show-library/application-preview-build.json'
NATIVE = 'extensions/dist/application-preview'
WIDGET = 'extensions/src/mcp-app/widget/dist'
MIB = 1024 * 1024
GIB = 1024 * MIB
RESERVE = 8 * GIB
OUTPUT_BUDGET = 1536 * MIB
INNER_SECONDS = 180
PUBLIC_ENV = {
    'NODE_ENV': 'production',
    'VITE_TADAZZ_INLINE_GAME_PREVIEW': 'true',
    'VITE_TADAZZ_THEME_BUILDER_ENABLED': 'true',
    'TADAZZ_WIDGET_PUBLIC_ORIGIN': 'https://tadazz.com',
    'TADAZZ_WIDGET_PACKAGE_RUNTIME_ORIGIN': 'https://www.tadazz.com',
    'TADAZZ_PACKAGE_RUNTIME_ORIGIN': 'https://www.tadazz.com',
}
BUILDER_PINS = {
    'extensions/qa/build-application-preview.mjs': '8da9da32fc46b76ca1c2287915f220199604eb636555790d580ad66c268e1b3a',
    'extensions/deployment/build-production-site.mjs': 'a5f9afa61975ad92c563414f91357be1450ab14a7c4e5e3e1ebe42e7236f07c1',
    'extensions/src/mcp-app/widget/build-full-show.mjs': '04a2bed300d2ad99ad25f2ab54bec28bb6f16569eb251b4a76a48cb4dfef5e68',
    'extensions/deployment/build-native-host.mjs': '5621d316ab57648c16f974803e9dca89365f1645e3958bc47b2aff2cde97fdae',
    'extensions/site.vite.config.ts': '54bc638b86de70e1de6163790ccc98db4da66f585924fe84f4f055e650acf833',
    'extensions/src/mcp-app/widget/vite.config.ts': 'df51780bfe86a73dc2239ba14c3ef7e43bc450f150e7937829b57b84b93f6f7f',
    'extensions/src/platform-ui/dialog.tsx': '234d5eff430681863b39c27e80a9381beaf6e01cd56356d5af0efbe5572196ab',
    'packages/web/src/features/quizz/components/studio/studio-question-import-controls.tsx': '75019fc06c3729400737e514acd5972b335d84e99f115bc8b2e12d6a3d23fff7',
}
HELPER_PINS = {
    'ci_contract.py': 'c68aa1a46d9adfd640eb070b6daa57e5fd098c84cae2717329ada3e19c5a5922',
    'focus-lifecycle/run.mjs': 'ec8ff7eddf9203f378b51a1bddbb3a69101abc2c3c6bfeb7241f1cd508ca7452',
    'focus-lifecycle/fixture.tsx': '5ed6f376d8c7af3b9456a77c33659dc962a3680e5dc633741db8cf436adac66c',
    'dependency-reference.json': '083289f9313b995ea70c0b0e121759362bfb39081cef402d36b5ce490e0942cc',
}


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def sha(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as f:
        for block in iter(lambda: f.read(MIB), b''):
            h.update(block)
    return h.hexdigest()


def save(path, value):
    path = Path(path)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
    path.chmod(0o600)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=REPO, text=True, timeout=20).strip()


def need(condition, message):
    if not condition:
        raise RuntimeError(message)


def commands(out, expected):
    return [
        ('dialog-focus-lifecycle', [NODE, str(HERE / 'focus-lifecycle/run.mjs'), str(REPO), expected, str(out / 'dialog-focus-lifecycle'), str(BROWSERS)], {}),
        ('native-renderer', [NODE, str(REPO / 'extensions/qa/build-application-preview.mjs')], {}),
        ('native-verify', [NODE, str(REPO / 'extensions/qa/build-application-preview.mjs'), '--verify-manifest'], {}),
        ('canonical-web', [NODE, str(REPO / 'extensions/deployment/build-production-site.mjs'), '--out-dir', str(out / 'overlay/web')], {}),
        ('canonical-mcp', [NODE, str(REPO / 'extensions/src/mcp-app/widget/build-full-show.mjs')], {}),
        ('canonical-native-host', [NODE, str(REPO / 'extensions/deployment/build-native-host.mjs')], {'TADAZZ_NATIVE_HOST_DIST_DIR': str(out / 'overlay/socket')}),
    ]


def dependencies():
    result = []
    reference = json.loads((HERE / 'dependency-reference.json').read_text())
    need(len(reference) == 117, 'Original dependency reference count changed')
    for item in reference:
        p = REPO / item['path']
        need(p.exists(), 'Missing lockfile-installed dependency: ' + item['path'])
        target = p.resolve()
        if item['firstParty']:
            need(target == REPO / item['workspaceTarget'], 'First-party dependency resolves outside its exact candidate package: ' + item['path'])
        else:
            need(target.is_relative_to(REPO / 'node_modules/.pnpm'), 'Third-party package did not come from this isolated frozen install: ' + item['path'])
        need(sha(target / 'package.json') == item['packageSha256'], 'Original dependency package hash differs: ' + item['path'])
        result.append({'path': item['path'], 'target': str(target), 'packageSha256': sha(target / 'package.json')})
    return result


def readiness(expected):
    need(re.fullmatch('[a-f0-9]{40}', expected), 'Supply one full accepted candidate SHA')
    need(REPO.resolve() == REPO and (REPO / '.git').is_dir() and not (REPO / '.git').is_symlink(), 'Requires the owned isolated repository')
    need(git('rev-parse', 'HEAD') == expected, 'Candidate HEAD changed')
    need(not git('status', '--porcelain', '--untracked-files=no'), 'Tracked source must be clean before build')
    for path, digest in BUILDER_PINS.items():
        need(sha(REPO / path) == digest, 'Reviewed builder/fixture source changed: ' + path)
    for path, digest in HELPER_PINS.items():
        need(sha(HERE / path) == digest, 'Preparation helper changed: ' + path)
    for rel in [NATIVE, WIDGET]:
        p = REPO / rel
        need(not p.exists() and not p.is_symlink(), 'Fresh candidate generated output required; preserve existing output: ' + rel)
        need(all(not parent.is_symlink() for parent in p.parents if parent.is_relative_to(REPO)), 'Generated output ancestor must belong to candidate')
    for folder in [REPO, REPO / 'packages/web', REPO / 'extensions']:
        for p in folder.glob('.env*'):
            need(p.name not in {'.env', '.env.local', '.env.production', '.env.production.local'}, 'Build must not consume a live environment file')
    accepted = contract.admission()
    need(accepted['sourceSha'] == expected, 'Candidate differs from reviewed admission')
    need(git('rev-parse', 'HEAD^{tree}') == accepted['sourceTreeOid'], 'Accepted source tree changed')
    toolchain = contract.validate_toolchain(TOOLCHAIN, TOOLCHAIN_SHA256, REPO, NODE, BROWSERS)
    need(contract.git(contract.TOOLKIT, 'rev-parse', 'HEAD') == toolchain['toolkitSha'], 'Build toolkit HEAD changed')
    need(not contract.git(contract.TOOLKIT, 'status', '--porcelain', '--untracked-files=no'), 'Build toolkit source changed')
    deps = dependencies()
    free = shutil.disk_usage(REPO).free
    need(free >= RESERVE + OUTPUT_BUDGET, 'Fresh disk check failed: reserve plus bounded build allocation')
    mem = int(next(x.split()[1] for x in Path('/proc/meminfo').read_text().splitlines() if x.startswith('MemAvailable:'))) * 1024
    need(mem >= 3 * GIB, 'Insufficient current available memory for the 2 GiB build unit')
    return {'atUtc': now(), 'head': expected, 'branch': git('branch', '--show-current'), 'freeBytes': free, 'memAvailableBytes': mem, 'reserveBytes': RESERVE, 'outputBudgetBytes': OUTPUT_BUDGET, 'dependencies': deps, 'runnerSha256': sha(__file__), 'toolchainSha256': TOOLCHAIN_SHA256, 'node': toolchain['node'], 'toolkitSha': toolchain['toolkitSha'], 'productionChanged': False}


def source_snapshot():
    names = subprocess.check_output(['git', 'ls-files', '-z'], cwd=REPO, timeout=20).decode().split('\0')
    return {name: sha(REPO / name) for name in names if name and (REPO / name).is_file()}


def verify_inputs(entries):
    for item in entries:
        p = (REPO / item['path']).resolve()
        outside_dependency = 'node_modules' in p.parts and '@razzia' not in p.parts and not any(s.startswith('@razzia+') for s in p.parts)
        need(p.is_relative_to(REPO) or outside_dependency, 'Non-candidate first-party build input: ' + item['path'])
        need(sha(p) == item['sha256'], 'Physical input changed: ' + item['path'])
        if 'bytes' in item:
            need(p.stat().st_size == item['bytes'], 'Physical input size changed: ' + item['path'])


def inventory(folder):
    result = []
    for p in sorted(folder.rglob('*')):
        need(not p.is_symlink(), 'Unexpected artifact symlink: ' + str(p))
        if p.is_file():
            result.append({'path': str(p.relative_to(folder)), 'bytes': p.stat().st_size, 'sha256': sha(p)})
    return result


def worker(expected, out):
    started = time.monotonic()
    report = {'startedAtUtc': now(), 'sourceHead': expected, 'status': 'RUNNING', 'scope': 'Fresh six-stage isolated build only', 'results': [], 'historicalTestsCarried': False, 'sourceTests': 'EXTERNAL_EVIDENCE_REQUIRED', 'semanticTypeChecks': 'EXTERNAL_EVIDENCE_REQUIRED', 'productBrowserAcceptance': 'NOT_RUN', 'retentionPackaging': 'NOT_RETAINED_COMPUTE_ONLY', 'productionChanged': False}
    pins = None
    try:
        pre = readiness(expected)
        save(out / 'preflight.json', pre)
        shutil.copyfile(TOOLCHAIN, out / 'toolchain.json')
        pins = source_snapshot()
        save(out / 'source-before.json', pins)
        shutil.copyfile(REPO / MANIFEST, out / 'application-preview-build.before.json')
        (out / 'home').mkdir()
        env = {'HOME': str(out / 'home'), 'USER': pwd.getpwuid(os.getuid()).pw_name, 'LANG': 'C.UTF-8', 'PATH': str(Path(NODE).parent) + ':' + str(REPO / 'node_modules/.bin') + ':/usr/local/bin:/usr/bin:/bin', 'CI': '1', 'NODE_OPTIONS': '--max-old-space-size=1400', 'GOMAXPROCS': '1', 'TZ': 'UTC', **PUBLIC_ENV}
        sequence = commands(out, expected)
        save(out / 'commands.json', [{'name': n, 'argv': a, 'environmentAdditions': e} for n, a, e in sequence])
        save(out / 'build-public-settings.json', PUBLIC_ENV)
        for name, argv, extra in sequence:
            remaining = INNER_SECONDS - (time.monotonic() - started)
            need(remaining > 5, 'Finite inner deadline exhausted before ' + name)
            need(shutil.disk_usage(REPO).free >= RESERVE, 'Free-space reserve reached before ' + name)
            save(out / 'active-stage.json', {'name': name, 'atUtc': now(), 'remainingSeconds': remaining})
            t = time.monotonic()
            result = {'name': name, 'argv': argv, 'status': 'RUNNING', 'signals': []}
            with (out / (name + '.log')).open('x') as log:
                p = subprocess.Popen(argv, cwd=REPO, env={**env, **extra}, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
                try:
                    code = p.wait(timeout=min(120, remaining - 2))
                except subprocess.TimeoutExpired:
                    result['signals'].append('SIGTERM to owned stage process group after deadline')
                    os.killpg(p.pid, signal.SIGTERM)
                    try:
                        code = p.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        result['signals'].append('SIGKILL to owned stage process group after grace')
                        os.killpg(p.pid, signal.SIGKILL)
                        code = p.wait(timeout=5)
            result.update(exit=code, elapsedSeconds=round(time.monotonic() - t, 3), logSha256=sha(out / (name + '.log')), status='PASS' if code == 0 and not result['signals'] else 'FAIL')
            report['results'].append(result)
            save(out / 'progress.json', report)
            need(result['status'] == 'PASS', 'Stage failed: ' + name)
        focus = json.loads((out / 'dialog-focus-lifecycle/receipt.json').read_text())
        need(focus['sourceHead'] == expected and focus['status'] == 'PASS' and len(focus['checks']) == 6 and all(x['status'] == 'PASS' for x in focus['checks']) and focus['closed'] == {'browser': True, 'server': True}, 'Focus lifecycle or custody did not pass')
        native = json.loads((REPO / NATIVE / 'artifact.json').read_text())
        verify = json.loads((REPO / NATIVE / 'verification.json').read_text())
        manifest = json.loads((REPO / MANIFEST).read_text())
        need(verify['verifiedManifest'] is True and verify['generatedSourceChanged'] is False and verify['liveAuthorityInputs'] == [] and verify['productionChanged'] is False, 'Native reproducibility/boundary verification failed')
        need(verify['manifestSha256'] == sha(REPO / MANIFEST) and verify['artifactSha256'] == sha(REPO / NATIVE / 'artifact.json'), 'Native verification metadata mismatch')
        verify_inputs(native['source'])
        for item in manifest['files']:
            for path in [REPO / NATIVE / item['name'], out / 'overlay/web/tadazz-application-runtime' / item['name']]:
                need(sha(path) == item['sha256'] and path.stat().st_size == item['bytes'], 'Native packaged byte parity failed')
        (out / 'native-metadata').mkdir()
        for name in ['artifact.json', 'registry.json', 'verification.json']:
            shutil.copyfile(REPO / NATIVE / name, out / 'native-metadata' / name)
        shutil.copyfile(REPO / MANIFEST, out / 'native-metadata/application-preview-build.json')
        web = inventory(out / 'overlay/web')
        need((out / 'overlay/web/index.html').is_file(), 'Missing canonical web index')
        save(out / 'web-inventory.json', web)
        mcp = json.loads((REPO / WIDGET / 'full-show-artifact.json').read_text())
        need(sha(REPO / WIDGET / 'full-show.html') == mcp['sha256'] and mcp['resourceUri'] == 'ui://tadazz/full-show/v3.html', 'MCP resource manifest mismatch')
        verify_inputs(mcp['physicalSources'])
        verify_inputs(json.loads((REPO / WIDGET / 'full-show-entry-inputs.json').read_text())['files'])
        (out / 'overlay/mcp').mkdir()
        for name in ['full-show.html', 'full-show-artifact.json', 'full-show-entry-inputs.json']:
            shutil.copyfile(REPO / WIDGET / name, out / 'overlay/mcp' / name)
        host = json.loads((out / 'overlay/socket/artifact.json').read_text())
        need(sha(out / 'overlay/socket/index.cjs') == host['sha256'] and host['fullShowManifestSha256'] == sha(out / 'overlay/mcp/full-show-artifact.json'), 'Host/MCP artifact pairing mismatch')
        verify_inputs(host['files'])
        need(sum(p.stat().st_size for folder in [out, REPO / NATIVE, REPO / WIDGET] for p in folder.rglob('*') if p.is_file()) <= OUTPUT_BUDGET, 'Recorded build allocation exceeded bounded output budget')
        report['artifact'] = {'webRoot': str(out / 'overlay/web'), 'webFiles': len(web), 'webBytes': sum(x['bytes'] for x in web), 'webIndexSha256': sha(out / 'overlay/web/index.html'), 'webInventorySha256': sha(out / 'web-inventory.json'), 'nativeFiles': manifest['files'], 'nativeManifestSha256': sha(REPO / MANIFEST), 'nativeArtifactSha256': sha(out / 'native-metadata/artifact.json'), 'mcpHtmlSha256': mcp['sha256'], 'mcpManifestSha256': sha(out / 'overlay/mcp/full-show-artifact.json'), 'hostIndexSha256': host['sha256'], 'hostArtifactSha256': sha(out / 'overlay/socket/artifact.json')}
        save(out / 'runtime-inventory.json', {'schemaVersion': 1, 'sourceHead': expected, 'directories': contract.runtime_inventory(out)})
        report['artifact']['runtimeInventorySha256'] = sha(out / 'runtime-inventory.json')
        need(time.monotonic() - started <= INNER_SECONDS, 'Finite inner deadline exceeded during artifact verification')
        report['status'] = 'PASS_BUILD_ONLY'
    except Exception as error:
        report['status'] = 'FAIL'
        report['error'] = str(error)
    finally:
        try:
            after = source_snapshot()
            changed = sorted(set(pins or {}).symmetric_difference(after) | {p for p in (pins or {}) if p in after and pins[p] != after[p]}) if pins is not None else []
            report['changedSourcePaths'] = changed
            report['sourcePinsUnchangedExceptGeneratedManifest'] = pins is not None and set(changed) <= {MANIFEST} and git('rev-parse', 'HEAD') == expected
            report['trackedStatusAfter'] = git('status', '--porcelain', '--untracked-files=no')
            report['dependencyPinsUnchanged'] = 'pre' in locals() and dependencies() == pre['dependencies']
            report['toolchainPinsUnchanged'] = contract.validate_toolchain(TOOLCHAIN, TOOLCHAIN_SHA256, REPO, NODE, BROWSERS) is not None
            if not report['sourcePinsUnchangedExceptGeneratedManifest'] or not report['dependencyPinsUnchanged'] or not report['toolchainPinsUnchanged']:
                report['status'] = 'FAIL'
            save(out / 'source-after.json', after)
        except Exception as error:
            report['status'] = 'FAIL'
            report['sourceVerificationError'] = str(error)
        report['finishedAtUtc'] = now()
        report['elapsedSeconds'] = round(time.monotonic() - started, 3)
        save(out / 'receipt.json', report)
        print(json.dumps(report), flush=True)
    return 0 if report['status'] == 'PASS_BUILD_ONLY' else 1


def unit_state(unit):
    p = subprocess.run(['systemctl', 'show', unit, '--no-pager', '--property=LoadState,MainPID,ActiveState,SubState,ControlGroup,MemoryCurrent,MemoryPeak,Result,MemoryMax,MemorySwapMax,CPUQuotaPerSecUSec,PrivateNetwork,RuntimeMaxUSec,TimeoutStopUSec,KillMode,User,Group'], capture_output=True, text=True, timeout=5)
    return dict(x.split('=', 1) for x in p.stdout.splitlines() if '=' in x)


def process_identity(pid):
    try:
        raw = Path('/proc/' + str(pid) + '/stat').read_text()
        parts = raw[raw.rindex(')') + 2:].split()
        return {'pid': int(pid), 'start': parts[19], 'state': parts[0]}
    except (OSError, ValueError, IndexError):
        return None


def duration_us(value):
    need(re.fullmatch(r'(?:[0-9]+(?:us|ms|s|min|h|d)\s*)+', value or '') is not None, 'Unrecognized systemd duration')
    scale = {'us': 1, 'ms': 1000, 's': 1000000, 'min': 60000000, 'h': 3600000000, 'd': 86400000000}
    return sum(int(number) * scale[unit] for number, unit in re.findall(r'([0-9]+)(us|ms|s|min|h|d)', value))


def observe_caps(state):
    need(state.get('MemoryMax') == str(2 * GIB) and state.get('MemorySwapMax') == '0', 'Observed memory caps differ')
    need(duration_us(state.get('CPUQuotaPerSecUSec')) == 1000000, 'Observed CPU cap differs')
    need(duration_us(state.get('RuntimeMaxUSec')) == 210000000 and duration_us(state.get('TimeoutStopUSec')) == 10000000, 'Observed time limits differ')
    need(state.get('PrivateNetwork') == 'yes' and state.get('KillMode') == 'control-group', 'Observed isolation/cleanup differs')
    need(state.get('User') == str(os.getuid()) and state.get('Group') == str(os.getgid()), 'Worker identity differs from the owned CI runner')


def stop_owned(unit, reasons, reason):
    reasons.append(reason)
    subprocess.run(['sudo', '-n', 'systemctl', 'stop', unit], capture_output=True, timeout=15, check=False)


def controller(args, out):
    pre = readiness(args.sha)
    if not args.execute:
        print(json.dumps({'status': 'READY_FOR_REVIEWED_CI_ATTEMPT', 'preflight': pre, 'commands': commands(out, args.sha), 'build': 'NOT_RUN'}))
        return 0
    accepted = contract.admission()
    need(args.source_reference == accepted['sourceAcceptanceReference'], 'Source acceptance reference differs from admitted record')
    need(args.slot_reference and args.slot_reference.startswith('github-run:'), 'Record the owned disposable CI run reference')
    need(not out.exists(), 'Artifact directory already exists; never reuse or replace it')
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    with (ARTIFACTS / 'combined-build.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        unit = 'tadazz-ci-build-' + args.sha[:12] + '-' + args.label + '.service'
        expected_group = '/system.slice/' + unit
        group = Path('/sys/fs/cgroup') / expected_group.lstrip('/')
        initial = unit_state(unit)
        need(initial.get('LoadState') == 'not-found' and not group.exists(), 'Owned unit name already exists; preserve it')
        need(os.getuid() != 0, 'Controller runs as the ordinary hosted-runner user')
        out.mkdir(mode=0o700)
        save(out / 'launch.json', {'atUtc': now(), 'sourceHead': args.sha, 'runnerSha256': sha(__file__), 'toolkitSha': pre['toolkitSha'], 'toolchainSha256': TOOLCHAIN_SHA256, 'sourceAcceptanceReference': args.source_reference, 'sharedSlotReference': args.slot_reference, 'sharedSlotAllocatedBy': 'Separately authorized isolated standard GitHub runner; no GCP slot used', 'resourceCaps': {'MemoryMax': 2 * GIB, 'MemorySwapMax': 0, 'CPUQuota': '100%', 'RuntimeMaxSec': 210, 'innerSeconds': INNER_SECONDS}, 'preflight': pre})
        worker_args = [
            '/usr/bin/python3', str(Path(__file__).resolve()), args.sha,
            '--label', args.label, '--repo', str(REPO), '--node', NODE,
            '--browsers', str(BROWSERS), '--toolchain', str(TOOLCHAIN),
            '--toolchain-sha256', TOOLCHAIN_SHA256, '--worker',
        ]
        argv = [
            'sudo', '-n', 'systemd-run', '--unit=' + unit, '--collect', '--wait',
            '--pipe', '--quiet', '--property=Type=exec',
            '--property=User=' + str(os.getuid()), '--property=Group=' + str(os.getgid()),
            '--property=PrivateNetwork=yes', '--property=MemoryMax=2147483648',
            '--property=MemorySwapMax=0', '--property=CPUQuota=100%',
            '--property=RuntimeMaxSec=210', '--property=TimeoutStopSec=10',
            '--property=KillMode=control-group', *worker_args,
        ]
        observations, known, forced = [], {}, []
        caps_seen, code, p = False, None, None
        started = time.monotonic()
        def interrupted(signum, _frame):
            raise RuntimeError('Controller interrupted by signal ' + str(signum))
        original_handlers = {signum: signal.signal(signum, interrupted) for signum in (signal.SIGTERM, signal.SIGINT)}
        try:
            with (out / 'unit.log').open('x') as log:
                p = subprocess.Popen(argv, stdout=log, stderr=subprocess.STDOUT)
                while p.poll() is None:
                    state = unit_state(unit)
                    event = {'atUtc': now(), 'state': state}
                    observed_group = state.get('ControlGroup')
                    if observed_group:
                        need(observed_group == expected_group, 'Unexpected or root cgroup; refuse traversal')
                        if state.get('MainPID', '0') != '0':
                            observe_caps(state)
                            caps_seen = True
                        try:
                            event['memoryEvents'] = dict((key, int(value)) for key, value in (line.split() for line in (group / 'memory.events').read_text().splitlines()))
                            for file in group.rglob('cgroup.procs'):
                                for pid in file.read_text().splitlines():
                                    identity = process_identity(pid)
                                    if identity:
                                        known[(identity['pid'], identity['start'])] = identity
                        except OSError as error:
                            event['cgroupReadRace'] = type(error).__name__
                    observations.append(event)
                    if time.monotonic() - started > 235:
                        stop_owned(unit, forced, 'Stopped only owned unit after original controller deadline')
                        break
                    time.sleep(.5)
                code = p.wait(timeout=15)
        except BaseException as error:
            forced.append('Controller failure: ' + type(error).__name__ + ': ' + str(error))
        finally:
            for signum in original_handlers:
                signal.signal(signum, signal.SIG_IGN)
            current = unit_state(unit)
            if p is not None and (p.poll() is None or current.get('MainPID', '0') != '0' or current.get('ControlGroup')):
                try:
                    stop_owned(unit, forced, 'Stopped only owned unit during controller failure cleanup')
                except Exception as error:
                    forced.append('Owned stop failed: ' + type(error).__name__)
                try:
                    code = p.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    forced.append('systemd-run collector did not exit')
            probes = []
            for index in range(2):
                if index:
                    time.sleep(.5)
                state = unit_state(unit)
                surviving = [value for (pid, birth) in known if (value := process_identity(pid)) and value['start'] == birth]
                probes.append({'atUtc': now(), 'state': state, 'ownedCgroupAbsent': not group.exists(), 'ownedProcessIdentities': surviving})
            closed = (p is None or p.poll() is not None) and all(row['state'].get('LoadState') in ['loaded', 'not-found'] and row['state'].get('MainPID') == '0' and row['state'].get('ActiveState') in ['inactive', 'failed'] and not row['state'].get('ControlGroup') and row['ownedCgroupAbsent'] and not row['ownedProcessIdentities'] for row in probes)
            oom = any(row.get('memoryEvents', {}).get('oom', 0) or row.get('memoryEvents', {}).get('oom_kill', 0) for row in observations)
            try:
                receipt = json.loads((out / 'receipt.json').read_text()) if (out / 'receipt.json').is_file() else {}
            except Exception as error:
                receipt = {}
                forced.append('Original worker receipt incomplete: ' + type(error).__name__)
            passed = code == 0 and receipt.get('status') == 'PASS_BUILD_ONLY' and caps_seen and closed and not forced and not oom
            final = {'atUtc': now(), 'status': 'PASS_BUILD_ONLY' if passed else 'FAIL', 'sourceHead': args.sha, 'unit': unit, 'systemdExit': code, 'runnerStatus': receipt.get('status'), 'runnerReceiptSha256': sha(out / 'receipt.json') if receipt else None, 'observedOriginalCaps': caps_seen, 'closed': closed, 'physicalProbes': probes, 'observedMemoryPeak': max([int(row['state']['MemoryPeak']) for row in observations if row['state'].get('MemoryPeak', '').isdigit()] + [0]), 'observedOOM': oom, 'forced': forced, 'ports': 'PrivateNetwork=yes; original six-check component helper must close its loopback server and browser', 'productionChanged': False, 'productBrowserAcceptance': 'NOT_RUN', 'retentionPackaging': 'NOT_RETAINED_COMPUTE_ONLY'}
            save(out / 'resource-observations.json', observations)
            save(out / 'slot-release.json', final)
            for signum, handler in original_handlers.items():
                signal.signal(signum, handler)
        print(json.dumps(final), flush=True)
        return 0 if passed else 1


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sha')
    parser.add_argument('--label', required=True)
    parser.add_argument('--execute', action='store_true')
    parser.add_argument('--source-reference')
    parser.add_argument('--slot-reference')
    parser.add_argument('--worker', action='store_true', help=argparse.SUPPRESS)
    parser.add_argument('--repo', type=Path, required=True)
    parser.add_argument('--node', required=True)
    parser.add_argument('--browsers', type=Path, required=True)
    parser.add_argument('--toolchain', type=Path, required=True)
    parser.add_argument('--toolchain-sha256', required=True)
    args = parser.parse_args()
    global REPO, ARTIFACTS, NODE, BROWSERS, TOOLCHAIN, TOOLCHAIN_SHA256
    REPO = contract.physical_directory(args.repo)
    need(REPO == contract.TOOLKIT / 'candidate-source', 'Only the owned source checkout is permitted')
    ARTIFACTS = REPO / 'work' / 'candidate-compute'
    NODE = str(Path(args.node).resolve(strict=True))
    BROWSERS = contract.physical_directory(args.browsers)
    TOOLCHAIN = args.toolchain.resolve(strict=True)
    need(contract.full_sha(args.toolchain_sha256, 64), 'Toolchain digest required')
    TOOLCHAIN_SHA256 = args.toolchain_sha256
    need(BROWSERS.parent == TOOLCHAIN.parent.parent and BROWSERS.name == 'tadazz-browsers-' + args.label, 'Browser path must belong to the exact CI attempt')
    need(re.fullmatch('[a-z0-9-]{1,36}', args.label), 'Use a fresh simple artifact label')
    out = ARTIFACTS / args.label
    if args.worker:
        need(out.is_dir() and (out / 'launch.json').is_file(), 'Worker requires the owned controller launch receipt')
        return worker(args.sha, out)
    return controller(args, out)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:
        print(json.dumps({'status': 'BLOCKED_BEFORE_BUILD', 'error': str(error), 'atUtc': now()}))
        sys.exit(1)
