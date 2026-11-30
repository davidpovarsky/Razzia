"""Full approved UX release: preserve enabled Creem, account settings, private files and rollback."""
import argparse,fcntl,importlib.util,json,os
from pathlib import Path

spec=importlib.util.spec_from_file_location('base_operator',Path(__file__).with_name('deploy-unified-site.py'))
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)

def main():
    parser=argparse.ArgumentParser()
    for key in ['revision','image','expected-image','expected-container','release-dir']:
        parser.add_argument('--'+key,required=True)
    args=parser.parse_args();os.umask(0o077)
    if os.geteuid()!=0:raise RuntimeError('Root operator required')
    lock=os.open('/run/lock/tadazz-mcp-deploy.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    release=Path(args.release_dir).resolve(strict=True)
    if str(release)!='/home/ubuntu/tadazz-ux-release-20261130-'+args.revision[:12]:raise RuntimeError('Unexpected release directory')
    report_path=release/'deployment-result.json'
    if report_path.exists():raise RuntimeError('Inspect prior deployment result')
    original=base.inspect('tadazz');gateway=base.inspect('tadazz-phone-gateway')
    if original['Id']!=args.expected_container or original['Image']!=args.expected_image or not original['State']['Running']:raise RuntimeError('Production identity changed')
    config=Path('/var/lib/tadazz-release-5312660/config')
    if len(original['Mounts'])!=1 or original['Mounts'][0]['Source']!=str(config) or original['Mounts'][0]['Destination']!='/app/config':raise RuntimeError('Unexpected production mount')
    image=base.docker_api('GET',f'/images/{args.image}/json')
    if image['Config']['Labels'].get('org.opencontainers.image.revision')!=args.revision:raise RuntimeError('Image revision mismatch')
    manifest=json.loads((release/'release-manifest.json').read_text())
    proof=json.loads((release/'image-candidate-receipt.json').read_text())
    if manifest['format']!='tadazz-approved-ux-live-release' or manifest['revision']!=args.revision or proof['success'] is not True or proof['image']!=image['Id'] or proof['manifestSha256']!=base.digest(release/'release-manifest.json') or proof['candidateCompleteImageVerification']['ok'] is not True or proof['isolatedCandidate']['isolatedCreemReady'] is not True or proof['productionDataMounted'] is not False:raise RuntimeError('Complete qualified image and isolated Creem acceptance required')
    if manifest['baseImage']!=original['Image'] or manifest['expectedContainer']!=original['Id']:raise RuntimeError('Qualification production pin changed')
    app_files=[name for name in manifest['files'] if name.startswith(('web/','socket/','mcp/'))]
    if proof['candidateCompleteImageVerification']['files']!=len(app_files):raise RuntimeError('Incomplete immutable image proof')
    provided=manifest['transport']['provided']
    inherited=manifest['transport']['reusedFromPinnedImage']
    if set(provided)|set(inherited)!=set(manifest['files']) or set(provided)&set(inherited):raise RuntimeError('Overlay accounting changed')
    for name in provided:
        pin=manifest['files'][name]
        path=release/name
        if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(release) or path.stat().st_size!=pin['bytes'] or base.digest(path)!=pin['sha256']:raise RuntimeError('Artifact changed')
    if any(config.rglob('*.media-journal.json')):raise RuntimeError('Unresolved media journal; no cutover')
    base.probe('https://tadazz.com/api/health',expected={'status':'ok'})
    mode=base.probe('https://tadazz.com/api/auth/mode')
    if json.loads(mode)!={'accountsEnabled':True,'socialProviders':['google']}:raise RuntimeError('Current authentication baseline changed')
    billing=base.probe('https://tadazz.com/api/billing/config')
    expected={'enabled':True,'configured':True,'environment':'live','catalogAvailable':True}
    if json.loads(billing)!=expected:raise RuntimeError('Live billing baseline changed')
    catalog=base.probe('https://tadazz.com/api/billing/catalog')
    size=sum(p.stat().st_size for p in config.rglob('*') if p.is_file())
    if os.statvfs(release).f_bavail*os.statvfs(release).f_frsize < int(size*1.15)+20_000_000:raise RuntimeError('Measured backup space insufficient')
    payload=dict(original['Config']);payload['Image']=image['Id'];payload['HostConfig']=original['HostConfig']
    payload['Labels']={**(payload.get('Labels') or {}),'org.opencontainers.image.revision':args.revision}
    rollback='tadazz-pre-ux-'+args.revision[:12];failed='tadazz-failed-ux-'+args.revision[:12]
    report={'success':False,'revision':args.revision,'image':image['Id'],'previousContainer':original['Id'],'previousImage':original['Image'],'rollbackContainer':rollback,'activeGamesEvidence':base.pre_stop_game_evidence(original)}
    stopped=renamed=created=False
    try:
        base.docker_api('POST','/containers/tadazz/stop?t=20');stopped=True
        before=base.asset_manifest(config)
        backup=release/'production-data-private.tar.gz'
        base.command('tar','-czf',str(backup),'-C',str(config.parent),config.name)
        base.command('tar','-tzf',str(backup))
        report.update(privateBackupSha256=base.digest(backup),privateBackupPath=str(backup),privateBackupArchiveVerified=True)
        base.docker_api('POST',f'/containers/tadazz/rename?name={rollback}');renamed=True
        current=base.docker_api('POST','/containers/create?name=tadazz',payload);created=True
        base.docker_api('POST','/containers/tadazz/start');base.wait_health()
        live=base.inspect('tadazz')
        if live['Config']['Env']!=original['Config']['Env'] or live['Mounts']!=original['Mounts'] or live['HostConfig']!=original['HostConfig']:raise RuntimeError('Runtime configuration changed')
        if base.asset_manifest(config)!=before:raise RuntimeError('Private payload changed')
        if base.probe('https://tadazz.com/api/auth/mode')!=mode:raise RuntimeError('Authentication discovery changed')
        if base.probe('https://tadazz.com/api/billing/config')!=billing or base.probe('https://tadazz.com/api/billing/catalog')!=catalog:raise RuntimeError('Live checkout configuration changed')
        if base.probe('https://tadazz.com/')!=(release/'web/index.html').read_bytes():raise RuntimeError('Public HTML mismatch')
        for path in ['/api/billing','/api/quizz','/api/results','/api/accounts/me','/api/packages/capabilities']:
            base.probe('https://tadazz.com'+path,status=401)
        runtime=json.loads((release/'application-preview-build.json').read_text())
        import hashlib
        for pin in runtime['files']:
            body=base.probe('https://tadazz.com/api/extensions/preview/public-runtime/'+pin['sha256']+'/'+pin['name'])
            if len(body)!=pin['bytes'] or hashlib.sha256(body).hexdigest()!=pin['sha256']:raise RuntimeError('Live preview runtime mismatch')
        oauth=json.loads(base.probe('https://tadazz.com/.well-known/oauth-authorization-server/oauth'))
        if not {'none','client_secret_post'}.issubset(oauth.get('token_endpoint_auth_methods_supported',[])):raise RuntimeError('OAuth metadata changed')
        if base.inspect('tadazz-phone-gateway')['Id']!=gateway['Id']:raise RuntimeError('Phone gateway changed')
        report.update(success=True,container=current['Id'],environmentUnchanged=True,mountsUnchanged=True,hostConfigurationUnchanged=True,billingUnchanged=True,gatewayUnchanged=True,privatePayloadFilesUnchanged=len(before))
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
