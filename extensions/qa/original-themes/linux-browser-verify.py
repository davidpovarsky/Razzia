"""Qualify original themes in a disposable Linux host from a successful native-build SOURCE_RUN.

Usage: python extensions/qa/original-themes/linux-browser-verify.py SOURCE_RUN
This controller executes no app or browser on the calling workstation.
"""
import argparse
import hashlib
import io
import json
import pathlib
import re
import shlex
import subprocess
import tarfile
import uuid
import sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "extensions/qa"))
sys.dont_write_bytecode = True
from _sdk_cache import (add_cache_arguments, split_cache_arguments, load_cache_config, cache_identity,
                        check_source_cache, check_cache_receipt, render_cache_remote, cache_forward_arguments, preflight_cache)
parser = argparse.ArgumentParser()
parser.add_argument("source_run")
add_cache_arguments(parser)
args = parser.parse_args()
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT).decode().strip()
assert re.fullmatch("tadazz-codex-" + sha[:12] + "-[a-f0-9]{8}", args.source_run)
previous = ROOT / "docs/extensions/plans/phase3-takeover-20261117" / args.source_run
source = json.loads((previous / "input-manifest.json").read_text(encoding="utf8"))
CACHE_CONFIG = load_cache_config(args, ROOT, sha)
check_source_cache(CACHE_CONFIG, source)
build = json.loads((previous / "receipt.json").read_text(encoding="utf8"))
assert source["sha"] == sha and build["sha"] == sha and build["allHashesVerifiedBeforeAfter"]
assert all(check["exit"] == 0 for check in build["checks"])
assert {"native-site-build", "native-application-preview-build"}.issubset({check["label"] for check in build["checks"]})
qa_files = ["extensions/qa/original-themes/" + name for name in
            ("account-verify.mjs", "browser-verify.mjs", "audio-observer.mjs", "contract.mjs", "linux-browser-verify.py")]
for relative in qa_files:
    assert relative in source["files"], "The committed candidate must contain the exact QA implementation"
    assert hashlib.sha256((ROOT / relative).read_bytes()).hexdigest() == source["files"][relative], "QA controller and modules must match the immutable candidate"
preflight_cache(CACHE_CONFIG)
run = "tadazz-originals-" + sha[:12] + "-" + uuid.uuid4().hex[:8]
evidence = ROOT / "docs/extensions/plans/original-themes-20261122" / run
evidence.mkdir(parents=True, exist_ok=False)
config = {"sha": sha, "sourceRun": args.source_run, "manifest": source["files"], "run": run, "qaFiles": qa_files}
if CACHE_CONFIG is not None:
    config["sdkCache"] = CACHE_CONFIG
