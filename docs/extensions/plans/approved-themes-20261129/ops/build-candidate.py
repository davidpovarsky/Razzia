#!/usr/bin/env python3
import argparse,fcntl,json,os,pathlib,subprocess,time
from qa_settings import *
p=argparse.ArgumentParser();p.add_argument('--run',required=True);args=p.parse_args();require_owner()
assert ROOT.is_dir() and (ROOT/'.git').is_file()
QA.mkdir(exist_ok=True)
subprocess.run(['python3',str(OPS/'setup-dependencies.py'),'--check-only'],check=True)
lock=(QA/'build.lock').open('a')
fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
run=run_directory(args.run)
if run.exists():raise RuntimeError('Run directory exists; inspect its receipt and use a new run name')
run.mkdir()
env=environment(run)
before=source_snapshot();write_json(run/'source-before.json',before)
receipt={'started':time.time(),'run':args.run,'root':str(ROOT),'output':str(run/'web'),'nativeOutput':str(run/'native'),
'head':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
'sourceFreeze':True,'sourceBeforeSha256':digest(run/'source-before.json'),'sourceCount':len(before),
'resourcesBefore':resource_snapshot(),'commands':[],'success':False,'productionChanged':False}
write_json(run/'build-receipt.json',receipt)
try:
 commands=[
 ('application-preview',[NODE,'qa/build-application-preview.mjs'],ROOT/'extensions'),
 ('site',[NODE,'--experimental-strip-types','node_modules/vite/bin/vite.js','build','--config','../../extensions/site.vite.config.ts','--outDir',str(run/'web')],ROOT/'packages/web'),
 ('widget',[NODE,'extensions/src/mcp-app/widget/build-full-show.mjs'],ROOT),
 ('native-host',[NODE,'extensions/deployment/build-native-host.mjs'],ROOT)]
 for name,argv,cwd in commands:
  entry={'name':name,'args':argv,'cwd':str(cwd),'started':time.time(),'log':str(run/(name+'.log'))}
  receipt['commands'].append(entry);write_json(run/'build-receipt.json',receipt)
  print(json.dumps({'step':name,'state':'starting'}),flush=True)
  with (run/(name+'.log')).open('w') as log:
   result=subprocess.run(argv,cwd=cwd,env=env,stdout=log,stderr=subprocess.STDOUT)
  entry.update(exit=result.returncode,finished=time.time())
  print(json.dumps({'step':name,'exit':result.returncode}),flush=True)
  if result.returncode:raise RuntimeError(name+' failed; read '+entry['log'])
 after=source_snapshot();write_json(run/'source-after.json',after)
 changes=[name for name in sorted(set(before)|set(after)) if before.get(name)!=after.get(name)]
 receipt.update(changedDuringBuild=changes,sourceAfterSha256=digest(run/'source-after.json'))
 if set(changes)-{'extensions/src/core/show-library/application-preview-build.json'}:raise RuntimeError('Source changed during build: '+repr(changes))
 receipt['sourceStableExceptGeneratedManifest']=True
 widget=ROOT/'extensions/src/mcp-app/widget/dist'
 host=load(run/'native/artifact.json')
 widget_sha=digest(widget/'full-show-artifact.json')
 assert host['fullShowManifestSha256']==widget_sha,'Widget/native pin mismatch'
 preview=load(ROOT/'extensions/src/core/show-library/application-preview-build.json')
 for item in preview['files']:
  f=run/'web/tadazz-application-runtime'/item['name']
  assert f.stat().st_size==item['bytes'] and digest(f)==item['sha256'],'Preview output mismatch'
 artifacts={}
 for label,folder in [('web',run/'web'),('socket',run/'native'),('widget',widget)]:
  artifacts[label]={}
  for f in sorted(folder.rglob('*')):
   if f.is_symlink():raise RuntimeError('Unexpected artifact symlink: '+str(f))
   if f.is_file():artifacts[label][f.relative_to(folder).as_posix()]={'sha256':digest(f),'bytes':f.stat().st_size}
 write_json(run/'artifacts.json',artifacts)
 receipt.update(candidateIndexSha256=digest(run/'web/index.html'),widgetArtifactSha256=widget_sha,
 nativeHostSha256=digest(run/'native/index.cjs'),nativeArtifactSha256=digest(run/'native/artifact.json'),
 artifactManifest=str(run/'artifacts.json'),artifactManifestSha256=digest(run/'artifacts.json'),success=True)
except BaseException as error:
 receipt['failure']=str(error)
 raise
finally:
 receipt.update(finished=time.time(),resourcesAfter=resource_snapshot())
 write_json(run/'build-receipt.json',receipt)
 print(json.dumps({'run':args.run,'success':receipt['success'],'receipt':str(run/'build-receipt.json'),'failure':receipt.get('failure')}),flush=True)
