"""Resume only failed sandbox startup qualification; reuse immutable built-image proofs."""
import importlib.util,json,os,pathlib,socket,subprocess,time
operator_path=pathlib.Path('/home/ubuntu/tadazz-ux-release-operator-20261130.py')
spec=importlib.util.spec_from_file_location('qualified_operator',operator_path)
operator=importlib.util.module_from_spec(spec);spec.loader.exec_module(operator)
for name in ['need','load','write','digest','validate_request','validate_manifest','verify_staged','verify_acceptance_and_media','live_pin','api']:
 globals()[name]=getattr(operator,name)
def main():
 need(socket.gethostname()=='tadazz-quiz-server' and os.geteuid()==0,'Explicit production qualification owner required')
 os.umask(0o077)
 request=validate_request(load('/home/ubuntu/tadazz-ux-release-request-20261130.json'))
 release=pathlib.Path(request['releaseDir']).resolve(strict=True)
 manifest=validate_manifest(load(release/'release-manifest.json'),request)
 verify_staged(release,manifest);verify_acceptance_and_media(release,manifest)
 report_path=release/'image-candidate-receipt.json'
 previous=load(report_path)
 need(previous['failure']=='Smoke failed: isolated Creem readiness\n' and previous['success'] is False,'Only diagnosed sandbox-contract mismatch may be resumed')
 need(previous['candidateCompleteImageVerification']['ok'] is True and previous['baseMediaVerification']['ok'] is True and previous['baseLayersPreserved'] is True,'Existing immutable-image proof required')
 need(previous['manifestSha256']==digest(release/'release-manifest.json'),'Qualification manifest changed')
 live=live_pin(manifest)
 image=api('GET','/images/'+previous['image']+'/json')
 need(image['Id']==previous['image'] and image['Config']['Labels']['org.opencontainers.image.revision']==request['revision'],'Qualified image identity changed')
 history=release/'image-candidate-receipt.attempt2.json'
 need(not history.exists(),'Resume already attempted; inspect exact result')
 write(history,previous)
 (release/'candidate-startup.attempt2.log').write_bytes((release/'candidate-startup.log').read_bytes())
 receipt=dict(previous);receipt.pop('failure');receipt.pop('finished',None)
 receipt.update(success=False,qualificationResumeStarted=time.time(),reusedBuildAndCompleteImageProof=True,correctedSyntheticBootstrap=['TADAZZ_MCP_SERVICE_ENABLED=true','TADAZZ_AUTH_EMAIL_FROM=fixture@example.invalid'],isolatedLiveBillingShape=True,syntheticProviderCredentials=True,networkDisabled=True,realPurchases=False)
 revision=request['revision'];candidate_name='tadazz-approved-themes-'+revision[:12]+'-smoke3'
 created=None;values={}
 try:
  live_env=dict(x.split('=',1) for x in live['Config']['Env'])
  allowed={'TADAZZ_SITE_ENABLED','TADAZZ_ACCOUNTS_ENABLED','TADAZZ_PACKAGE_INSTALLER_ENABLED','TADAZZ_PACKAGE_RUNTIME_ENABLED','TADAZZ_INLINE_GAME_PREVIEW_ENABLED','TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED','SOCKET_PORT','WEB_PORT','GAME_SPEED','NODE_ENV','TADAZZ_SITE_DIST_DIR','TADAZZ_APPLICATION_PREVIEW_DIR','TADAZZ_NATIVE_HOST_DIST_DIR'}
  values={k:v for k,v in live_env.items() if k in allowed}
  values.update(TADAZZ_MCP_SERVICE_ENABLED='true',TADAZZ_AUTH_EMAIL_FROM='fixture@example.invalid',CONFIG_PATH='/app/config',TADAZZ_SITE_ENABLED='true',TADAZZ_ACCOUNTS_ENABLED='true',TADAZZ_BILLING_ENABLED='true',TADAZZ_PRICING_PUBLISHED='true',TADAZZ_BILLING_PROVIDER='creem',CREEM_ENVIRONMENT='live',CREEM_API_KEY='creem_isolatedfixture',CREEM_WEBHOOK_SECRET='whsec_isolated_fixture_secret',TADAZZ_BILLING_CATALOG_PATH='/app/config/billing-creem-catalog.json',JWT_SECRET='isolated-production-image-check-not-live-auth',MANAGER_PASSWORD='isolated-image-only',RESEND_API_KEY='isolated-no-network')
  boot="""const fs=require('fs'),c=require('crypto'),cp=require('child_process');const root='/app/config',dir=root+'/extensions/mcp-service';fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.chmodSync(root,0o700);fs.chmodSync(root+'/extensions',0o700);const {privateKey}=c.generateKeyPairSync('ed25519');const cfg={version:1,origin:'https://tadazz.com',keyId:'isolated-image-'+c.randomBytes(4).toString('hex'),signingPrivateKeyPem:privateKey.export({format:'pem',type:'pkcs8'}),ticketEncryptionKey:c.randomBytes(32).toString('base64url'),clients:[{clientId:'isolated-image-fixture',redirectUris:['https://host.example.invalid/callback'],scopes:['tadazz.drafts.read','tadazz.drafts.write']}]};fs.writeFileSync(dir+'/runtime.json',JSON.stringify(cfg),{mode:0o600});fs.writeFileSync(process.env.TADAZZ_BILLING_CATALOG_PATH,JSON.stringify([...[20,50,100,250].map((participants,i)=>({id:'single-'+participants,version:1,kind:'single',participants,games:1,phoneMinutes:0,prices:[{currency:'USD',priceId:'prod_IsolatedProduct000'+participants,amountMinor:[6013,8351,10689,16702][i]}]}))]),{mode:0o600});const p=cp.spawnSync('supervisord',['-c','/etc/supervisord.conf'],{stdio:'inherit'});process.exit(p.status??1);"""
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
  probe="""const fs=require('fs'),c=require('crypto');const e=EXPECTED;const sha=b=>c.createHash('sha256').update(b).digest('hex');(async()=>{const checks=[];async function get(p,s){const r=await fetch('http://127.0.0.1:3000'+p),b=Buffer.from(await r.arrayBuffer());if(r.status!==s)throw Error(p+' HTTP '+r.status);checks.push({path:p,status:s,bytes:b.length,sha256:sha(b)});return b}for(const p of ['/','/studio','/games'])if(sha(await get(p,200))!==e.site)throw Error('index '+p);if(JSON.parse((await get('/api/auth/mode',200)).toString()).accountsEnabled!==true)throw Error('auth mode');const billing=JSON.parse((await get('/api/billing/config',200)).toString());if(billing.enabled!==true||billing.configured!==true||billing.environment!=='live'||billing.catalogAvailable!==true)throw Error('isolated Creem readiness');const catalog=JSON.parse((await get('/api/billing/catalog',200)).toString());if(JSON.stringify(catalog.plans.map(x=>x.prices[0].amountMinor))!=='[6013,8351,10689,16702]')throw Error('isolated public catalog');await get('/api/billing',401);for(const p of ['/api/quizz','/api/results','/api/accounts/me','/api/packages/capabilities'])await get(p,401);for(const x of e.runtime){const b=await get('/api/extensions/preview/public-runtime/'+x.sha256+'/'+x.name,200);if(b.length!==x.bytes||sha(b)!==x.sha256)throw Error('runtime')}if(sha(fs.readFileSync('/app/socket/index.cjs'))!==e.socket)throw Error('socket');if(sha(fs.readFileSync('/app/mcp/full-show-artifact.json'))!==e.widget)throw Error('widget');console.log(JSON.stringify({checks,isolatedCreemReady:true,authRequired:true}))})().catch(e=>{console.error(e.message);process.exit(1)})""".replace('EXPECTED',json.dumps(expected))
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
if __name__=='__main__':
 try:print(json.dumps(main()))
 except Exception as error:
  print(json.dumps({'success':False,'errorType':type(error).__name__,'failure':str(error)}));raise SystemExit(1)
