from pathlib import Path
import subprocess
q=Path(__file__).resolve().parent;w=q.parents[2]
with (q/"web-typecheck.log").open("w") as log:
 r=subprocess.run([str(w/"node_modules/.bin/tsc"),"-p",str(w/"packages/web/tsconfig.app.json"),"--noEmit"],cwd=w,stdout=log,stderr=subprocess.STDOUT)
(q/"web-typecheck.exit").write_text(str(r.returncode))
