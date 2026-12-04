"""Synthetic proxy startup safety tests; never contact Docker or production."""
import copy
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location("phone_proxy_stage", Path(__file__).with_name("stage-phone-proxy.py"))
stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage)
helper = stage.load(Path(__file__).with_name("deploy-activity.py"), "phone_stage_test_common")
MANIFEST = json.loads((Path(__file__).parents[2] / "deploy/activity/phone-proxy-manifest.json").read_text())
SECRET = "synthetic-existing-route-credential-0000000000"
INTERNAL = "synthetic-distinct-internal-credential-0000000"


def gateway():
    return {"Id": stage.GATEWAY, "Image": stage.IMAGE, "State": {"Running": True},
            "Config": {"Labels": {"org.opencontainers.image.revision": stage.GATEWAY_REVISION}},
            "Mounts": [{"Destination": "/app/phone-gateway/tada-pilot-gateway.cjs", "Type": "bind", "RW": False,
                        "Source": "/opt/tadazz-phone-gateway/releases/" + stage.GATEWAY_REVISION + "/tada-pilot-gateway.cjs"}]}


def candidate(values):
    return {"Id": "b" * 64, "Image": stage.IMAGE, "Name": "/" + stage.NAME,
            "State": {"Running": True, "Pid": 123},
            "Config": {"Labels": {"com.tadazz.release.transaction": "ours", "com.tadazz.phone.activity.artifact": stage.ARTIFACT},
                       "User": "1000:1000", "Entrypoint": ["node"], "Cmd": ["/app/phone-gateway/tada-activity-proxy.cjs"],
                       "Env": ["PATH=/usr/bin"] + [key + "=" + value for key, value in values.items()]},
            "HostConfig": {"NetworkMode": "host", "ReadonlyRootfs": True, "CapDrop": ["ALL"],
                           "SecurityOpt": ["no-new-privileges=true"], "Memory": 268435456, "PidsLimit": 64,
                           "RestartPolicy": {"Name": "unless-stopped"}, "Privileged": False},
            "Mounts": [{"Destination": "/app/phone-gateway/" + name, "Source": str(stage.RELEASE / name), "Type": "bind", "RW": False}
                       for name in stage.SOURCE_FILES]}


