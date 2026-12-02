#!/usr/bin/env python3
"""Run the dedicated Studio iPad Simulator WKWebView acceptance recipe.

All machine, candidate, certificate and device values come from one external
configuration file. This command does not create, boot or stop simulators.
"""
import argparse
import datetime
import hashlib
import json
import os
import pathlib
import plistlib
import re
import signal
import ssl
import subprocess
import time
import traceback
import urllib.parse
import urllib.request

parser = argparse.ArgumentParser()
parser.add_argument("--config", type=pathlib.Path, required=True)
args = parser.parse_args()
source = pathlib.Path(__file__).resolve().parent
config = json.loads(args.config.read_text())
url = urllib.parse.urlsplit(config["url"])
assert (url.scheme == "https" and url.hostname == "127.0.0.1"
        and url.port and url.username is None and url.password is None
        and url.path == "/" and not url.query and not url.fragment), (
    "Only an explicitly configured loopback HTTPS guest-entry origin is allowed"
)
assert re.fullmatch(r"[0-9a-f]{40}", config["sourceCommit"])
assert re.fullmatch(r"[0-9a-f]{64}", config["indexSha256"])
assert re.fullmatch(r"[0-9a-f]{64}", config["certificateSha256"])
assert re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,79}", config["runID"])
assert config["uiLanguage"] in ("he", "en")
device = config["simulatorUDID"]
assert re.fullmatch(r"[0-9A-Fa-f-]{36}", device)
certificate = pathlib.Path(config["certificatePath"])
output_root = pathlib.Path(config["outputRoot"])
derived_data = pathlib.Path(config["derivedDataPath"])
for path in (certificate, output_root, derived_data):
    assert path.is_absolute(), "Certificate and artifact paths must be absolute"
    assert not path.is_relative_to(source), "Keep run artifacts and local config outside source"
certificate_bytes = certificate.read_bytes()
assert hashlib.sha256(certificate_bytes).hexdigest() == config["certificateSha256"]
leaf_der = ssl.PEM_cert_to_DER_cert(certificate_bytes.decode("ascii"))
leaf_sha = hashlib.sha256(leaf_der).hexdigest()
device_list = json.loads(subprocess.run(
    ["xcrun", "simctl", "list", "devices", "available", "-j"],
    check=True, capture_output=True, text=True, timeout=20,
).stdout)
observed_device = next(
    (item for group in device_list["devices"].values() for item in group
     if item["udid"] == device), None,
)
assert observed_device and observed_device["name"] == config["simulatorName"]
assert observed_device["state"] == "Booted", "The designated task device must already be booted"
out = output_root / config["runID"]
out.mkdir(mode=0o700, parents=True, exist_ok=False)
receipt = {
    "schema": "studio-v5-native-ipad-v1",
    "expectedSourceCommit": config["sourceCommit"],
    "expectedIndexSha256": config["indexSha256"],
    "requestedUILanguage": config["uiLanguage"],
    "simulator": observed_device,
    "certificateSha256": config["certificateSha256"],
    "leafCertificateSha256": leaf_sha,
    "status": "verifying-live-index",
    "captures": [],
    "startedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "sourceFiles": {
        str(path.relative_to(source)): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in source.rglob("*") if path.is_file()
        and path.suffix in (".swift", ".py", ".plist", ".pbxproj", ".xcscheme")
        and ".git" not in path.parts and "DerivedData" not in path.parts
    },
}
phase_names = [
    "guest-library-portrait", "simple-portrait-fields",
    "simple-portrait-keyboard", "simple-landscape-keyboard",
    "simple-landscape-native-pinch", "advanced-landscape",
    "advanced-portrait", "advanced-portrait-keyboard",
]


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def save():
    (out / "receipt.json").write_text(json.dumps(receipt, indent=2))


def live_index():
    context = ssl.create_default_context(cafile=str(certificate))
    index_url = urllib.parse.urljoin(config["url"], "studio/games")
    with urllib.request.urlopen(index_url, context=context, timeout=30) as response:
        data = response.read()
        assert response.status == 200
    return {
        "status": response.status, "sha256": hashlib.sha256(data).hexdigest(),
        "bytes": len(data),
        "scripts": re.findall(r'<script[^>]+src="([^"]+)"', data.decode("utf-8")),
        "observedAt": now(),
    }


