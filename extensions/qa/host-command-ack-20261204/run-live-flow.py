"""Run the original web/socket source on owned loopback ports, then stop only its processes."""
from pathlib import Path
import json
import os
import signal
import socket
import subprocess
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / ".wave-host-command-evidence"
CONFIG = OUT / "loopback-config"
PUBLIC = Path("/mnt/development/projects/tadazz-calm-interims-20261203/packages/web/public")
assert ROOT.name == "tadazz-host-command-ack-20261204"
assert PUBLIC.is_dir()
for port in (33731, 33732):
    with socket.socket() as probe:
        assert probe.connect_ex(("127.0.0.1", port)) != 0, f"Port {port} is already owned"
CONFIG.mkdir(parents=True, exist_ok=True)
(CONFIG / "quizz").mkdir(exist_ok=True)
env = {**os.environ, "CONFIG_PATH": str(CONFIG), "TADAZZ_ACCOUNTS_ENABLED": "false", "MANAGER_PASSWORD": "e2e-password", "JWT_SECRET": "e2e-secret-that-is-at-least-32-characters", "WEB_PORT": "33731", "SOCKET_PORT": "33732", "GAME_SPEED": "1", "TADAZZ_QA_PUBLIC_DIR": str(PUBLIC), "TADAZZ_SITE_DIST_DIR": str(PUBLIC)}
commands = {
    "backend": ["node", "--import", str(ROOT / "extensions/node_modules/tsx/dist/loader.mjs"), "extensions/qa/host-command-ack-20261204/loopback-server.ts"],
    "frontend": ["node", "--experimental-strip-types", str(ROOT / "packages/web/node_modules/vite/bin/vite.js"), "--configLoader", "runner", "--config", str(ROOT / "extensions/qa/host-command-ack-20261204/loopback-vite.config.ts")],
}
processes = {}
logs = {}
exit_code = 1
try:
    for name, command in commands.items():
        logs[name] = (OUT / f"live-{name}.log").open("w")
        processes[name] = subprocess.Popen(command, cwd=ROOT if name == "backend" else ROOT / "packages/web", env=env, stdout=logs[name], stderr=subprocess.STDOUT, start_new_session=True)
    manifest = {"processes": {name: {"pid": proc.pid, "port": 33732 if name == "backend" else 33731} for name, proc in processes.items()}, "config": str(CONFIG), "loopbackOnly": True}
    (OUT / "live-processes.json").write_text(json.dumps(manifest, indent=2))
    deadline = time.monotonic() + 60
    ready = False
    while time.monotonic() < deadline:
        if any(proc.poll() is not None for proc in processes.values()):
            raise RuntimeError("An owned QA server exited during startup")
        try:
            with urllib.request.urlopen("http://127.0.0.1:33731/api/status", timeout=2) as response:
                ready = response.status == 200
        except Exception:
            # Readiness uses the real manager login endpoint only after both sockets are bound.
            with socket.socket() as probe:
                ready = probe.connect_ex(("127.0.0.1", 33732)) == 0
            if ready:
                try:
                    with urllib.request.urlopen("http://127.0.0.1:33731/manager", timeout=2) as response:
                        ready = response.status == 200
                except Exception:
                    ready = False
        if ready:
            break
        time.sleep(0.5)
    assert ready, "Owned loopback servers did not become ready"
    with (OUT / "live-browser.log").open("w") as output:
        result = subprocess.run(["node", "--import", str(ROOT / "extensions/node_modules/tsx/dist/loader.mjs"), "extensions/qa/host-command-ack-20261204/live-flow.ts"], cwd=ROOT, env=env, stdout=output, stderr=subprocess.STDOUT, timeout=240)
        exit_code = result.returncode
finally:
    for name, process in processes.items():
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
    for name, process in processes.items():
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)
        logs[name].close()
    (OUT / "live-processes-cleaned.json").write_text(json.dumps({"exit": exit_code, "processes": {name: {"pid": process.pid, "returncode": process.returncode} for name, process in processes.items()}}, indent=2))
print(json.dumps({"exit": exit_code, "output": (OUT / "live-browser.log").read_text()[-12000:] if (OUT / "live-browser.log").exists() else "Browser did not start"}))
raise SystemExit(exit_code)
