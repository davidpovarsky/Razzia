from pathlib import Path
import subprocess
q=Path(__file__).resolve().parent
for name,script in [("asset-browser","catalog-browser-check.mjs"),("picker-browser","picker-fixture/browser-check.mjs")]:
 (q/(name+".exit")).unlink(missing_ok=True)
 with (q/(name+".log")).open("wb") as log:r=subprocess.run(["node",str(q/script)],cwd=q,stdout=log,stderr=subprocess.STDOUT)
 (q/(name+".exit")).write_text(str(r.returncode))
 if r.returncode:break
