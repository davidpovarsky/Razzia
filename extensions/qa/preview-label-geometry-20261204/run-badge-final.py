from pathlib import Path
import sys,subprocess,os
q=Path(__file__).resolve().parent;w=q.parents[2]
engine=sys.argv[1]
env=dict(os.environ,QA_BROWSER=engine,QA_ATTEMPT="badge-final",PLAYWRIGHT_BROWSERS_PATH="/mnt/development/projects/tadazz-rich-media-picker-20261203/extensions/qa/full-preview-acceptance-20261204/browser-cache")
with (q/("geometry-"+engine+"-badge-final.log")).open("w") as log:
 r=subprocess.run(["node",str(q/"geometry-check.mjs")],cwd=w,env=env,stdout=log,stderr=subprocess.STDOUT)
(q/("geometry-"+engine+"-badge-final.exit")).write_text(str(r.returncode))