class PhoneProxyStageTests(unittest.TestCase):
    def test_manifest_requires_exact_artifact_and_full_honest_readiness(self):
        stage.validate_manifest(MANIFEST)
        for mutate in [lambda value: value["runtime"].update(readOnly=False),
                       lambda value: value["status"]["required"].update(activeCalls=0),
                       lambda value: value["files"][0].update(sha256="0" * 64),
                       lambda value: value["originalGateway"].update(containerId="a" * 64)]:
            value = copy.deepcopy(MANIFEST)
            mutate(value)
            with self.assertRaises(RuntimeError): stage.validate_manifest(value)

    def test_gateway_identity_and_readonly_source_are_required(self):
        expected = Path("/opt/tadazz-phone-gateway/releases") / stage.GATEWAY_REVISION / "tada-pilot-gateway.cjs"
        self.assertEqual(stage.source_from_gateway(gateway()), expected)
        value = gateway()
        value["Mounts"][0]["RW"] = True
        with self.assertRaises(RuntimeError): stage.source_from_gateway(value)
        value = gateway()
        value["Id"] = "a" * 64
        with self.assertRaises(RuntimeError): stage.source_from_gateway(value)

    def test_gateway_parent_directory_mount_resolves_only_the_reviewed_file(self):
        value = gateway()
        value["Mounts"][0].update(Destination="/app/phone-gateway", Source="/opt/tadazz-phone-gateway/releases/" + stage.GATEWAY_REVISION)
        self.assertEqual(stage.source_from_gateway(value).name, "tada-pilot-gateway.cjs")
        value["Mounts"].append(dict(value["Mounts"][0]))
        with self.assertRaises(RuntimeError): stage.source_from_gateway(value)

    def test_only_existing_phone_credentials_and_callback_are_copied(self):
        values = stage.proxy_environment(["TADA_PILOT_SECRET=" + SECRET, "TADA_PILOT_INTERNAL_SECRET=" + INTERNAL,
            "TADA_RAZZIA_API_URL=http://127.0.0.1:3000/api/games/pilot-phone", "UNRELATED_BILLING_SECRET=never-copy"])
        self.assertEqual(values["TADA_PILOT_SECRET"], SECRET)
        self.assertEqual(values["TADA_PILOT_INTERNAL_SECRET"], INTERNAL)
        self.assertNotIn("UNRELATED_BILLING_SECRET", values)
        self.assertEqual(values["TADAZZ_ACTIVITY_PROXY_REVISION"], stage.ARTIFACT)

    def test_identical_legacy_port_duplicate_is_unambiguous_and_is_not_copied(self):
        values = stage.proxy_environment(["TADA_PILOT_SECRET=" + SECRET,
            "TADA_RAZZIA_API_URL=http://127.0.0.1:3000/api/games/pilot-phone",
            "TADA_PILOT_PORT=38991", "TADA_PILOT_PORT=38991"])
        self.assertNotIn("TADA_PILOT_PORT", values)
        self.assertEqual(values["TADAZZ_ACTIVITY_PROXY_PORT"], "38992")

    def test_newline_conflicting_duplicate_or_wrong_callback_is_rejected_without_echoing_value(self):
        valid = ["TADA_PILOT_SECRET=" + SECRET, "TADA_RAZZIA_API_URL=http://127.0.0.1:3000/api/games/pilot-phone"]
        for values in [valid + ["TADA_PILOT_SECRET=foreign"],
                       ["TADA_PILOT_SECRET=" + SECRET + "\nINJECTED=true", valid[1]],
                       [valid[0], "TADA_RAZZIA_API_URL=http://example.invalid/capture"]]:
            with self.assertRaises(RuntimeError) as raised: stage.proxy_environment(values)
            self.assertNotIn(SECRET, str(raised.exception))

    def test_occupied_ipv4_or_ipv6_listener_is_rejected(self):
        header = "sl local_address rem_address st\n"
        port = format(38992, "04X")
        for address in ["0100007F", "00000000000000000000000000000000"]:
            with self.assertRaises(RuntimeError):
                stage.listener_free(38992, [header + "0: " + address + ":" + port + " 00000000:0000 0A\n"])
        stage.listener_free(38992, [header + "0: 0100007F:" + port + " 00000000:0000 06\n"])

    def test_candidate_isolation_and_exact_environment_must_match(self):
        values = stage.proxy_environment(["TADA_PILOT_SECRET=" + SECRET,
            "TADA_RAZZIA_API_URL=http://127.0.0.1:3000/api/games/pilot-phone"])
        value = candidate(values)
        stage.verify_created_config(value, ["PATH=/usr/bin"], values, "ours")
        for mutate in [lambda c: c["HostConfig"].update(Privileged=True),
                       lambda c: c["Mounts"][0].update(RW=True),
                       lambda c: c["Config"]["Env"].append("EXTRA_SECRET=foreign"),
                       lambda c: c["Config"].update(User="0:0")]:
            changed = copy.deepcopy(value)
            mutate(changed)
            with self.assertRaises(RuntimeError): stage.verify_created_config(changed, ["PATH=/usr/bin"], values, "ours")

    def test_foreign_container_never_counts_as_owned(self):
        value = candidate({})
        value["Config"]["Labels"]["com.tadazz.release.transaction"] = "foreign"
        with self.assertRaises(RuntimeError): stage.owned_container(value, "ours")

    def test_readiness_checks_owned_socket_and_emits_only_safe_status(self):
        value = candidate({})
        ops = SimpleNamespace(inspect=Mock(return_value=value))
        common = SimpleNamespace(verify_owned_loopback_listener=Mock())
        body = {**MANIFEST["status"]["required"], "inFlightRequests": 0, "trackedCallObservations": 0,
                "privateUnknownField": SECRET}
        with patch.object(stage.urllib.request, "urlopen", return_value=io.BytesIO(json.dumps(body).encode())):
            result = stage.ready(ops, common, value["Id"], "ours", INTERNAL, MANIFEST["status"]["required"], timeout=.01)
        common.verify_owned_loopback_listener.assert_called_once_with(123, 38992)
        self.assertIsNone(result["activeCalls"])
        self.assertNotIn(SECRET, json.dumps(result))

    def test_zero_call_guess_or_unavailable_upstream_cannot_pass_readiness(self):
        value = candidate({})
        ops = SimpleNamespace(inspect=Mock(return_value=value))
        common = SimpleNamespace(verify_owned_loopback_listener=Mock())
        for changed in [{"activeCalls": 0}, {"upstreamAvailable": False}]:
            body = {**MANIFEST["status"]["required"], **changed}
            with patch.object(stage.urllib.request, "urlopen", side_effect=lambda *args, **kwargs: io.BytesIO(json.dumps(body).encode())):
                with self.assertRaisesRegex(RuntimeError, "readiness"):
                    stage.ready(ops, common, value["Id"], "ours", INTERNAL, MANIFEST["status"]["required"], timeout=.01)

    @unittest.skipUnless(os.geteuid() == 0, "Root-owned staging permission fixture")
    def test_new_public_code_directory_has_exact_mode_under_private_operator_umask(self):
        with tempfile.TemporaryDirectory(prefix="phone-directory-fixture-") as directory:
            root = Path(directory)
            previous = os.umask(0o077)
            try:
                code = root / "new-public-code"
                stage.ensure_directory(code, 0o755)
                self.assertEqual(code.stat().st_mode & 0o777, 0o755)
                foreign = root / "existing-private"
                foreign.mkdir(mode=0o700)
                with self.assertRaises(RuntimeError): stage.ensure_directory(foreign, 0o755)
                self.assertEqual(foreign.stat().st_mode & 0o777, 0o700)
            finally:
                os.umask(previous)

    @unittest.skipUnless(os.geteuid() == 0, "Root-owned staging permission fixture")
    def test_private_and_immutable_files_are_never_overwritten(self):
        with tempfile.TemporaryDirectory(prefix="phone-stage-fixture-") as directory:
            root = Path(directory)
            code = root / "proxy.cjs"
            private = root / "proxy.env"
            stage.install_file(code, b"synthetic-code", 0o644, helper)
            stage.install_file(private, b"FAKE_SECRET=synthetic-only\n", 0o600, helper)
            self.assertEqual(code.stat().st_mode & 0o777, 0o644)
            self.assertEqual(private.stat().st_mode & 0o777, 0o600)
            stage.install_file(code, b"synthetic-code", 0o644, helper)
            with self.assertRaises(RuntimeError): stage.install_file(code, b"replacement", 0o644, helper)
            self.assertEqual(code.read_bytes(), b"synthetic-code")

    def test_routed_proxy_is_detected_before_cleanup(self):
        route = {"apps": {"http": {"handlers": [{"handler": "reverse_proxy", "upstreams": [{"dial": "127.0.0.1:38992"}]}]}}}
        self.assertTrue(stage.caddy_contains_proxy(route))
        self.assertFalse(stage.caddy_contains_proxy({"handler": "reverse_proxy", "upstreams": [{"dial": "127.0.0.1:38991"}]}))


if __name__ == "__main__":
    unittest.main()
