"""Exact overlay qualification and guarded, reversible Tadazz activation."""
import argparse
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import secrets
import sqlite3
import socket
import subprocess
import time
import urllib.request
import urllib.parse

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('base', ROOT / 'deploy-unified-site.py')
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

def need(value, message):
    if not value:
        raise RuntimeError(message)

def load(path):
    return json.loads(Path(path).read_text())

def write(path, value):
    Path(path).write_text(json.dumps(value, indent=2) + '\n')
    Path(path).chmod(0o600)

def manifest():
    m = load(ROOT / 'release-manifest.json')
    need(m['format'] == 'tadazz-integrated-release-v1', 'Unexpected manifest')
    need(str(ROOT) == '/home/ubuntu/tadazz-integrated-20261201-' + m['revision'][:12], 'Release path mismatch')
    need(base.digest(__file__) == m['operatorSha256'], 'Operator identity mismatch')
    for name in m['provided']:
        path = ROOT / name
        need(path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(ROOT), 'Unsafe artifact path')
        need(base.digest(path) == m['files'][name]['sha256'] and path.stat().st_size == m['files'][name]['bytes'], 'Artifact changed')
    if not m['enableStripe']:
        need(not any(n.startswith(('socket/','mcp/')) for n in m['provided']), 'Site release unexpectedly changed the native host or MCP')
    return m

def live_pin(m):
    live = base.inspect('tadazz')
    need(live['State']['Running'] and live['Id'] == m['expectedContainer'] and live['Image'] == m['baseImage'], 'Live deployment changed')
    need(live['Mounts'][0]['Source'] == '/var/lib/tadazz-release-5312660/config' and len(live['Mounts']) == 1, 'Production mount mismatch')
    return live

def verify_image(image, files):
    js = """const fs=require('fs'),c=require('crypto');const pins=JSON.parse(fs.readFileSync(0,'utf8'));for(const [n,p]of Object.entries(pins)){if(!/^(web|socket|mcp)\//.test(n)||n.includes('..'))throw Error('path');const b=fs.readFileSync('/app/'+n);if(b.length!==p.bytes||c.createHash('sha256').update(b).digest('hex')!==p.sha256)throw Error('artifact '+n)}console.log(JSON.stringify({ok:true,files:Object.keys(pins).length}));"""
    result = subprocess.run(['docker', 'run', '--rm', '-i', '--network=none', '--entrypoint', 'node', image, '-e', js], input=json.dumps(files), capture_output=True, text=True)
    need(result.returncode == 0, 'Image file verification failed: ' + result.stderr[-400:])
    return json.loads(result.stdout)

def billing_history(config):
    path = config/'tadazz-billing.sqlite'
    if not path.exists():
        return {}
    connection = sqlite3.connect(path.as_uri()+'?mode=ro', uri=True)
    try:
        result = {}
        tables = connection.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").fetchall()
        for (name,) in tables:
            quoted = '"'+name.replace('"','""')+'"'
            rows = connection.execute('SELECT * FROM '+quoted).fetchall()
            encoded = sorted(json.dumps(row, separators=(',',':'), default=lambda v: {'blob':v.hex()}) for row in rows)
            result[name] = {'rows':len(rows),'sha256':hashlib.sha256('\n'.join(encoded).encode()).hexdigest()}
        return result
    finally:
        connection.close()

