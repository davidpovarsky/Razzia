"""Owner-authorized Creem cutover. Preserve old container and private data backup."""
import argparse,fcntl,importlib.util,json,os,re,sqlite3,time
from pathlib import Path

spec=importlib.util.spec_from_file_location('base_operator',Path(__file__).with_name('deploy-unified-site.py'))
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
EXPECTED_AMOUNTS=[6013,8351,10689,16702]

def creem_environment(original,filename,cutoff):
    path=Path(filename)
    if path.is_symlink() or not path.is_file() or path.stat().st_mode & 0o077:
        raise RuntimeError('Private environment file required')
    values=json.loads(path.read_text())
    keys={'TADAZZ_BILLING_ENABLED','TADAZZ_PRICING_PUBLISHED','TADAZZ_BILLING_PROVIDER','CREEM_ENVIRONMENT','CREEM_API_KEY','CREEM_WEBHOOK_SECRET','TADAZZ_BILLING_CATALOG_PATH'}
    if set(values)!=keys or any(not isinstance(v,str) or not v or '\n' in v or '\r' in v for v in values.values()):
        raise RuntimeError('Unexpected Creem environment fields')
    if (values['TADAZZ_BILLING_ENABLED']!='true' or values['TADAZZ_PRICING_PUBLISHED']!='true' or values['TADAZZ_BILLING_PROVIDER']!='creem' or values['CREEM_ENVIRONMENT']!='live' or values['TADAZZ_BILLING_CATALOG_PATH']!='/app/config/billing-creem-catalog.json' or not re.fullmatch(r'creem_(?!test_)[A-Za-z0-9]+',values['CREEM_API_KEY']) or not re.fullmatch(r'whsec_[A-Za-z0-9_-]{16,}',values['CREEM_WEBHOOK_SECRET'])):
        raise RuntimeError('Creem live environment validation failed')
    values['TADAZZ_BILLING_LEGACY_BEFORE']=str(cutoff)
    return [item for item in original if item.split('=',1)[0] not in values]+[k+'='+v for k,v in values.items()]

def billing_probe():
    config=json.loads(base.probe('https://tadazz.com/api/billing/config'))
    if config!={'enabled':True,'configured':True,'environment':'live','catalogAvailable':True}:
        raise RuntimeError('Live checkout readiness failed')
    catalog=json.loads(base.probe('https://tadazz.com/api/billing/catalog'))
    if catalog['currencies']!=['USD'] or [p['prices'][0]['amountMinor'] for p in catalog['plans']]!=EXPECTED_AMOUNTS or [p['participants'] for p in catalog['plans']]!=[20,50,100,250]:
        raise RuntimeError('Public Creem catalog mismatch')
    return config

