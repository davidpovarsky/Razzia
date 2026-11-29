"""Social sign-in and public integration release; preserve existing tenant and billing configuration."""
import argparse,fcntl,importlib.util,json,os
from pathlib import Path

spec=importlib.util.spec_from_file_location('base_operator',Path(__file__).with_name('deploy-unified-site.py'))
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)

def provider_environment(original, filename):
    if filename is None:
        return original,[]
    path=Path(filename)
    st=path.lstat()
    if path.is_symlink() or not path.is_file() or st.st_mode & 0o077 or st.st_size>65536:
        raise RuntimeError('Provider environment requires a private regular file')
    values=json.loads(path.read_text())
    allowed={'TADAZZ_SOCIAL_AUTH_ORIGIN','TADAZZ_GOOGLE_CLIENT_ID','TADAZZ_GOOGLE_CLIENT_SECRET',
             'TADAZZ_APPLE_CLIENT_ID','TADAZZ_APPLE_TEAM_ID','TADAZZ_APPLE_KEY_ID','TADAZZ_APPLE_PRIVATE_KEY_FILE'}
    if not isinstance(values,dict) or not set(values).issubset(allowed) or any(not isinstance(v,str) or not v or '\n' in v or '\r' in v for v in values.values()):
        raise RuntimeError('Unexpected provider environment fields')
    if values and values.get('TADAZZ_SOCIAL_AUTH_ORIGIN')!='https://tadazz.com':
        raise RuntimeError('Provider origin must match production')
    for required in [
        {'TADAZZ_GOOGLE_CLIENT_ID','TADAZZ_GOOGLE_CLIENT_SECRET'},
        {'TADAZZ_APPLE_CLIENT_ID','TADAZZ_APPLE_TEAM_ID','TADAZZ_APPLE_KEY_ID','TADAZZ_APPLE_PRIVATE_KEY_FILE'},
    ]:
        if set(values)&required and not required.issubset(values):
            raise RuntimeError('Incomplete provider configuration')
    key=values.get('TADAZZ_APPLE_PRIVATE_KEY_FILE')
    if key is not None and (not key.startswith('/app/config/auth/') or '..' in Path(key).parts):
        raise RuntimeError('Apple signing key must be mounted in the private auth directory')
    retained=[item for item in original if item.split('=',1)[0] not in values]
    return retained+[name+'='+value for name,value in values.items()],sorted(values)


