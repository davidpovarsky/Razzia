"""Exact-artifact integrated Tadazz deployment; explicit stage then activate with rollback.

Production environment, tenant payloads, billing and phone gateway are preserved.
Credentials stay on the deployment host. No customer mutation is performed.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sqlite3
import subprocess
import tarfile
import time
import uuid

import deploy_base as ops

ROOT = Path(__file__).resolve().parent
CONFIG_PATH = Path('/var/lib/tadazz-release-5312660/config')
TAG = 'tadazz:help-excel-20261203'
ROLLBACK = 'tadazz-pre-help-excel-20261203'
FAILED = 'tadazz-failed-help-excel-20261203'
QUALIFIER = 'tadazz-isolated-help-excel-20261203'
EXAMPLE_ASSET = {
    'path': 'web/tadazz-show/originals/royal-quiz/backdrop.png',
    'bytes': 809860,
    'sha256': 'de6b0789fab788d78dae61ea44f490b35500099ee592b5929fcae074ad588f68',
}
REQUIRED = {
    'web/index.html',
    EXAMPLE_ASSET['path'],
    'web/tadazz-application-runtime/renderer.mjs',
    'web/tadazz-application-runtime/renderer.css',
    'socket/index.cjs', 'socket/artifact.json',
    'mcp/full-show.html', 'mcp/full-show.js', 'mcp/full-show.css',
    'mcp/full-show-artifact.json', 'mcp/full-show-entry-inputs.json',
}

def need(condition, message):
    if not condition:
        raise RuntimeError(message)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def command(parts, timeout=120, **kwargs):
    result = subprocess.run(parts, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            timeout=timeout, **kwargs)
    if result.returncode:
        raise RuntimeError('Command failed: ' + ' '.join(parts[:3]) + '\n' +
                           result.stderr.decode(errors='replace')[-1000:])
    return result.stdout

def file_allowed(name):
    if not isinstance(name, str) or '\\' in name:
        return False
    path = PurePosixPath(name)
    if path.is_absolute() or str(path) != name or any(p in ('.', '..') for p in path.parts):
        return False
    if any(p.startswith('.') for p in path.parts):
        return False
    if name in REQUIRED or name in {
        'web/tadazz-show/family-mixup/media/manifest.json',
        'web/tadazz-show/family-mixup/media/validation.json',
    }:
        return True
    if name.startswith('web/assets/'):
        return path.suffix.lower() in {'.js', '.css', '.png', '.webp', '.svg', '.jpg', '.jpeg', '.woff', '.woff2', '.ttf', '.mp3', '.wav', '.mp4', '.webm'}
    if name.startswith('web/tadazz-show/'):
        return path.suffix.lower() in {'.png', '.webp', '.svg', '.jpg', '.jpeg', '.mp4', '.webm', '.glb', '.gltf'}
    return False

def verify_example_asset(item):
    need(all(item.get(key) == expected for key, expected in EXAMPLE_ASSET.items()),
         'Reviewed canonical Excel example asset differs')


def manifest():
    value = json.loads((ROOT / 'release.json').read_bytes())
    need(value.get('format') == 'tadazz-integrated-release-v1', 'Manifest format rejected')
    for field in ['revision', 'baseContainer']:
        width = 40 if field == 'revision' else 64
        need(re.fullmatch('[a-f0-9]{' + str(width) + '}', value.get(field, '')), 'Invalid release identity')
    need(re.fullmatch('sha256:[a-f0-9]{64}', value.get('baseImage', '')), 'Invalid base image')
    bundle = value['bundle']
    need(bundle['name'] == 'integrated-release.tgz' and re.fullmatch('[a-f0-9]{64}', bundle['sha256']), 'Invalid archive identity')
    files = value['files']
    need(isinstance(files, list) and len(files) >= len(REQUIRED), 'Missing artifact entries')
    paths = set()
    for item in files:
        name = item.get('path')
        need(file_allowed(name) and name not in paths, 'Rejected or duplicate artifact path')
        need(type(item.get('bytes')) is int and item['bytes'] > 0 and
             re.fullmatch('[a-f0-9]{64}', item.get('sha256', '')), 'Invalid artifact digest')
        paths.add(name)
    need(REQUIRED <= paths, 'Required artifact missing')
    verify_example_asset(next(item for item in files if item['path'] == EXAMPLE_ASSET['path']))
    return value

def current(value):
    live = ops.inspect('tadazz')
    need(live['Id'] == value['baseContainer'] and live['Image'] == value['baseImage'] and
         live['State']['Running'], 'Production changed since the release snapshot')
    mounts = live['Mounts']
    need(len(mounts) == 1 and mounts[0]['Destination'] == '/app/config' and
         mounts[0]['Type'] == 'bind' and mounts[0]['RW'] and
         Path(mounts[0]['Source']).resolve(strict=True) == CONFIG_PATH,
         'Production mount differs from the inspected deployment')
    return live

def image(name):
    return json.loads(command(['docker', 'image', 'inspect', name]))[0]

def billing_snapshot():
    with sqlite3.connect((CONFIG_PATH / 'tadazz-billing.sqlite').as_uri() + '?mode=ro', uri=True) as db:
        tables = db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").fetchall()
        result = {}
        for (table,) in tables:
            escaped = table.replace('"', '""')
            rows = db.execute('SELECT * FROM "' + escaped + '"').fetchall()
            values = sorted(json.dumps(row, default=lambda data: data.hex(), separators=(',', ':')) for row in rows)
            result[table] = digest('\n'.join(values).encode())
        return result

def routes(value):
    result = [['/', 200, next(f['sha256'] for f in value['files'] if f['path'] == 'web/index.html')]]
    for item in value['files']:
        name = item['path']
        if name.startswith('web/tadazz-application-runtime/'):
            result.append(['/api/extensions/preview/public-runtime/' + item['sha256'] + '/' + name.rsplit('/', 1)[1], 200, item['sha256']])
        elif name.startswith('web/') and name != 'web/index.html':
            result.append(['/' + name[4:], 200, item['sha256']])
    result.extend([
        ['/tadazz-show/family-mixup/family-emblem-jewish-20261203.webp', 200, 'cec8c65e30f318971f5e0cd04352ef4f6b2d54f13f6f4b21705bfc9ad4c52150'],
        ['/tadazz-show/family-mixup/poster-jewish-20261203.webp', 200, 'a7d71e8d52ef7d9095d4fbc59ab5df83c0fffdbe7a3a70b05bf072f33a53ffc2'],
    ])
    for name in ['archives', 'castlewood', 'leaderboard', 'legends', 'secrets', 'verdict', 'winner']:
        result.append([f'/tadazz-show/family-mixup/interims/{name}.webp', 200, None])
    result.extend([[path, 401, None] for path in [
        '/api/quizz', '/api/accounts/me',
        '/api/extensions/studio-games/p93CtyEc44RcGdlvH6ffp',
        '/api/extensions/preview/quizzes/p93CtyEc44RcGdlvH6ffp']])
    result.extend([[path, 200, None] for path in ['/api/health', '/studio/oauth-consent', '/.well-known/oauth-protected-resource']])
    return result

def verify_overlay(value, overlay):
    expected = {f['path']: f for f in value['files']}
    observed = {str(p.relative_to(overlay)) for p in overlay.rglob('*') if p.is_file()}
    need(observed == set(expected), 'Overlay file membership differs')
    for name, item in expected.items():
        path = overlay / name
        need(not path.is_symlink() and path.stat().st_size == item['bytes'] and
             ops.digest(path) == item['sha256'], 'Artifact bytes differ: ' + name)
    widget = json.loads((overlay / 'mcp/full-show-artifact.json').read_bytes())
    host = json.loads((overlay / 'socket/artifact.json').read_bytes())
    need(widget['resourceUri'] == 'ui://tadazz/full-show/v3.html' and widget['origin'] == 'https://tadazz.com' and
         widget['sha256'] == ops.digest(overlay / 'mcp/full-show.html'), 'Widget admission manifest differs')
    need(host['sha256'] == ops.digest(overlay / 'socket/index.cjs') and
         host['fullShowManifestSha256'] == ops.digest(overlay / 'mcp/full-show-artifact.json'), 'Host/widget linkage differs')
    preview = value['applicationPreviewManifest']
    need(preview.get('available') is True, 'Native preview is unavailable')
    for item in preview['files']:
        need(item['name'] in ('renderer.mjs', 'renderer.css'), 'Unexpected preview filename')
        physical = expected['web/tadazz-application-runtime/' + item['name']]
        need(item['sha256'] == physical['sha256'] and item['bytes'] == physical['bytes'], 'Native preview admission bytes differ')

def qualify(value, candidate):
    bootstrap = r'''const fs=require('fs'),crypto=require('crypto'),cp=require('child_process');
const p='/app/config/extensions/mcp-service';fs.mkdirSync(p,{recursive:true,mode:0o700});fs.chmodSync('/app/config',0o700);fs.chmodSync('/app/config/extensions',0o700);
const {privateKey}=crypto.generateKeyPairSync('ed25519');
fs.writeFileSync(p+'/runtime.json',JSON.stringify({version:1,origin:'https://tadazz.com',keyId:'integrated-isolated',signingPrivateKeyPem:privateKey.export({format:'pem',type:'pkcs8'}),ticketEncryptionKey:crypto.randomBytes(32).toString('base64url'),clients:[{clientId:'integrated-isolated',redirectUris:['https://host.example.invalid/callback'],scopes:['tadazz.catalog.read','tadazz.drafts.read','tadazz.drafts.write','tadazz.library.write']}]}),{mode:0o600});
process.exit(cp.spawnSync('supervisord',['-c','/etc/supervisord.conf'],{stdio:'inherit'}).status??1);'''
    args = ['docker', 'run', '-d', '--name', QUALIFIER, '--network=none', '--tmpfs', '/app/config:rw,nosuid,nodev,size=67108864,mode=0700', '--memory=1g']
    for entry in ['NODE_ENV=production', 'CONFIG_PATH=/app/config', 'TADAZZ_SITE_ENABLED=true', 'TADAZZ_ACCOUNTS_ENABLED=true', 'TADAZZ_MCP_SERVICE_ENABLED=true', 'TADAZZ_INLINE_GAME_PREVIEW_ENABLED=true', 'TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED=true', 'TADAZZ_PACKAGE_RUNTIME_ENABLED=true', 'TADAZZ_PACKAGE_INSTALLER_ENABLED=true', 'TADAZZ_AUTH_EMAIL_FROM=fixture@example.invalid', 'RESEND_API_KEY=isolated-no-network', 'JWT_SECRET=integrated-isolated-fixture-32-bytes-minimum', 'MANAGER_PASSWORD=integrated-isolated-only', 'TADAZZ_BILLING_ENABLED=false', 'TADAZZ_STRIPE_ENABLED=false']:
        args.extend(['-e', entry])
    command([*args, candidate, 'node', '-e', bootstrap])
    file_checks = [['/app/' + f['path'], f['sha256']] for f in value['files']]
    probe = 'const pairs=' + json.dumps(routes(value)) + ';const files=' + json.dumps(file_checks) + r''';
const crypto=require('crypto'),http=require('http'),fs=require('fs');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const request=path=>new Promise((resolve,reject)=>{const req=http.get({hostname:'127.0.0.1',port:3000,path,headers:{host:'tadazz.com'},timeout:4000},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks)}));res.on('error',reject)});req.on('error',reject);req.on('timeout',()=>req.destroy(Error('probe-timeout')))});
(async()=>{for(const [file,sha] of files)if(hash(fs.readFileSync(file))!==sha)throw Error('physical artifact mismatch');for(const [path,status,sha] of pairs){const r=await request(path);if(r.status!==status||sha&&hash(r.body)!==sha)throw Error(path+' status '+r.status+' or digest');}})().catch(e=>{console.error(e.message);process.exit(1)});'''
    try:
        deadline = time.monotonic() + 50
        while True:
            check = subprocess.run(['docker', 'exec', QUALIFIER, 'node', '-e', probe], capture_output=True, timeout=35)
            if not check.returncode:
                break
            need(time.monotonic() < deadline, 'Isolated qualification failed: ' + check.stderr.decode(errors='replace')[-900:])
            time.sleep(1)
    finally:
        command(['docker', 'rm', '-f', QUALIFIER])

def stage():
    value = manifest()
    current(value)
    need(not (ROOT / 'deployment-result.json').exists(), 'Deployment result exists; inspect status before retry')
    archive = ROOT / value['bundle']['name']
    need(archive.stat().st_size == value['bundle']['bytes'] and ops.digest(archive) == value['bundle']['sha256'], 'Release archive identity differs')
    target = ROOT / 'image'
    overlay = target / 'overlay'
    need(not overlay.exists(), 'Staged overlay already exists; inspect it before another stage')
    overlay.mkdir(parents=True, mode=0o700)
    expected = {f['path'] for f in value['files']}
    with tarfile.open(archive, 'r:gz') as tar:
        members = tar.getmembers()
        seen = set()
        for member in members:
            name = member.name.rstrip('/')
            need(not name.startswith('/') and '..' not in PurePosixPath(name).parts and not member.issym() and not member.islnk(), 'Unsafe archive member')
            if member.isdir():
                need(any(p.startswith(name + '/') for p in expected), 'Unexpected archive directory')
            else:
                need(member.isfile() and name in expected and name not in seen, 'Unexpected archive file')
                seen.add(name)
        need(seen == expected, 'Archive member list differs from release manifest')
        tar.extractall(overlay, filter='data')
    for item in overlay.rglob('*'):
        item.chmod(0o755 if item.is_dir() else 0o644 if item.relative_to(overlay).parts[0] == 'web' else 0o600)
    verify_overlay(value, overlay)
    (target / 'Dockerfile').write_text('FROM ' + value['baseImage'] + '\nCOPY overlay/ /app/\nLABEL org.opencontainers.image.revision="' + value['revision'] + '"\n')
    output = command(['docker', 'build', '--pull=false', '--network=none', '-t', TAG, str(target)], env={**os.environ, 'DOCKER_BUILDKIT': '0'}, timeout=180)
    (ROOT / 'docker-build.log').write_bytes(output)
    built = image(TAG)
    need(built['RootFS']['Layers'][:-1] == image(value['baseImage'])['RootFS']['Layers'], 'Base image was not preserved')
    qualify(value, built['Id'])
    report = {
        'qualified': True, 'revision': value['revision'], 'baseImage': value['baseImage'],
        'baseContainer': value['baseContainer'], 'image': built['Id'],
        'bundleSha256': value['bundle']['sha256'], 'manifestSha256': ops.digest(ROOT / 'release.json'),
        'files': len(value['files']), 'network': 'none',
        'productionDataMounted': False, 'productionChanged': False,
        'checkedRoutes': len(routes(value)),
    }
    (ROOT / 'qualification.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report), flush=True)

def inspect_optional(target):
    try:
        return ops.inspect(target)
    except RuntimeError as error:
        if str(error).endswith(': HTTP 404'):
            return None
        raise


def require_name_owner(name, container_id):
    observed = inspect_optional(name)
    need(observed is not None and observed['Id'] == container_id,
         'Container name is no longer owned by this release: ' + name)
    return observed


def require_name_available(name, container_id=None):
    observed = inspect_optional(name)
    need(observed is None or observed['Id'] == container_id,
         'Container name is already occupied: ' + name)


def set_running(container_id, running):
    observed = ops.inspect(container_id)
    if observed['State']['Running'] == running:
        return
    action = 'start' if running else 'stop?t=20'
    try:
        ops.docker_api('POST', '/containers/' + container_id + '/' + action)
    except Exception:
        # A lost response is not evidence that Docker did not complete it.
        if ops.inspect(container_id)['State']['Running'] != running:
            raise
    need(ops.inspect(container_id)['State']['Running'] == running,
         'Owned container did not reach the requested state')


def rename_owned(container_id, name):
    require_name_available(name, container_id)
    if ops.inspect(container_id)['Name'] == '/' + name:
        return
    try:
        ops.docker_api('POST', '/containers/' + container_id + '/rename?name=' + name)
    except Exception:
        if ops.inspect(container_id)['Name'] != '/' + name:
            raise
    require_name_owner(name, container_id)


def restore_owned_release(live, candidate, replacement_id, transaction):
    original_id = live['Id']
    original = ops.inspect(original_id)
    need(original['Image'] == live['Image'], 'Original container image changed')
    current_name = inspect_optional('tadazz')
    if replacement_id is None and current_name is not None:
        labels = current_name['Config'].get('Labels') or {}
        if (current_name['Image'] == candidate and
                labels.get('com.tadazz.release.transaction') == transaction):
            replacement_id = current_name['Id']
    replacement = inspect_optional(replacement_id) if replacement_id is not None else None
    if replacement is not None:
        labels = replacement['Config'].get('Labels') or {}
        need(replacement['Image'] == candidate and
             labels.get('com.tadazz.release.transaction') == transaction,
             'Replacement ownership cannot be established')
    allowed = {original_id}
    if replacement is not None:
        allowed.add(replacement['Id'])
    need(current_name is None or current_name['Id'] in allowed,
         'Foreign container owns the live name; automatic rollback stopped')
    if replacement is not None:
        require_name_available(FAILED, replacement['Id'])
        set_running(replacement['Id'], False)
        rename_owned(replacement['Id'], FAILED)
    require_name_available('tadazz', original_id)
    rename_owned(original_id, 'tadazz')
    set_running(original_id, True)
    ops.wait_health()
    require_name_owner('tadazz', original_id)
    return {'originalContainer': original_id, 'failedContainer': replacement_id}


def activate():
    value = manifest()
    live = current(value)
    need(not (ROOT / 'deployment-result.json').exists(), 'Deployment result exists; inspect status before retry')
    qualification = json.loads((ROOT / 'qualification.json').read_bytes())
    candidate = image(TAG)['Id']
    need(qualification.get('qualified') is True and qualification['revision'] == value['revision'] and
         qualification['baseImage'] == value['baseImage'] and qualification['baseContainer'] == value['baseContainer'] and
         qualification['image'] == candidate and qualification['bundleSha256'] == value['bundle']['sha256'] and
         qualification['manifestSha256'] == ops.digest(ROOT / 'release.json'), 'Exact candidate qualification is missing')
    verify_overlay(value, ROOT / 'image/overlay')
    require_name_available(ROLLBACK)
    require_name_available(FAILED)
    before_auth = ops.probe('https://tadazz.com/api/auth/mode')
    before_catalog = ops.probe('https://tadazz.com/api/billing/catalog')
    before_billing = ops.probe('https://tadazz.com/api/billing/config')
    gateway = ops.inspect('tadazz-phone-gateway')['Id']
    transaction = uuid.uuid4().hex
    report = {
        'success': False, 'revision': value['revision'], 'previousImage': live['Image'],
        'previousContainer': live['Id'], 'image': candidate, 'rollbackContainer': ROLLBACK,
        'startedAt': time.time(), 'bundleSha256': value['bundle']['sha256'],
        'manifestSha256': ops.digest(ROOT / 'release.json'),
        'transaction': transaction,
    }
    mutation_requested = False
    replacement_id = None
    try:
        # Re-read all runtime fields after slow public/artifact probes. Every
        # subsequent mutation targets this immutable, inspected container ID.
        live = current(value)
        require_name_available(ROLLBACK)
        require_name_available(FAILED)
        report['activeGamesEvidence'] = ops.pre_stop_game_evidence(live)
        require_name_owner('tadazz', live['Id'])
        mutation_requested = True
        set_running(live['Id'], False)
        before = ops.asset_manifest(CONFIG_PATH)
        billing = billing_snapshot()
        backup = ROOT / 'production-data-private.tar.gz'
        command(['tar', '-czf', str(backup), '-C', str(CONFIG_PATH.parent), CONFIG_PATH.name], timeout=240)
        backup.chmod(0o600)
        command(['tar', '-tzf', str(backup)], timeout=120)
        report['privateBackupSha256'] = ops.digest(backup)
        payload = dict(live['Config'])
        payload['Image'] = candidate
        payload['Labels'] = {
            **(payload.get('Labels') or {}),
            'org.opencontainers.image.revision': value['revision'],
            'com.tadazz.release.transaction': transaction,
        }
        payload['HostConfig'] = live['HostConfig']
        require_name_owner('tadazz', live['Id'])
        rename_owned(live['Id'], ROLLBACK)
        replacement = ops.docker_api('POST', '/containers/create?name=tadazz', payload)
        replacement_id = replacement['Id']
        require_name_owner('tadazz', replacement_id)
        set_running(replacement_id, True)
        ops.wait_health()
        require_name_owner('tadazz', replacement_id)
        observed = ops.inspect(replacement_id)
        need(observed['Image'] == candidate and observed['Config']['Env'] == live['Config']['Env'] and
             observed['Mounts'] == live['Mounts'] and observed['HostConfig'] == live['HostConfig'],
             'Runtime environment or mounts changed')
        need(ops.asset_manifest(CONFIG_PATH) == before and billing_snapshot() == billing,
             'Customer files or billing history changed')
        need(ops.probe('https://tadazz.com/api/auth/mode') == before_auth and
             ops.probe('https://tadazz.com/api/billing/catalog') == before_catalog and
             ops.probe('https://tadazz.com/api/billing/config') == before_billing,
             'Authentication or pricing changed')
        need(ops.inspect('tadazz-phone-gateway')['Id'] == gateway, 'Phone gateway changed')
        verified = []
        for route, status, sha in routes(value):
            data = ops.probe('https://tadazz.com' + route, status=status)
            need(sha is None or digest(data) == sha, 'Live artifact differs: ' + route)
            verified.append({'path': route, 'status': status, **({'sha256': sha} if sha else {})})
        require_name_owner('tadazz', replacement_id)
        require_name_owner(ROLLBACK, live['Id'])
        report.update(
            success=True, container=replacement_id, authUnchanged=True, pricingUnchanged=True,
            phoneGatewayUnchanged=True, privateDataUnchanged=True, billingHistoryUnchanged=True,
            environmentUnchanged=True, mountsUnchanged=True, verifiedRoutes=verified, finishedAt=time.time(),
        )
    except Exception as error:
        report['failure'] = str(error)
        if mutation_requested:
            try:
                report['rollbackReconciliation'] = restore_owned_release(
                    live, candidate, replacement_id, transaction)
                report['serviceRolledBack'] = True
            except Exception as rollback_error:
                report['rollbackFailure'] = str(rollback_error)
        raise
    finally:
        (ROOT / 'deployment-result.json').write_text(json.dumps(report, indent=2) + '\n')
        print(json.dumps(report), flush=True)


def status():
    live = ops.inspect('tadazz')
    result = {
        'currentContainer': live['Id'],
        'currentImage': live['Image'],
        'running': live['State']['Running'],
        'revision': live['Config'].get('Labels', {}).get('org.opencontainers.image.revision'),
    }
    for name in ['qualification.json', 'deployment-result.json']:
        path = ROOT / name
        if path.exists():
            result[name] = json.loads(path.read_bytes())
    print(json.dumps(result), flush=True)

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('phase', choices=['stage', 'activate', 'status'])
    args = parser.parse_args()
    os.umask(0o077)
    if args.phase == 'status':
        status()
    else:
        with Path('/var/lock/tadazz-release.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            (stage if args.phase == 'stage' else activate)()