def terminate_owned_group(process):
    if process.poll() is not None:
        return None
    assert os.getpgid(process.pid) == process.pid
    os.killpg(process.pid, signal.SIGTERM)
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout=5)
    return {
        "pid": process.pid, "exit": process.returncode,
        "processGroupTerminatedAndReaped": True,
    }


def command(arguments, timeout, filename):
    started = time.monotonic()
    with (out / filename).open("w") as log:
        process = subprocess.Popen(
            arguments, cwd=source, stdout=log, stderr=subprocess.STDOUT,
            text=True, start_new_session=True,
        )
        receipt["buildPid"] = process.pid
        save()
        try:
            code = process.wait(timeout=timeout)
        finally:
            cleanup = terminate_owned_group(process)
            if cleanup:
                receipt["ownedBuildProcessCleanup"] = cleanup
                save()
    return {"exit": code, "seconds": round(time.monotonic() - started, 2)}


def resolve_testroot(value, testroot):
    if isinstance(value, str):
        return value.replace("__TESTROOT__", str(testroot))
    if isinstance(value, list):
        return [resolve_testroot(item, testroot) for item in value]
    if isinstance(value, dict):
        return {key: resolve_testroot(item, testroot) for key, item in value.items()}
    return value


process = None
documents = None
try:
    save()
    receipt["liveIndexBefore"] = live_index()
    assert receipt["liveIndexBefore"]["sha256"] == config["indexSha256"], (
        "Live index differs from configured candidate"
    )
    receipt["status"] = "building-ad-hoc-signed-scene-host"
    save()
    receipt["build"] = command([
        "xcodebuild", "build-for-testing", "-project", "StudioNativeQA.xcodeproj",
        "-scheme", "StudioNativeQA", "-configuration", "Debug",
        "-sdk", "iphonesimulator", "-destination", "id=" + device,
        "-derivedDataPath", str(derived_data), "-jobs", "1",
        "CODE_SIGNING_ALLOWED=YES", "CODE_SIGN_IDENTITY=-",
        "CODE_SIGNING_REQUIRED=YES", "ONLY_ACTIVE_ARCH=YES",
        "COMPILER_INDEX_STORE_ENABLE=NO",
    ], 180, "build.log")
    assert receipt["build"]["exit"] == 0, "Native host compile failed"
    manifests = sorted(
        (derived_data / "Build/Products").glob("*iphonesimulator*-arm64.xctestrun"),
        key=lambda path: path.stat().st_mtime, reverse=True,
    )
    assert manifests, "No current arm64 iPad simulator XCTest manifest"
    manifest = manifests[0]
    receipt["xctestrunSource"] = str(manifest)
    receipt["xctestrunSha256"] = hashlib.sha256(manifest.read_bytes()).hexdigest()
    test_run = plistlib.loads(manifest.read_bytes())
    if "TestConfigurations" in test_run:
        targets = [target for group in test_run["TestConfigurations"]
                   for target in group["TestTargets"]]
    else:
        targets = [value for value in test_run.values()
                   if isinstance(value, dict) and "TestBundlePath" in value]
    assert targets, "No supported XCTest target configuration"
    environment = {
        "STUDIO_QA_URL": config["url"], "STUDIO_QA_RUN_ID": config["runID"],
        "STUDIO_QA_SOURCE_COMMIT": config["sourceCommit"],
        "STUDIO_QA_INDEX_SHA256": config["indexSha256"],
        "STUDIO_QA_UI_LANGUAGE": config["uiLanguage"],
        "STUDIO_QA_LEAF_SHA256": leaf_sha,
    }
    for target in targets:
        target.setdefault("EnvironmentVariables", {}).update(environment)
    configured = out / "Configured.xctestrun"
    configured.write_bytes(plistlib.dumps(resolve_testroot(test_run, manifest.parent)))
    receipt["status"] = "native-test-running"
    save()
    with (out / "test.log").open("w") as log:
        process = subprocess.Popen([
            "xcodebuild", "test-without-building", "-xctestrun", str(configured),
            "-destination", "id=" + device, "-parallel-testing-enabled", "NO",
            "-resultBundlePath", str(out / "NativeQA.xcresult"),
            "-only-testing:StudioNativeUITests/StudioNativeTests/testNativeQuestionKeyboardAndRotation",
            "-test-timeouts-enabled", "YES",
            "-default-test-execution-time-allowance", "660",
            "-maximum-test-execution-time-allowance", "720",
        ], cwd=source, stdout=log, stderr=subprocess.STDOUT, text=True,
            start_new_session=True)
        receipt["testPid"] = process.pid
        save()
        started = time.monotonic()
        handled = set()
        while process.poll() is None:
            if time.monotonic() - started > 750:
                raise TimeoutError("Owned native test exceeded its bounded runtime")
            if documents is None:
                try:
                    result = subprocess.run([
                        "xcrun", "simctl", "get_app_container", device,
                        "dev.tadazz.studiov5.nativeqa", "data",
                    ], capture_output=True, text=True, timeout=10)
                except subprocess.TimeoutExpired:
                    receipt.setdefault("watcherObservations", []).append({
                        "kind": "app-container-timeout", "at": now(),
                    })
                    save()
                    continue
                if result.returncode == 0:
                    candidate = pathlib.Path(result.stdout.strip()) / "Documents/runs" / config["runID"]
                    if candidate.exists():
                        documents = candidate
                        receipt["documentsPath"] = str(documents)
                        save()
            if documents:
                for phase in sorted(documents.glob("phase-*.json")):
                    if phase.name in handled:
                        continue
                    state = json.loads(phase.read_text())
                    expected_scripts = set(receipt["liveIndexBefore"]["scripts"])
                    observed_scripts = set(state.get("loadedScripts", []))
                    assert expected_scripts.issubset(observed_scripts), (
                        "WK document entry scripts differ from the independently pinned index"
                    )
                    image = out / (phase.stem + ".png")
                    result = subprocess.run([
                        "xcrun", "simctl", "io", device, "screenshot", "--type=png", str(image),
                    ], capture_output=True, text=True, timeout=30)
                    assert result.returncode == 0, "Owned simulator screenshot failed"
                    (out / phase.name).write_bytes(phase.read_bytes())
                    (documents / (phase.stem + ".ack")).write_text("simctl screenshot captured\n")
                    number = int(phase.stem.split("-")[1])
                    receipt["captures"].append({
                        "phase": phase.stem,
                        "name": phase_names[number - 1] if number <= len(phase_names) else "additional",
                        "path": str(image), "bytes": image.stat().st_size,
                        "sha256": hashlib.sha256(image.read_bytes()).hexdigest(),
                        "nativeKeyboardVisible": state.get("nativeKeyboardVisible"),
                        "href": state.get("href"),
                        "uiLocale": state.get("locale"), "uiDirection": state.get("direction"),
                        "visiblePreviewLocaleObservations": state.get("previewLocales", []),
                        "sandboxPreviewCount": state.get("sandboxPreviewCount"),
                        "nativeDeviceBounds": state.get("nativeDeviceBounds"),
                        "viewport": state.get("viewport"),
                        "visualViewport": state.get("visualViewport"),
                        "observedEntryScripts": state.get("loadedScripts"),
                        "independentIndexAssetMatch": True,
                        "capturedAt": now(),
                    })
                    handled.add(phase.name)
                    save()
            time.sleep(0.8)
        receipt["testExit"] = process.returncode
        receipt["testSeconds"] = round(time.monotonic() - started, 2)
    if documents and (documents / "state.json").exists():
        (out / "last-state.json").write_bytes((documents / "state.json").read_bytes())
    receipt["liveIndexAfter"] = live_index()
    assert receipt["liveIndexAfter"]["sha256"] == config["indexSha256"], (
        "Candidate changed during native test"
    )
    if receipt["testExit"] == 0:
        captured_phases = [int(item["phase"].split("-")[1])
                           for item in receipt["captures"]]
        assert len(captured_phases) == len(phase_names), (
            "A zero test exit is insufficient without every native screenshot acknowledgement"
        )
        assert sorted(captured_phases) == list(range(1, len(phase_names) + 1)), (
            "Native capture phases are missing, duplicated or unexpected"
        )
        assert all(item["independentIndexAssetMatch"] for item in receipt["captures"])
        receipt["allRequiredCapturesAcknowledged"] = True
    receipt["status"] = "passed" if receipt["testExit"] == 0 else "failed"
    receipt["endedAt"] = now()
    save()
except Exception as error:
    receipt["status"] = "blocked"
    receipt["error"] = str(error)
    receipt["trace"] = traceback.format_exc()[-3000:]
    receipt["endedAt"] = now()
    save()
    raise
finally:
    if process is not None:
        cleanup = terminate_owned_group(process)
        if cleanup:
            receipt["ownedProcessCleanup"] = cleanup
            save()
    print(json.dumps(receipt), flush=True)
if receipt["status"] != "passed":
    raise SystemExit(1)
