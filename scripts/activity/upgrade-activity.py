#!/usr/bin/env python3
"""Reviewed Activity upgrade: preserve settings, hold admission, reconcile, replace.

This operator does not repair arbitrary database divergence. Recovery failure
keeps the owned public maintenance response and native flag for the release owner.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time
import urllib.request
import uuid

sys.dont_write_bytecode = True


def module_at(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Reviewed operator module is unavailable")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


activity = module_at(Path(__file__).with_name("deploy-activity.py"), "activity_upgrade_primitives")
gate_module = module_at(Path(__file__).with_name("release-gate.py"), "activity_upgrade_gate")
need, sha, canonical = activity.need, activity.sha, activity.canonical
private_bytes, private_write = activity.private_bytes, activity.private_write
REVISION_KEY = "TADAZZ_ACTIVITY_RELEASE_REVISION"
BASE_NGINX_SHA = "d030430a03077f5a4d9c6b1c5b1082810e7f57930ba61c8e5b5f7f8e711493d0"


def nginx_qualification_tmpfs():
    # Only the disposable -T fixture uses these mounts. The inspected image
    # needs root to read its configuration, but cap-drop ALL prevents root from
    # traversing nginx-owned 0750 paths or changing directory ownership. Keep
    # every configuration/binary path immutable and pre-own only runtime dirs.
    root_options = "rw,nosuid,nodev,size=1048576,uid=0,gid=0,mode=0755"
    nginx_options = "rw,nosuid,nodev,size=1048576,uid=100,gid=101,mode=0700"
    result = {path: root_options for path in (
        "/var/lib/nginx", "/var/lib/nginx/logs", "/var/lib/nginx/tmp",
        "/var/log/nginx", "/run/nginx")}
    result.update({"/var/lib/nginx/tmp/" + kind: nginx_options
                   for kind in ("client_body", "proxy", "fastcgi", "uwsgi", "scgi")})
    return result


# Runs inside the isolated candidate, in a different process from the native
# server. Creating/revoking a session after native startup exercises the actual
# external-writer case that the original pre-start fixture did not cover.
ACCOUNT_COHERENCE_PROBE = r'''
async function verifyUpgradeAccountCoherence(){
 const {DatabaseSync}=require('node:sqlite'),crypto=require('node:crypto'),http=require('node:http');
 const id='55555555-5555-4555-8555-555555555555',sid='66666666-6666-4666-8666-666666666666',path=process.env.CONFIG_PATH+'/tadazz-accounts.sqlite';
 const write=remove=>{const db=new DatabaseSync(path);try{if(remove){db.prepare('UPDATE accounts SET disabled=1 WHERE id=?').run(id);db.prepare('DELETE FROM sessions WHERE id=? AND user_id=?').run(sid,id)}else{db.prepare('INSERT INTO accounts(id,email,salt,hash,verified_at,created_at,disabled) VALUES(?,?,?,?,?,?,0)').run(id,'post-start-coherence@example.invalid','fixture','fixture',Date.now(),Date.now());db.prepare('INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,?)').run(sid,id,Date.now()+600000)}}finally{db.close()}};
 const header=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),body=Buffer.from(JSON.stringify({sub:id,sid,role:'manager',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+600})).toString('base64url');
 const token=header+'.'+body+'.'+crypto.createHmac('sha256',process.env.JWT_SECRET).update(header+'.'+body).digest('base64url');
 const status=()=>new Promise((resolve,reject)=>{const req=http.get({hostname:'127.0.0.1',port:3000,path:'/api/activity/capabilities',headers:{host:'tadazz.com',authorization:'Bearer '+token},timeout:4000},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));res.on('error',reject)});req.on('error',reject);req.on('timeout',()=>req.destroy(Error('coherence-timeout')))});
 write(false);if(await status()!==403)throw Error('post-start external account not observed by native authentication');
 write(true);if(await status()!==401)throw Error('post-start external revocation not observed by native authentication');
 console.log(JSON.stringify({postStartupExternalAccountObserved:true,postStartupExternalRevocationObserved:true}));
}
'''


def upgrade_environment(original, revision):
    """Change one existing value in place, retaining every other byte and order."""
    need(re.fullmatch(r"[a-f0-9]{40}", revision or ""), "Invalid application revision")
    need(isinstance(original, list) and all(isinstance(item, str) and "=" in item for item in original),
         "Existing environment is unavailable")
    values = dict(item.split("=", 1) for item in original)
    need(len(values) == len(original), "Duplicate existing environment key")
    need(values.get("TADAZZ_ACTIVITY_ENABLED") == "true" and
         re.fullmatch(r"[a-f0-9]{40}", values.get(REVISION_KEY, "")), "Installed Activity release is not identified")
    need(all(len(values.get(key, "")) >= 43 for key in activity.SECRET_KEYS), "Existing dedicated Activity secrets unavailable")
    result = [REVISION_KEY + "=" + revision if item.startswith(REVISION_KEY + "=") else item for item in original]
    need([item for item in result if not item.startswith(REVISION_KEY + "=")] ==
         [item for item in original if not item.startswith(REVISION_KEY + "=")], "An unrelated environment value changed")
    return result


def admission_resumed(flag):
    if flag.identity is not None:
        return False
    try:
        flag.path.lstat()
    except FileNotFoundError:
        return True
    except OSError:
        return False
    return False


@contextmanager
def bounded_recovery(seconds=45):
    need(0 < seconds <= 45 and hasattr(signal, "setitimer"), "Bounded recovery is unavailable")
    old_handler = signal.getsignal(signal.SIGALRM)
    need(signal.getitimer(signal.ITIMER_REAL) == (0.0, 0.0), "Another recovery timer is active")
    def expired(*_):
        raise TimeoutError("Account recovery exceeded its reviewed deadline")
    signal.signal(signal.SIGALRM, expired)
    signal.setitimer(signal.ITIMER_REAL, seconds)
    try:
        yield
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, old_handler)


class NativeHeldBootstrapGate(gate_module.BootstrapReleaseGate):
    def __init__(self, *, flag, native_status, **kwargs):
        super().__init__(**kwargs)
        self.flag, self.native_status = flag, native_status

    def enter(self):
        # __enter__ already owns the existing global flock. Never adopt another
        # transaction's flag, and never use the generic /resume endpoint.
        self.flag.create()
        self.flag.verify()
        self.current()
        status = self.native_status()
        need(status.get("draining") is True and type(status.get("activeRooms")) is int and
             status["activeRooms"] == 0, "Native admission hold or zero-room evidence is unavailable")
        self.current()
        self.flag.verify()
        self.receipt["nativeAdmissionHeldBeforeBarrier"] = True
        # No HTTP is attempted after the inherited NEW-SYN rules are installed.
        return super().enter()

    def zero_rooms(self):
        self.flag.verify()
        return super().zero_rooms()


def recover_before_candidate(recovery, live, flag, gate, stop, snapshot):
    """Keep maintenance on any uncertainty before a coherent stopped baseline."""
    try:
        need(gate.receipt.get("ready") is True, "Full connection gate is not ready")
        flag.verify()
        gate.zero_rooms()
        with bounded_recovery():
            prepared = recovery.prepare(live, drain_flag=flag)
        need(all(prepared.get(key) is True for key in
                 ("prepared", "allNonFixtureTablesEqual", "nativeAdmissionHeld", "noLiveDatabaseConnectionOpened", "orphanWalReplayVerified")),
             "Account WAL preparation is not fully verified")
        flag.verify()
        gate.zero_rooms()
        stop()
        with bounded_recovery():
            repaired = recovery.repair_stopped(live)
        need(all(repaired.get(key) is True for key in
                 ("success", "allNonFixtureTablesPreserved", "fixtureAccountsDisabled", "fixtureSessionsRemoved", "oldNativeProcessStoppedBeforeMutation",
                  "finalOrphanStatePreserved", "finalNonFixtureViewsEqual")) and
             repaired.get("databaseReplacedOrRestored") is False,
             "Stopped account repair is not fully verified")
        flag.verify()
        baseline = snapshot()
        return baseline, {"prepared": True, "orphanWalReplayVerified": True,
                          "allNonFixtureTablesPreserved": True, "ownedFixturesRevoked": True,
                          "finalOrphanStatePreserved": True, "finalNonFixtureViewsEqual": True,
                          "databaseReplacedOrRestored": False}
    except BaseException:
        # In particular, never let BootstrapReleaseGate.__exit__ expose the
        # original route after an unverified post-stop database reconciliation.
        gate.restore_target = gate.gated
        gate.receipt["maintenanceRetainedForAccountRecovery"] = True
        raise


class UpgradeRelease(activity.ActivityRelease):
    def __init__(self, root, base_helper, adapter_path=Path(__file__)):
        # Deliberately do not call the first-cutover adapter constructor: its
        # environment and Caddy deltas are incompatible with an installed release.
        self.root = Path(root).resolve(strict=True)
        need(self.root.is_dir() and not self.root.is_symlink() and self.root.stat().st_mode & 0o077 == 0,
             "Use a new private upgrade directory")
        self.base_path = Path(base_helper).resolve(strict=True)
        ops_path = self.base_path.with_name("deploy_base.py")
        self.ops = activity.load_module(ops_path, "deploy_base")
        self.base = activity.load_module(self.base_path, "tadazz_activity_upgrade_base")
        self.gate_module = gate_module
        self.base.ROOT = self.root
        old_allow = self.base.file_allowed
        self.base.file_allowed = lambda name: old_allow(name) or (
            isinstance(name, str) and name.startswith("web/tadazz-show/") and str(Path(name)) == name and
            ".." not in Path(name).parts and "\\" not in name and all(not p.startswith(".") for p in Path(name).parts) and
            Path(name).suffix.lower() in {".mp3", ".wav"})
        self.value = self.base.manifest()
        suffix = self.value["revision"][:12]
        self.base.TAG = "tadazz:activity-upgrade-" + suffix
        self.base.ROLLBACK = "tadazz-pre-activity-upgrade-" + suffix
        self.base.FAILED = "tadazz-failed-activity-upgrade-" + suffix
        self.base.QUALIFIER = "tadazz-isolated-activity-upgrade-" + suffix
        self.fixture_name = "tadazz-isolated-upgrade-api-" + suffix
        self.nginx_fixture = "tadazz-isolated-upgrade-nginx-" + suffix
        self.plan_path = self.root / "activity-upgrade.json"
        self.plan = json.loads(private_bytes(self.plan_path))
        need(set(self.plan) == {"format", "fixtureRoot", "phoneProxy"} and
             self.plan["format"] == "tadazz-activity-upgrade-v1" and
             isinstance(self.plan["fixtureRoot"], str) and self.plan["fixtureRoot"].startswith("/"), "Upgrade plan differs")
        phone = self.plan["phoneProxy"]
        need(set(phone) == {"container", "image"} and re.fullmatch(r"[a-f0-9]{64}", phone["container"]) and
             re.fullmatch(r"sha256:[a-f0-9]{64}", phone["image"]), "Existing phone proxy is not pinned")
        phone_bytes = private_bytes(self.root / "phone-proxy-manifest.json")
        self.phone_manifest = json.loads(phone_bytes)
        need(self.phone_manifest.get("schemaVersion") == 1 and self.phone_manifest["runtime"]["imageId"] == phone["image"],
             "Existing phone proxy manifest differs")
        self.recovery_path = adapter_path.with_name("recover-account-wal.py")
        self.wal_path = adapter_path.with_name("wal-evidence.py")
        self.bindings = {"upgradeAdapterSha256": sha(adapter_path.read_bytes()),
            "activityPrimitivesSha256": sha(adapter_path.with_name("deploy-activity.py").read_bytes()),
            "gateSha256": sha(adapter_path.with_name("release-gate.py").read_bytes()),
            "recoverySha256": sha(self.recovery_path.read_bytes()), "walEvidenceSha256": sha(self.wal_path.read_bytes()),
            "baseHelperSha256": sha(self.base_path.read_bytes()), "baseOpsSha256": sha(ops_path.read_bytes()),
            "planSha256": sha(private_bytes(self.plan_path)), "phoneManifestSha256": sha(phone_bytes)}

    def preserve_caddy(self):
        need(not activity.CADDY_FILE.is_symlink(), "Caddyfile unexpectedly linked")
        original = activity.CADDY_FILE.read_bytes()
        parsed = json.loads(self.base.command(["caddy", "adapt", "--config", str(activity.CADDY_FILE), "--adapter", "caddyfile"]))
        need(parsed == gate_module.System().caddy(), "Caddy disk/runtime differ")
        private_write(self.root / "caddy-original.private", original)
        private_write(self.root / "caddy-original.private.json", parsed)
        return {"caddySha256": sha(original), "caddyJsonSha256": sha(canonical(parsed))}

    def qualify_current_nginx(self, live):
        created = None
        self.base.require_name_available(self.nginx_fixture)
        try:
            payload = {"Image": live["Image"], "Entrypoint": ["/usr/sbin/nginx"], "Cmd": ["-T", "-g", "daemon off;"],
                       "Labels": {"com.tadazz.upgrade.nginx-qualification": self.value["revision"]},
                       "HostConfig": {"NetworkMode": "none", "ReadonlyRootfs": True, "CapDrop": ["ALL"],
                           "SecurityOpt": ["no-new-privileges"], "Tmpfs": nginx_qualification_tmpfs()}}
            created = self.ops.docker_api("POST", "/containers/create?name=" + self.nginx_fixture, payload)["Id"]
            self.base.require_name_owner(self.nginx_fixture, created)
            self.ops.docker_api("POST", "/containers/" + created + "/start", None)
            deadline = time.monotonic() + 15
            while self.ops.inspect(created)["State"]["Running"]:
                need(time.monotonic() < deadline, "Isolated nginx inspection timed out")
                time.sleep(.1)
            need(self.ops.inspect(created)["State"]["ExitCode"] == 0, "Isolated nginx configuration test failed")
            dump = self.base.command(["docker", "logs", created], timeout=10).decode()
            evidence = gate_module.nginx_config_evidence(dump)
            need(evidence["configurationSha256"] == BASE_NGINX_SHA, "Current base nginx differs from the reviewed preserved configuration")
            evidence.update(image=live["Image"], isolatedNetwork="none", productionDataMounted=False,
                            inspectionUser="image-default-root", runtimeTmpfs=nginx_qualification_tmpfs())
            private_write(self.root / "nginx-base-qualification.json", evidence)
            return evidence
        finally:
            if created is not None:
                self.base.require_name_owner(self.nginx_fixture, created)
                self.base.command(["docker", "rm", "-f", created], timeout=15)

    def stage(self):
        live = self.base.current(self.value)
        upgrade_environment(live["Config"]["Env"], self.value["revision"])
        self.verify_phone_proxy()
        caddy = self.preserve_caddy()
        nginx = self.qualify_current_nginx(live)
        original_qualify = self.base.qualify
        def qualify(value, image):
            original_qualify(value, image)
            self.qualify_activity(image)
        self.base.qualify = qualify
        self.base.stage()
        qualification = json.loads(private_bytes(self.root / "qualification.json"))
        qualification["upgrade"] = {"qualified": True, **self.bindings, **caddy,
            "existingEnvironmentSha256": sha(canonical(live["Config"]["Env"])),
            "nginxBaseSha256": sha(private_bytes(self.root / "nginx-base-qualification.json")),
            "nginxConfigurationSha256": nginx["configurationSha256"], "secretsPreserved": True,
            "productionDataMounted": False, "nativeAdmissionHoldRequired": True,
            "postStartupExternalRevocationVerified": True}
        (self.root / "qualification.json").write_bytes(canonical(qualification))
        os.chmod(self.root / "qualification.json", 0o600)
        print(json.dumps({"upgradeQualified": True, "revision": self.value["revision"], "image": qualification["image"],
                          "bindings": self.bindings}), flush=True)

    def qualify_activity(self, candidate):
        original_probe = activity.ACTIVITY_PROBE
        need(original_probe.count("(async()=>{") == 1, "Reviewed Activity fixture probe changed")
        activity.ACTIVITY_PROBE = ACCOUNT_COHERENCE_PROBE + original_probe.replace(
            "(async()=>{", "(async()=>{await verifyUpgradeAccountCoherence();", 1)
        try:
            super().qualify_activity(candidate)
        finally:
            activity.ACTIVITY_PROBE = original_probe

    def create_account_guard(self, live):
        recovery_module = module_at(self.recovery_path, "activity_owned_account_recovery")
        return recovery_module.OwnedAccountWalRecovery(fixture_root=self.plan["fixtureRoot"], recovery_root=self.root,
                                                       expected_container=live["Id"], expected_image=live["Image"])

    def establish_baseline(self, recovery, live, flag, gate, stop, snapshot):
        return recover_before_candidate(recovery, live, flag, gate, stop, snapshot)

    def safe_pre_stop_refusal(self, recovery, live):
        return False

    def verify_candidate_account_guard(self, recovery, observed):
        pass

    def activate(self):
        value = self.value
        live = self.base.current(value)
        need(not (self.root / "deployment-result.json").exists(), "An upgrade receipt already exists; inspect before retry")
        qualification = json.loads(private_bytes(self.root / "qualification.json"))
        candidate = self.base.image(self.base.TAG)["Id"]
        need(qualification.get("qualified") is True and qualification.get("image") == candidate and
             qualification.get("revision") == value["revision"] and qualification.get("baseContainer") == value["baseContainer"] and
             qualification.get("baseImage") == value["baseImage"] and qualification.get("bundleSha256") == value["bundle"]["sha256"] and
             qualification.get("manifestSha256") == self.ops.digest(self.root / "release.json"), "Exact candidate qualification differs")
        accepted = qualification.get("upgrade", {})
        need(accepted.get("qualified") is True and accepted.get("postStartupExternalRevocationVerified") is True and
             all(accepted.get(k) == v for k, v in self.bindings.items()), "Upgrade operator qualification differs")
        original = private_bytes(self.root / "caddy-original.private")
        original_json = json.loads(private_bytes(self.root / "caddy-original.private.json"))
        need(sha(original) == accepted["caddySha256"] and sha(canonical(original_json)) == accepted["caddyJsonSha256"] and
             activity.CADDY_FILE.read_bytes() == original and gate_module.System().caddy() == original_json, "Preserved Caddy configuration changed")
        nginx_bytes = private_bytes(self.root / "nginx-base-qualification.json")
        nginx = json.loads(nginx_bytes)
        need(sha(nginx_bytes) == accepted["nginxBaseSha256"] and nginx["image"] == live["Image"] and
             nginx["configurationSha256"] == accepted["nginxConfigurationSha256"] == BASE_NGINX_SHA and
             nginx["isolatedNetwork"] == "none" and nginx["productionDataMounted"] is False and
             nginx.get("inspectionUser") == "image-default-root" and
             nginx.get("runtimeTmpfs") == nginx_qualification_tmpfs(), "Base nginx qualification differs")
        gate_module.INSPECTED_NGINX_CONFIG_SHA256[live["Image"]] = nginx["configurationSha256"]
        self.base.verify_overlay(value, self.root / "image/overlay")
        need(sha(canonical(live["Config"]["Env"])) == accepted["existingEnvironmentSha256"], "Existing environment changed after qualification")
        environment = upgrade_environment(live["Config"]["Env"], value["revision"])
        key = dict(item.split("=", 1) for item in live["Config"]["Env"])["TADAZZ_ACTIVITY_OPERATOR_KEY"]
        self.verify_phone_proxy()
        gateway = self.ops.inspect("tadazz-phone-gateway")["Id"]
        before_public = {p: activity.local_probe(p) for p in ["/api/auth/mode", "/api/billing/catalog", "/api/billing/config"]}
        transaction = uuid.uuid4().hex
        flag = activity.OwnedDrainFlag(self.base.CONFIG_PATH / activity.DRAIN_NAME, transaction)
        gate = NativeHeldBootstrapGate(flag=flag,
            native_status=lambda: json.loads(activity.local_probe("/api/internal/activity-release", key=key)),
            expected_container=live["Id"], expected_image=live["Image"], release_dir=self.root,
            room_evidence=self.ops._registry_count_evidence)
        recovery = self.create_account_guard(live)
        report = {"format": "tadazz-activity-upgrade-v1", "success": False, "transaction": transaction,
                  "revision": value["revision"], "image": candidate, "previousImage": live["Image"],
                  "previousContainer": live["Id"], "startedAt": time.time()}
        replacement_id = None
        coherent = False
        hold_required = False
        def baseline():
            config = self.base.CONFIG_PATH
            paths = {str(p.relative_to(config)): p for p in config.rglob("*.sqlite") if p.name not in {"tadazz-activity.sqlite", activity.GEO_NAME}}
            need({"tadazz-accounts.sqlite", "tadazz-billing.sqlite"} <= set(paths), "Expected source databases missing")
            sources = {name: activity.table_snapshot(path) for name, path in paths.items()}
            assets = self.ops.asset_manifest(config)
            backup = self.root / "production-data-private.tar.gz"
            self.base.command(["tar", "-czf", str(backup), "-C", str(config.parent), config.name], timeout=240)
            backup.chmod(0o600)
            self.base.command(["tar", "-tzf", str(backup)], timeout=120)
            report["privateBackupSha256"] = self.ops.digest(backup)
            return paths, sources, assets
        try:
            with gate:
                need(gate.original == original_json, "Caddy changed before native admission hold")
                self.base.require_name_available(self.base.ROLLBACK)
                self.base.require_name_available(self.base.FAILED)
                live = self.base.current(value)
                try:
                    (source_paths, before_sources, before_assets), report["accountRecovery"] = self.establish_baseline(
                        recovery, live, flag, gate, lambda: self.base.set_running(live["Id"], False), baseline)
                    coherent = True
                    payload = dict(live["Config"])
                    payload.update(Image=candidate, Env=environment, HostConfig=live["HostConfig"],
                        Labels={**(payload.get("Labels") or {}), "org.opencontainers.image.revision": value["revision"],
                                "com.tadazz.release.transaction": transaction})
                    self.base.rename_owned(live["Id"], self.base.ROLLBACK)
                    replacement_id = self.ops.docker_api("POST", "/containers/create?name=tadazz", payload)["Id"]
                    self.base.require_name_owner("tadazz", replacement_id)
                    self.base.set_running(replacement_id, True)
                    self.ops.wait_health()
                    observed = self.ops.inspect(replacement_id)
                    need(observed["Image"] == candidate and observed["Config"]["Env"] == environment and
                         observed["Mounts"] == live["Mounts"] and observed["HostConfig"] == live["HostConfig"], "Runtime preservation failed")
                    self.verify_candidate_account_guard(recovery, observed)
                    flag.verify()
                    status = json.loads(activity.local_probe("/api/internal/activity-release", key=key))
                    need(status.get("draining") is True and status.get("activeRooms") == 0, "Candidate admission is not held")
                    for path, expected in before_public.items():
                        need(activity.local_probe(path) == expected, "Existing authentication or pricing changed")
                    checked = 0
                    for path, status, expected in self.base.routes(value):
                        data = activity.local_probe(path, status)
                        need(expected is None or sha(data) == expected, "Exact candidate route differs")
                        checked += 1
                    for path in ["/overview", "/customers", "/events", "/health", "/export", "/stream"]:
                        activity.local_probe("/api/activity" + path, 401)
                    for name, before in before_sources.items():
                        activity.verify_source_rows(source_paths[name], before)
                    config = self.base.CONFIG_PATH
                    need(self.ops.asset_manifest(config) == before_assets and
                         {str(p.relative_to(config)) for p in config.rglob("*.sqlite")} == set(source_paths) | {"tadazz-activity.sqlite", activity.GEO_NAME},
                         "Existing customer files or database inventory changed")
                    need(self.ops.inspect("tadazz-phone-gateway")["Id"] == gateway, "Original phone gateway changed")
                    self.verify_phone_proxy()
                    need(activity.CADDY_FILE.read_bytes() == original, "Persistent Caddy configuration changed")
                    gate.expose(original_json)
                    for path, expected in before_public.items():
                        need(self.ops.probe("https://tadazz.com" + path) == expected, "Public baseline changed")
                    for path, status, expected in self.base.routes(value):
                        data = self.ops.probe("https://tadazz.com" + path, status=status)
                        need(expected is None or sha(data) == expected, "Public candidate artifact differs")
                    flag.verify()
                    status = json.loads(activity.local_probe("/api/internal/activity-release", key=key))
                    need(status.get("draining") is True and status.get("activeRooms") == 0, "A room appeared during the held upgrade")
                    need(activity.CADDY_FILE.read_bytes() == original, "Persistent Caddy changed before resume")
                    gate.commit_exposed()
                    report.update(container=replacement_id, checkedRoutes=checked, sourceRowsUnchanged=True,
                        customerFilesUnchanged=True, existingSecretsPreserved=True, onlyRevisionEnvironmentChanged=True,
                        caddyConfigurationUnchanged=True, phoneGatewayUnchanged=True, phoneProxyUnchanged=True)
                except BaseException:
                    if not coherent:
                        if self.safe_pre_stop_refusal(recovery, live):
                            gate.restore_target = gate.original
                            report["preStopRefusalOriginalPreserved"] = True
                        else:
                            hold_required = True
                            gate.restore_target = gate.gated
                            report["recoveryFailedBeforeBaseline"] = True
                    else:
                        try:
                            gate.close_public()
                            gate.restore_target = gate.original
                            gate.remove_rules()
                            report["rollback"] = self.base.restore_owned_release(live, candidate, replacement_id, transaction)
                            report["serviceRolledBack"] = True
                        except BaseException:
                            hold_required = True
                            gate.restore_target = gate.gated
                            report["rollbackIncomplete"] = True
                    raise
            flag.remove()
            need(admission_resumed(flag), "Admission flag absence is unverified")
            report.update(success=True, admissionResumed=True, gateCleanupVerified=True,
                          gateTransaction=gate.transaction, finishedAt=time.time())
        except BaseException as error:
            if not hold_required and flag.identity is not None and gate.receipt.get("restored") is True:
                flag.remove()
            report.update(failureType=type(error).__name__, admissionResumed=admission_resumed(flag),
                          maintenanceRetainedForRecovery=hold_required)
            raise
        finally:
            recovery.close()
            private_write(self.root / "deployment-result.json", report)
            print(json.dumps(report), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["stage", "activate", "status"])
    parser.add_argument("--release-dir", required=True)
    parser.add_argument("--base-helper", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    release = UpgradeRelease(args.release_dir, args.base_helper)
    if args.phase == "activate":
        release.activate()
    elif args.phase == "stage":
        with Path("/var/lock/tadazz-release.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            release.stage()
    else:
        release.base.status()


if __name__ == "__main__":
    main()
