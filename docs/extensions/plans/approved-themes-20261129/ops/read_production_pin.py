"""Read-only production pins; prints no environment or customer content."""
import datetime as dt
import json
import os
import socket
import subprocess


hostname = socket.gethostname()
if hostname != "tadazz-quiz-server":
    raise RuntimeError("Unexpected destination host")
docker = (["sudo", "-n"] if os.geteuid() else []) + ["docker"]


def inspect(kind, identifier):
    return json.loads(subprocess.check_output(docker + [kind, "inspect", identifier], text=True))[0]


application = inspect("container", "tadazz")
image = inspect("image", application["Image"])
gateway = inspect("container", "tadazz-phone-gateway")
disk = os.statvfs("/")
print(json.dumps({
    "observedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
    "hostname": hostname,
    "containerId": application["Id"],
    "imageId": application["Image"],
    "revision": (image.get("Config", {}).get("Labels") or {}).get("org.opencontainers.image.revision"),
    "architecture": image.get("Architecture"),
    "running": application["State"]["Running"],
    "startedAt": application["State"]["StartedAt"],
    "mounts": [{"source": item.get("Source"), "destination": item.get("Destination"), "rw": item.get("RW")}
               for item in application.get("Mounts", [])],
    "gatewayContainerId": gateway["Id"],
    "gatewayImageId": gateway["Image"],
    "gatewayStartedAt": gateway["State"]["StartedAt"],
    "freeBytes": disk.f_bavail * disk.f_frsize,
    "productionChanged": False,
}))
