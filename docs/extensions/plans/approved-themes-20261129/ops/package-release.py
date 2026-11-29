#!/usr/bin/env python3
import argparse,hashlib,io,json,os,pathlib,re,subprocess,tarfile,time
from qa_settings import *
from acceptance_gate import validate_document,collect_screenshots
p=argparse.ArgumentParser()
p.add_argument('--run',required=True);p.add_argument('--revision',required=True);p.add_argument('--browser-report',required=True);p.add_argument('--gallery-report',required=True)
p.add_argument('--evidence',action='append',default=[]);p.add_argument('--mode',choices=['compact','full'],default='compact')
p.add_argument('--base-image',required=True);p.add_argument('--expected-container',required=True)
args=p.parse_args();require_owner()
if not re.fullmatch('[0-9a-f]{40}',args.revision):raise RuntimeError('Full revision required')
if not re.fullmatch('sha256:[0-9a-f]{64}',args.base_image):raise RuntimeError('Immutable base image required')
if not re.fullmatch('[0-9a-f]{64}',args.expected_container):raise RuntimeError('Full expected container required')
head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
assert head==args.revision,'HEAD differs from final revision'
assert not subprocess.check_output(['git','diff','--name-only','HEAD'],cwd=ROOT,text=True).strip(),'Tracked source must be committed'
run=run_directory(args.run);build=load(run/'build-receipt.json')
assert build['success'] and build['sourceStableExceptGeneratedManifest']
verify_source(load(run/'source-after.json'))
tracked=set(subprocess.check_output(['git','ls-files','-z'],cwd=ROOT).decode().split('\0'))
assert all(name in tracked for name in load(run/'source-after.json')),'Uncommitted build input'
acceptance_path=pathlib.Path(args.browser_report).resolve(strict=True)
gallery_path=pathlib.Path(args.gallery_report).resolve(strict=True)
assert acceptance_path.is_relative_to(QA) and gallery_path.is_relative_to(QA),'Owned acceptance reports required'
assert acceptance_path!=gallery_path,'Distinct theme and gallery reports required'
acceptance=validate_document(load(acceptance_path),'themes',args.run,digest(run/'build-receipt.json'),build['candidateIndexSha256'])
gallery=validate_document(load(gallery_path),'gallery',args.run,digest(run/'build-receipt.json'),build['candidateIndexSha256'])
theme_screenshots=collect_screenshots(acceptance,acceptance_path,QA)
gallery_screenshots=collect_screenshots(gallery,gallery_path,QA)
base_path=QA/'production-base-711c64c-manifest.json'
base_hash=digest(base_path)
assert base_hash=='51a455b7ea06b68e1db9d4e22342258bdefb08fc57c244839d18f94efda086a5'
base=load(base_path);assert base['revision']=='711c64cb050bd65b099197c09358bef35bc0c869'
assert args.base_image=='sha256:d33596c776abcf6c4842684982920679f16c70c51eac895b2d215fde0622af9c','This base manifest binds only the verified current image'
web=run/'web';native=run/'native';widget=ROOT/'extensions/src/mcp-app/widget/dist'
assert digest(web/'index.html')==build['candidateIndexSha256']
assert digest(native/'index.cjs')==build['nativeHostSha256']
assert digest(widget/'full-show-artifact.json')==build['widgetArtifactSha256']
assert load(native/'artifact.json')['fullShowManifestSha256']==build['widgetArtifactSha256']
pinned=load(run/'artifacts.json');assert digest(run/'artifacts.json')==build['artifactManifestSha256']
for label,folder in [('web',web),('socket',native),('widget',widget)]:
 actual={f.relative_to(folder).as_posix():{'sha256':digest(f),'bytes':f.stat().st_size} for f in folder.rglob('*') if f.is_file()}
 assert actual==pinned[label],'Artifact changed: '+label
for f in load(widget/'full-show-artifact.json')['physicalSources']:
 assert digest(ROOT/f['path'])==f['sha256'],'Widget source input changed'
for f in load(native/'artifact.json')['files']:
 assert digest(ROOT/f['path'])==f['sha256'],'Native source input changed'
