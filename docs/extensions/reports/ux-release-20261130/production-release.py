#!/usr/bin/env python3
"""Task-owned exact artifact staging, qualification and guarded activation."""
import argparse,base64,datetime,hashlib,http.client,importlib.util,io,json,os,pathlib,re,shutil,socket,subprocess,sys,tarfile,time
def need(ok,message):
 if not ok:raise RuntimeError(message)
def digest(path):
 h=hashlib.sha256()
 with pathlib.Path(path).open('rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 return h.hexdigest()
def load(path):return json.loads(pathlib.Path(path).read_text())
def write(path,value):
 path=pathlib.Path(path)
 with path.open('w') as f:json.dump(value,f,indent=2,sort_keys=True);f.write('\n')
 path.chmod(0o600)
def safe_name(name):
 p=pathlib.PurePosixPath(name)
 return isinstance(name,str) and name and not p.is_absolute() and all(x not in ('','.','..') for x in name.split('/')) and '\\' not in name
def validate_request(request):
 need(isinstance(request,dict),'Request object required')
 need(re.fullmatch('[0-9a-f]{40}',request.get('revision','')),'Full revision required')
 expected='/home/ubuntu/tadazz-ux-release-20261130-'+request['revision'][:12]
 need(request.get('releaseDir')==expected,'Unexpected release path')
 return request
def validate_manifest(m,request):
 need(m.get('format')=='tadazz-approved-ux-live-release' and m.get('version')==1,'Unexpected manifest')
 need(m.get('revision')==request['revision'],'Revision mismatch')
 need(m.get('operatorSha256')==digest(__file__),'Release operator changed since packaging')
 need(re.fullmatch('sha256:[0-9a-f]{64}',m.get('baseImage','')),'Base image pin required')
 need(re.fullmatch('[0-9a-f]{64}',m.get('expectedContainer','')),'Container pin required')
 need(isinstance(m.get('files'),dict) and 5<len(m['files'])<10000,'Manifest file count')
 for name,pin in m['files'].items():
  need(safe_name(name),'Unsafe manifest name')
  need(isinstance(pin,dict) and re.fullmatch('[0-9a-f]{64}',pin.get('sha256','')),'Invalid manifest digest')
  need(type(pin.get('bytes')) is int and 0<=pin['bytes']<=512*1024*1024,'Invalid file size')
 provided=m.get('transport',{}).get('provided')
 need(isinstance(provided,list) and len(provided)==len(set(provided)) and set(provided)<=set(m['files']),'Invalid provided list')
 need({'web/index.html','socket/index.cjs','socket/artifact.json','mcp/full-show.html','mcp/full-show-artifact.json','Dockerfile','deploy-unified-site.py','deploy-approved-ux-live.py','application-preview-build.json','evidence/build-receipt.json','evidence/source-after.json','evidence/artifacts.json','evidence/browser-acceptance.json','evidence/final-focused-tests.log'}<=set(provided),'Required payload missing')
 need(m['transport'].get('mode')=='overlay' and set(provided)|set(m['transport']['reusedFromPinnedImage'])==set(m['files']),'Complete provided/inherited accounting required')
 app={n for n in m['files'] if n.startswith(('web/','socket/','mcp/'))}
 need(set(m['transport']['reusedFromPinnedImage'])==app-set(provided),'Unaccounted reused files')
 return m

def verify_acceptance_and_media(release,manifest):
 build_path=release/'evidence/build-receipt.json'
 need(digest(build_path)==manifest['sourceBuildReceiptSha256'],'Build evidence hash mismatch')
 build=load(build_path)
 need(build.get('success') is True and build.get('sourceStableExceptGeneratedManifest') is True,'Passing bound build required')
 need(build['head']==manifest['applicationBuildRevision'],'Build source revision mismatch')
 need({c['name'] for c in build['commands'] if c['exit']==0}=={'application-preview','site','widget','native-host'},'Incomplete build')
 need(digest(release/'evidence/source-after.json')==manifest['releaseSourceSnapshotSha256']==build['sourceAfterSha256'],'Source evidence hash mismatch')
 need(digest(release/'evidence/artifacts.json')==build['artifactManifestSha256'],'Artifact manifest hash mismatch')
 pins=load(release/'evidence/artifacts.json')
 for name,pin in manifest['files'].items():
  if name.startswith('web/'):need(pins['web'][name[4:]]==pin,'Web artifact mismatch')
  if name.startswith('socket/'):need(pins['socket'][name[7:]]==pin,'Socket artifact mismatch')
  if name.startswith('mcp/'):need(pins['widget'][name[4:]]==pin,'Widget artifact mismatch')
 need(digest(release/'web/index.html')==manifest['siteIndexSha256']==build['candidateIndexSha256'],'Index mismatch')
 need(digest(release/'socket/index.cjs')==build['nativeHostSha256'],'Native host mismatch')
 need(digest(release/'mcp/full-show-artifact.json')==build['widgetArtifactSha256'],'Widget mismatch')
 acceptance=manifest['acceptance'];path=release/'evidence/browser-acceptance.json'
 need(digest(path)==acceptance['browserReportSha256'],'Browser evidence mismatch')
 doc=load(path)
 need(doc['run']==acceptance['run'] and doc['success'] is True and not doc['errors'],'Browser acceptance failed')
 need(doc['buildReceiptSha256']==manifest['sourceBuildReceiptSha256'] and doc['candidateIndexSha256']==manifest['siteIndexSha256'],'Browser evidence is for different build')
 names={'19 game gallery, single audience filter, search','mobile gallery no horizontal overflow','silent hover real stage','click preview and close','duck illustration contained, four visible answers, yellow selection','theme selection returns to same question','upgraded royal theme opens with answers','pricing cleanup with actual public catalogue snapshot'}
 need({c['name'] for c in doc['checks'] if c['passed'] is True}==names,'Incomplete browser acceptance')
 shots=acceptance['screenshots'];need(len(shots)==len(doc['screenshots']) and len(shots)>0,'Missing visual evidence')
 need(all(n in manifest['files'] for n in shots),'Unpinned screenshots')
 log=release/'evidence/final-focused-tests.log'
 need(digest(log)==acceptance['testLogSha256'],'Test evidence mismatch')
 text=re.sub(r"\x1b\[[0-9;]*m","",log.read_text())
 need(re.search(r'Test Files\s+12 passed\s+\(12\)',text) and re.search(r'Tests\s+119 passed\s+\(119\)',text),'Passing focused suites required')
 auth=load(release/'evidence/auth-browser-results.json')
 need(auth['stats']['expected']==13 and auth['stats']['unexpected']==0 and auth['stats']['flaky']==0,'Merged compiled authentication acceptance required')
 pricing=re.sub(r'\x1b\[[0-9;]*m','',(release/'evidence/pricing-tests.log').read_text())
 need(re.search(r'Tests\s+3 passed',pricing),'Updated pricing acceptance required')
 reuse=load(release/'evidence/evidence-reuse.json')
 need(reuse['source']==manifest['revision'] and len(reuse['unchangedAuthAndMcpFilesVerified'])==8,'Source-bound reuse witnesses required')
 return {'checks':len(doc['checks']),'priorFocusedTestsReusedWhereUnchanged':119,'mergedAuthChecks':13,'pricingChecks':3,'allArtifactsPinned':True}

def stage(request):
 request=validate_request(request)
 for key in ['archiveSha256','releaseManifestSha256']:need(re.fullmatch('[0-9a-f]{64}',request.get(key,'')),'Invalid '+key)
 need(type(request.get('archiveBytes')) is int and 0<request['archiveBytes']<=512*1024*1024,'Archive size limit')
 need(type(request.get('unpackedBytes')) is int and 0<request['unpackedBytes']<=1024*1024*1024,'Unpacked limit')
 release=pathlib.Path(request['releaseDir']);need(not release.exists(),'Release exists; inspect receipt before retry')
 free=shutil.disk_usage(release.parent).free
 need(free>=request['archiveBytes']+request['unpackedBytes']+128*1024*1024,'Insufficient measured staging space')
 release.mkdir(mode=0o700);archive=release/'transfer.tar.gz'
 h=hashlib.sha256();remaining=request['archiveBytes']
 with archive.open('xb') as f:
  os.chmod(archive,0o600)
  while remaining:
   chunk=sys.stdin.buffer.read(min(1024*1024,remaining));need(bool(chunk),'Truncated archive')
   f.write(chunk);h.update(chunk);remaining-=len(chunk)
  need(not sys.stdin.buffer.read(1),'Archive has extra bytes')
 need(h.hexdigest()==request['archiveSha256'],'Archive SHA mismatch')
 with tarfile.open(archive,'r:gz') as tar:
  members=tar.getmembers()
  need(len(members)<10000 and all(m.isfile() and safe_name(m.name) for m in members),'Unsafe archive')
  names=[m.name for m in members];need(len(names)==len(set(names)),'Duplicate archive member')
  meta=tar.getmember('release-manifest.json');need(meta.size<2*1024*1024,'Manifest size limit')
  raw=tar.extractfile(meta).read()
  need(hashlib.sha256(raw).hexdigest()==request['releaseManifestSha256'],'Manifest SHA mismatch')
  manifest=validate_manifest(json.loads(raw),request)
  expected=set(manifest['transport']['provided'])|{'release-manifest.json'}
  need(set(names)==expected,'Archive membership mismatch')
  need(sum(m.size for m in members)==request['unpackedBytes'],'Unpacked bytes mismatch')
  for member in members:
   pin={'sha256':request['releaseManifestSha256'],'bytes':len(raw)} if member.name=='release-manifest.json' else manifest['files'][member.name]
   need(member.size==pin['bytes'],'Member size mismatch')
   target=release/member.name;target.parent.mkdir(parents=True,exist_ok=True)
   stream=tar.extractfile(member);hh=hashlib.sha256()
   with target.open('xb') as dest:
    for chunk in iter(lambda:stream.read(1024*1024),b''):dest.write(chunk);hh.update(chunk)
   need(target.stat().st_size==pin['bytes'] and hh.hexdigest()==pin['sha256'],'Member hash mismatch: '+member.name)
   target.chmod(0o644 if member.name.startswith(('web/','socket/','mcp/')) or member.name in ['Dockerfile','.dockerignore'] else 0o600)
 for name in ['web','socket','mcp']:
  folder=release/name;folder.mkdir(exist_ok=True)
  for d in [folder,*folder.rglob('*')]:
   if d.is_dir():d.chmod(0o755)
 receipt={'ok':True,'action':'stage','transport':'authenticated-ssh-binary-stdin','revision':request['revision'],'releaseDir':str(release),
 'archiveBytes':request['archiveBytes'],'archiveSha256':request['archiveSha256'],'releaseManifestSha256':request['releaseManifestSha256'],
 'providedFiles':len(manifest['transport']['provided']),'fullExpectedFiles':len(manifest['files']),
 'freeBytesBefore':free,'productionContainersChanged':False}
 archive.unlink();receipt.update(verifiedTransferArchiveRemoved=True,freeBytesAfter=shutil.disk_usage(release).free)
 write(release/'transfer-result.json',receipt);return receipt
class DockerConnection(http.client.HTTPConnection):
 def connect(self):
  self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);self.sock.connect('/var/run/docker.sock')
