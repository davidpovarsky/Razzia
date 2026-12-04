from pathlib import Path
import subprocess
p=Path(__file__).resolve().parents[3];q=Path(__file__).resolve().parent
with (q/"corrected-unit.log").open("wb") as out:r=subprocess.run(["node",str(p/"extensions/node_modules/vitest/vitest.mjs"),"run","--config",str(p/"extensions/qa/catalog-inventory-20261204/vitest.config.mts"),"src/core/show-library/catalog-preview-admission.test.ts"],cwd=p/"extensions",stdout=out,stderr=subprocess.STDOUT)
(q/"corrected-unit.exit").write_text(str(r.returncode))