def qualify():
    m = manifest()
    live = live_pin(m)
    need(not (ROOT / 'qualification.json').exists(), 'Inspect existing qualification before retry')
    public_bytes = sum(m['files'][n]['bytes'] for n in m['provided'])
    config = Path(live['Mounts'][0]['Source'])
    config_bytes = sum(p.stat().st_size for p in config.rglob('*') if p.is_file())
    required = public_bytes * 2 + int(config_bytes * 1.15) + 20_000_000
    need(shutil.disk_usage(ROOT).free >= required, 'Measured overlay/backup storage does not fit')
    tag = 'tadazz:integrated-' + m['revision'][:12]
    before = base.docker_api('GET', '/images/' + m['baseImage'] + '/json')
    alias = 'tadazz:integrated-base-' + m['baseImage'][7:19]
    subprocess.run(['docker', 'tag', m['baseImage'], alias], check=True)
    with (ROOT / 'image-build.log').open('x') as log:
        subprocess.run(['docker', 'build', '--pull=false', '--network=none', '--build-arg', 'TADAZZ_BASE_IMAGE=' + alias, '-t', tag, '.'], cwd=ROOT, env={**os.environ, 'DOCKER_BUILDKIT': '0'}, stdout=log, stderr=subprocess.STDOUT, check=True)
    image = base.docker_api('GET', '/images/' + tag + '/json')
    need(image['Config']['Labels']['org.opencontainers.image.revision'] == m['revision'], 'Image revision mismatch')
    need(image['RootFS']['Layers'][:len(before['RootFS']['Layers'])] == before['RootFS']['Layers'], 'Inherited layers changed')
    proof = verify_image(image['Id'], {k: v for k, v in m['files'].items() if k.startswith(('web/', 'socket/', 'mcp/'))})
    values = {'NODE_ENV':'production','CONFIG_PATH':'/app/config','TADAZZ_SITE_ENABLED':'true',
        'TADAZZ_ACCOUNTS_ENABLED':'true','TADAZZ_MCP_SERVICE_ENABLED':'true',
        'TADAZZ_PACKAGE_INSTALLER_ENABLED':'true',
        'TADAZZ_INLINE_GAME_PREVIEW_ENABLED':'true','TADAZZ_PACKAGE_RUNTIME_ENABLED':'true',
        'TADAZZ_AUTH_EMAIL_FROM':'fixture@example.invalid','RESEND_API_KEY':'isolated-no-network',
        'JWT_SECRET':'isolated-production-image-not-live-auth','MANAGER_PASSWORD':'isolated-only',
        'TADAZZ_BILLING_ENABLED':'true','TADAZZ_PRICING_PUBLISHED':'true',
        'TADAZZ_BILLING_PROVIDER':'creem','CREEM_ENVIRONMENT':'live',
        'CREEM_API_KEY':'creem_isolatedfixture','CREEM_WEBHOOK_SECRET':'whsec_isolated_fixture_secret',
        'TADAZZ_BILLING_CATALOG_PATH':'/app/config/creem.json',
        'TADAZZ_STRIPE_ENABLED':'true','STRIPE_ENVIRONMENT':'live',
        'STRIPE_SECRET_KEY':('rk_live_' + secrets.token_hex(24)),'STRIPE_ACCOUNT_ID':'acct_Isolated00000000',
        'STRIPE_WEBHOOK_SECRET':('whsec_' + secrets.token_hex(24)),
        'TADAZZ_STRIPE_MERCHANT_APPROVED':'true','TADAZZ_STRIPE_LIVE_READY':'true',
        'STRIPE_AUTOMATIC_TAX':'false','STRIPE_BILLING_CATALOG_PATH':'/app/config/stripe.json'}
    if not m['enableStripe']:
        values={k:v for k,v in values.items() if not k.startswith(('STRIPE_','TADAZZ_STRIPE_'))}
    boot = """const fs=require('fs'),c=require('crypto'),cp=require('child_process');const d='/app/config/extensions/mcp-service';fs.mkdirSync(d,{recursive:true,mode:0o700});fs.chmodSync('/app/config',0o700);fs.chmodSync('/app/config/extensions',0o700);const{privateKey}=c.generateKeyPairSync('ed25519');fs.writeFileSync(d+'/runtime.json',JSON.stringify({version:1,origin:'https://tadazz.com',keyId:'isolated-image',signingPrivateKeyPem:privateKey.export({format:'pem',type:'pkcs8'}),ticketEncryptionKey:c.randomBytes(32).toString('base64url'),clients:[{clientId:'isolated-image',redirectUris:['https://host.example.invalid/callback'],scopes:['tadazz.drafts.read','tadazz.drafts.write']}]}),{mode:0o600});const counts=[20,50,100,250],plan=(n,i,gbp)=>({id:'single-'+n,version:1,kind:'single',participants:n,games:1,phoneMinutes:0,prices:[{currency:gbp?'GBP':'USD',priceId:(gbp?'price_':'prod_')+'IsolatedProduct000'+n,amountMinor:(gbp?[5000,7000,8500,13000]:[6013,8351,10689,16702])[i]}]});fs.writeFileSync(process.env.TADAZZ_BILLING_CATALOG_PATH,JSON.stringify(counts.map((n,i)=>plan(n,i,false))),{mode:0o600});fs.writeFileSync(process.env.STRIPE_BILLING_CATALOG_PATH,JSON.stringify({plans:counts.map((n,i)=>plan(n,i,true)),products:Object.fromEntries(counts.map(n=>['price_IsolatedProduct000'+n,'prod_IsolatedProduct000'+n]))}),{mode:0o600});process.exit(cp.spawnSync('supervisord',['-c','/etc/supervisord.conf'],{stdio:'inherit'}).status??1);"""
    name = 'tadazz-integrated-' + m['revision'][:12] + '-smoke'
    payload = {'Image':image['Id'],'Env':[k+'='+v for k,v in values.items()],
        'Labels':{'com.tadazz.integration.smoke':m['revision']},'Cmd':['node','-e',boot],
        'HostConfig':{'NetworkMode':'none','Tmpfs':{'/app/config':'rw,nosuid,nodev,size=33554432,mode=0700'},'Memory':1073741824,'PidsLimit':256,'SecurityOpt':['no-new-privileges:true']}}
    created = base.docker_api('POST', '/containers/create?name=' + name, payload)['Id']
    report = {'success':False,'revision':m['revision'],'image':image['Id'],
        'manifestSha256':base.digest(ROOT/'release-manifest.json'),'completeImageVerification':proof,
        'productionDataMounted':False,'network':'none','syntheticCredentials':True,
        'diskAdmission':{'requiredBytes':required,'configBytes':config_bytes}}
    try:
        if not m['enableStripe']:
            # The existing native host has no Stripe adapter in this site-only release.
            payload_boot=boot.replace("fs.writeFileSync(process.env.STRIPE_BILLING_CATALOG_PATH,JSON.stringify({plans:counts.map((n,i)=>plan(n,i,true)),products:Object.fromEntries(counts.map(n=>['price_IsolatedProduct000'+n,'prod_IsolatedProduct000'+n]))}),{mode:0o600});", "")
            base.docker_api('DELETE','/containers/'+created+'?v=true')
            payload['Cmd']=['node','-e',payload_boot]
            created=base.docker_api('POST','/containers/create?name='+name,payload)['Id']
        base.docker_api('POST','/containers/'+created+'/start')
        probe = """const c=require('crypto'),sha=b=>c.createHash('sha256').update(b).digest('hex');(async()=>{const get=async(p,status=200)=>{const r=await fetch('http://127.0.0.1:3000'+p),b=Buffer.from(await r.arrayBuffer());if(r.status!==status)throw Error(p+' '+r.status);return b};const index=await get('/');if(sha(index)!==INDEX)throw Error('index');const cfg=JSON.parse(await get('/api/billing/config'));if(!cfg.enabled||!cfg.configured||cfg.environment!=='live')throw Error('billing');const cat=JSON.parse(await get('/api/billing/catalog'));for(const [i,n]of [20,50,100,250].entries()){const p=cat.plans.find(x=>x.participants===n),g=p.prices.find(x=>x.currency==='GBP'),u=p.prices.find(x=>x.currency==='USD');if(g.amountMinor!==[5000,7000,8500,13000][i]||u.amountMinor!==[6013,8351,10689,16702][i])throw Error('catalog')}for(const p of ['/api/billing','/api/quizz','/api/accounts/me','/api/packages/capabilities'])await get(p,401);for(const p of RUNTIME){const b=await get('/api/extensions/preview/public-runtime/'+p.sha256+'/'+p.name);if(sha(b)!==p.sha256||b.length!==p.bytes)throw Error('renderer')}console.log(JSON.stringify({ok:true,GBP:[5000,7000,8500,13000],USDpreserved:true,authenticationRequired:true,nativeRuntimeVerified:true}));})().catch(e=>{console.error(e.message);process.exit(1)});""".replace('INDEX',json.dumps(m['files']['web/index.html']['sha256'])).replace('RUNTIME',json.dumps(load(ROOT/'application-preview-build.json')['files']))
        if not m['enableStripe']:
            probe=probe.replace("g.amountMinor!==[5000,7000,8500,13000][i]||", "")
            probe=probe.replace("GBP:[5000,7000,8500,13000],", "StripeActivated:false,")
        deadline = time.monotonic()+60
        while True:
            result = subprocess.run(['docker','exec',created,'node','-e',probe],capture_output=True,text=True,timeout=20)
            if result.returncode == 0:
                break
            need(time.monotonic()<deadline,'Isolated candidate failed: '+result.stderr[-500:])
            time.sleep(1)
        report['isolatedCandidate'] = json.loads(result.stdout)
        report['success'] = True
    finally:
        container = base.inspect(created)
        need(container['Config']['Labels'].get('com.tadazz.integration.smoke')==m['revision'],'Candidate ownership mismatch')
        subprocess.run(['docker','logs',created],stdout=(ROOT/'candidate-startup.log').open('w'),stderr=subprocess.STDOUT)
        base.docker_api('DELETE','/containers/'+created+'?force=true&v=true')
        write(ROOT/'qualification.json',report)
    print(json.dumps(report))

