#!/usr/bin/env python3
"""Publish only the final task branch through an isolated Windows bare relay."""
import argparse,base64,gzip,hashlib,json,os,pathlib,pwd,re,subprocess,time
from qa_settings import *
p=argparse.ArgumentParser();p.add_argument('--revision',required=True);p.add_argument('--package',required=True);args=p.parse_args();require_owner()
need=lambda condition,message: None if condition else (_ for _ in ()).throw(RuntimeError(message))
branch='codex/tadazz-approved-themes-20261129';base='711c64cb050bd65b099197c09358bef35bc0c869'
need(re.fullmatch('[0-9a-f]{40}',args.revision),'Full revision required')
package=pathlib.Path(args.package).resolve();need(package.is_relative_to(QA/'releases'),'Owned package required')
meta=load(package/'package-receipt.json');need(meta['revision']==args.revision and meta['sourceVerified'],'Final package required')
need(subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()==args.revision,'HEAD changed')
need(subprocess.check_output(['git','branch','--show-current'],cwd=ROOT,text=True).strip()==branch,'Wrong source branch')
need(not subprocess.check_output(['git','diff','--name-only','HEAD'],cwd=ROOT,text=True).strip(),'Uncommitted source')
verify_source(load(run_directory(meta['run'])/'source-after.json'))
subprocess.run(['git','merge-base','--is-ancestor',base,args.revision],cwd=ROOT,check=True)
bundle=package/'source.bundle';need(not bundle.exists(),'Bundle exists; inspect previous attempt')
subprocess.run(['git','bundle','create',str(bundle),base+'..refs/heads/'+branch],cwd=ROOT,check=True)
subprocess.run(['git','bundle','verify',str(bundle)],cwd=ROOT,check=True)
need(subprocess.check_output(['git','bundle','list-heads',str(bundle)],cwd=ROOT,text=True).strip()==args.revision+' refs/heads/'+branch,'Unexpected bundle refs')
bundle_sha=digest(bundle)
task_dir='C:/Users/DAVID/AppData/Local/Temp/tadazz-approved-themes-20261129-'+args.revision[:12]
relay=task_dir+'/relay.git';win_bundle=task_dir+'/source.bundle'
user=pwd.getpwuid(os.geteuid()).pw_name;need(user in ('ubuntu','root'),'Unexpected owner')
prefix=['sudo','-n','-u','ubuntu'] if user=='root' else []
def ps_quote(s):return "'"+s.replace("'","''")+"'"
def windows(script,timeout=300):
 compressed=base64.b64encode(gzip.compress(script.encode('utf-8'),mtime=0)).decode()
 bootstrap="$relayBytes=[Convert]::FromBase64String('"+compressed+"');$relayBuffer=[IO.MemoryStream]::new($relayBytes);$relayZip=[IO.Compression.GzipStream]::new($relayBuffer,[IO.Compression.CompressionMode]::Decompress);$relayReader=[IO.StreamReader]::new($relayZip,[Text.Encoding]::UTF8);& ([scriptblock]::Create($relayReader.ReadToEnd()))"
 encoded=base64.b64encode(bootstrap.encode('utf-16le')).decode()
 remote='powershell.exe -NoProfile -EncodedCommand '+encoded
 need(len(remote)<8000,'Windows compressed command limit')
 argv=prefix+['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','david-win',remote]
 result=subprocess.run(argv,capture_output=True,text=True,timeout=timeout)
 need(result.returncode==0,'Windows relay operation failed: '+result.stderr[:1200])
 return result.stdout
