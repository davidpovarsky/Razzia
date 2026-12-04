from pathlib import Path
import subprocess
q=Path(__file__).resolve().parent;p=q.parents[2]
with (q/"browser.log").open("wb") as out:r=subprocess.run(["node",str(q/"browser-check.mjs")],cwd=p,stdout=out,stderr=subprocess.STDOUT)
(q/"browser.exit").write_text(str(r.returncode))