(evidence / "input-manifest.json").write_text(json.dumps(config, indent=2) + "\n", encoding="utf8")
SSH = ["ssh", "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", "tadazz-prod"]
remote = render_cache_remote(r'''
import pathlib,json,hashlib,subprocess,time,atexit,stat
c=CONFIG
base=pathlib.Path(c['sdkCache']['evidenceRoot'] if c.get('sdkCache') else '/home/ubuntu/tadazz-phase2-20261116/evidence')
source=base/c['sourceRun']/'source'
owned=base/c['run'];owned.mkdir(mode=0o700,exist_ok=False)
assert not source.is_symlink() and source.is_dir()
def source_hashes():return {p:hashlib.sha256((source/p).read_bytes()).hexdigest() for p in c['manifest']}
assert source_hashes()==c['manifest'],'Source differs from successful immutable native build'
def canonical_digest(value):return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def artifact_tree(root):
 assert root.is_dir() and not root.is_symlink(),'Artifact root must be a plain directory'
 result={};total=0
 for path in sorted(root.rglob('*')):
  before=path.lstat()
  assert not stat.S_ISLNK(before.st_mode),'Artifact symlinks are not accepted'
  if stat.S_ISDIR(before.st_mode):continue
  assert stat.S_ISREG(before.st_mode) and before.st_nlink==1 and before.st_size<=64*1024**2,'Artifact file is not bounded and plain'
  payload=path.read_bytes();after=path.stat()
  assert (before.st_dev,before.st_ino,before.st_size,before.st_mtime_ns,before.st_ctime_ns)==(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns,after.st_ctime_ns) and len(payload)==before.st_size,'Artifact changed while hashing'
  total+=len(payload)
  assert total<=512*1024**2 and len(result)<10000,'Artifact tree exceeds staging bounds'
  result[path.relative_to(root).as_posix()]={'sha256':hashlib.sha256(payload).hexdigest(),'bytes':len(payload)}
 assert result,'Built artifact tree is empty'
 return result
artifact_roots={'web':source/'packages/web/dist','widget':source/'extensions/src/mcp-app/widget/dist','application':source/'extensions/dist/application-preview','backend':base/c['sourceRun']/'fixtures/native-host-build'}
def artifact_hashes():return {name:artifact_tree(root) for name,root in artifact_roots.items()}
artifacts_before=artifact_hashes()
facts=json.loads(subprocess.check_output(['docker','inspect',c['sdkCache']['qaContainer'] if c.get('sdkCache') else 'tadazz-phase2-20261116']))[0]
sdk_cache_container(facts)
rootfs=pathlib.Path('/var/lib/docker/rootfs/overlayfs')/facts['Id']
assert (rootfs/'cleanup').is_dir() and (rootfs/'root/.cache/ms-playwright').is_dir()
deps=pathlib.Path(c['sdkCache']['path']) if c.get('sdkCache') else base/'tadazz-codex-browser-c4125d58a746-8e0c29d3/mcp-deps'
def sdk_hashes():return {str(p.relative_to(deps)):('link:'+str(p.readlink()) if p.is_symlink() else hashlib.sha256(p.read_bytes()).hexdigest()) for p in deps.rglob('*') if p.is_file() or p.is_symlink()}
entries=sdk_hashes()
if c.get('sdkCache'):
 assert entries==c['sdkCache']['manifest']['entries']
else:
 assert len(entries)==2042 and hashlib.sha256(json.dumps(entries,sort_keys=True).encode()).hexdigest()=='0d1e3e9c089b66a75ff0e6b284f58b94ddb4e4b47b55129d82865980f62d67de'
name=c['run']
mounts=[(source,'/source',True),(owned,'/evidence',False),(rootfs/'cleanup','/cleanup',True),(rootfs/'root/.cache/ms-playwright','/root/.cache/ms-playwright',True),(deps,'/tmp/phase3-999ed90c/deps',True)]
argv=['docker','run','--detach','--pull=never','--init','--read-only','--name',name,'--network','none','--cpus','1','--memory','2g','--memory-swap','2g','--pids-limit','384','--shm-size','256m','--tmpfs','/tmp:rw,nosuid,nodev,size=536870912','--label','com.tadazz.qa=original-themes']
for origin,target,readonly in mounts:argv+=['--mount','type=bind,source='+str(origin)+',target='+target+(',readonly' if readonly else '')]
argv+=['--entrypoint','/bin/sleep',facts['Image'],'infinity']
subprocess.run(argv,check=True,stdout=subprocess.DEVNULL)
atexit.register(lambda:subprocess.run(['docker','stop','--time','10',name],stdout=subprocess.DEVNULL,timeout=25))
created=json.loads(subprocess.check_output(['docker','inspect',name]))[0]
for origin,target,readonly in mounts:
 matching=[item for item in created['Mounts'] if item['Destination']==target]
 assert len(matching)==1 and matching[0]['Source']==str(origin) and matching[0]['Type']=='bind' and matching[0]['RW'] is not readonly,'QA mount differs from the bounded read-only plan'
env={'TMPDIR':'/tmp','TSX_DISABLE_CACHE':'1','NODE_OPTIONS':'--max-old-space-size=1400','TADAZZ_ORIGINALS_SOURCE_SHA':c['sha'],'TADAZZ_ORIGINALS_EVIDENCE':'/evidence/browser','TADAZZ_SITE_DIST_DIR':'/source/packages/web/dist','TADAZZ_INLINE_GAME_PREVIEW_ENABLED':'true','TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED':'true','TADAZZ_SITE_ENABLED':'true','TADAZZ_REMOTE_QA':'1'}
prefix=['docker','exec','-w','/source']
for key,value in env.items():prefix+=['-e',key+'='+value]
prefix += [name,'nice','-n','19','timeout','-k','5','1800']
command=['node','/cleanup/extensions/node_modules/tsx/dist/cli.mjs','--tsconfig','tsconfig.json','extensions/qa/original-themes/account-verify.mjs']
start=time.time()
with (owned/'browser.stdout.log').open('wb') as out,(owned/'browser.stderr.log').open('wb') as err:
 result=subprocess.run(prefix+command,stdout=out,stderr=err,timeout=1820)
assert source_hashes()==c['manifest'],'Browser changed immutable candidate source'
assert sdk_hashes()==entries,'Browser changed shared SDK cache'
artifacts_after=artifact_hashes()
assert artifacts_before==artifacts_after,'Browser changed built candidate artifacts'
receipt_path=owned/'browser/receipt.json'
inner=json.loads(receipt_path.read_text()) if receipt_path.exists() else None
state=json.loads(subprocess.check_output(['docker','inspect',name]))[0]['State']
report={'sha':c['sha'],'sourceRun':c['sourceRun'],'run':c['run'],'exit':result.returncode,'seconds':round(time.time()-start,2),'passed':result.returncode==0 and inner is not None and inner.get('passed') is True,'allSourceHashesVerified':True,'candidateSourceHashesVerifiedBeforeAfter':True,'sdkCacheHashesVerifiedBeforeAfter':True,'applicationSourcesEqualCandidate':True,'runtimeQaSourceEqualsCandidate':True,'sourceReadOnly':True,'customerMountUsed':False,'productionChanged':False,'manualListeningPerformed':False,'network':'none','oomKilled':state.get('OOMKilled',False),'browserReceipt':inner}
report.update(format='tadazz-original-themes-acceptance',version=1,sourceManifestSha256=canonical_digest(c['manifest']),qaSourceSha256={relative:c['manifest'][relative] for relative in c['qaFiles']},builtArtifactHashesVerifiedBeforeAfter=True,builtArtifactsBefore=artifacts_before,builtArtifactsAfter=artifacts_after,readOnlyMountsVerified=True)
report=sdk_cache_receipt(report)
(owned/'receipt.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report),flush=True)
''', config)
result = subprocess.run([*SSH, "sudo -n python3 -"], input=remote.encode(), capture_output=True, timeout=1900)
(evidence / "controller.stdout.log").write_bytes(result.stdout)
(evidence / "controller.stderr.log").write_bytes(result.stderr)
if result.returncode:
    print(result.stderr.decode(errors="replace"))
    raise SystemExit("Linux original-theme controller failed")