record={'revision':args.revision,'base':base,'branch':branch,'remote':'https://github.com/davidpovarsky/Razzia.git',
'bundleSha256':bundle_sha,'bundleBytes':bundle.stat().st_size,'relay':relay,'forcePush':False,'activeCheckoutChanged':False,'success':False,'started':time.time()}
try:
 stage="$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$root="+ps_quote(task_dir)+";if(Test-Path -LiteralPath $root){throw 'Relay directory exists; inspect previous attempt'};$null=New-Item -ItemType Directory -Path $root;[PSCustomObject]@{created=$true;root=$root}|ConvertTo-Json -Compress"
 stage_receipt=json.loads(windows(stage,45));need(stage_receipt['created'] and stage_receipt['root']==task_dir,'Relay staging acknowledgement')
 subprocess.run(prefix+['scp','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10',str(bundle),'david-win:'+win_bundle],check=True,timeout=180,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
 script="""$ErrorActionPreference='Continue'
$ProgressPreference='SilentlyContinue'
$env:GIT_TERMINAL_PROMPT='0'
$git='C:/Program Files/Git/cmd/git.exe'
$relay=RELAY
$bundle=BUNDLE
$branch=BRANCH
$revision=REVISION
$base=BASE
$expectedHash=HASH
if((Get-FileHash -Algorithm SHA256 -LiteralPath $bundle).Hash.ToLower() -ne $expectedHash){throw 'Bundle SHA mismatch'}
$null=& $git init --bare $relay 2>&1
if($LASTEXITCODE -ne 0){throw 'Bare relay init failed'}
$null=& $git -C $relay remote add origin 'https://github.com/davidpovarsky/Razzia.git' 2>&1
if($LASTEXITCODE -ne 0){throw 'Relay origin failed'}
$null=& $git -c credential.interactive=never -C $relay fetch --depth=1 origin 'refs/heads/codex/tadazz-ui-audit-20261127:refs/remotes/origin/base' 2>&1
if($LASTEXITCODE -ne 0){throw 'Base fetch failed'}
$actualBase=(& $git -C $relay rev-parse refs/remotes/origin/base).Trim()
if($LASTEXITCODE -ne 0 -or $actualBase -ne $base){throw 'Remote base changed'}
$null=& $git -C $relay bundle verify $bundle 2>&1
if($LASTEXITCODE -ne 0){throw 'Bundle prerequisite verification failed'}
$null=& $git -C $relay fetch $bundle ('refs/heads/'+$branch+':refs/heads/'+$branch) 2>&1
if($LASTEXITCODE -ne 0){throw 'Bundle import failed'}
$actual=(& $git -C $relay rev-parse ('refs/heads/'+$branch)).Trim()
if($LASTEXITCODE -ne 0 -or $actual -ne $revision){throw 'Imported revision mismatch'}
$null=& $git -c credential.interactive=never -C $relay push origin ('refs/heads/'+$branch+':refs/heads/'+$branch) 2>&1
if($LASTEXITCODE -ne 0){throw 'Non-forced branch push failed'}
$remote=(& $git -c credential.interactive=never -C $relay ls-remote --heads origin ('refs/heads/'+$branch)).Trim()
if($LASTEXITCODE -ne 0 -or $remote -ne ($revision+[char]9+'refs/heads/'+$branch)){throw 'Remote revision verification failed'}
[PSCustomObject]@{success=$true;revision=$revision;branch=$branch;remoteVerified=$true;forcePush=$false;activeCheckoutChanged=$false;relay=$relay;verifiedUtc=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json -Compress
"""
 for key,value in [('RELAY',relay),('BUNDLE',win_bundle),('BRANCH',branch),('REVISION',args.revision),('BASE',base),('HASH',bundle_sha)]:
  script=script.replace('='+key,'='+ps_quote(value))
 pushed=json.loads(windows(script,600))
 need(pushed.get('success') and pushed.get('remoteVerified') and pushed['revision']==args.revision,'Final push acknowledgement')
 record.update(pushed);record['success']=True
except BaseException as error:
 record['failure']=str(error);record['retryPolicy']='Inspect remote ref, bare relay and local receipt before retry';raise
finally:
 record['finished']=time.time();write_json(package/'github-push-receipt.json',record);print(json.dumps(record))
