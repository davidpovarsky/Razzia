"""Run built committed source in fresh, bounded QA without changing old QA.

Reuses the existing local image and read-only source/dependency/browser caches.
No network, published ports, customer mount, installs, old restart or deletion.
"""
import json
import pathlib
import re
import subprocess
import sys
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "extensions/qa"))
sys.dont_write_bytecode = True
from _sdk_cache import (add_cache_arguments, split_cache_arguments, load_cache_config, cache_identity,
                        check_source_cache, check_cache_receipt, render_cache_remote, cache_forward_arguments, preflight_cache)
CACHE_ARGS, remaining = split_cache_arguments(sys.argv[1:])
sys.argv = [sys.argv[0], *remaining]
BASE = ROOT / "docs/extensions/plans/phase3-takeover-20261117"
if len(sys.argv) != 2 or not re.fullmatch(r"tadazz-codex-[a-f0-9]{12}-[a-f0-9]{8}", sys.argv[1]):
    raise SystemExit("Pass the qualified source run directory name")
source_run = sys.argv[1]
inputs = json.loads((BASE / source_run / "input-manifest.json").read_text(encoding="utf8"))
CACHE_CONFIG = load_cache_config(CACHE_ARGS, ROOT, inputs["sha"])
check_source_cache(CACHE_CONFIG, inputs)
preflight_cache(CACHE_CONFIG)
run = f"tadazz-codex-browser-{inputs['sha'][:12]}-{uuid.uuid4().hex[:8]}"
evidence = BASE / run
evidence.mkdir()
config = {"sha": inputs["sha"], "manifest": inputs["files"], "sourceRun": source_run, "run": run}
if CACHE_CONFIG is not None:
    config["sdkCache"] = CACHE_CONFIG
