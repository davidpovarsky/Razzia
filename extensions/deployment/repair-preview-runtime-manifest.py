"""Guarded emergency metadata repair against the exact Dec 2 production image.

Changes only the compiled immutable renderer CSS descriptor and its artifact
receipt. No application logic is rewritten. The source JSON change is committed
alongside this operator. A normal subsequent build consumes that same descriptor.
"""
import argparse
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request

OLD = {"name": "renderer.css", "bytes": 475210, "sha256": "25f0747c0e35f300e3467b0c73f20b200dcab16a9ac67d318618b1d2f1da5808"}
NEW = {"name": "renderer.css", "bytes": 478386, "sha256": "82a029da2ba10229583c51c9e98135d4d0d35d6bca92d13b7eba87f279d6be7c"}
BASE_IMAGE = "sha256:be8d52adde60fdf522be5b3ef4248036ee8b2446c3131ad478b8889b2ca6cc4a"
BASE_CONTAINER = "a0213014bdd7800fb08e8f532c169c54cb760f9b4689226dfb43accb5011edf5"


def need(value, message):
    if not value:
        raise RuntimeError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def run(args, **kwargs):
    p = subprocess.run(args, capture_output=True, **kwargs)
    need(p.returncode == 0, "Command failed: " + str(args[:4]) + " " + p.stderr.decode(errors="replace")[-1000:])
    return p.stdout


def descriptor(item):
    return ("name:`renderer.css`,bytes:" + str(item["bytes"]) + ",sha256:`" + item["sha256"] + "`").encode()