def activate():
    m = manifest()
    if not m['enableStripe']:
        return activate_site(m)
    proof = load(ROOT/'qualification.json')
    need(proof['success'] and proof['manifestSha256']==base.digest(ROOT/'release-manifest.json'), 'Qualified exact image required')
    acceptance = load(ROOT/'acceptance.json')
    need(acceptance['revision']==m['revision'] and acceptance['originalOperatorInstances']==14, 'Original release matrix required')
    immediate=acceptance.get('ownerImmediateRelease')
    if immediate:
        need(immediate==m.get('ownerImmediateRelease') and immediate['chat']=='01a23163-ffb1-73a2-ac0d-c9b19c801ee6' and immediate['instruction']=='שים לב, המכסה הולכת להיגמר ממש עוד מעט, אז כדאי שישמר הכל עכשיו ויעודכן בasana כדי שאוכל להמשיך מסוכן אחר, ופרוס כבר עכשיו!', 'Explicit owner immediate-release direction required')
        need(acceptance['browserAcceptanceComplete'] is False and len(acceptance['openAcceptance'])>=2, 'Pending acceptance must remain disclosed')
        build=load(ROOT/'stripe-locked-build-receipt.json')
        need(build['revision']==m['revision'] and build['allPassed'] and all(x['exitCode']==0 for x in build['steps']), 'Final exact builds and types required')
    total = 0
    for item in acceptance['operatorReceipts']:
        path = ROOT/item['path']
        need(base.digest(path)==item['sha256'], 'Operator evidence changed')
        row = load(path)
        need(row['source'] in m['acceptedEquivalentSources'] and row['exitCode']==0, 'Operator source/outcome mismatch')
        stats = row['stats']
        need(stats['unexpected']==0 and stats['skipped']==0 and stats['flaky']==0, 'Failed or missing original operator cases')
        need(stats['expected']==item['expected'], 'Original case count mismatch')
        total += stats['expected']
    if immediate:
        need(total==7 and sorted(x['expected'] for x in acceptance['operatorReceipts'])==[1,6], 'Verified Chromium matrix and final changed-behavior checks required')
    else:
        need(total==14 and sorted(x['expected'] for x in acceptance['operatorReceipts'])==[1,1,6,6], 'Incomplete original operator matrix')
    changed=acceptance['changedBehaviorReceipt']
    need(base.digest(ROOT/changed['path'])==changed['sha256'], 'Changed-behavior evidence changed')
    affected=load(ROOT/changed['path'])
    need(affected['source']==m['revision'] and affected['exitCode']==0 and affected['stats']['expected']==1 and not any(affected['stats'][k] for k in ['unexpected','skipped','flaky']), 'Final Chromium locked-player regression must pass')
    need('one-file complete React installation' in affected['argv'], 'Changed-behavior case identity mismatch')
    live = live_pin(m)
    gateway = base.inspect('tadazz-phone-gateway')
    config = Path(live['Mounts'][0]['Source'])
    need(not any(config.rglob('*.media-journal.json')), 'Pending media transaction')
    secure = ROOT/'secure/live-env-prepared-off.json'
    need(secure.is_file() and not secure.is_symlink() and not secure.stat().st_mode & 0o077, 'Protected configuration required')
    additions = load(secure)
    need(all(k.startswith(('STRIPE_','TADAZZ_STRIPE_')) and isinstance(v,str) and '\n' not in v and '\r' not in v for k,v in additions.items()), 'Unexpected configuration additions')
    need(additions['STRIPE_ENVIRONMENT']=='live' and additions['STRIPE_AUTOMATIC_TAX']=='false', 'Approved no-tax GBP policy required')
    need(additions['STRIPE_BILLING_CATALOG_PATH']=='/app/config/extensions/billing-stripe-live-v2.json', 'Catalogue destination mismatch')
    catalog_source = ROOT/'secure/billing-stripe-live-v2.json'
    catalog = load(catalog_source)
    need([(x['participants'],x['prices'][0]['currency'],x['prices'][0]['amountMinor']) for x in catalog['plans']]==[(20,'GBP',5000),(50,'GBP',7000),(100,'GBP',8500),(250,'GBP',13000)], 'Approved exact GBP catalogue required')
    destination = config/'extensions/billing-stripe-live-v2.json'
    need(not destination.exists() or base.digest(destination)==base.digest(catalog_source), 'Different catalogue already installed')
    additions.update(TADAZZ_STRIPE_ENABLED='true',TADAZZ_STRIPE_LIVE_READY='true')
    env = [v for v in live['Config']['Env'] if v.split('=',1)[0] not in additions] + [k+'='+v for k,v in additions.items()]
    endpoint = (ROOT/'secure/live-webhook-id.txt').read_text().strip()
    need(endpoint.startswith('we_') and '/' not in endpoint, 'Webhook identity mismatch')
    def stripe(path, body=None):
        request = urllib.request.Request('https://api.stripe.com/v1'+path,
            data=None if body is None else urllib.parse.urlencode(body).encode(),
            headers={'Authorization':'Bearer '+additions['STRIPE_SECRET_KEY'],'Stripe-Version':'2026-11-18.endive'})
        with urllib.request.urlopen(request,timeout=20) as response:
            return json.load(response)
    account = stripe('/account')
    need(account['id']==additions['STRIPE_ACCOUNT_ID'] and account['country']=='GB' and account['charges_enabled'] and account['payouts_enabled'] and account['details_submitted'], 'Current live merchant not ready')
    webhook = stripe('/webhook_endpoints/'+endpoint)
    need(webhook['url']=='https://tadazz.com/api/billing/webhooks/stripe' and webhook['livemode'] and webhook['status']=='disabled', 'Webhook baseline changed')
    mode = base.probe('https://tadazz.com/api/auth/mode')
    old_catalog = json.loads(base.probe('https://tadazz.com/api/billing/catalog'))
    old_usd = {x['id']:next(p['amountMinor'] for p in x['prices'] if p['currency']=='USD') for x in old_catalog['plans']}
    size = sum(p.stat().st_size for p in config.rglob('*') if p.is_file())
    need(shutil.disk_usage(ROOT).free>=int(size*1.15)+20_000_000, 'Current backup does not fit')
    need(not (ROOT/'deployment-result.json').exists(), 'Inspect existing activation outcome')
    payload = dict(live['Config']);payload['Image']=proof['image'];payload['Env']=env
    payload['Labels']={**payload.get('Labels',{}),'org.opencontainers.image.revision':m['revision']}
    payload['HostConfig']=live['HostConfig']
    rollback='tadazz-pre-integrated-'+m['revision'][:12]
    failed='tadazz-failed-integrated-'+m['revision'][:12]
    report={'success':False,'revision':m['revision'],'image':proof['image'],'previousContainer':live['Id'],
        'previousImage':live['Image'],'rollbackContainer':rollback,'startedAt':time.time(),
        'activeGamesEvidence':base.pre_stop_game_evidence(live),'realCharge':False}
    report.update(ownerImmediateRelease=bool(immediate),browserAcceptanceComplete=not bool(immediate),openAcceptance=acceptance.get('openAcceptance',[]))
    stopped=renamed=created=endpoint_enabled=False
    try:
        enabled = stripe('/webhook_endpoints/'+endpoint,{'disabled':'false'})
        need(enabled['status']=='enabled','Qualified webhook activation failed');endpoint_enabled=True
        base.docker_api('POST','/containers/tadazz/stop?t=20');stopped=True
        before=base.asset_manifest(config)
        old_history=billing_history(config)
        backup=ROOT/'production-data-private.tar.gz'
        base.command('tar','-czf',str(backup),'-C',str(config.parent),config.name)
        base.command('tar','-tzf',str(backup))
        report.update(privateBackupSha256=base.digest(backup),privateBackupArchiveVerified=True)
        shutil.copyfile(catalog_source,destination);destination.chmod(0o600)
        base.docker_api('POST','/containers/tadazz/rename?name='+rollback);renamed=True
        current=base.docker_api('POST','/containers/create?name=tadazz',payload);created=True
        base.docker_api('POST','/containers/tadazz/start');base.wait_health()
        actual=base.inspect('tadazz')
        need(actual['Image']==proof['image'] and actual['Config']['Env']==env and actual['HostConfig']==live['HostConfig'] and actual['Mounts']==live['Mounts'],'Runtime configuration mismatch')
        after=base.asset_manifest(config);after.pop('extensions/billing-stripe-live-v2.json',None)
        before.pop('extensions/billing-stripe-live-v2.json',None)
        need(after==before,'Customer payload changed unexpectedly')
        new_history=billing_history(config)
        need(all(new_history.get(name)==value for name,value in old_history.items()), 'Existing billing history changed')
        need(base.probe('https://tadazz.com/api/auth/mode')==mode,'Authentication discovery changed')
        need(base.probe('https://tadazz.com/')==(ROOT/'web/index.html').read_bytes(),'Public build mismatch')
        public=json.loads(base.probe('https://tadazz.com/api/billing/catalog'))
        for i,n in enumerate([20,50,100,250]):
            plan=next(x for x in public['plans'] if x['participants']==n)
            need(next(x['amountMinor'] for x in plan['prices'] if x['currency']=='GBP')==[5000,7000,8500,13000][i],'Live GBP mismatch')
            need(next(x['amountMinor'] for x in plan['prices'] if x['currency']=='USD')==old_usd[plan['id']],'Existing Creem offer changed')
        need(base.inspect('tadazz-phone-gateway')['Id']==gateway['Id'],'Phone gateway changed')
        for path in ['/api/billing','/api/quizz','/api/results','/api/accounts/me','/api/packages/capabilities']:
            base.probe('https://tadazz.com'+path,status=401)
        report.update(success=True,container=current['Id'],GBP=[5000,7000,8500,13000],
            CreemPreserved=True,gatewayUnchanged=True,authUnchanged=True,mountsUnchanged=True,
            privatePayloadFilesUnchanged=len(before),webhookEnabled=True)
        report['existingBillingHistoryPreserved']=True
        report['previousBillingTablesVerified']=len(old_history)
    except Exception as error:
        report['failure']=str(error)
        if created:
            base.docker_api('POST','/containers/tadazz/stop?t=10')
            base.docker_api('POST','/containers/tadazz/rename?name='+failed)
        if renamed:
            base.docker_api('POST','/containers/'+rollback+'/rename?name=tadazz')
        if stopped:
            base.docker_api('POST','/containers/tadazz/start');base.wait_health()
        if endpoint_enabled:
            stripe('/webhook_endpoints/'+endpoint,{'disabled':'true'})
        report['rolledBack']=True
        raise
    finally:
        report['finishedAt']=time.time();write(ROOT/'deployment-result.json',report)
    print(json.dumps(report))

