"""Synthetic normal-upgrade guards; never connects to production."""
import importlib.util, json, os, sqlite3, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("coherent_tested",Path(__file__).with_name("upgrade-coherent-activity.py"))
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
CID="a"*64
IMAGE="sha256:"+"b"*64

class CoherentTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        self.config=self.root/"config"
        self.config.mkdir()
        self.live={"Id":CID,"Image":IMAGE,"State":{"Running":True},"Mounts":[{"Destination":"/app/config","Type":"bind","RW":True,"Source":str(self.config)}]}
        self.running=True
        self.flag=SimpleNamespace(verify=lambda:None)
        self.gate=SimpleNamespace(receipt={"ready":True},zero_rooms=lambda:None)
        self.inodes={}
        for name in ("tadazz-accounts.sqlite","tadazz-billing.sqlite","tadazz-activity.sqlite"):
            p=self.config/name
            with sqlite3.connect(p) as db:
                db.execute("CREATE TABLE test (id INTEGER)")
                db.execute("INSERT INTO test VALUES (1)")
            self.inodes[name]=mod.identity(p.stat())

    def tearDown(self):
        self.tmp.cleanup()

    def inspect(self,cid):
        assert cid==CID
        return {**self.live,"State":{"Running":self.running}}

    def snapshot(self):
        paths={p.name:p for p in self.config.glob("*.sqlite") if p.name!="tadazz-activity.sqlite"}
        return paths,{n:mod.activity.table_snapshot(p) for n,p in paths.items()},{}

    def stop(self):
        self.running=False

    def fixture(self,**overrides):
        receipt={"success":True,"container":CID,"image":IMAGE}
        mod.activity.private_write(self.root/"deployment-result.json",receipt)
        state={"schemaVersion":1,"state":"cleaned","container":CID,"image":IMAGE,
            "cleanupCustomerRowsPreserved":True,"deploymentReceiptSha256":mod.sha((self.root/"deployment-result.json").read_bytes()),**overrides}
        mod.activity.private_write(self.root/"production-fixture-state.private.json",state)

    def test_verified_cleaned_predecessor(self):
        self.fixture()
        self.assertEqual(len(mod.verify_cleaned_predecessor(self.root,self.live)),2)

    def test_unverified_predecessor_rejected(self):
        self.fixture(state="revoked_unverified")
        with self.assertRaises(RuntimeError):mod.verify_cleaned_predecessor(self.root,self.live)

    def test_wrong_receipt_hash_rejected(self):
        self.fixture(deploymentReceiptSha256="wrong")
        with self.assertRaises(RuntimeError):mod.verify_cleaned_predecessor(self.root,self.live)

    def test_descriptor_matches_named_inode(self):
        p=self.config/"tadazz-accounts.sqlite"
        with p.open("rb") as f:
            fd=Path("/proc/self/fd")/str(f.fileno())
            self.assertEqual(mod.checked_fd_identity("/app/config/"+p.name,fd,self.config),(p.name,mod.identity(p.stat())))
            with self.assertRaises(RuntimeError):mod.checked_fd_identity("/app/config/"+p.name+" (deleted)",fd,self.config)
            p.rename(p.with_suffix(".old"))
            p.write_bytes(b"new")
            with self.assertRaises(RuntimeError):mod.checked_fd_identity("/app/config/"+p.name,fd,self.config)

    def test_successful_baseline_never_mutates_fixtures(self):
        with patch.object(mod,"inspect",side_effect=self.inspect),patch.object(mod,"native_db_identities",return_value=self.inodes):
            g=mod.CoherentAccountGuard(self.live,self.config,self.root)
            _,result=g.establish(self.live,self.flag,self.gate,self.stop,self.snapshot)
            self.assertTrue(result["allSourceRowsPreservedAcrossStop"])
            self.assertFalse(result["fixtureMutation"])
            self.assertFalse(self.running)
            self.assertFalse(g.safe_pre_stop_refusal(self.live))

    def test_pre_stop_refusal_leaves_service_running(self):
        with patch.object(mod,"inspect",side_effect=self.inspect),patch.object(mod,"native_db_identities",side_effect=RuntimeError("unexpected fd")):
            g=mod.CoherentAccountGuard(self.live,self.config,self.root)
            with self.assertRaises(RuntimeError):g.establish(self.live,self.flag,self.gate,self.stop,self.snapshot)
            self.assertTrue(self.running)
            self.assertTrue(g.safe_pre_stop_refusal(self.live))

    def test_row_drift_after_stop_fails_closed(self):
        def stop_with_change():
            self.stop()
            with sqlite3.connect(self.config/"tadazz-accounts.sqlite") as db:db.execute("INSERT INTO test VALUES (2)")
        with patch.object(mod,"inspect",side_effect=self.inspect),patch.object(mod,"native_db_identities",return_value=self.inodes):
            g=mod.CoherentAccountGuard(self.live,self.config,self.root)
            with self.assertRaisesRegex(RuntimeError,"Source rows changed"):g.establish(self.live,self.flag,self.gate,stop_with_change,self.snapshot)
            self.assertFalse(g.safe_pre_stop_refusal(self.live))

    def test_optional_database_lazy_open_preserves_named_inode(self):
        path=self.config/"optional.sqlite"
        path.write_bytes(b"existing optional database")
        prior={**self.inodes,"optional.sqlite":mod.identity(path.stat())}
        with patch.object(mod,"inspect",side_effect=self.inspect),patch.object(mod,"native_db_identities",return_value=self.inodes):
            g=mod.CoherentAccountGuard(self.live,self.config,self.root)
            g.main_inodes=prior
            g.verify_candidate(self.live)
            receipt=json.loads((self.root/"coherent-candidate-inodes.json").read_text())
            self.assertEqual(receipt["notYetOpenMainNames"],["optional.sqlite"])
            self.assertTrue(receipt["namedMainInodesPreserved"])

    def test_candidate_open_descriptor_difference_rejected(self):
        current={**self.inodes,"tadazz-accounts.sqlite":(-1,-1)}
        with patch.object(mod,"inspect",side_effect=self.inspect),patch.object(mod,"native_db_identities",return_value=current):
            g=mod.CoherentAccountGuard(self.live,self.config,self.root)
            g.main_inodes=self.inodes.copy()
            with self.assertRaisesRegex(RuntimeError,"identity changed"):g.verify_candidate(self.live)

    def test_candidate_inode_replacement_rejected(self):
        with patch.object(mod,"inspect",side_effect=self.inspect),patch.object(mod,"native_db_identities",return_value=self.inodes):
            g=mod.CoherentAccountGuard(self.live,self.config,self.root)
            g.main_inodes=self.inodes.copy()
            p=self.config/"tadazz-activity.sqlite"
            p.rename(p.with_suffix(".old"))
            p.write_bytes(b"new")
            with self.assertRaisesRegex(RuntimeError,"replaced"):g.verify_candidate(self.live)


class CoherentProvenanceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.sequence = 0

    def tearDown(self):
        self.tmp.cleanup()

    def new_path(self):
        self.sequence += 1
        path = self.root / str(self.sequence)
        path.mkdir(mode=0o700)
        return path

    def rewrite(self, path, update):
        value = json.loads(path.read_text())
        update(value)
        path.write_bytes(mod.upgrade.canonical(value))

    def cleaned(self):
        path = self.new_path()
        live = {"Id": "1" * 64, "Image": "sha256:" + "2" * 64}
        receipt = {"success": True, "container": live["Id"], "image": live["Image"]}
        mod.activity.private_write(path / "deployment-result.json", receipt)
        mod.activity.private_write(path / "production-fixture-state.private.json", {
            "schemaVersion": 1, "state": "cleaned", "container": live["Id"], "image": live["Image"],
            "cleanupCustomerRowsPreserved": True,
            "deploymentReceiptSha256": mod.sha((path / "deployment-result.json").read_bytes())})
        return path, live

    def upgraded(self, previous=None):
        previous, prior = self.cleaned() if previous is None else previous
        path = self.new_path()
        live = {"Id": f"{self.sequence + 50:064x}", "Image": f"sha256:{self.sequence + 90:064x}"}
        revision = f"{self.sequence:040x}"
        proof = mod.verify_coherent_predecessor(previous, prior)
        plan = {"format": "tadazz-activity-upgrade-v1", "fixtureRoot": str(previous),
                "phoneProxy": {"container": "9" * 64, "image": "sha256:" + "8" * 64}}
        mod.activity.private_write(path / "activity-upgrade.json", plan)
        payload = b"isolated synthetic release archive"
        mod.activity.private_write(path / "integrated-release.tgz", payload)
        manifest = {"format": "tadazz-integrated-release-v1", "revision": revision,
                    "baseContainer": prior["Id"], "baseImage": prior["Image"],
                    "bundle": {"name": "integrated-release.tgz", "bytes": len(payload), "sha256": mod.sha(payload)}}
        mod.activity.private_write(path / "release.json", manifest)
        bindings = {
            "upgradeAdapterSha256": "upgrade-coherent-activity.py",
            "genericUpgradeBaseSha256": "upgrade-activity.py",
            "activityPrimitivesSha256": "deploy-activity.py", "gateSha256": "release-gate.py",
            "recoverySha256": "recover-account-wal.py", "walEvidenceSha256": "wal-evidence.py",
            "baseHelperSha256": "deploy-integrated.py", "baseOpsSha256": "deploy_base.py",
            "phoneManifestSha256": "phone-proxy-manifest.json",
        }
        for name, filename in list(bindings.items()):
            content = ("synthetic-input:" + filename).encode()
            mod.activity.private_write(path / filename, content)
            bindings[name] = mod.sha(content)
        qualified = {"qualified": True, "image": live["Image"], "revision": revision,
                     "baseContainer": prior["Id"], "baseImage": prior["Image"],
                     "productionChanged": False, "productionDataMounted": False,
                     "manifestSha256": mod.sha((path / "release.json").read_bytes()),
                     "bundleSha256": mod.sha(payload),
                     "upgrade": {"qualified": True, "postStartupExternalRevocationVerified": True,
                         "secretsPreserved": True, "nativeAdmissionHoldRequired": True,
                         "productionDataMounted": False,
                         "planSha256": mod.sha((path / "activity-upgrade.json").read_bytes()),
                         **bindings, **proof}}
        mod.activity.private_write(path / "qualification.json", qualified)
        receipt = {"format": "tadazz-activity-upgrade-v1", "container": live["Id"], "image": live["Image"],
                   "previousContainer": prior["Id"], "previousImage": prior["Image"], "revision": revision,
                   "accountRecovery": {"prepared": True, "normalCoherentUpgrade": True,
                       "allSourceRowsPreservedAcrossStop": True, "fixtureMutation": False,
                       "databaseReplacedOrRestored": False}}
        for key in ("success", "admissionResumed", "gateCleanupVerified", "sourceRowsUnchanged",
                    "customerFilesUnchanged", "existingSecretsPreserved", "onlyRevisionEnvironmentChanged",
                    "caddyConfigurationUnchanged", "phoneGatewayUnchanged", "phoneProxyUnchanged"):
            receipt[key] = True
        mod.activity.private_write(path / "deployment-result.json", receipt)
        mod.activity.private_write(path / "coherent-account-preflight.json", {
            "nativeNamedInodesVerified": True, "fixtureMutation": False})
        mod.activity.private_write(path / "coherent-candidate-inodes.json", {"namedMainInodesPreserved": True})
        return path, live

    def test_cleaned_root_remains_supported(self):
        path, live = self.cleaned()
        self.assertEqual(mod.verify_coherent_predecessor(path, live), mod.verify_cleaned_predecessor(path, live))

    def test_normal_upgrade_binds_actual_prior_receipts(self):
        path, live = self.upgraded()
        proof = mod.verify_coherent_predecessor(path, live)
        self.assertEqual(proof["priorDeploymentReceiptSha256"], mod.sha((path / "deployment-result.json").read_bytes()))
        self.assertEqual(proof["priorUpgradeQualificationSha256"], mod.sha((path / "qualification.json").read_bytes()))
        self.assertFalse((path / "production-fixture-state.private.json").exists())

    def test_two_normal_upgrades_preserve_chain_to_cleaned_root(self):
        path, live = self.upgraded(self.upgraded())
        self.assertEqual(len(mod.verify_coherent_predecessor(path, live)), 4)

    def test_wrong_live_identity_rejected(self):
        path, live = self.upgraded()
        for field in ("Id", "Image"):
            with self.subTest(field=field), self.assertRaises(RuntimeError):
                mod.verify_coherent_predecessor(path, {**live, field: "different"})

    def test_incomplete_success_or_mutating_recovery_rejected(self):
        for field in ("success", "admissionResumed", "gateCleanupVerified", "sourceRowsUnchanged",
                      "customerFilesUnchanged", "existingSecretsPreserved", "onlyRevisionEnvironmentChanged",
                      "caddyConfigurationUnchanged", "phoneGatewayUnchanged", "phoneProxyUnchanged"):
            with self.subTest(field=field):
                path, live = self.upgraded()
                self.rewrite(path / "deployment-result.json", lambda d: d.update({field: False}))
                with self.assertRaises(RuntimeError): mod.verify_coherent_predecessor(path, live)
        for field, value in (("normalCoherentUpgrade", False), ("fixtureMutation", True),
                             ("databaseReplacedOrRestored", True), ("allSourceRowsPreservedAcrossStop", False)):
            with self.subTest(field=field):
                path, live = self.upgraded()
                self.rewrite(path / "deployment-result.json", lambda d: d["accountRecovery"].update({field: value}))
                with self.assertRaises(RuntimeError): mod.verify_coherent_predecessor(path, live)

    def test_mutated_manifest_bundle_and_reviewed_operator_rejected(self):
        for name in ("release.json", "integrated-release.tgz", "upgrade-coherent-activity.py", "phone-proxy-manifest.json"):
            with self.subTest(name=name):
                path, live = self.upgraded()
                file = path / name
                file.write_bytes(file.read_bytes() + b" ")
                with self.assertRaises(RuntimeError): mod.verify_coherent_predecessor(path, live)

    def test_exact_qualification_and_database_identity_required(self):
        mutations = [
            ("qualification.json", lambda d: d.update(productionDataMounted=True)),
            ("qualification.json", lambda d: d.update(productionChanged=True)),
            ("qualification.json", lambda d: d.update(image="sha256:" + "f" * 64)),
            ("qualification.json", lambda d: d["upgrade"].update(postStartupExternalRevocationVerified=False)),
            ("qualification.json", lambda d: d["upgrade"].update(priorDeploymentReceiptSha256="wrong")),
            ("coherent-account-preflight.json", lambda d: d.update(fixtureMutation=True)),
            ("coherent-candidate-inodes.json", lambda d: d.update(namedMainInodesPreserved=False)),
        ]
        for name, mutation in mutations:
            with self.subTest(name=name):
                path, live = self.upgraded()
                self.rewrite(path / name, mutation)
                with self.assertRaises(RuntimeError): mod.verify_coherent_predecessor(path, live)

    def test_changed_prior_receipt_is_not_adopted(self):
        prior = self.upgraded()
        path, live = self.upgraded(prior)
        self.rewrite(prior[0] / "deployment-result.json", lambda d: d.update(unexpectedNewField=True))
        with self.assertRaisesRegex(RuntimeError, "chain bindings"): mod.verify_coherent_predecessor(path, live)

    def test_cyclic_provenance_rejected_without_recursing_forever(self):
        path, live = self.upgraded()
        self.rewrite(path / "activity-upgrade.json", lambda d: d.update(fixtureRoot=str(path)))
        digest = mod.sha((path / "activity-upgrade.json").read_bytes())
        self.rewrite(path / "qualification.json", lambda d: d["upgrade"].update(planSha256=digest))
        with self.assertRaisesRegex(RuntimeError, "cyclic"): mod.verify_coherent_predecessor(path, live)

    def test_invalid_existing_cleanup_state_never_falls_through(self):
        path, live = self.upgraded()
        mod.activity.private_write(path / "production-fixture-state.private.json", {"state": "unverified"})
        with self.assertRaises(RuntimeError): mod.verify_coherent_predecessor(path, live)

    def test_public_or_symlinked_receipt_and_mutable_operator_rejected(self):
        for mode in ("public", "symlink", "operator"):
            with self.subTest(mode=mode):
                path, live = self.upgraded()
                receipt = path / "deployment-result.json"
                if mode == "public": receipt.chmod(0o644)
                elif mode == "symlink":
                    original = path / "copied.private.json"
                    receipt.rename(original)
                    receipt.symlink_to(original)
                else: (path / "upgrade-coherent-activity.py").chmod(0o622)
                with self.assertRaises(RuntimeError): mod.verify_coherent_predecessor(path, live)

if __name__=="__main__":unittest.main()
