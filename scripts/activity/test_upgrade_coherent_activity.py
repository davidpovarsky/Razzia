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

if __name__=="__main__":unittest.main()