def api(method,path,body=None):
 c=DockerConnection('localhost',timeout=60);raw=None if body is None else json.dumps(body).encode()
 c.request(method,path,raw,{'Content-Type':'application/json'});response=c.getresponse();data=response.read();c.close()
 need(response.status<400,'Docker '+method+' '+path+' HTTP '+str(response.status))
 return json.loads(data) if data else None
def live_pin(manifest):
 live=api('GET','/containers/tadazz/json')
 need(live['Id']==manifest['expectedContainer'] and live['Image']==manifest['baseImage'] and live['State']['Running'],'Production identity changed')
 return live
def verify_staged(release,manifest):
 for name in manifest['transport']['provided']:
  f=release/name;pin=manifest['files'][name]
  need(f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(release),'Invalid staged path')
  need(f.stat().st_size==pin['bytes'] and digest(f)==pin['sha256'],'Staged artifact mismatch: '+name)
def verify_image(image,files,name,revision):
 pins={('/app/'+n):v for n,v in files.items() if n.startswith(('web/','socket/','mcp/'))}
 js="""const fs=require('fs'),crypto=require('crypto');const m=JSON.parse(fs.readFileSync(0,'utf8'));let bytes=0;for(const [path,pin]of Object.entries(m)){const s=fs.lstatSync(path);if(!s.isFile()||s.isSymbolicLink()||s.size!==pin.bytes)throw Error('size/type '+path);const data=fs.readFileSync(path);if(crypto.createHash('sha256').update(data).digest('hex')!==pin.sha256)throw Error('hash '+path);bytes+=s.size}console.log(JSON.stringify({ok:true,files:Object.keys(m).length,bytes}));"""
 argv=['docker','run','--rm','--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','268435456','--pids-limit','64','--label','com.tadazz.approvedux.verify='+revision,'--entrypoint','node','-i',image,'-e',js]
 try:
  result=subprocess.run(argv,input=json.dumps(pins),capture_output=True,text=True,timeout=180)
 finally:
  observed=subprocess.run(['docker','container','inspect',name],capture_output=True,text=True)
  if observed.returncode==0:
   container=json.loads(observed.stdout)[0]
   need(container['Image']==image and container['Config']['Labels'].get('com.tadazz.approvedux.verify')==revision,'Verification container ownership mismatch')
   subprocess.run(['docker','rm','--force',container['Id']],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,check=True)
 need(result.returncode==0,'Complete image file verification failed: '+result.stderr[:800])
 proof=json.loads(result.stdout);need(proof['ok'] and proof['files']==len(pins),'Incomplete physical image proof')
 return proof
