import json
import os
from pathlib import Path
import tempfile
import unittest
import prepare


class PreparationTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tadazz-sip-stage-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name) / "installed"
        self.bundle = Path(self.temporary.name) / "bundle"
        self.stage = Path(self.temporary.name) / "stage"
        (self.bundle / "payload").mkdir(parents=True)
        self.manifest = {"sourceCommit": prepare.SOURCE, "baselineCommit": prepare.BASE,
                         "payload": {}, "classicSha256": prepare.digest(b"classic source\n")}
        for name, target in prepare.TARGETS.items():
            data = b"existing-" + name.encode() + b"\n"
            if name == "dialplan":
                data = b"[tadazz-aa-inbound]\nexten => +442079460001,1," + prepare.OLD_AGI + b"\n"
            self.write(target, data)
            if name != "dialplan":
                payload = b"reviewed-" + name.encode() + b"\n"
                (self.bundle / "payload" / name).write_bytes(payload)
                self.manifest["payload"][name] = {
                    "beforeSha256": prepare.digest(data), "sha256": prepare.digest(payload)}
        values = {"classic": b"classic source\n", "managed": b"fastagi\n",
                  "host": b"TADA_AA_ASTERISK_UID=5101\nTADA_AA_ADAPTER_UID=5102\nTADA_AA_FASTAGI_UID=5103\n",
                  "modules": b"[modules]\nrequire => func_env.so\n"}
        for name, target in prepare.DEPENDENCIES.items():
            self.write(target, values.get(name, b"unchanged fixture configuration\n"))
        for target in prepare.KEYS:
            self.write(target, b"fixture-key-not-a-real-secret\n")
        (self.bundle / "manifest.json").write_text(json.dumps(self.manifest))

    def path(self, target):
        return self.root / target.lstrip("/")

    def write(self, target, data):
        path = self.path(target)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        path.chmod(0o600)

    def create(self):
        return prepare.prepare(self.bundle, self.stage, self.root)

    def test_stages_only_three_files_preserving_did_and_originals(self):
        plan = self.create()
        self.assertEqual(set(plan["before"]), {"gateway", "firewall", "dialplan"})
        self.assertEqual((self.stage.stat().st_mode & 0o777), 0o700)
        original = self.path(prepare.TARGETS["dialplan"]).read_bytes()
        self.assertEqual((self.stage / "before/dialplan").read_bytes(), original)
        rendered = (self.stage / "after/dialplan").read_bytes()
        self.assertIn(b"+442079460001", rendered)
        self.assertNotIn(prepare.ENV_EXPRESSION, rendered)
        self.assertEqual(rendered, original.replace(prepare.OLD_AGI, prepare.NEW_AGI))
        self.assertNotIn(b"fixture-key-not-a-real-secret", (self.stage / "plan.json").read_bytes())
        prepare.verify(self.stage, "before", self.root)

    def test_verifies_after_install_and_rollback_without_credentials_or_dependency_changes(self):
        self.create()
        for name, target in prepare.TARGETS.items():
            self.path(target).write_bytes((self.stage / "after" / name).read_bytes())
        prepare.verify(self.stage, "after", self.root)
        for name, target in prepare.TARGETS.items():
            self.path(target).write_bytes((self.stage / "before" / name).read_bytes())
        prepare.verify(self.stage, "before", self.root)

    def test_rejects_unknown_installed_gateway_before_creating_stage(self):
        self.path(prepare.TARGETS["gateway"]).write_bytes(b"unreviewed source")
        with self.assertRaisesRegex(ValueError, "Unknown installed baseline"):
            self.create()
        self.assertFalse(self.stage.exists())

    def test_rejects_tampered_payload(self):
        (self.bundle / "payload/firewall").write_bytes(b"tampered")
        with self.assertRaisesRegex(ValueError, "Payload checksum"):
            self.create()
        self.assertFalse(self.stage.exists())

    def test_rejects_symlink_installed_dialplan(self):
        path = self.path(prepare.TARGETS["dialplan"])
        original = path.with_suffix(".original")
        path.rename(original)
        path.symlink_to(original)
        with self.assertRaisesRegex(ValueError, "regular file"):
            self.create()

    def test_does_not_overwrite_an_existing_stage(self):
        self.stage.mkdir()
        (self.stage / "keep").write_bytes(b"previous evidence")
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.create()
        self.assertEqual((self.stage / "keep").read_bytes(), b"previous evidence")

    def test_rejects_multiple_agi_targets(self):
        path = self.path(prepare.TARGETS["dialplan"])
        path.write_bytes(path.read_bytes() + prepare.OLD_AGI)
        with self.assertRaisesRegex(ValueError, "exactly one"):
            self.create()

    def test_preserves_already_argument_free_dialplan(self):
        path = self.path(prepare.TARGETS["dialplan"])
        path.write_bytes(path.read_bytes().replace(prepare.OLD_AGI, prepare.NEW_AGI))
        self.create()
        self.assertEqual((self.stage / "after/dialplan").read_bytes(), path.read_bytes())

    def test_rejects_wrong_classic_or_module_contract(self):
        self.path(prepare.DEPENDENCIES["classic"]).write_bytes(b"unreviewed dependency")
        with self.assertRaisesRegex(ValueError, "classic AGI"):
            self.create()
        self.write(prepare.DEPENDENCIES["classic"], b"classic source\n")
        self.write(prepare.DEPENDENCIES["modules"], b"[modules]\n")
        with self.assertRaisesRegex(ValueError, "ENV module"):
            self.create()

    def test_detects_credential_metadata_and_configuration_drift(self):
        self.create()
        self.path(prepare.KEYS[0]).write_bytes(b"fixture-key-changed")
        with self.assertRaisesRegex(ValueError, "Credential metadata"):
            prepare.verify(self.stage, "before", self.root)

    def test_detects_source_or_backup_drift(self):
        self.create()
        (self.stage / "before/gateway").write_bytes(b"tampered backup")
        with self.assertRaisesRegex(ValueError, "Staged file checksum"):
            prepare.verify(self.stage, "before", self.root)


if __name__ == "__main__":
    unittest.main()
