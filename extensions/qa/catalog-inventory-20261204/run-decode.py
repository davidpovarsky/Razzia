from pathlib import Path
import subprocess
p=Path(__file__).resolve().parent
with (p/'decode-catalog.log').open('wb') as f:r=subprocess.run(['node',str(p/'decode-catalog.mjs')],cwd=p,stdout=f,stderr=subprocess.STDOUT)
(p/'decode-catalog.exit').write_text(str(r.returncode))
