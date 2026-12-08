"""Prove the observer leaves original driver, fixture and lifecycle contracts intact."""
import hashlib
import json
import os
from pathlib import Path
import subprocess

BASE = "93e2b7e98f01a5a4f5d50af89efe6341887c948c"
ROOT = Path(__file__).resolve().parents[2]
DRIVER = "scripts/qa/socket_load.mjs"
FIXTURE = "extensions/qa/site-fixture-server.ts"
LIFECYCLE = "extensions/src/server/tql-fixture-shutdown.test.ts"


def replace_once(value, old, new=""):
    if value.count(old) != 1:
        raise AssertionError("Expected one declared observation block")
    return value.replace(old, new, 1)


def cut(value, start, end):
    if value.count(start) != 1 or value.count(end) != 1:
        raise AssertionError("Expected unique observation boundaries")
    first = value.index(start)
    last = value.index(end, first)
    return value[:first] + value[last:]


def nonblank(value):
    return "".join(line for line in value.splitlines(keepends=True) if line.strip())


def original(path):
    return subprocess.check_output(
        ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false", "show", BASE + ":" + path],
        cwd=ROOT, env={**os.environ, "GIT_NO_LAZY_FETCH": "1"}).decode()


def project_driver(value):
    value = replace_once(value, 'import { createDriverShutdownObservation } from "./socket_shutdown_observation.mjs"\n')
    value = replace_once(value, '''const shutdownObservation = createDriverShutdownObservation({
  enabled: process.env.TQL_SHUTDOWN_OBSERVE === "1",
  sourceCommit: receipt.candidate.commit,
  outputDirectory: output,
})
''')
    for line in [
        "    ...shutdownObservation.environment,\n",
        "  shutdownObservation.bindChild(child.pid)\n",
        "  shutdownObservation.disconnectsBegin(sockets.length)\n",
        "  shutdownObservation.disconnectsEnd()\n",
        "        shutdownObservation.childExited(code, signal)\n",
        '    shutdownObservation.signalRequested("SIGTERM")\n',
        "    shutdownObservation.signalSent(sigtermSent)\n",
    ]:
        value = replace_once(value, line)
    value = replace_once(value,
        '    const sigtermSent = child.kill("SIGTERM")\n',
        '    child.kill("SIGTERM")\n')
    value = replace_once(value, '''    const timer = setTimeout(() => {
      shutdownObservation.guardFired()
      const sigkillSent = child.kill("SIGKILL")
      shutdownObservation.guardSignalSent(sigkillSent)
    }, 5000)
''', '    const timer = setTimeout(() => child.kill("SIGKILL"), 5000)\n')
    return replace_once(value, '''  if (process.env.TQL_SHUTDOWN_OBSERVE === "1") {
    receipt.shutdownDiagnostic = shutdownObservation.writeAfterExit(child)
  }

''')


def project_fixture(value):
    return "".join(line for line in value.splitlines(keepends=True)
                   if "shutdownObservation" not in line
                   and "createFixtureShutdownObservation" not in line)


def project_lifecycle(value):
    value = replace_once(value, "  lstatSync,\n")
    value = cut(value, "interface ShutdownObservationRecord {\n", "interface Exit {\n")
    value = cut(value, '    const observeShutdown = process.env.TQL_SHUTDOWN_OBSERVE === "1"\n',
                "    const port = await unusedPort()\n")
    value = replace_once(value, "          ...shutdownEnvironment,\n")
    return cut(value, "      if (observeShutdown && shutdownDirectory) {\n", "    } finally {\n")


def unchanged_projection(path, value, projector):
    if nonblank(projector(value)) != nonblank(original(path)):
        raise AssertionError("Original nonblank source differs: " + path)


def main():
    projections = {DRIVER: project_driver, FIXTURE: project_fixture,
                   LIFECYCLE: project_lifecycle}
    records = []
    for path, projector in projections.items():
        value = (ROOT / path).read_text()
        unchanged_projection(path, value, projector)
        records.append({"path": path, "originalSha256": hashlib.sha256(original(path).encode()).hexdigest(),
                        "instrumentedSha256": hashlib.sha256(value.encode()).hexdigest(),
                        "originalNonblankBytesPreserved": True})
    untouched = [
        "scripts/qa/socket_load_ci.py", "scripts/qa/socket_load_options.mjs",
        "scripts/qa/socket_load_monitor.mjs",
    ]
    for path in untouched:
        value = (ROOT / path).read_bytes()
        if value != original(path).encode():
            raise AssertionError("Original guard/verifier changed: " + path)
        records.append({"path": path, "originalSha256": hashlib.sha256(value).hexdigest(),
                        "byteIdentical": True})
    mutations = [
        ("five-second-guard", DRIVER, "    }, 5000)\n", "    }, 5001)\n"),
        ("disconnect-call", DRIVER, "    socket.disconnect()\n", "    socket.close()\n"),
        ("cleanup-call", FIXTURE, "  stopActivity()\n", "  server.close()\n"),
        ("lifecycle-deadline", LIFECYCLE, "  30000,\n", "  30001,\n"),
    ]
    controls = []
    for name, path, before, after in mutations:
        value = (ROOT / path).read_text()
        if before not in value:
            raise AssertionError("Missing declared fault target")
        changed = value.replace(before, after, 1)
        rejected = False
        try:
            unchanged_projection(path, changed, projections[path])
        except AssertionError:
            rejected = True
        if not rejected:
            raise AssertionError("Known fault was accepted: " + name)
        controls.append({"name": name, "detected": True, "mutatedWorkingSource": False})
    print(json.dumps({
        "schemaVersion": 1, "status": "PASS", "baseCommit": BASE,
        "method": "Remove only declared diagnostic additions; compare all remaining nonblank bytes.",
        "files": records, "knownFaults": controls,
        "guards": {"shutdownMs": 5000, "outerRuntimeSeconds": 240,
                   "memoryMiBPerProcess": 1024},
        "noBulkExecutionClaim": True,
    }, indent=2))


if __name__ == "__main__":
    main()
