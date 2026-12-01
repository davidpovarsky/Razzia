"""Qualified web-only release; retain runtime, provider, data and rollback."""
import fcntl,hashlib,importlib.util,json,os,pathlib,shutil,subprocess,tarfile,time

ROOT=pathlib.Path('/home/ubuntu/tadazz-pricing-five-da7774cf85f4')
BASE=pathlib.Path('/home/ubuntu/tadazz-readability-20261130-36f4cc390044')
spec=importlib.util.spec_from_file_location('release_base',BASE/'deploy-unified-site.py')
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
PINS=['/app/socket/index.cjs','/app/socket/artifact.json','/app/mcp/full-show.html','/app/mcp/full-show-artifact.json','/app/web/tadazz-application-runtime/renderer.mjs','/app/web/tadazz-application-runtime/renderer.css']

def need(value,message):
 if not value:raise RuntimeError(message)

def file_manifest(root):
 result={}
 for p in root.rglob('*'):
  need(not p.is_symlink(),'Unexpected private symlink')
  if p.is_file():result[str(p.relative_to(root))]={'sha256':base.digest(p),'bytes':p.stat().st_size}
 return result

def tar_manifest(path):
 result={}
 with tarfile.open(path,'r:gz') as archive:
  for item in archive:
   name=pathlib.PurePosixPath(item.name)
   need(not name.is_absolute() and '..' not in name.parts and name.parts[0]=='config','Unsafe backup entry')
   if item.isdir():continue
   need(item.isfile(),'Backup entry must be a regular file')
   h=hashlib.sha256()
   with archive.extractfile(item) as f:
    for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
   result[str(name.relative_to('config'))]={'sha256':h.hexdigest(),'bytes':item.size}
 return result

def backup_delta(config,base_files,complete_backup):
 current=file_manifest(config)
 changed={name:pin for name,pin in current.items() if base_files.get(name)!=pin}
 deleted=sorted(set(base_files)-set(current))
 need(shutil.disk_usage(ROOT).free>sum(p['bytes'] for p in changed.values())*1.1+8_000_000,'Stopped backup delta does not fit')
 delta=ROOT/'production-delta-private.tar.gz'
 with tarfile.open(delta,'w:gz') as archive:
  for name in sorted(changed):archive.add(config/name,arcname='config/'+name,recursive=False)
 need(tar_manifest(delta)==changed,'Delta readback mismatch')
 rebuilt={**base_files,**changed}
 for name in deleted:rebuilt.pop(name)
 need(rebuilt==current,'Full backup plus delta cannot reconstruct snapshot')
 receipt={'format':'tadazz-private-backup-delta-v1','completeBasePath':str(complete_backup),'completeBaseSha256':base.digest(complete_backup),'deltaPath':str(delta),'deltaSha256':base.digest(delta),'deletedFiles':deleted,'currentManifest':current,'logicalRestoreVerified':True,'restoreRecipe':'Restore complete base into a NEW empty config directory, apply delta archive, then remove only deletedFiles under that new directory. Verify every currentManifest hash and ensure no extra files before any explicit restore decision. Never restore automatically over later customer writes.'}
 (ROOT/'backup-private.json').write_text(json.dumps(receipt,indent=2)+'\n')
 return {'basePath':str(complete_backup),'baseSha256':receipt['completeBaseSha256'],'deltaPath':str(delta),'deltaSha256':receipt['deltaSha256'],'deltaBytes':delta.stat().st_size,'changedFiles':len(changed),'currentFiles':len(current),'logicalRestoreVerified':True}

def fingerprints(container):
 return base.command('docker','exec',container,'sha256sum',*PINS)