REMOTE = r'''
import hashlib,json,pathlib,shutil,subprocess,time
c=CONFIG
old=c["sdkCache"]["qaContainer"] if c.get("sdkCache") else "tadazz-phase2-20261116"
facts=json.loads(subprocess.check_output(["docker","inspect",old]))[0]
sdk_cache_container(facts)
assert facts["State"]["Running"] and facts["HostConfig"]["NetworkMode"]=="none"
mount=next(m for m in facts["Mounts"] if m["Destination"]=="/evidence")
assert mount["Type"]=="bind" and mount["RW"]
host_evidence=pathlib.Path(mount["Source"])
source=host_evidence/c["sourceRun"]/"source"
assert source.is_dir() and not source.is_symlink()
owned=host_evidence/c["run"]
owned.mkdir(mode=0o700,exist_ok=False)
pid=facts["State"]["Pid"]
old_root=f"/proc/{pid}/root"
assert (pathlib.Path(old_root)/"tmp/phase3-999ed90c/deps/node_modules/@modelcontextprotocol/server/package.json").is_file()
rootfs=pathlib.Path("/var/lib/docker/rootfs/overlayfs")/facts["Id"]
assert (rootfs/"cleanup").is_dir() and (rootfs/"root/.cache/ms-playwright").is_dir()
# runc refuses magic /proc links as bind sources. Read the small SDK cache into
# this run's owned evidence, and bind the real existing overlay root read-only.
assert shutil.disk_usage(owned).free > 160*1024*1024
original_deps=pathlib.Path(c["sdkCache"]["path"]) if c.get("sdkCache") else pathlib.Path(old_root)/"tmp/phase3-999ed90c/deps"
def dependency_hashes(root):
    return {p.relative_to(root).as_posix(): ('link:'+p.readlink().as_posix() if p.is_symlink() else hashlib.sha256(p.read_bytes()).hexdigest()) for p in root.rglob('*') if p.is_symlink() or p.is_file()}
expected_deps=dependency_hashes(original_deps)
deps=next((p for p in sorted(host_evidence.glob('tadazz-codex-browser-*/mcp-deps')) if p.is_dir() and not p.is_symlink() and dependency_hashes(p)==expected_deps),None)
if deps is None:
    deps=owned/"mcp-deps"
    shutil.copytree(original_deps,deps,symlinks=True)
assert dependency_hashes(deps)==expected_deps
# WebKit plus the isolated host exceeded 2 GiB while reopening the editor.
# Reserve another 2 GiB outside the QA cgroup. Do not use host swap.
memory_limit=4*1024**3
available_kib=next(int(row.split()[1]) for row in pathlib.Path("/proc/meminfo").read_text().splitlines() if row.startswith("MemAvailable:"))
assert available_kib*1024 >= memory_limit+2*1024**3,"INSUFFICIENT_CONSENT_QA_MEMORY_HEADROOM"
command=["docker","run","--detach","--pull=never","--init","--read-only","--name",c["run"],"--network","none","--cpus","2","--memory",str(memory_limit),"--memory-swap",str(memory_limit),"--pids-limit","512","--shm-size","256m","--tmpfs","/tmp:rw,nosuid,nodev,size=536870912", "--label","codex.thread=01a1e9e9-ad5b-77a3-bafe-bcedce32246a"]
for origin,target,readonly in [(str(source),"/source",True),(str(owned),"/evidence",False),(str(rootfs/"cleanup"),"/cleanup",True),(str(deps),"/tmp/phase3-999ed90c/deps",True),(str(rootfs/"root/.cache/ms-playwright"),"/root/.cache/ms-playwright",True)]:
    command += ["--mount",f"type=bind,source={origin},target={target}" + (",readonly" if readonly else "")]
command += [facts["Image"],"sleep","infinity"]
created=subprocess.run(command,capture_output=True,text=True)
if created.returncode:
    raise RuntimeError("Fresh QA start failed: "+created.stderr)
container=c["run"]
hash_code="import hashlib,json,pathlib,sys;root=pathlib.Path('/source');paths=json.load(sys.stdin);print(json.dumps({p:hashlib.sha256((root/p).read_bytes()).hexdigest() for p in paths}))"
def hashes():
    result=subprocess.run(["docker","exec","-i",container,"python3","-c",hash_code],input=json.dumps(list(c["manifest"])),capture_output=True,text=True,check=True)
    return json.loads(result.stdout)
def web_hashes():
    root=source/'packages/web/dist'
    assert root.is_dir() and not root.is_symlink(), 'Built web artifact required'
    files={}
    total=0
    for path in sorted(root.rglob('*')):
        assert not path.is_symlink(), 'No symlinks in release web artifact'
        if path.is_dir(): continue
        assert path.is_file(), 'No special files in release web artifact'
        size=path.stat().st_size
        total+=size
        assert size <= 64*1024*1024 and total <= 512*1024*1024 and len(files)<10000
        files[path.relative_to(root).as_posix()]={'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'bytes':size}
    assert 'index.html' in files and files
    return files
def widget_hashes():
    root=source/'extensions/src/mcp-app/widget/dist'
    assert root.is_dir() and not root.is_symlink(), 'Built widget artifact required by consent asset catalog'
    files={}
    for name in ('full-show-artifact.json','full-show.html','full-show-entry-inputs.json'):
        path=root/name
        assert path.is_file() and not path.is_symlink()
        data=path.read_bytes()
        assert 0 < len(data) <= 4*1024*1024
        files[name]={'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)}
    manifest=json.loads((root/'full-show-artifact.json').read_text())
    assert files['full-show.html']=={'sha256':manifest['sha256'],'bytes':manifest['bytes']}
    for pin in manifest['publicAssets']:
        assert c['manifest'].get(pin['path'])==pin['sha256']
        assert web_before.get(pin['path'].removeprefix('packages/web/public/'))=={'sha256':pin['sha256'],'bytes':pin['bytes']}
    return files
try:
    before=hashes()
    assert before==c["manifest"],"Fresh browser source differs from committed input"
    web_before=web_hashes()
    widget_before=widget_hashes()
    # One serial worker runs six cases (5 x 120s + 135s) after up to 120s
    # of server startup. Keep individual action and case limits unchanged.
    # Allow WebKit and the server to use the two-CPU quota and
    # schedule on available cores instead of contending for CPU 0.
    argv=["docker","exec","-w","/source","-e","TMPDIR=/tmp","-e","HOME=/tmp","-e","PLAYWRIGHT_BROWSERS_PATH=/root/.cache/ms-playwright","-e","TSX_DISABLE_CACHE=1","-e","NODE_OPTIONS=--max-old-space-size=1024","-e","TADAZZ_SITE_DIST_DIR=/source/packages/web/dist","-e","TADAZZ_QA_RUN_DIR=/evidence/browser-server","-e","TADAZZ_QA_OWNED_RUN_DIR=1",container,"nice","-n","19","timeout","-k","5","900","node","/cleanup/extensions/node_modules/@playwright/test/cli.js","test","--config","extensions/qa/phase3-native-consent/native-consent.playwright.config.ts","--output=/evidence/test-results","--reporter=list"]
    started=time.time()
    result=subprocess.run(argv,capture_output=True,text=True,timeout=915)
    # A browser subprocess can be OOM-killed while the container stays alive.
    events=subprocess.check_output(["docker","exec",container,"cat","/sys/fs/cgroup/memory.events"],text=True)
    counters={key:int(count) for key,count in (row.split() for row in events.splitlines())}
    assert counters["oom"]==counters["oom_kill"]==0,"NATIVE_CONSENT_QA_OOM"
    after=hashes()
    web_after=web_hashes()
    widget_after=widget_hashes()
    receipt={"sha":c["sha"],"container":container,"network":"none","sourceReadOnly":True,"sourceFileCount":len(before),"allSourceHashesVerifiedBeforeAfter":before==after==c["manifest"],"sdkCacheFileCount":len(expected_deps),"sdkCacheHashesVerifiedBeforeAfter":dependency_hashes(deps)==expected_deps,"sdkCacheManifestSha256":hashlib.sha256(json.dumps(expected_deps,sort_keys=True).encode()).hexdigest(),"command":argv,"exit":result.returncode,"seconds":round(time.time()-started,3),"stdout":result.stdout,"stderr":result.stderr,"evidenceHostDirectory":str(owned),"customerMountAccessed":False,"productionChanged":False}
    receipt.update({"memoryLimitBytes":memory_limit,"memoryEvents":counters})
    receipt.update({'sourceRun':c['sourceRun'],'webArtifacts':web_before,'webArtifactsUnchanged':web_before==web_after})
    receipt.update({'widgetArtifacts':widget_before,'widgetArtifactsUnchanged':widget_before==widget_after,'widgetManifestSha256':widget_before['full-show-artifact.json']['sha256'],'widgetHtmlSha256':widget_before['full-show.html']['sha256']})
    print(json.dumps(sdk_cache_receipt(receipt),indent=2))
finally:
    subprocess.run(["docker","stop","--time","10",container],capture_output=True,check=True)
'''
remote = render_cache_remote(REMOTE, config)
result = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", "tadazz-prod", "sudo -n python3 -"], input=remote, capture_output=True, text=True, encoding="utf8", timeout=960)
(evidence / "controller.stdout.log").write_text(result.stdout, encoding="utf8", newline="\n")
(evidence / "controller.stderr.log").write_text(result.stderr, encoding="utf8", newline="\n")
if result.returncode:
    print(result.stderr[-4000:])
    raise SystemExit(result.returncode)
receipt=json.loads(result.stdout)
check_cache_receipt(CACHE_CONFIG, receipt)
(evidence / "receipt.json").write_text(json.dumps(receipt,indent=2)+"\n",encoding="utf8",newline="\n")
print(json.dumps({"sha":receipt["sha"],"evidence":str(evidence),"exit":receipt["exit"],"seconds":receipt["seconds"],"allSourceHashesVerifiedBeforeAfter":receipt["allSourceHashesVerifiedBeforeAfter"]},indent=2))
raise SystemExit(0 if receipt["exit"]==0 and receipt["allSourceHashesVerifiedBeforeAfter"] and receipt["sdkCacheHashesVerifiedBeforeAfter"] and receipt['webArtifactsUnchanged'] and receipt['widgetArtifactsUnchanged'] else 1)
