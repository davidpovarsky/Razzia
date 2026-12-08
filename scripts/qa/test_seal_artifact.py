"""Real OpenSSL controls for the authenticated artifact upload boundary."""

import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from unittest import mock

import seal_artifact as seal


class ArtifactSealingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.keys = tempfile.TemporaryDirectory(prefix="tql-synthetic-cms-keys-")
        cls.key_root = Path(cls.keys.name)
        cls.certificates = []
        cls.private_keys = []
        for index in range(2):
            key = cls.key_root / f"synthetic-{index}.key.pem"
            certificate = cls.key_root / f"synthetic-{index}.cert.pem"
            subprocess.run([
                "openssl", "req", "-x509", "-newkey", "rsa:3072", "-nodes",
                "-keyout", str(key), "-out", str(certificate), "-days", "1",
                "-subj", f"/CN=TQL ephemeral synthetic test recipient {index}/",
            ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
            cls.private_keys.append(key)
            cls.certificates.append(certificate)
        cls.certificate = cls.certificates[0]
        cls.fingerprint = hashlib.sha256(
            seal.openssl(["x509", "-in", str(cls.certificate), "-outform", "DER"])
        ).hexdigest()

    @classmethod
    def tearDownClass(cls):
        cls.keys.cleanup()

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tql-seal-control-")
        self.root = Path(self.temp.name)
        self.workspace = self.root / "workspace"
        self.runner_temp = self.root / "runner-temp"
        self.workspace.mkdir()
        self.runner_temp.mkdir()
        self.original = self.workspace / "evidence" / "original.bin"
        self.original.parent.mkdir()
        self.data = os.urandom(16384) + b"\x00TQL_PRIVATE_SYNTHETIC_MARKER\r\n"
        self.original.write_bytes(self.data)
        self.source_commit = "a" * 40

    def tearDown(self):
        self.temp.cleanup()

    def capture(self, patterns="evidence", **kwargs):
        return seal.seal(
            patterns, self.workspace, self.runner_temp, self.certificate,
            self.fingerprint, self.source_commit, **kwargs,
        )

    def decrypt(self, encrypted, key_index=0):
        restored = self.root / f"restored-{key_index}.tar.gz"
        result = subprocess.run([
            "openssl", "cms", "-decrypt", "-binary", "-inform", "DER",
            "-in", str(encrypted), "-recip", str(self.certificates[key_index]),
            "-inkey", str(self.private_keys[key_index]), "-out", str(restored),
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        return result.returncode, restored

    def assert_no_upload(self):
        base = self.runner_temp / "tql-sealed-artifacts"
        self.assertFalse(base.exists() and list(base.iterdir()))
        self.assertEqual(list(self.runner_temp.glob("tql-original-archive-*")), [])
        self.assertEqual(self.original.read_bytes(), self.data)

    def test_roundtrip_preserves_original_binary_and_internal_hashes(self):
        output, receipt = self.capture(no_files="error")
        self.assertEqual({x.name for x in output.iterdir()}, seal.PUBLIC_FILES)
        self.assertEqual(receipt["fileCount"], 1)
        self.assertEqual(receipt["encryption"], seal.ALGORITHMS)
        code, restored = self.decrypt(output / "evidence.cms")
        self.assertEqual(code, 0)
        self.assertEqual(seal.digest(restored), receipt["archiveSha256"])
        with tarfile.open(restored, "r:gz") as archive:
            self.assertEqual(
                archive.extractfile("workspace/evidence/original.bin").read(), self.data
            )
            manifest = json.load(archive.extractfile("TQL-ORIGINAL-FILES.json"))
        self.assertEqual(manifest["sourceCommit"], self.source_commit)
        self.assertEqual(manifest["files"][0]["sha256"], hashlib.sha256(self.data).hexdigest())
        self.assertEqual(manifest["files"][0]["bytes"], len(self.data))
        self.assertEqual(self.original.read_bytes(), self.data)
        self.assertEqual(list(self.runner_temp.glob("tql-original-archive-*")), [])
        for path in output.iterdir():
            self.assertNotIn(b"TQL_PRIVATE_SYNTHETIC_MARKER", path.read_bytes())

    def test_wrong_recipient_private_key_cannot_decrypt(self):
        output, _ = self.capture()
        code, _ = self.decrypt(output / "evidence.cms", key_index=1)
        self.assertNotEqual(code, 0)

    def test_ciphertext_bit_corruption_fails_authenticated_decryption(self):
        output, _ = self.capture()
        envelope = output / "evidence.cms"
        data = bytearray(envelope.read_bytes())
        # This bounded fixture is parsed by OpenSSL independently of the upload
        # header guard. BER streams contain chunk headers at arbitrary offsets.
        structure = seal.openssl([
            "asn1parse", "-inform", "DER", "-in", str(envelope), "-dlimit", "1",
        ]).decode("ascii")
        algorithm = re.search(
            r"^\s*\d+:d=(\d+)\s+hl=\d+\s+l=\s*\d+\s+prim:\s+OBJECT\s+:aes-256-gcm$",
            structure, re.MULTILINE,
        )
        self.assertIsNotNone(algorithm)
        depth = int(algorithm[1])
        # encryptedContent is the [0] sibling of the GCM AlgorithmIdentifier;
        # the following primitive OCTET STRING is its first ciphertext chunk.
        chunk = re.search(
            rf"^\s*\d+:d={depth - 1}\s+hl=\d+\s+l=\s*inf\s+cons:\s+cont \[\s*0\s*\]\s*\n"
            rf"\s*(\d+):d={depth}\s+hl=(\d+)\s+l=\s*(\d+)\s+prim:\s+OCTET STRING",
            structure[algorithm.end():], re.MULTILINE,
        )
        self.assertIsNotNone(chunk)
        offset, header_bytes, content_bytes = map(int, chunk.groups())
        self.assertGreater(content_bytes, 0)
        position = offset + header_bytes + content_bytes // 2
        self.assertLess(position, len(data))
        data[position] ^= 1
        corrupted = self.root / "corrupted.cms"
        corrupted.write_bytes(data)
        # OpenSSL parses this small control: failure below tests the GCM tag.
        seal.openssl(["cms", "-cmsout", "-noout", "-inform", "DER", "-in", str(corrupted)])
        seal.validate_envelope_header(corrupted)
        code, _ = self.decrypt(corrupted)
        self.assertNotEqual(code, 0)

    def test_repeated_sealing_uses_distinct_envelopes(self):
        first, _ = self.capture()
        second, _ = self.capture()
        self.assertNotEqual(
            (first / "evidence.cms").read_bytes(), (second / "evidence.cms").read_bytes()
        )

    def test_wrong_pinned_certificate_fails_without_upload(self):
        with self.assertRaises(seal.SealError):
            seal.seal(
                "evidence", self.workspace, self.runner_temp, self.certificate,
                "0" * 64, self.source_commit,
            )
        self.assert_no_upload()

    def test_globs_overlap_and_hidden_files_preserve_existing_selection(self):
        (self.original.parent / "second.txt").write_bytes(b"second synthetic file")
        (self.original.parent / ".hidden").write_bytes(b"original upload excluded hidden files")
        files = seal.select_files(
            "evidence\nevidence/*.bin", self.workspace, self.runner_temp
        )
        self.assertEqual(len(files), 2)
        self.assertEqual(len(set(files)), 2)
        output, receipt = self.capture("evidence\nevidence/*.bin")
        self.assertEqual(receipt["fileCount"], 2)
        self.assertIsNotNone(output)

    def test_empty_input_policies_preserve_error_warn_and_ignore(self):
        for policy in ("warn", "ignore"):
            with self.subTest(policy=policy):
                self.assertEqual(self.capture("missing/*", no_files=policy), (None, None))
        with self.assertRaises(seal.SealError):
            self.capture("missing/*", no_files="error")
        self.assert_no_upload()

    def test_external_input_and_parent_symlink_are_rejected(self):
        external = self.root / "external.txt"
        external.write_bytes(b"must not be selected")
        with self.assertRaises(seal.SealError):
            self.capture(str(external))
        (self.workspace / "linked-parent").symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(seal.SealError):
            self.capture("linked-parent/external.txt")
        self.assert_no_upload()

    def test_symlink_input_is_rejected(self):
        (self.original.parent / "linked.bin").symlink_to(self.original)
        with self.assertRaises(seal.SealError):
            self.capture()
        self.assert_no_upload()

    def test_source_mutation_during_capture_fails_without_upload(self):
        original_addfile = tarfile.TarFile.addfile

        def mutate_after_copy(target, info, fileobj=None):
            original_addfile(target, info, fileobj)
            if info.name.endswith("original.bin"):
                self.original.write_bytes(self.data + b"changed during capture")

        with mock.patch.object(tarfile.TarFile, "addfile", new=mutate_after_copy):
            with self.assertRaises(seal.SealError):
                self.capture()
        self.original.write_bytes(self.data)
        self.assert_no_upload()

    def test_openssl_error_fails_without_upload(self):
        original_openssl = seal.openssl

        def fail_encrypt(args):
            if args[:2] == ["cms", "-encrypt"]:
                raise seal.SealError("isolated expected encryption fault")
            return original_openssl(args)

        with mock.patch.object(seal, "openssl", side_effect=fail_encrypt):
            with self.assertRaises(seal.SealError):
                self.capture()
        self.assert_no_upload()

    def test_false_success_plaintext_copy_is_rejected_before_upload(self):
        original_openssl = seal.openssl

        def copy_plaintext_instead_of_encrypt(args):
            if args[:2] == ["cms", "-encrypt"]:
                shutil.copyfile(args[args.index("-in") + 1], args[args.index("-out") + 1])
                return b""
            return original_openssl(args)

        with mock.patch.object(seal, "openssl", side_effect=copy_plaintext_instead_of_encrypt):
            with self.assertRaises(seal.SealError):
                self.capture()
        self.assert_no_upload()

    def test_upload_guard_rejects_extra_plaintext_and_symlink(self):
        output, _ = self.capture()
        extra = output / "original.txt"
        extra.write_bytes(b"must never upload")
        with self.assertRaises(seal.SealError):
            seal.validate_upload(output, self.certificate, self.fingerprint)
        extra.unlink()
        (output / "evidence.cms").unlink()
        (output / "evidence.cms").symlink_to(self.original)
        with self.assertRaises(seal.SealError):
            seal.validate_upload(output, self.certificate, self.fingerprint)

    def test_upload_guard_rejects_modified_ciphertext_and_extra_receipt_fields(self):
        output, _ = self.capture()
        encrypted = output / "evidence.cms"
        original = encrypted.read_bytes()
        encrypted.write_bytes(original + b"changed")
        with self.assertRaises(seal.SealError):
            seal.validate_upload(output, self.certificate, self.fingerprint)
        encrypted.write_bytes(original)
        path = output / "receipt.json"
        receipt = json.loads(path.read_text())
        receipt["rawOriginalContent"] = "must not enter a public receipt"
        path.write_text(json.dumps(receipt))
        with self.assertRaises(seal.SealError):
            seal.validate_upload(output, self.certificate, self.fingerprint)

    def test_header_guard_rejects_nonapproved_openssl_profiles(self):
        variants = {
            "aes128": ["-aes-128-gcm", "rsa_oaep_md:sha256", "rsa_mgf1_md:sha256"],
            "cbc": ["-aes-256-cbc", "rsa_oaep_md:sha256", "rsa_mgf1_md:sha256"],
            "oaep-sha1": ["-aes-256-gcm", "rsa_oaep_md:sha1", "rsa_mgf1_md:sha256"],
            "mgf1-sha1": ["-aes-256-gcm", "rsa_oaep_md:sha256", "rsa_mgf1_md:sha1"],
        }
        for name, (cipher, oaep, mgf) in variants.items():
            with self.subTest(profile=name):
                output = self.root / (name + ".cms")
                seal.openssl([
                    "cms", "-encrypt", "-binary", "-stream", cipher,
                    "-in", str(self.original), "-out", str(output), "-outform", "DER",
                    "-recip", str(self.certificate), "-keyopt", "rsa_padding_mode:oaep",
                    "-keyopt", oaep, "-keyopt", mgf,
                ])
                with self.assertRaises(seal.SealError):
                    seal.validate_envelope_header(output)

    def test_header_guard_rejects_truncated_authenticated_trailer(self):
        output, _ = self.capture()
        original = (output / "evidence.cms").read_bytes()
        for missing_bytes in (1, 6, 16, 28):
            with self.subTest(missing_bytes=missing_bytes):
                truncated = self.root / "truncated.cms"
                truncated.write_bytes(original[:-missing_bytes])
                with self.assertRaises(seal.SealError):
                    seal.validate_envelope_header(truncated)

    def test_cli_false_success_plaintext_fault_sets_no_upload_output(self):
        subprocess.run(
            ["git", "init", "--quiet", str(self.workspace)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True,
        )
        subprocess.run(
            ["git", "-c", "user.name=TQL synthetic fixture", "-c",
             "user.email=fixture@example.invalid", "commit", "--allow-empty",
             "--quiet", "-m", "synthetic fixture"],
            cwd=self.workspace, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, check=True,
        )
        fingerprint_file = self.root / "fingerprint.sha256"
        fingerprint_file.write_text(self.fingerprint + "\n")
        github_output = self.root / "github-output"
        github_output.write_text("")
        original_openssl = seal.openssl

        def copy_plaintext_instead_of_encrypt(args):
            if args[:2] == ["cms", "-encrypt"]:
                shutil.copyfile(args[args.index("-in") + 1], args[args.index("-out") + 1])
                return b""
            return original_openssl(args)

        environment = {
            "GITHUB_WORKSPACE": str(self.workspace),
            "RUNNER_TEMP": str(self.runner_temp),
            "GITHUB_OUTPUT": str(github_output),
            "TQL_ARTIFACT_PATHS": "evidence",
            "TQL_ARTIFACT_NO_FILES": "error",
        }
        argv = ["seal_artifact.py", "seal", "--certificate", str(self.certificate),
                "--fingerprint-file", str(fingerprint_file)]
        with (
            mock.patch.dict(os.environ, environment),
            mock.patch.object(seal.sys, "argv", argv),
            mock.patch.object(seal, "openssl", side_effect=copy_plaintext_instead_of_encrypt),
            mock.patch.object(seal.sys, "stderr", io.StringIO()),
        ):
            self.assertEqual(seal.main(), 1)
        self.assertEqual(github_output.read_text(), "")
        self.assert_no_upload()

    def test_new_staging_directory_below_setgid_parent_has_exact_private_mode(self):
        self.runner_temp.chmod(0o2700)
        output, _ = self.capture()
        self.assertEqual(
            seal.stat.S_IMODE((self.runner_temp / "tql-sealed-artifacts").stat().st_mode),
            0o700,
        )
        self.assertIsNotNone(output)


    def test_unsafe_existing_staging_directory_is_not_repaired_or_used(self):
        base = self.runner_temp / "tql-sealed-artifacts"
        base.mkdir()
        base.chmod(0o777)
        with self.assertRaises(seal.SealError):
            self.capture()
        self.assertEqual(seal.stat.S_IMODE(base.stat().st_mode), 0o777)
        self.assertEqual(list(base.iterdir()), [])


    def test_all_current_ci_uploads_use_sealing_and_explicit_success_guards(self):
        repository = Path(__file__).resolve().parents[2]
        workflow = (repository / ".github/workflows/ci.yml").read_text()
        action = (repository / ".github/actions/seal-artifact/action.yml").read_text()
        self.assertNotIn("uses: actions/upload-artifact@", workflow)
        self.assertEqual(workflow.count("uses: ./.github/actions/seal-artifact"), 13)
        self.assertEqual(action.count("uses: actions/upload-artifact@"), 1)
        self.assertIn("steps.guard.outcome == 'success'", action)
        self.assertIn("steps.seal.outcome == 'success'", action)
        self.assertIn("steps.seal.outputs.sealed == 'true'", action)
        self.assertIn("path: ${{ steps.seal.outputs.upload-dir }}", action)
        self.assertNotIn("continue-on-error", action)


if __name__ == "__main__":
    unittest.main()