def billing_history(config):
    conn = sqlite3.connect((config / "tadazz-billing.sqlite").as_uri() + "?mode=ro", uri=True)
    try:
        result = {}
        for (name,) in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"):
            rows = conn.execute('SELECT * FROM "' + name.replace('"', '""') + '"').fetchall()
            encoded = sorted(json.dumps(row, separators=(",", ":"), default=lambda value: {"blob": value.hex()}) for row in rows)
            result[name] = {"rows": len(rows), "sha256": sha("\n".join(encoded).encode())}
        return result
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--revision", required=True)
    parser.add_argument("--activate", action="store_true")
    args = parser.parse_args()
    need(len(args.revision) == 40 and all(c in "0123456789abcdef" for c in args.revision), "Invalid source revision")
    need(socket.gethostname() == "tadazz-quiz-server" and os.geteuid() == 0, "Expected production owner")
    lock = os.open("/run/lock/tadazz-mcp-deploy.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    spec = importlib.util.spec_from_file_location("release_base", "/home/ubuntu/tadazz-integrated-20261201-639d81874c94/deploy-unified-site.py")
    base = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(base)
    live = base.inspect("tadazz")
    need(live["Id"] == BASE_CONTAINER and live["Image"] == BASE_IMAGE and live["State"]["Running"], "Live identity changed")
    need(len(live["Mounts"]) == 1 and live["Mounts"][0]["Source"] == "/var/lib/tadazz-release-5312660/config", "Unexpected mount")
    config = Path(live["Mounts"][0]["Source"])
    need(not any(config.rglob("*.media-journal.json")), "Pending media recovery")
    root = Path("/home/ubuntu/tadazz-preview-manifest-20261202-" + args.revision[:12])
    root.mkdir(mode=0o700, exist_ok=False)
    (root / "socket").mkdir()
    original = run(["docker", "exec", live["Id"], "cat", "/app/socket/index.cjs"])
    artifact_bytes = run(["docker", "exec", live["Id"], "cat", "/app/socket/artifact.json"])
    artifact = json.loads(artifact_bytes)
    need(sha(original) == artifact["sha256"] and len(original) == artifact["bytes"], "Base native artifact changed")
    css = run(["docker", "exec", live["Id"], "cat", "/app/web/tadazz-application-runtime/renderer.css"])
    need(sha(css) == NEW["sha256"] and len(css) == NEW["bytes"], "Static renderer differs from approved pin")
    need(original.count(descriptor(OLD)) == 1, "Expected one exact renderer descriptor")
    changed = original.replace(descriptor(OLD), descriptor(NEW), 1)
    need(changed.replace(descriptor(NEW), descriptor(OLD), 1) == original, "Unexpected native bundle delta")
    (root / "socket/index.cjs").write_bytes(changed)
    artifact.update(sha256=sha(changed), bytes=len(changed), postBuildTransform={
        "type": "immutable-renderer-css-descriptor-only", "revision": args.revision,
        "baseArtifactSha256": sha(artifact_bytes), "baseBundleSha256": sha(original),
        "operatorSha256": sha(Path(__file__).read_bytes()), "old": OLD, "new": NEW,
        "originalSourceInputsRetainedAsBuildProvenance": True,
    })
    (root / "socket/artifact.json").write_text(json.dumps(artifact, indent=2) + "\n")
    tag = "tadazz:preview-manifest-" + args.revision[:12]
    (root / "Dockerfile").write_text("FROM " + BASE_IMAGE + "\nCOPY socket/ /app/socket/\nLABEL org.opencontainers.image.revision=\"" + args.revision + "\"\n")
    build = run(["docker", "build", "--pull=false", "--network=none", "-t", tag, str(root)], env={**os.environ, "DOCKER_BUILDKIT": "0"})
    (root / "image-build.log").write_bytes(build)
    image = json.loads(run(["docker", "image", "inspect", tag]))[0]
    old_image = json.loads(run(["docker", "image", "inspect", BASE_IMAGE]))[0]
    need(image["RootFS"]["Layers"][:-1] == old_image["RootFS"]["Layers"], "Inherited layers changed")
    boot = r"""
const fs=require('fs'),c=require('crypto'),cp=require('child_process');
const d='/app/config/extensions/mcp-service';fs.mkdirSync(d,{recursive:true,mode:0o700});
fs.chmodSync('/app/config',0o700);fs.chmodSync('/app/config/extensions',0o700);
const{privateKey}=c.generateKeyPairSync('ed25519');
fs.writeFileSync(d+'/runtime.json',JSON.stringify({version:1,origin:'https://tadazz.com',keyId:'preview-isolated',signingPrivateKeyPem:privateKey.export({format:'pem',type:'pkcs8'}),ticketEncryptionKey:c.randomBytes(32).toString('base64url'),clients:[{clientId:'preview-isolated',redirectUris:['https://host.example.invalid/callback'],scopes:['tadazz.drafts.read','tadazz.drafts.write']}]}),{mode:0o600});
process.exit(cp.spawnSync('supervisord',['-c','/etc/supervisord.conf'],{stdio:'inherit'}).status??1);
"""
    smoke = "tadazz-preview-qualification-" + args.revision[:12]
    cmd = ["docker", "run", "-d", "--name", smoke, "--network=none", "--tmpfs", "/app/config:rw,nosuid,nodev,size=33554432,mode=0700", "--memory=1g", "--security-opt=no-new-privileges:true"]
    for value in ["NODE_ENV=production", "CONFIG_PATH=/app/config", "TADAZZ_SITE_ENABLED=true", "TADAZZ_ACCOUNTS_ENABLED=true", "TADAZZ_MCP_SERVICE_ENABLED=true", "TADAZZ_PACKAGE_INSTALLER_ENABLED=true", "TADAZZ_INLINE_GAME_PREVIEW_ENABLED=true", "TADAZZ_PACKAGE_RUNTIME_ENABLED=true", "TADAZZ_AUTH_EMAIL_FROM=fixture@example.invalid", "RESEND_API_KEY=isolated-no-network", "JWT_SECRET=isolated-production-image-not-live-auth", "MANAGER_PASSWORD=isolated-only", "TADAZZ_BILLING_ENABLED=false", "TADAZZ_STRIPE_ENABLED=false"]:
        cmd.extend(["-e", value])
    cmd.extend([tag, "node", "-e", boot])
    run(cmd)
    probe = """
const c=require('crypto');(async()=>{
 const get=async(p,s)=>{let r=await fetch('http://127.0.0.1:3000'+p);let b=Buffer.from(await r.arrayBuffer());if(r.status!==s)throw Error(p+' '+r.status);return b};
 const p='/api/extensions/preview/public-runtime/RENDER_SHA/renderer.css';const b=await get(p,200);
 if(b.length!==RENDER_BYTES||c.createHash('sha256').update(b).digest('hex')!=='RENDER_SHA')throw Error('CSS integrity');
 await get('/api/extensions/preview/runtime/RENDER_SHA/renderer.css',401);
 for(const p of ['/api/quizz','/api/accounts/me','/api/packages/capabilities'])await get(p,401);
 await get('/api/health',200);await get('/',200);console.log('QUALIFIED');
})().catch(e=>{console.error(e.message);process.exit(1)});
""".replace("RENDER_SHA", NEW["sha256"]).replace("RENDER_BYTES", str(NEW["bytes"]))
    try:
        deadline = time.monotonic() + 50
        while True:
            p = subprocess.run(["docker", "exec", smoke, "node", "-e", probe], capture_output=True)
            if p.returncode == 0:
                break
            need(time.monotonic() < deadline, "Isolated qualification failed: " + p.stderr.decode(errors="replace")[-700:])
            time.sleep(1)
    finally:
        run(["docker", "rm", "-f", smoke])
    qualification = {"success": True, "image": image["Id"], "revision": args.revision, "baseImage": BASE_IMAGE, "network": "none", "productionDataMounted": False, "changedFiles": ["/app/socket/index.cjs", "/app/socket/artifact.json"], "css": NEW, "authenticationRequired": True}
    (root / "qualification.json").write_text(json.dumps(qualification, indent=2))
    print(json.dumps(qualification), flush=True)
    if not args.activate:
        return
    need(base.inspect("tadazz")["Id"] == live["Id"], "Live deployment changed during qualification")
    auth = base.probe("https://tadazz.com/api/auth/mode")
    catalog = base.probe("https://tadazz.com/api/billing/catalog")
    index = base.probe("https://tadazz.com/")
    gateway = base.inspect("tadazz-phone-gateway")["Id"]
    games = base.pre_stop_game_evidence(live)
    rollback = "tadazz-pre-preview-manifest-" + args.revision[:12]
    failed = "tadazz-failed-preview-manifest-" + args.revision[:12]
    report = {"success": False, "revision": args.revision, "previousImage": live["Image"], "image": image["Id"], "previousContainer": live["Id"], "rollbackContainer": rollback, "activeGamesEvidence": games, "startedAt": time.time(), "realCharge": False}
    stopped = renamed = created = False
    try:
        base.docker_api("POST", "/containers/tadazz/stop?t=20")
        stopped = True
        before = base.asset_manifest(config)
        history = billing_history(config)
        backup = root / "production-data-private.tar.gz"
        run(["tar", "-czf", str(backup), "-C", str(config.parent), config.name])
        os.chmod(backup, 0o600)
        run(["tar", "-tzf", str(backup)])
        report["privateBackupSha256"] = base.digest(backup)
        payload = dict(live["Config"])
        payload["Image"] = image["Id"]
        payload["Labels"] = {**payload.get("Labels", {}), "org.opencontainers.image.revision": args.revision}
        payload["HostConfig"] = live["HostConfig"]
        base.docker_api("POST", "/containers/tadazz/rename?name=" + rollback)
        renamed = True
        current = base.docker_api("POST", "/containers/create?name=tadazz", payload)
        created = True
        base.docker_api("POST", "/containers/tadazz/start")
        base.wait_health()
        actual = base.inspect("tadazz")
        need(actual["Image"] == image["Id"] and actual["Config"]["Env"] == live["Config"]["Env"] and actual["Mounts"] == live["Mounts"], "Runtime configuration changed")
        need(base.asset_manifest(config) == before, "Customer files changed")
        need(billing_history(config) == history, "Billing history changed")
        need(base.probe("https://tadazz.com/api/auth/mode") == auth, "Authentication changed")
        need(base.probe("https://tadazz.com/api/billing/catalog") == catalog, "Pricing changed")
        need(base.probe("https://tadazz.com/") == index, "Frontend changed")
        css_api = base.probe("https://tadazz.com/api/extensions/preview/public-runtime/" + NEW["sha256"] + "/renderer.css")
        need(sha(css_api) == NEW["sha256"] and len(css_api) == NEW["bytes"], "Live preview CSS mismatch")
        for path in ["/api/quizz", "/api/accounts/me", "/api/packages/capabilities", "/api/extensions/preview/runtime/" + NEW["sha256"] + "/renderer.css"]:
            base.probe("https://tadazz.com" + path, status=401)
        need(base.inspect("tadazz-phone-gateway")["Id"] == gateway, "Phone gateway changed")
        report.update(success=True, container=current["Id"], authUnchanged=True, catalogUnchanged=True, frontendUnchanged=True, gatewayUnchanged=True, customerFilesUnchanged=len(before), billingTablesUnchanged=len(history), previewCSSStatus=200)
    except Exception as error:
        report["failure"] = str(error)
        if created:
            base.docker_api("POST", "/containers/tadazz/stop?t=10")
            base.docker_api("POST", "/containers/tadazz/rename?name=" + failed)
        if renamed:
            base.docker_api("POST", "/containers/" + rollback + "/rename?name=tadazz")
        if stopped:
            base.docker_api("POST", "/containers/tadazz/start")
            base.wait_health()
        report["rolledBack"] = True
        raise
    finally:
        report["finishedAt"] = time.time()
        (root / "deployment-result.json").write_text(json.dumps(report, indent=2))
        print(json.dumps(report), flush=True)


if __name__ == "__main__":
    main()