def main():
 os.umask(0o077);need(os.geteuid()==0,'Root operator required')
 lock=os.open('/run/lock/tadazz-mcp-deploy.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
 fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
 ROOT.mkdir(mode=0o700,exist_ok=True)
 need(not (ROOT/'deployment-result.json').exists(),'Inspect existing deployment result before retry')
 original=base.inspect('tadazz');gateway=base.inspect('tadazz-phone-gateway')
 archive=ROOT/'web-release.tar.gz'
 need(base.digest(archive)=='134bcce9164cc82432067b84d9f7458291f3bd10dbbe92ae40cb6b34a5672b89','Transport digest mismatch')
 with tarfile.open(archive) as t:
  for entry in t.getmembers():
   p=pathlib.PurePosixPath(entry.name)
   need(not p.is_absolute() and '..' not in p.parts and not entry.issym() and not entry.islnk(),'Unsafe release archive')
  t.extractall(ROOT,filter='data')
 # Python's safe data filter deliberately leaves extracted directory modes
 # to umask. Public web directories must be traversable by nginx workers.
 for p in [ROOT/'web',*(ROOT/'web').rglob('*')]:p.chmod(0o755 if p.is_dir() else 0o644)
 proof=json.loads((ROOT/'qualification.json').read_text());rev=proof['revision']
 need(rev=='da7774cf85f49ff80c034182a94f4f9f7c6dd084','Unexpected revision')
 need(original['Id']==proof['expectedContainer'] and original['Image']==proof['expectedImage'] and original['State']['Running'],'Production changed; no cutover')
 need(proof['focusedTestsPassed']==3 and proof['browserPassed'] and proof['scopedFormattingPassed'] and proof['checkoutDisclosureRetained'],'Qualification missing')
 for name,pin in proof['files'].items():
  p=ROOT/'web'/name;need(p.is_file() and p.stat().st_size==pin['bytes'] and base.digest(p)==pin['sha256'],'Qualified artifact changed')
 config=pathlib.Path('/var/lib/tadazz-release-5312660/config')
 need(original['Mounts'][0]['Source']==str(config) and len(original['Mounts'])==1,'Unexpected mounts')
 complete_backup=BASE/'production-data-private.tar.gz'
 previous=json.loads((BASE/'deployment-result.json').read_text())
 need(base.digest(complete_backup)==previous['privateBackupSha256'],'Retained complete backup changed')
 base_files=tar_manifest(complete_backup)
 before=fingerprints(original['Id'])
 for name in ['renderer.mjs','renderer.css']:
  pin=proof['files']['tadazz-application-runtime/'+name]['sha256']
  need(f'{pin}  /app/web/tadazz-application-runtime/{name}' in before,'Native renderer would change')
 public_before={path:base.probe('https://tadazz.com'+path) for path in ['/api/billing/config','/api/billing/catalog','/api/auth/mode']}
 compare="const fs=require('fs'),c=require('crypto');const p=JSON.parse(fs.readFileSync(0,'utf8'));console.log(JSON.stringify(Object.entries(p).filter(([n,v])=>{try{const b=fs.readFileSync('/app/web/'+n);return b.length!==v.bytes||c.createHash('sha256').update(b).digest('hex')!==v.sha256}catch{return true}}).map(([n])=>n)))"
 differences=json.loads(subprocess.check_output(['docker','exec','-i',original['Id'],'node','-e',compare],input=json.dumps(proof['files']).encode()))
 need('index.html' in differences and differences,'Expected pricing web overlay missing')
 overlay=ROOT/'overlay';overlay.mkdir(exist_ok=True);overlay.chmod(0o755)
 for name in differences:
  target=overlay/name;target.parent.mkdir(parents=True,exist_ok=True)
  if not target.exists():os.link(ROOT/'web'/name,target)
 for p in overlay.rglob('*'):p.chmod(0o755 if p.is_dir() else 0o644)
 incremental_bytes=sum(proof['files'][name]['bytes'] for name in differences)
 print(json.dumps({'overlayFiles':len(differences),'overlayBytes':incremental_bytes}),flush=True)
 delta_estimate=sum(pin['bytes'] for name,pin in file_manifest(config).items() if base_files.get(name)!=pin)
 need(shutil.disk_usage(ROOT).free>4*incremental_bytes+delta_estimate*1.2+8_000_000,'Measured image/backup workspace will not fit')
 (ROOT/'Dockerfile').write_text('ARG BASE\nFROM ${BASE}\nARG REVISION\nLABEL org.opencontainers.image.revision=${REVISION}\nCOPY overlay/ /app/web/\n')
 (ROOT/'.dockerignore').write_text('*\n!overlay\n!overlay/**\n!Dockerfile\n')
 image_name='tadazz:pricing-five-'+rev[:12]
 with (ROOT/'image-build.log').open('w') as output:
  subprocess.run(['docker','build','--pull=false','--network=none','--build-arg','BASE='+original['Image'],'--build-arg','REVISION='+rev,'-t',image_name,str(ROOT)],stdout=output,stderr=subprocess.STDOUT,check=True)
 image=base.docker_api('GET','/images/'+image_name+'/json')
 check="const fs=require('fs'),c=require('crypto');const p=JSON.parse(fs.readFileSync(0,'utf8'));for(const [n,v] of Object.entries(p)){const b=fs.readFileSync('/app/web/'+n);if(b.length!==v.bytes||c.createHash('sha256').update(b).digest('hex')!==v.sha256)throw Error('Artifact mismatch')}console.log('Qualified static image verified')"
 subprocess.run(['docker','run','--rm','--network=none','--user','nginx','-i','--entrypoint','node',image_name,'-e',check],input=json.dumps(proof['files']).encode(),check=True)
 static_name='tadazz-pricing-five-static-'+rev[:12]
 subprocess.run(['docker','run','--rm','--network=none','--name',static_name,'-d','--entrypoint','nginx',image_name,'-g','daemon off;'],check=True,stdout=subprocess.DEVNULL)
 try:
  http_check="const fs=require('fs'),c=require('crypto');(async()=>{const p=JSON.parse(fs.readFileSync(0,'utf8'));for(const [n,v] of Object.entries(p)){const r=await fetch('http://127.0.0.1:3000/'+(n==='index.html'?'':n));const b=Buffer.from(await r.arrayBuffer());if(!r.ok||b.length!==v.bytes||c.createHash('sha256').update(b).digest('hex')!==v.sha256)throw Error('HTTP artifact mismatch: '+n+' status '+r.status)}console.log('All '+Object.keys(p).length+' public image files passed nginx HTTP readback')})().catch(e=>{console.error(e.message);process.exit(1)})"
  subprocess.run(['docker','exec','-i',static_name,'node','-e',http_check],input=json.dumps(proof['files']).encode(),check=True)
 finally:subprocess.run(['docker','stop','-t','5',static_name],check=True,stdout=subprocess.DEVNULL)
 report={'success':False,'revision':rev,'previousContainer':original['Id'],'previousImage':original['Image'],'image':image['Id'],'startedAt':time.time(),'backupMethod':'retained-complete-plus-verified-stopped-delta','freeBeforeStop':shutil.disk_usage(ROOT).free}
 stopped=renamed=created=False
 rollback='tadazz-pre-pricing-five-'+rev[:12]
 try:
  report['activeGamesEvidence']=base.pre_stop_game_evidence(original)
  base.docker_api('POST','/containers/tadazz/stop?t=20');stopped=True
  report['backup']=backup_delta(config,base_files,complete_backup)
  payload_before=base.asset_manifest(config)
  base.docker_api('POST','/containers/tadazz/rename?name='+rollback);renamed=True
  payload=dict(original['Config']);payload['Image']=image['Id'];payload['HostConfig']=original['HostConfig'];payload['Labels']={**payload.get('Labels',{}),'org.opencontainers.image.revision':rev}
  current=base.docker_api('POST','/containers/create?name=tadazz',payload);created=True
  base.docker_api('POST','/containers/tadazz/start');base.wait_health()
  live=base.inspect('tadazz')
  need(live['Config']['Env']==original['Config']['Env'] and live['Mounts']==original['Mounts'] and live['HostConfig']==original['HostConfig'],'Runtime configuration changed')
  need(fingerprints('tadazz')==before,'Backend/native artifacts changed')
  need(base.asset_manifest(config)==payload_before,'Private payloads changed')
  for path,body in public_before.items():need(base.probe('https://tadazz.com'+path)==body,'Public runtime/billing changed')
  need(base.probe('https://tadazz.com/')==(ROOT/'web/index.html').read_bytes(),'Public index mismatch')
  for path in ['/api/billing','/api/accounts/me','/api/packages/capabilities']:base.probe('https://tadazz.com'+path,status=401)
  need(base.inspect('tadazz-phone-gateway')['Id']==gateway['Id'],'Gateway changed')
  report.update(success=True,container=current['Id'],rollbackContainer=rollback,environmentUnchanged=True,mountsUnchanged=True,hostConfigurationUnchanged=True,billingUnchanged=True,gatewayUnchanged=True,backendAndNativeUnchanged=True,privatePayloadFilesUnchanged=len(payload_before),indexSha256=base.digest(ROOT/'web/index.html'),freeAfter=shutil.disk_usage(ROOT).free,completedAt=time.time())
 except Exception as error:
  report['failure']=str(error)
  if created:
   base.docker_api('POST','/containers/tadazz/stop?t=10');base.docker_api('POST','/containers/tadazz/rename?name=tadazz-failed-pricing-five-'+rev[:12])
  if renamed:base.docker_api('POST','/containers/'+rollback+'/rename?name=tadazz')
  if stopped:base.docker_api('POST','/containers/tadazz/start');base.wait_health()
  report['rolledBack']=True
  raise
 finally:
  (ROOT/'deployment-result.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report));os.close(lock)

if __name__=='__main__':main()
