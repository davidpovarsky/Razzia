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
BASE = ROOT / ".wave-player-vote-evidence"
OUT = BASE / ("before" if os.environ.get("TADAZZ_QA_BASELINE") == "1" else "after") / os.environ.get("TADAZZ_QA_THEME", "tadazz-classic")
OUT.mkdir(parents=True, exist_ok=True)
CONFIG = BASE / "loopback-config"
PUBLIC = Path("/mnt/development/projects/tadazz-calm-interims-20261203/packages/web/public")
assert ROOT.name == "tadazz-player-vote-scope-20261204"
assert PUBLIC.is_dir()
for port in (33751, 33752):
    with socket.socket() as probe:
        assert probe.connect_ex(("127.0.0.1", port)) != 0, f"Port {port} is already owned"
CONFIG.mkdir(parents=True, exist_ok=True)
(CONFIG / "quizz").mkdir(exist_ok=True)
env = {**os.environ, "CONFIG_PATH": str(CONFIG), "TADAZZ_ACCOUNTS_ENABLED": "false", "MANAGER_PASSWORD": "e2e-password", "JWT_SECRET": "e2e-secret-that-is-at-least-32-characters", "WEB_PORT": "33751", "SOCKET_PORT": "33752", "GAME_SPEED": "1", "TADAZZ_QA_PUBLIC_DIR": str(PUBLIC), "TADAZZ_SITE_DIST_DIR": str(PUBLIC)}
commands = {
    "backend": ["node", "--import", str(ROOT / "extensions/node_modules/tsx/dist/loader.mjs"), "extensions/qa/player-vote-scope-20261204/loopback-server.ts"],
    "frontend": ["node", "--experimental-strip-types", str(ROOT / "packages/web/node_modules/vite/bin/vite.js"), "--configLoader", "runner", "--config", str(ROOT / "extensions/qa/player-vote-scope-20261204/loopback-vite.config.ts")],
}
processes = {}
logs = {}
exit_code = 1
try:
    for name, command in commands.items():
        logs[name] = (OUT / f"live-{name}.log").open("w")
        processes[name] = subprocess.Popen(command, cwd=ROOT if name == "backend" else ROOT / "packages/web", env=env, stdout=logs[name], stderr=subprocess.STDOUT, start_new_session=True)
    manifest = {"processes": {name: {"pid": proc.pid, "port": 33752 if name == "backend" else 33751} for name, proc in processes.items()}, "config": str(CONFIG), "loopbackOnly": True}
    (OUT / "live-processes.json").write_text(json.dumps(manifest, indent=2))
    deadline = time.monotonic() + 60
    ready = False
    while time.monotonic() < deadline:
        if any(proc.poll() is not None for proc in processes.values()):
            raise RuntimeError("An owned QA server exited during startup")
        try:
            with urllib.request.urlopen("http://127.0.0.1:33751/api/status", timeout=2) as response:
                ready = response.status == 200
        except Exception:
            # Readiness uses the real manager login endpoint only after both sockets are bound.
            with socket.socket() as probe:
                ready = probe.connect_ex(("127.0.0.1", 33752)) == 0
            if ready:
                try:
                    with urllib.request.urlopen("http://127.0.0.1:33751/manager", timeout=2) as response:
                        ready = response.status == 200
                except Exception:
                    ready = False
        if ready:
            break
        time.sleep(0.5)
    assert ready, "Owned loopback servers did not become ready"
    with (OUT / "live-browser.log").open("w") as output:
        result = subprocess.run(["node", "--import", str(ROOT / "extensions/node_modules/tsx/dist/loader.mjs"), "extensions/qa/player-vote-scope-20261204/live-flow.ts"], cwd=ROOT, env=env, stdout=output, stderr=subprocess.STDOUT, timeout=240)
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
