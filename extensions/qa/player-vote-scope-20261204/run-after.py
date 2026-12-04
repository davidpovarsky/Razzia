import os,subprocess,sys
from pathlib import Path
r=Path(__file__).resolve().parent
results=[]
for theme in ["tadazz-classic","razzia-original"]:
 env={**os.environ,"TADAZZ_QA_BASELINE":"0","TADAZZ_QA_THEME":theme}
 result=subprocess.run([sys.executable,str(r/"run-live-flow.py")],env=env)
 results.append(result.returncode)
raise SystemExit(0 if all(code==0 for code in results) else 1)