def main():
    parser=argparse.ArgumentParser()
    for name in ['image','expected-container','expected-image','revision','release-dir','environment-file']:
        parser.add_argument('--'+name,required=True)
    args=parser.parse_args();os.umask(0o077)
    if os.geteuid()!=0:raise RuntimeError('Root operator required')
    lock=os.open('/run/lock/tadazz-mcp-deploy.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    release=Path(args.release_dir).resolve(strict=True)
    if not str(release).startswith('/home/ubuntu/tadazz-unified-site-creem-'):raise RuntimeError('Unexpected release directory')
    report_path=release/'deployment-result.json'
    if report_path.exists():raise RuntimeError('Inspect prior deployment result before retry')
    original=base.inspect('tadazz');gateway=base.inspect('tadazz-phone-gateway')
    if original['Id']!=args.expected_container or original['Image']!=args.expected_image or not original['State']['Running']:
        raise RuntimeError('Production identity changed')
    config=Path('/var/lib/tadazz-release-5312660/config')
    if len(original['Mounts'])!=1 or original['Mounts'][0]['Source']!=str(config) or original['Mounts'][0]['Destination']!='/app/config':raise RuntimeError('Unexpected data mount')
    image=base.docker_api('GET',f'/images/{args.image}/json')
    if image['Config']['Labels'].get('org.opencontainers.image.revision')!=args.revision:raise RuntimeError('Image source revision mismatch')
    qualification=json.loads((release/'qualification.json').read_text())
    if qualification.get('revision')!=args.revision or qualification.get('sandboxPaidAndGranted') is not True or qualification.get('browserCandidatePassed') is not True or qualification.get('focusedTestsPassed')!=84:raise RuntimeError('Candidate qualification required')
    if base.digest(release/'web/index.html')!=qualification['indexSha256']:raise RuntimeError('Candidate HTML changed')
    for item in json.loads((release/'artifact-manifest.json').read_text()):
        path=release/item['path']
        if not path.is_file() or path.is_symlink() or base.digest(path)!=item['sha256']:raise RuntimeError('Release artifact mismatch')
    base.probe('https://tadazz.com/api/health',expected={'status':'ok'})
    base.probe('https://tadazz.com/api/auth/mode',expected={'accountsEnabled':True})
    base.probe_billing_disabled()
    catalog=json.loads((release/'billing-creem-catalog.json').read_text())
    if [p['prices'][0]['amountMinor'] for p in catalog]!=EXPECTED_AMOUNTS or any(p['kind']!='single' or p['games']!=1 or p['phoneMinutes']!=0 or p['prices'][0]['currency']!='USD' for p in catalog):raise RuntimeError('Unexpected catalog')
    destination=config/'billing-creem-catalog.json'
    if destination.exists() and destination.read_bytes()!=(release/'billing-creem-catalog.json').read_bytes():raise RuntimeError('Existing Creem catalog differs')
    if not destination.exists():
        with destination.open('xb') as f:f.write((release/'billing-creem-catalog.json').read_bytes())
        os.chmod(destination,0o644)
    total=sum(p.stat().st_size for p in config.rglob('*') if p.is_file())
    if os.statvfs(release).f_bavail*os.statvfs(release).f_frsize < total*1.15+20_000_000:raise RuntimeError('Insufficient measured backup space')
    cutoff=int(time.time()*1000)
    payload=dict(original['Config']);payload['Env']=creem_environment(original['Config']['Env'],args.environment_file,cutoff)
    payload['Image']=image['Id'];payload['Labels']={**(payload.get('Labels') or {}),'org.opencontainers.image.revision':args.revision,'com.tadazz.site.enabled':'true'};payload['HostConfig']=original['HostConfig']
    suffix=args.revision[:12];backup_name='tadazz-pre-creem-'+suffix;failed_name='tadazz-failed-creem-'+suffix
    report={'success':False,'revision':args.revision,'image':image['Id'],'previousContainer':original['Id'],'previousImage':original['Image'],'rollbackContainer':backup_name,'legacyAccessBefore':cutoff,'activeGamesEvidence':base.pre_stop_game_evidence(original)}
    stopped=renamed=created=False
    try:
        base.docker_api('POST','/containers/tadazz/stop?t=20');stopped=True
        before=base.asset_manifest(config)
        backup=release/'production-data-private.tar.gz'
        base.command('tar','-czf',str(backup),'-C',str(config.parent),config.name)
        report.update(privateBackupSha256=base.digest(backup),privateBackupPath=str(backup))
        db=sqlite3.connect(f'file:{config}/tadazz-accounts.sqlite?mode=ro',uri=True)
        report['preservedLegacyAccounts']=db.execute('SELECT COUNT(*) FROM accounts WHERE created_at<?',(cutoff,)).fetchone()[0];db.close()
        base.docker_api('POST',f'/containers/tadazz/rename?name={backup_name}');renamed=True
        current=base.docker_api('POST','/containers/create?name=tadazz',payload);created=True
        base.docker_api('POST','/containers/tadazz/start');base.wait_health()
        live=base.inspect('tadazz')
        if live['Config']['Env']!=payload['Env'] or live['Mounts']!=original['Mounts'] or live['HostConfig']!=original['HostConfig']:raise RuntimeError('Runtime configuration mismatch')
        if base.asset_manifest(config)!=before:raise RuntimeError('Private payload changed')
        report['billing']=billing_probe()
        for endpoint in ['/api/billing','/api/quizz','/api/results','/api/accounts/me','/api/packages/capabilities']:
            base.probe('https://tadazz.com'+endpoint,status=401)
        if base.probe('https://tadazz.com/')!=(release/'web/index.html').read_bytes():raise RuntimeError('Public HTML mismatch')
        if base.inspect('tadazz-phone-gateway')['Id']!=gateway['Id']:raise RuntimeError('Gateway changed')
        report.update(success=True,container=current['Id'],privatePayloadFilesUnchanged=len(before),mountsUnchanged=True,hostConfigurationUnchanged=True,gatewayUnchanged=True)
    except Exception as error:
        report['failure']=str(error)
        if created:
            base.docker_api('POST','/containers/tadazz/stop?t=10');base.docker_api('POST',f'/containers/tadazz/rename?name={failed_name}')
        if renamed:base.docker_api('POST',f'/containers/{backup_name}/rename?name=tadazz')
        if stopped:base.docker_api('POST','/containers/tadazz/start');base.wait_health()
        report['rolledBack']=True
        raise
    finally:
        report_path.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report))
        os.close(lock)

if __name__=='__main__':main()