def activate_site(m):
    proof=load(ROOT/'qualification.json')
    need(proof['success'] and proof['manifestSha256']==base.digest(ROOT/'release-manifest.json'), 'Qualified exact image required')
    acceptance=load(ROOT/'acceptance.json')
    receipt=load(ROOT/acceptance['homepageReceipt'])
    need(base.digest(ROOT/acceptance['homepageReceipt'])==acceptance['homepageReceiptSha256'], 'Homepage evidence changed')
    need(receipt['source']==m['revision'] and receipt['exitCode']==0 and receipt['stats']['expected']==2 and not any(receipt['stats'][k] for k in ['unexpected','skipped','flaky']), 'Exact compiled site acceptance required')
    live=live_pin(m);gateway=base.inspect('tadazz-phone-gateway')
    config=Path(live['Mounts'][0]['Source'])
    need(not any(config.rglob('*.media-journal.json')), 'Pending media transaction')
    size=sum(p.stat().st_size for p in config.rglob('*') if p.is_file())
    need(shutil.disk_usage(ROOT).free>=int(size*1.15)+20_000_000, 'Measured backup does not fit')
    need(not (ROOT/'deployment-result.json').exists(), 'Inspect existing deployment outcome')
    baseline={p:base.probe('https://tadazz.com'+p) for p in ['/api/auth/mode','/api/billing/config','/api/billing/catalog']}
    payload=dict(live['Config']);payload['Image']=proof['image'];payload['HostConfig']=live['HostConfig']
    payload['Labels']={**payload.get('Labels',{}),'org.opencontainers.image.revision':m['revision']}
    rollback='tadazz-pre-site-'+m['revision'][:12];failed='tadazz-failed-site-'+m['revision'][:12]
    report={'success':False,'revision':m['revision'],'image':proof['image'],'previousContainer':live['Id'],
        'previousImage':live['Image'],'rollbackContainer':rollback,'startedAt':time.time(),
        'activeGamesEvidence':base.pre_stop_game_evidence(live),'StripeActivated':False,'realCharge':False}
    stopped=renamed=created=False
    try:
        base.docker_api('POST','/containers/tadazz/stop?t=20');stopped=True
        before=base.asset_manifest(config)
        backup=ROOT/'production-data-private.tar.gz'
        base.command('tar','-czf',str(backup),'-C',str(config.parent),config.name);base.command('tar','-tzf',str(backup))
        report.update(privateBackupSha256=base.digest(backup),privateBackupArchiveVerified=True)
        base.docker_api('POST','/containers/tadazz/rename?name='+rollback);renamed=True
        current=base.docker_api('POST','/containers/create?name=tadazz',payload);created=True
        base.docker_api('POST','/containers/tadazz/start');base.wait_health()
        actual=base.inspect('tadazz')
        need(actual['Config']['Env']==live['Config']['Env'] and actual['HostConfig']==live['HostConfig'] and actual['Mounts']==live['Mounts'], 'Runtime settings changed')
        need(base.asset_manifest(config)==before, 'Customer payload changed')
        for p,b in baseline.items():
            need(base.probe('https://tadazz.com'+p)==b, 'Authentication or billing changed')
        need(base.probe('https://tadazz.com/')==(ROOT/'web/index.html').read_bytes(), 'Public HTML mismatch')
        need(base.inspect('tadazz-phone-gateway')['Id']==gateway['Id'], 'Phone gateway changed')
        report.update(success=True,container=current['Id'],environmentUnchanged=True,mountsUnchanged=True,
            gatewayUnchanged=True,billingUnchanged=True,authUnchanged=True,privatePayloadFilesUnchanged=len(before))
    except Exception as error:
        report['failure']=str(error)
        if created:
            base.docker_api('POST','/containers/tadazz/stop?t=10');base.docker_api('POST','/containers/tadazz/rename?name='+failed)
        if renamed:
            base.docker_api('POST','/containers/'+rollback+'/rename?name=tadazz')
        if stopped:
            base.docker_api('POST','/containers/tadazz/start');base.wait_health()
        report['rolledBack']=True
        raise
    finally:
        report['finishedAt']=time.time();write(ROOT/'deployment-result.json',report)
    print(json.dumps(report))

def main():
    need(socket.gethostname()=='tadazz-quiz-server' and os.geteuid()==0,'Explicit production owner required')
    os.umask(0o077)
    parser=argparse.ArgumentParser();parser.add_argument('action',choices=['qualify','activate']);args=parser.parse_args()
    lock=os.open('/run/lock/tadazz-mcp-deploy.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    {'qualify':qualify,'activate':activate}[args.action]()

if __name__=='__main__':
    main()