files={}
def add(name,path):
 path=pathlib.Path(path).resolve()
 assert name not in files and not name.startswith('/') and '..' not in pathlib.PurePosixPath(name).parts
 assert path.is_file()
 files[name]=path
for f in sorted(web.rglob('*')):
 if f.is_symlink():raise RuntimeError('Artifact symlink')
 if f.is_file():add('web/'+f.relative_to(web).as_posix(),f)
for name in ['index.cjs','artifact.json']:add('socket/'+name,native/name)
for name in ['full-show.html','full-show-artifact.json']:add('mcp/'+name,widget/name)
app_pins={n:{'sha256':digest(f),'bytes':f.stat().st_size} for n,f in files.items()}
baseline={n:v for n,v in base['files'].items() if n.startswith(('web/','socket/','mcp/'))}
removed=sorted(set(baseline)-set(app_pins))
assert all(n.startswith('web/assets/') and n.endswith(('.js','.css')) for n in removed),'Unexpected removed non-generated asset'
changed=[n for n,v in app_pins.items() if baseline.get(n)!=v]
reused=[n for n,v in app_pins.items() if baseline.get(n)==v]
# Every stable public media file must be preserved by this scoped UI release.
for name,pin in baseline.items():
 if name.startswith(('web/tadazz-show/','web/sounds/','web/media/')):
  assert app_pins.get(name)==pin,'Unscoped media change: '+name
approved_path=OPS/'approved-media.json'
assert digest(approved_path)==APPROVED_MEDIA_SHA256,'Approved media pins changed'
approved=load(approved_path)
assert digest(ROOT/'docs/extensions/plans/approved-themes-20261129/asset-provenance.json')==approved['provenanceSha256'],'Artwork provenance changed'
media_prefixes=('web/tadazz-show/','web/sounds/','web/media/')
new_media={n:v for n,v in app_pins.items() if n.startswith(media_prefixes) and n not in baseline}
assert new_media==approved['files'],'Only the 12 exact approved versioned images may be added'
assert all(n not in baseline for n in approved['files']),'Approved art must use new versioned URLs'
provided=set(app_pins) if args.mode=='full' else set(changed)
provided.update(['web/index.html','socket/index.cjs','socket/artifact.json','mcp/full-show.html','mcp/full-show-artifact.json'])
release_dir=QA/'releases'/args.revision[:7]
assert not release_dir.exists(),'Release package exists; inspect before retry'
release_dir.mkdir(parents=True)
dockerignore=release_dir/'context.dockerignore'
dockerignore.write_text('**\n!Dockerfile\n!web/\n!web/**\n!socket/\n!socket/**\n!mcp/\n!mcp/**\n')
add('.dockerignore',dockerignore)
add('Dockerfile',ROOT/'extensions/deployment/unified-site.Dockerfile')
add('deploy-unified-site.py',ROOT/'extensions/deployment/deploy-unified-site.py')
add('application-preview-build.json',ROOT/'extensions/src/core/show-library/application-preview-build.json')
add('evidence/build-receipt.json',run/'build-receipt.json')
add('evidence/source-after.json',run/'source-after.json')
add('evidence/artifacts.json',run/'artifacts.json')
add('evidence/browser-acceptance.json',acceptance_path)
add('evidence/gallery-acceptance.json',gallery_path)
add('evidence/acceptance_gate.py',OPS/'acceptance_gate.py')
add('evidence/approved-media.json',approved_path)
add('evidence/asset-provenance.json',ROOT/'docs/extensions/plans/approved-themes-20261129/asset-provenance.json')
screenshot_names={'themes':[],'gallery':[]}
for kind,shots in [('themes',theme_screenshots),('gallery',gallery_screenshots)]:
 for index,shot in enumerate(shots):
  name='evidence/'+kind+'-screenshots/'+str(index+1).zfill(3)+'-'+shot['path'].name
  assert digest(shot['path'])==shot['sha256'] and shot['path'].stat().st_size==shot['bytes']
  add(name,shot['path']);screenshot_names[kind].append(name)
add('evidence/base-release-manifest.json',base_path)
add('evidence/release-operator.py',QA/'production-release.py')
for index,path in enumerate(args.evidence):
 q=pathlib.Path(path).resolve()
 add('evidence/check-'+str(index+1)+'-'+q.name,q)
