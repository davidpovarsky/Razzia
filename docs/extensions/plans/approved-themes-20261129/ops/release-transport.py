#!/usr/bin/env python3
"""Invoke prepared release operations over the existing two-hop authenticated route."""
import argparse,ast,base64,gzip,hashlib,importlib.util,json,os,pathlib,pwd,subprocess,time
from qa_settings import *
p=argparse.ArgumentParser()
p.add_argument('action',choices=['install-operator','stage','qualify','activate'])
p.add_argument('--package',required=True);p.add_argument('--timeout',type=int,default=900)
args=p.parse_args()
need=lambda condition,message: None if condition else (_ for _ in ()).throw(RuntimeError(message))
package=pathlib.Path(args.package).resolve();need(package.is_relative_to(QA/'releases'),'Owned package required')
receipt=load(package/'package-receipt.json');manifest=load(package/'release-manifest.json')
need(receipt['releaseManifestSha256']==digest(package/'release-manifest.json'),'Local manifest changed')
operator=QA/'production-release.py';operator_sha=digest(operator)
need(manifest.get('operatorSha256')==operator_sha,'Operator changed since packaging')
remote_operator='/home/ubuntu/tadazz-approved-themes-ops-20261129/production-release-'+operator_sha[:12]+'.py'
output=package/('transport-'+args.action+'.json');need(not output.exists(),'Operation receipt exists; inspect before retry')
need(10<=args.timeout<=3500,'Timeout bound')
record={'at':time.time(),'action':args.action,'revision':receipt['revision'],'releaseDir':receipt['releaseDir'],'operatorSha256':operator_sha,'remoteOperator':remote_operator,'success':False}
def command(action,request):
 raw=json.dumps(request,separators=(',',':')).encode();need(len(raw)<=4096,'Request size')
 encoded=base64.b64encode(raw).decode()
 remote='sudo -n python3 -B '+remote_operator+' '+action+' --request-base64 '+encoded
 windows='ssh.exe -i C:/Users/DAVID/.ssh/tadazz_oracle_2026 -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 ubuntu@132.145.25.168 "'+remote+'"'
 need(len(windows)<8000,'Windows command length')
 user=pwd.getpwuid(os.geteuid()).pw_name;need(user in ('ubuntu','root'),'Unexpected owner')
 prefix=['sudo','-n','-u','ubuntu'] if user=='root' else []
 return prefix+['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','david-win',windows]
try:
 if args.action=='install-operator':
  bridge_path=OPS/'production_bridge.py'
  spec=importlib.util.spec_from_file_location('release_bridge',bridge_path);bridge=importlib.util.module_from_spec(spec);spec.loader.exec_module(bridge)
  content=operator.read_bytes();chunks=[content[i:i+5000] for i in range(0,len(content),5000)];record['chunks']=[]
  for index,chunk in enumerate(chunks):
   encoded=base64.b64encode(chunk).decode()
   install="""import pathlib,base64,hashlib,json,os
root=pathlib.Path('/home/ubuntu/tadazz-approved-themes-ops-20261129');root.mkdir(mode=0o700,exist_ok=True)
need=lambda ok,msg:None if ok else (_ for _ in ()).throw(RuntimeError(msg))
need(root.is_dir() and not root.is_symlink(),'Operator root invalid')
sha=__OPERATOR_SHA__
parts=root/(sha+'.parts');parts.mkdir(mode=0o700,exist_ok=True)
need(parts.is_dir() and not parts.is_symlink(),'Parts root invalid')
chunk=base64.b64decode(__CHUNK_CONTENT__,validate=True);part=parts/str(__CHUNK_INDEX__)
if part.exists():need(part.is_file() and not part.is_symlink() and part.read_bytes()==chunk,'Part conflict')
else:
 with part.open('xb') as f:f.write(chunk)
 part.chmod(0o600)
complete=False
if all((parts/str(i)).is_file() for i in range(__CHUNK_COUNT__)):
 data=b''.join((parts/str(i)).read_bytes() for i in range(__CHUNK_COUNT__));need(hashlib.sha256(data).hexdigest()==sha,'Operator SHA')
 target=pathlib.Path(__OPERATOR_TARGET__)
 if target.exists():need(target.is_file() and not target.is_symlink() and target.read_bytes()==data,'Operator conflict')
 else:
  with target.open('xb') as f:f.write(data)
  target.chmod(0o600)
 complete=True
print(json.dumps({'ok':True,'index':__CHUNK_INDEX__,'complete':complete,'operatorSha256':sha,'path':__OPERATOR_TARGET__}))
"""
   install=install.replace('__OPERATOR_SHA__',repr(operator_sha)).replace('__CHUNK_CONTENT__',repr(encoded)).replace('__CHUNK_INDEX__',str(index)).replace('__CHUNK_COUNT__',str(len(chunks))).replace('__OPERATOR_TARGET__',repr(remote_operator))
   ast.parse(install)
   cmd=bridge.build_command(install,as_root=True,timeout=45)
   result=subprocess.run(['bash','-c',cmd],capture_output=True,text=True,timeout=55)
   outer=json.loads(result.stdout);need(outer.get('returncode')==0 and not outer.get('timedOut'),'Operator staging transport failed')
   remote=json.loads(outer['stdout']);need(remote.get('ok') and remote['operatorSha256']==operator_sha,'Operator acknowledgement mismatch')
   record['chunks'].append(remote)
  need(record['chunks'][-1]['complete'],'Operator assembly incomplete');record['success']=True
 else:
  request=load(package/'transfer-request.json') if args.action=='stage' else {'releaseDir':receipt['releaseDir'],'revision':receipt['revision']}
  argv=command(args.action,request)
  if args.action=='stage':
   archive=pathlib.Path(receipt['archive']);need(archive.is_file() and archive.resolve().is_relative_to(package),'Owned archive required')
   need(archive.stat().st_size==receipt['archiveBytes'] and digest(archive)==receipt['archiveSha256'],'Archive changed')
   with archive.open('rb') as stream:
    before=os.fstat(stream.fileno())
    result=subprocess.run(argv,stdin=stream,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=args.timeout)
    after=os.fstat(stream.fileno())
   need((before.st_ino,before.st_size,before.st_mtime_ns)==(after.st_ino,after.st_size,after.st_mtime_ns),'Archive changed during transfer')
  else:result=subprocess.run(argv,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=args.timeout)
  record.update(returncode=result.returncode,stdout=result.stdout.decode(errors='replace')[:131072],stderr=result.stderr.decode(errors='replace')[:10000],timedOut=False)
  need(result.returncode==0,'Remote operation failed; inspect receipt before retry')
  remote=json.loads(record['stdout']);record['remote']=remote
  need(remote.get('revision')==receipt['revision'],'Remote revision mismatch')
  if args.action=='stage':
   need(remote.get('ok') is True and remote['archiveSha256']==receipt['archiveSha256'] and remote['releaseManifestSha256']==receipt['releaseManifestSha256'] and remote['productionContainersChanged'] is False,'Staging receipt mismatch')
  else:need(remote.get('success') is True,'Remote operation unsuccessful')
  record['success']=True
except subprocess.TimeoutExpired as error:
 record.update(timedOut=True,outcome='Unknown remote state; inspect remote receipts before any retry')
 raise
except BaseException as error:
 record['failure']=str(error);raise
finally:
 record['finished']=time.time();write_json(output,record)
 print(json.dumps({k:v for k,v in record.items() if k not in ['stdout','stderr','remote','chunks']}))