def main():
    parser=argparse.ArgumentParser()
    for key in ['revision','image','expected-image','expected-container','release-dir']:
        parser.add_argument('--'+key,required=True)
    parser.add_argument('--provider-environment-file')
    args=parser.parse_args();os.umask(0o077)
    if os.geteuid()!=0:raise RuntimeError('Root operator required')
    lock=os.open('/run/lock/tadazz-mcp-deploy.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    release=Path(args.release_dir).resolve(strict=True)
    if not str(release).startswith('/home/ubuntu/tadazz-social-public-'):raise RuntimeError('Unexpected release directory')
    report_path=release/'deployment-result.json'
    if report_path.exists():raise RuntimeError('Inspect prior deployment result')
    original=base.inspect('tadazz');gateway=base.inspect('tadazz-phone-gateway')
    if original['Id']!=args.expected_container or original['Image']!=args.expected_image or not original['State']['Running']:raise RuntimeError('Production identity changed')
    config=Path('/var/lib/tadazz-release-5312660/config')
    if len(original['Mounts'])!=1 or original['Mounts'][0]['Source']!=str(config) or original['Mounts'][0]['Destination']!='/app/config':raise RuntimeError('Unexpected production mount')
    image=base.docker_api('GET',f'/images/{args.image}/json')
    if image['Config']['Labels'].get('org.opencontainers.image.revision')!=args.revision:raise RuntimeError('Image revision mismatch')
    proof=json.loads((release/'qualification.json').read_text())
    required={'auth-security','mcp-confidential-auth','integration-regressions','browser-candidate','build-application-preview','build-site','build-native','build-widget','types-no-new-errors','ux-excluded'}
    checks=proof.get('checks',{})
    if not required.issubset(checks) or any(checks[key].get('status')!='passed' or not checks[key].get('evidence') for key in required):raise RuntimeError('Required qualification evidence missing')
    if proof['revision']!=args.revision or proof['baseImage']!=original['Image'] or proof['baseContainer']!=original['Id'] or proof['baseRevision']!=original['Config']['Labels'].get('org.opencontainers.image.revision'):raise RuntimeError('Candidate qualification identity mismatch')
    if base.digest(release/'web/index.html')!=proof['indexSha256']:raise RuntimeError('Candidate HTML changed')
    for item in json.loads((release/'artifact-manifest.json').read_text()):
        path=release/item['path']
        if not path.is_file() or path.is_symlink() or base.digest(path)!=item['sha256']:raise RuntimeError('Artifact changed')
    # Validate every candidate file, including reused inherited assets, without starting services.
    import subprocess
    verifier=release/'verify-image.cjs'
    subprocess.run(['docker','run','--rm','--network','none','--entrypoint','node','-v',str(release)+':/qualification:ro',args.image,'/qualification/verify-image.cjs'],check=True)
    base.probe('https://tadazz.com/api/health',expected={'status':'ok'})
    if json.loads(base.probe('https://tadazz.com/api/auth/mode')).get('accountsEnabled') is not True:raise RuntimeError('Accounts mode changed')
    billing=base.probe('https://tadazz.com/api/billing/config')
    expected={'enabled':True,'configured':True,'environment':'live','catalogAvailable':True}
    if json.loads(billing)!=expected:raise RuntimeError('Live billing baseline changed')
    catalog=base.probe('https://tadazz.com/api/billing/catalog')
    if any(config.rglob('*.media-journal.json')):raise RuntimeError('Unresolved media journal; no cutover')
    size=sum(p.stat().st_size for p in config.rglob('*') if p.is_file())
    if os.statvfs(release).f_bavail*os.statvfs(release).f_frsize < size*1.15+20_000_000:raise RuntimeError('Measured backup space insufficient')
    payload=dict(original['Config']);payload['Image']=image['Id'];payload['HostConfig']=original['HostConfig']
    payload['Env'],provider_keys=provider_environment(original['Config']['Env'],args.provider_environment_file)
    payload['Labels']={**(payload.get('Labels') or {}),'org.opencontainers.image.revision':args.revision}
    rollback='tadazz-pre-social-public-'+args.revision[:12];failed='tadazz-failed-social-public-'+args.revision[:12]
    report={'success':False,'revision':args.revision,'image':image['Id'],'previousContainer':original['Id'],'previousImage':original['Image'],'rollbackContainer':rollback,'activeGamesEvidence':base.pre_stop_game_evidence(original)}
    stopped=renamed=created=False
    try:
        base.docker_api('POST','/containers/tadazz/stop?t=20');stopped=True
        before=base.asset_manifest(config)
        backup=release/'production-data-private.tar.gz'
        base.command('tar','-czf',str(backup),'-C',str(config.parent),config.name)
        report.update(privateBackupSha256=base.digest(backup),privateBackupPath=str(backup))
        base.docker_api('POST',f'/containers/tadazz/rename?name={rollback}');renamed=True
        current=base.docker_api('POST','/containers/create?name=tadazz',payload);created=True
        base.docker_api('POST','/containers/tadazz/start');base.wait_health()
        live=base.inspect('tadazz')
        if live['Config']['Env']!=payload['Env'] or live['Mounts']!=original['Mounts'] or live['HostConfig']!=original['HostConfig']:raise RuntimeError('Runtime configuration changed')
        if base.asset_manifest(config)!=before:raise RuntimeError('Private payload changed')
        if base.probe('https://tadazz.com/api/billing/config')!=billing or base.probe('https://tadazz.com/api/billing/catalog')!=catalog:raise RuntimeError('Live checkout configuration changed')
        if base.probe('https://tadazz.com/')!=(release/'web/index.html').read_bytes():raise RuntimeError('Public HTML mismatch')
        for path in ['/api/billing','/api/accounts/me','/api/packages/capabilities']:
            base.probe('https://tadazz.com'+path,status=401)
        if base.inspect('tadazz-phone-gateway')['Id']!=gateway['Id']:raise RuntimeError('Phone gateway changed')
        report.update(success=True,container=current['Id'],environmentUnchanged=not provider_keys,providerEnvironmentKeys=provider_keys,mountsUnchanged=True,hostConfigurationUnchanged=True,billingUnchanged=True,gatewayUnchanged=True,privatePayloadFilesUnchanged=len(before))
    except Exception as error:
        report['failure']=str(error)
        if created:
            base.docker_api('POST','/containers/tadazz/stop?t=10');base.docker_api('POST',f'/containers/tadazz/rename?name={failed}')
        if renamed:base.docker_api('POST',f'/containers/{rollback}/rename?name=tadazz')
        if stopped:base.docker_api('POST','/containers/tadazz/start');base.wait_health()
        report['rolledBack']=True
        raise
    finally:
        report_path.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report));os.close(lock)

if __name__=='__main__':main()