pins={n:{'sha256':digest(f),'bytes':f.stat().st_size} for n,f in sorted(files.items())}
provided.update(n for n in pins if not n.startswith(('web/','socket/','mcp/')))
manifest={'format':'tadazz-approved-themes-release','version':1,'revision':args.revision,'applicationBuildRevision':build['head'],
'baseImage':args.base_image,'expectedContainer':args.expected_container,'baseRevision':base['revision'],
'baseManifestSha256':base_hash,'siteIndexSha256':build['candidateIndexSha256'],'widgetArtifactSha256':build['widgetArtifactSha256'],
'nativeHostSha256':build['nativeHostSha256'],'sourceBuildReceiptSha256':digest(run/'build-receipt.json'),
'releaseSourceSnapshotSha256':digest(run/'source-after.json'),'builtInputsVerified':True,'files':pins,
'transport':{'mode':args.mode,'provided':sorted(provided),'reusedFromPinnedImage':sorted(set(app_pins)-provided),'removedGeneratedNames':removed},
'operatorSha256':digest(QA/'production-release.py'),'approvedMediaSha256':APPROVED_MEDIA_SHA256,'acceptance':{'run':args.run,'browserReportSha256':digest(acceptance_path),'galleryReportSha256':digest(gallery_path),'screenshots':screenshot_names},'productionChanged':False}
manifest_bytes=(json.dumps(manifest,sort_keys=True,indent=2)+'\n').encode()
manifest_path=release_dir/'release-manifest.json';manifest_path.write_bytes(manifest_bytes)
archive_path=release_dir/'release.tar.gz'
with tarfile.open(archive_path,'w:gz',compresslevel=6) as tar:
 for name in sorted(provided):
  f=files[name];assert digest(f)==pins[name]['sha256']
  entry=tarfile.TarInfo(name);entry.size=f.stat().st_size;entry.mode=0o644;entry.uid=entry.gid=entry.mtime=0
  with f.open('rb') as stream:tar.addfile(entry,stream)
 entry=tarfile.TarInfo('release-manifest.json');entry.size=len(manifest_bytes);entry.mode=0o600;entry.uid=entry.gid=entry.mtime=0
 tar.addfile(entry,io.BytesIO(manifest_bytes))
assert archive_path.stat().st_size<512*1024*1024,'Connector archive size limit'
verify_source(load(run/'source-after.json'))
for name in provided:assert digest(files[name])==pins[name]['sha256']
changed_bytes=sum(pins[n]['bytes'] for n in provided if n.startswith(('web/','socket/','mcp/')))
full_bytes=sum(v['bytes'] for v in app_pins.values())
receipt={'at':time.time(),'revision':args.revision,'run':args.run,'mode':args.mode,'archive':str(archive_path),
'archiveSha256':digest(archive_path),'archiveBytes':archive_path.stat().st_size,
'unpackedBytes':len(manifest_bytes)+sum(pins[n]['bytes'] for n in provided),
'releaseManifestSha256':hashlib.sha256(manifest_bytes).hexdigest(),'fullApplicationBytes':full_bytes,'providedApplicationBytes':changed_bytes,
'fullApplicationFiles':len(app_pins),'providedApplicationFiles':len(provided&set(app_pins)),
'reusedApplicationFiles':len(set(app_pins)-provided),'baseImage':args.base_image,'expectedContainer':args.expected_container,
'releaseDir':'/home/ubuntu/tadazz-unified-site-20261129-'+args.revision[:7],'sourceVerified':True,'productionChanged':False,
'diskComparison':{'fullStagePlusTwoLayerBytes':3*full_bytes,'compactStagePlusTwoLayerBytes':3*changed_bytes,
'additional': 'Archive while receiving; measured private config backup and128MiB operational margin. Receiver removes its verified transfer archive after staging.'}}
write_json(release_dir/'package-receipt.json',receipt)
request={k:receipt[k] for k in ['revision','archiveSha256','archiveBytes','unpackedBytes','releaseManifestSha256','releaseDir']}
write_json(release_dir/'transfer-request.json',request)
print(json.dumps(receipt))