def context_bytes(root):
 total=count=0
 for d,dirs,files in os.walk(root,followlinks=False):
  dirs[:]=[n for n in dirs if not (pathlib.Path(d)/n).is_symlink()]
  for name in files:
   f=pathlib.Path(d)/name
   if f.is_file() and not f.is_symlink():total+=f.stat().st_size;count+=1
 return total,count
def qualify(request):
 request=validate_request(request);release=pathlib.Path(request['releaseDir']).resolve(strict=True)
 transfer=load(release/'transfer-result.json');need(transfer.get('ok') is True,'Passed transfer receipt required')
 need(digest(release/'release-manifest.json')==transfer['releaseManifestSha256'],'Manifest changed after transfer')
 manifest=validate_manifest(load(release/'release-manifest.json'),request);verify_staged(release,manifest)
 verify_acceptance_and_media(release,manifest)
 live=live_pin(manifest);base=api('GET','/images/'+manifest['baseImage']+'/json')
 need(live['Config']['Labels'].get('org.opencontainers.image.revision')==manifest['baseRevision'],'Live revision changed')
 media={n:v for n,v in manifest['files'].items() if n.startswith(('web/tadazz-show/','web/sounds/','web/media/'))}
 need(len(media)>0,'Missing public media')
 report_path=release/'image-candidate-receipt.json';need(not report_path.exists(),'Qualification already attempted; inspect receipt')
 revision=request['revision'];tag='tadazz-approved-ux:'+revision[:12]
 candidate_name='tadazz-approved-themes-'+revision[:12]+'-smoke'
 checked=subprocess.run(['docker','image','inspect',tag],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 need(checked.returncode!=0,'Candidate tag already exists')
 receipt={'revision':revision,'releaseDir':str(release),'baseImage':manifest['baseImage'],'manifestSha256':transfer['releaseManifestSha256'],
 'success':False,'productionChanged':False,'started':time.time()}
 created=None;values={}
 try:
  receipt['baseMediaVerification']=verify_image(manifest['baseImage'],media,'tadazz-ux-'+revision[:12]+'-base-check',revision)
  app_bytes=sum(manifest['files'][n]['bytes'] for n in manifest['transport']['provided'] if n.startswith(('web/','socket/','mcp/')))
  mounts=live['Mounts'];need(len(mounts)==1 and mounts[0]['Destination']=='/app/config','Unexpected mount layout')
  config=pathlib.Path(mounts[0]['Source']).resolve();need(config==pathlib.Path('/var/lib/tadazz-release-5312660/config'),'Unexpected config root')
  config_size,config_files=context_bytes(config)
  needed=2*app_bytes+int(config_size*1.15)+20_000_000
  free=shutil.disk_usage(release).free
  receipt['diskAdmission']={'freeBytes':free,'twoLayerBytes':2*app_bytes,'configBytes':config_size,'configFiles':config_files,'backupAllowanceFactor':1.15,'operatingMarginBytes':20_000_000,'requiredBytes':needed}
  need(free>=needed,'Insufficient scoped image and backup headroom')
  base_tag='tadazz-approved-themes-base:'+manifest['baseImage'][7:19]
  subprocess.run(['docker','tag',manifest['baseImage'],base_tag],check=True)
  need(api('GET','/images/'+base_tag+'/json')['Id']==manifest['baseImage'],'Base alias mismatch')
  env=os.environ.copy();env['DOCKER_BUILDKIT']='0'
  with (release/'image-build.log').open('w') as log:
   subprocess.run(['docker','build','--pull=false','--network=none','--build-arg','TADAZZ_BASE_IMAGE='+base_tag,'--build-arg','TADAZZ_SOURCE_REVISION='+revision,'--tag',tag,'.'],cwd=release,env=env,stdout=log,stderr=subprocess.STDOUT,check=True)
  image=api('GET','/images/'+tag+'/json')
  need(image['Config']['Labels']['org.opencontainers.image.revision']==revision,'Image revision mismatch')
  need(image['RootFS']['Layers'][:len(base['RootFS']['Layers'])]==base['RootFS']['Layers'],'Base layers changed')
  receipt.update(image=image['Id'],baseLayersPreserved=True,imageBuildLogSha256=digest(release/'image-build.log'))
  receipt['candidateCompleteImageVerification']=verify_image(image['Id'],manifest['files'],'tadazz-approved-themes-'+revision[:12]+'-full-check',revision)
  live_env=dict(x.split('=',1) for x in live['Config']['Env'])
  allowed={'TADAZZ_SITE_ENABLED','TADAZZ_ACCOUNTS_ENABLED','TADAZZ_PACKAGE_INSTALLER_ENABLED','TADAZZ_PACKAGE_RUNTIME_ENABLED','TADAZZ_INLINE_GAME_PREVIEW_ENABLED','TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED','SOCKET_PORT','WEB_PORT','GAME_SPEED','NODE_ENV','TADAZZ_SITE_DIST_DIR','TADAZZ_APPLICATION_PREVIEW_DIR','TADAZZ_NATIVE_HOST_DIST_DIR'}
  values={k:v for k,v in live_env.items() if k in allowed}
  values.update(CONFIG_PATH='/app/config',TADAZZ_SITE_ENABLED='true',TADAZZ_ACCOUNTS_ENABLED='true',TADAZZ_BILLING_ENABLED='true',TADAZZ_PRICING_PUBLISHED='true',TADAZZ_BILLING_PROVIDER='creem',CREEM_ENVIRONMENT='sandbox',CREEM_API_KEY='creem_test_isolatedfixture',CREEM_WEBHOOK_SECRET='whsec_isolated_fixture_secret',TADAZZ_BILLING_CATALOG_PATH='/app/config/billing-creem-catalog.json',JWT_SECRET='isolated-production-image-check-not-live-auth',MANAGER_PASSWORD='isolated-image-only',RESEND_API_KEY='isolated-no-network')
  boot="""const fs=require('fs'),c=require('crypto'),cp=require('child_process');const root='/app/config',dir=root+'/extensions/mcp-service';fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.chmodSync(root,0o700);fs.chmodSync(root+'/extensions',0o700);const {privateKey}=c.generateKeyPairSync('ed25519');const cfg={version:1,origin:'https://tadazz.com',keyId:'isolated-image-'+c.randomBytes(4).toString('hex'),signingPrivateKeyPem:privateKey.export({format:'pem',type:'pkcs8'}),ticketEncryptionKey:c.randomBytes(32).toString('base64url'),clients:[{clientId:'isolated-image-fixture',redirectUris:['https://host.example.invalid/callback'],scopes:['tadazz.drafts.read','tadazz.drafts.write']}]};fs.writeFileSync(dir+'/runtime.json',JSON.stringify(cfg),{mode:0o600});fs.writeFileSync(process.env.TADAZZ_BILLING_CATALOG_PATH,JSON.stringify([{id:'single-test',version:1,kind:'single',participants:20,games:1,phoneMinutes:0,prices:[{currency:'USD',priceId:'prod_ExampleProduct12345',amountMinor:6013}]}]),{mode:0o600});const p=cp.spawnSync('supervisord',['-c','/etc/supervisord.conf'],{stdio:'inherit'});process.exit(p.status??1);"""
  payload={'Image':image['Id'],'Env':[k+'='+v for k,v in values.items()],'Labels':{'com.tadazz.approvedux.smoke':revision},'Cmd':['node','-e',boot],
  'HostConfig':{'NetworkMode':'none','Tmpfs':{'/app/config':'rw,nosuid,nodev,size=33554432,mode=0700'},'Memory':1073741824,'NanoCpus':1000000000,'PidsLimit':128,'SecurityOpt':['no-new-privileges:true']}}
  created=api('POST','/containers/create?name='+candidate_name,payload)['Id'];api('POST','/containers/'+created+'/start')
  health="fetch('http://127.0.0.1:3000/api/health').then(async r=>{if(r.status!==200)throw Error('health');console.log(JSON.stringify(await r.json()))}).catch(e=>{console.error(e.message);process.exit(1)})"
  deadline=time.monotonic()+45
  while time.monotonic()<deadline:
   result=subprocess.run(['docker','exec',created,'node','-e',health],capture_output=True,text=True,timeout=15)
   if result.returncode==0 and json.loads(result.stdout)=={'status':'ok'}:break
   need(api('GET','/containers/'+created+'/json')['State']['Running'],'Isolated candidate stopped')
   time.sleep(.5)
  else:raise RuntimeError('Isolated candidate health timeout')
  expected={'site':manifest['siteIndexSha256'],'socket':manifest['nativeHostSha256'],'widget':manifest['widgetArtifactSha256'],'runtime':load(release/'application-preview-build.json')['files']}
  probe="""const fs=require('fs'),c=require('crypto');const e=EXPECTED;const sha=b=>c.createHash('sha256').update(b).digest('hex');(async()=>{const checks=[];async function get(p,s){const r=await fetch('http://127.0.0.1:3000'+p),b=Buffer.from(await r.arrayBuffer());if(r.status!==s)throw Error(p+' HTTP '+r.status);checks.push({path:p,status:s,bytes:b.length,sha256:sha(b)});return b}for(const p of ['/','/studio','/games'])if(sha(await get(p,200))!==e.site)throw Error('index '+p);if(JSON.parse((await get('/api/auth/mode',200)).toString()).accountsEnabled!==true)throw Error('auth mode');const billing=JSON.parse((await get('/api/billing/config',200)).toString());if(billing.enabled!==true||billing.configured!==true||billing.environment!=='sandbox'||billing.catalogAvailable!==true)throw Error('isolated Creem readiness');await get('/api/billing/catalog',200);await get('/api/billing',401);for(const p of ['/api/quizz','/api/results','/api/accounts/me','/api/packages/capabilities'])await get(p,401);for(const x of e.runtime){const b=await get('/api/extensions/preview/public-runtime/'+x.sha256+'/'+x.name,200);if(b.length!==x.bytes||sha(b)!==x.sha256)throw Error('runtime')}if(sha(fs.readFileSync('/app/socket/index.cjs'))!==e.socket)throw Error('socket');if(sha(fs.readFileSync('/app/mcp/full-show-artifact.json'))!==e.widget)throw Error('widget');console.log(JSON.stringify({checks,isolatedCreemReady:true,authRequired:true}))})().catch(e=>{console.error(e.message);process.exit(1)})""".replace('EXPECTED',json.dumps(expected))
  result=subprocess.run(['docker','exec',created,'node','-e',probe],capture_output=True,text=True,timeout=60)
  need(result.returncode==0,'Smoke failed: '+result.stderr[:800])
  receipt['isolatedCandidate']=json.loads(result.stdout)
  candidate=api('GET','/containers/'+created+'/json')
  need(candidate['HostConfig']['NetworkMode']=='none' and all(x['Type']=='tmpfs' for x in candidate['Mounts']),'Isolation mismatch')
  live_pin(manifest);receipt.update(success=True,liveContainerUnchanged=True,productionDataMounted=False)
 except BaseException as error:
  receipt['failure']=str(error)
  raise
 finally:
  if created:
   logs=subprocess.run(['docker','logs','--tail','100',created],capture_output=True,text=True)
   raw=logs.stdout+logs.stderr
   for k,v in values.items():
    if any(s in k.upper() for s in ['SECRET','TOKEN','API_KEY','PASSWORD']) and len(v)>=6:raw=raw.replace(v,'[redacted]')
   (release/'candidate-startup.log').write_text(raw);(release/'candidate-startup.log').chmod(0o600)
   candidate=api('GET','/containers/'+created+'/json')
   need(candidate['Name']=='/'+candidate_name and candidate['Config']['Labels']['com.tadazz.approvedux.smoke']==revision,'Candidate ownership mismatch')
   api('DELETE','/containers/'+created+'?force=true&v=true');receipt['isolatedCandidateRemoved']=True
  receipt['finished']=time.time();write(report_path,receipt)
 return receipt
def activate(request):
 request=validate_request(request);release=pathlib.Path(request['releaseDir']).resolve(strict=True)
 manifest=validate_manifest(load(release/'release-manifest.json'),request);verify_staged(release,manifest)
 verify_acceptance_and_media(release,manifest)
 qualified=load(release/'image-candidate-receipt.json')
 need(qualified.get('success') is True and qualified.get('candidateCompleteImageVerification',{}).get('ok') is True,'Qualified complete candidate required')
 need(qualified['manifestSha256']==digest(release/'release-manifest.json'),'Qualification manifest changed')
 live=live_pin(manifest)
 mounts=live['Mounts'];need(len(mounts)==1 and mounts[0]['Destination']=='/app/config','Unexpected activation mounts')
 config=pathlib.Path(mounts[0]['Source']).resolve();need(config==pathlib.Path('/var/lib/tadazz-release-5312660/config'),'Unexpected activation config path')
 backup_bytes,backup_files=context_bytes(config)
 need(shutil.disk_usage(release).free>=int(backup_bytes*1.15)+20_000_000,'Insufficient current backup headroom')
 args=['python3',str(release/'deploy-approved-ux-live.py'),'--image',qualified['image'],'--expected-container',manifest['expectedContainer'],'--expected-image',manifest['baseImage'],'--release-dir',str(release),'--revision',request['revision']]
 with (release/'deployment-run.log').open('w') as log:subprocess.run(args,cwd=release,stdout=log,stderr=subprocess.STDOUT,check=True)
 receipt=load(release/'deployment-result.json');need(receipt.get('success') is True,'Deployment result failed')
 current=api('GET','/containers/tadazz/json');need(current['Image']==qualified['image'] and current['State']['Running'],'Live image mismatch')
 return {'success':True,'revision':request['revision'],'image':qualified['image'],'container':current['Id'],'releaseDir':str(release),'guardedDeploymentReceipt':str(release/'deployment-result.json')}
def main():
 p=argparse.ArgumentParser();p.add_argument('action',choices=['stage','qualify','activate']);p.add_argument('--request-file',required=True);args=p.parse_args()
 need(socket.gethostname()=='tadazz-quiz-server','Unexpected destination host')
 need(os.geteuid()==0,'Run approved release operation as root')
 raw=pathlib.Path(args.request_file).read_bytes();need(len(raw)<=4096,'Request length limit')
 request=json.loads(raw);os.umask(0o077)
 result={'stage':stage,'qualify':qualify,'activate':activate}[args.action](request);print(json.dumps(result))
if __name__=='__main__':
 try:main()
 except BaseException as error:
  if isinstance(error,SystemExit):raise
  print(json.dumps({'ok':False,'errorType':type(error).__name__,'failure':str(error)}));raise SystemExit(1)