pull = r'''
import pathlib,tarfile,sys
root=pathlib.Path(sys.argv[1]);size=0
with tarfile.open(fileobj=sys.stdout.buffer,mode='w|gz') as archive:
 for path in root.rglob('*'):
  if path.is_file():
   size+=path.stat().st_size;assert size<100*1024**2
   archive.add(path,arcname=str(path.relative_to(root)))
'''
result = subprocess.run([*SSH, "sudo -n python3 -c " + shlex.quote(pull) + " " + shlex.quote((CACHE_CONFIG["evidenceRoot"] if CACHE_CONFIG is not None else "/home/ubuntu/tadazz-phase2-20261116/evidence") + "/" + run)], capture_output=True, timeout=180, check=True)
with tarfile.open(fileobj=io.BytesIO(result.stdout), mode="r:gz") as archive:
    for member in archive:
        relative = pathlib.PurePosixPath(member.name)
        assert member.isfile() and not relative.is_absolute() and ".." not in relative.parts
        target = evidence.joinpath(*relative.parts)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(archive.extractfile(member).read())
report = json.loads((evidence / "receipt.json").read_text(encoding="utf8"))
check_cache_receipt(CACHE_CONFIG, report)
print(json.dumps({"run": run, "passed": report["passed"], "seconds": report["seconds"], "evidence": str(evidence)}), flush=True)
raise SystemExit(0 if report["passed"] else 1)
