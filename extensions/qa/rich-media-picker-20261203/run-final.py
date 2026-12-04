from pathlib import Path
import subprocess
p=Path(__file__).resolve().parents[3];q=p/"extensions/qa/rich-media-picker-20261203"
jobs=[("unit-final",["node",str(p/"extensions/node_modules/vitest/vitest.mjs"),"run","--config",str(q/"vitest.config.mts"),"src/core/media-audio-preview.test.ts","src/core/media-library-metadata.test.ts","src/server/media-library-metadata.test.ts","src/server/media-library.test.ts"],p/"extensions"),("typecheck-final",["node",str(p/"packages/web/node_modules/typescript/bin/tsc"),"--project",str(p/"packages/web/tsconfig.app.json"),"--noEmit","--tsBuildInfoFile",str(q/"web.tsbuildinfo")],p),("browser-final",["node",str(q/"browser-check.mjs")],p)]
for name,cmd,cwd in jobs:
 (q/(name+".exit")).unlink(missing_ok=True)
 with (q/(name+".log")).open("wb") as f:r=subprocess.run(cmd,cwd=cwd,stdout=f,stderr=subprocess.STDOUT)
 (q/(name+".exit")).write_text(str(r.returncode))
 if r.returncode:break
