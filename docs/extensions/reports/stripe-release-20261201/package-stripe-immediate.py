import hashlib
import json
import pathlib
import shutil
import subprocess
import tarfile

root = pathlib.Path('/mnt/development/projects/tadazz-integrated-release-20261201')
qa = root / '.integration-qa'
release = qa / 'stripe-immediate-release'
release.mkdir(mode=0o700, exist_ok=False)
revision = subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
assert not subprocess.check_output(['git','status','--porcelain','--untracked-files=no'],cwd=root,text=True).strip()
baseline = json.loads((qa/'production-artifacts-stripe.json').read_text())
build = json.loads((qa/'stripe-locked-build-receipt.json').read_text())
assert build['revision']==revision and build['allPassed'] and all(x['exitCode']==0 for x in build['steps'])

def pin(path):
    return dict(bytes=path.stat().st_size,sha256=hashlib.sha256(path.read_bytes()).hexdigest())

native = root/'extensions/src/mcp-app/native-host/dist'
widget = root/'extensions/src/mcp-app/widget/dist'
native_manifest = json.loads((native/'artifact.json').read_text())
assert pin(native/'index.cjs')=={k:native_manifest[k] for k in ['bytes','sha256']}
for name in ['full-show-artifact.json','full-show-entry-inputs.json']:
    doc = json.loads((widget/name).read_text())
    for item in doc.get('physicalSources',[]):
        assert pin(root/item['path'])=={k:item[k] for k in ['bytes','sha256']},item['path']
for item in native_manifest['files']:
    assert pin(root/item['path'])=={k:item[k] for k in ['bytes','sha256']},item['path']

files = dict(baseline['files'])
provided = []
def add(name,path):
    dest=release/name
    dest.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(path,dest)
    dest.chmod(0o644)
    files[name]=pin(dest)
    provided.append(name)

for source in (root/'packages/web/dist').rglob('*'):
    if source.is_file():
        name='web/'+source.relative_to(root/'packages/web/dist').as_posix()
        if files.get(name)!=pin(source): add(name,source)
for folder,source in [('socket',native),('mcp',widget)]:
    for path in source.iterdir():
        if path.is_file(): add(folder+'/'+path.name,path)
for name in ['release-operator.py','deploy-unified-site.py','stripe-locked-build-receipt.json']:
    add(name,qa/name)
add('application-preview-build.json',root/'extensions/src/core/show-library/application-preview-build.json')
acceptance=dict(revision=revision,originalOperatorInstances=14,operatorReceipts=[])
equivalent = '3e48325d8c2a464a566eee6311ae8b54db57db4b'
for suffix,count in [('runtime-final4-chromium',6),('runtime-locked-final-chromium',1)]:
    source=pathlib.Path('/evidence/integration-20261201-'+suffix)/'receipt.json'
    receipt=json.loads(source.read_text())
    assert receipt['source']==(equivalent if count==6 else revision) and receipt['exitCode']==0
    assert receipt['stats']['expected']==count and not any(receipt['stats'][k] for k in ['unexpected','flaky','skipped'])
    name='operator-'+suffix+'.json'
    add(name,source)
    acceptance['operatorReceipts'].append(dict(path=name,sha256=pin(source)['sha256'],expected=count))
source=pathlib.Path('/evidence/integration-20261201-runtime-locked-final-chromium/receipt.json')
receipt=json.loads(source.read_text())
assert receipt['source']==revision and receipt['exitCode']==0 and receipt['stats']['expected']==1
assert not any(receipt['stats'][k] for k in ['unexpected','flaky','skipped'])
add('locked-player-chromium-receipt.json',source)
acceptance['changedBehaviorReceipt']={'path':'locked-player-chromium-receipt.json','sha256':pin(source)['sha256']}
acceptance['evidenceReuse']={equivalent:'The original Chromium matrix passed before the final WAIT-only choice retention patch. That final behavior is rechecked separately in the original complete-game Chromium case, plus the full final WebKit matrix and final question-sequence and staged-game cases. No assertions or client counts were removed.'}
immediate={'chat':'01a23163-ffb1-73a2-ac0d-c9b19c801ee6','date':'2026-12-01','instruction':'שים לב, המכסה הולכת להיגמר ממש עוד מעט, אז כדאי שישמר הכל עכשיו ויעודכן בasana כדי שאוכל להמשיך מסוכן אחר, ופרוס כבר עכשיו!'}
acceptance.update(ownerImmediateRelease=immediate,browserAcceptanceComplete=False,openAcceptance=['WebKit 20-display load fixture BUILD_TIMEOUT; latest full WebKit run remains incomplete','Final visible-question 2-second timing failed under concurrent CPU load; rerun alone remains required'])
(release/'acceptance.json').write_text(json.dumps(acceptance,indent=2)+'\n')
files['acceptance.json']=pin(release/'acceptance.json');provided.append('acceptance.json')
(release/'Dockerfile').write_text('ARG TADAZZ_BASE_IMAGE\nFROM ${TADAZZ_BASE_IMAGE}\nCOPY web/ /app/web/\nCOPY socket/ /app/socket/\nCOPY mcp/ /app/mcp/\nLABEL org.opencontainers.image.revision="'+revision+'"\n')
files['Dockerfile']=pin(release/'Dockerfile');provided.append('Dockerfile')
manifest=dict(format='tadazz-integrated-release-v1',revision=revision,baseRevision=baseline['revision'],
    baseImage=baseline['image'],expectedContainer=baseline['container'],enableStripe=True,
    ownerImmediateRelease=immediate,acceptedEquivalentSources=[revision,equivalent],operatorSha256=files['release-operator.py']['sha256'],
    files=files,provided=provided,inherited=sorted(set(files)-set(provided)),
    scope='Verified full runtime, preserved current site, Stripe GBP 50/70/85/130 with existing Creem history')
(release/'release-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
archive=qa/('stripe-release-'+revision[:12]+'.tar.gz')
with tarfile.open(archive,'w:gz') as tar:
    for path in release.rglob('*'):
        if path.is_dir(): path.chmod(0o755)
        elif path.is_file(): tar.add(path,arcname=path.relative_to(release))
result=dict(revision=revision,archive=str(archive),**pin(archive),
    manifestSha256=pin(release/'release-manifest.json')['sha256'],providedFiles=len(provided),
    providedBytes=sum(files[n]['bytes'] for n in provided),inheritedFiles=len(manifest['inherited']))
(qa/'stripe-package-receipt.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result))
