"""Acceptance metadata and physical screenshot checks; never fabricates success."""
import hashlib,json,pathlib,re
THEMES=("royal-quiz","neon-arcade","mystery-noir","sports-arena","magic-storybook","retro-tv")
SLOTS=("firstPaint","opening","lobby","question","answerCards","voting","timer","voteLock","resultsReveal","leaderboard","rankUpdate","zzTransition","interlude","closing","personalResult")
def need(ok,message):
 if not ok:raise RuntimeError(message)
def validate_document(report,kind,run,build_sha,index_sha):
 need(kind in ("themes","gallery"),"Unknown acceptance kind")
 need(isinstance(report,dict) and report.get("success") is True,kind+": actual passing report required")
 need(report.get("run")==run,kind+": candidate run mismatch")
 need(report.get("buildReceiptSha256")==build_sha,kind+": build receipt mismatch")
 need(report.get("candidateIndexSha256")==index_sha,kind+": built index mismatch")
 need(report.get("errors")==[] and not report.get("failure"),kind+": errors/failure present")
 checks=report.get("checks")
 need(isinstance(checks,list) and bool(checks) and all(isinstance(c,dict) and c.get("passed") is True and isinstance(c.get("name"),str) and c["name"] for c in checks),kind+": complete passed checks required")
 need({"chromium","webkit"}<=set(report.get("browsers",[])),kind+": Chromium and WebKit evidence required")
 shots=report.get("screenshots")
 need(isinstance(shots,list) and bool(shots),kind+": screenshot evidence required")
 if kind=="themes":
  themes=report.get("coverage",{}).get("themes")
  need(isinstance(themes,list) and len(themes)==6 and {x.get("id") for x in themes}==set(THEMES),"Exact six-theme coverage required")
  for t in themes:
   name=t["id"]
   need(t.get("passed") is True and t.get("version")=="1.1.0",name+": approved version must pass")
   need(t.get("questionCount")==18 and t.get("flowComplete") is True,name+": complete 18-question flow required")
   indices=t.get("visitedQuestionIndices",[])
   need(isinstance(indices,list) and all(type(i) is int for i in indices) and set(indices)==set(range(18)),name+": all 18 question indices must be observed")
   need(set(t.get("renderedSlots",[]))==set(SLOTS),name+": every canonical theme slot must be observed")
 return report
def collect_screenshots(report,report_path,allowed_root):
 report_path=pathlib.Path(report_path).resolve();allowed_root=pathlib.Path(allowed_root).resolve()
 rows=[]
 for item in report["screenshots"]:
  name=item if isinstance(item,str) else item.get("path") if isinstance(item,dict) else None
  need(isinstance(name,str) and name,"Screenshot path required")
  path=pathlib.Path(name)
  if not path.is_absolute():path=report_path.parent/path
  need(not path.is_symlink(),"Screenshot symlinks are not accepted")
  path=path.resolve(strict=True)
  need(path.is_relative_to(allowed_root) and path.is_file(),"Screenshot must be owned by this QA lane")
  need(path.suffix.lower() in (".png",".webp",".jpg",".jpeg"),"Screenshot format")
  raw=path.read_bytes();pin={"sha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw)}
  need(0<len(raw)<=32*1024*1024,"Screenshot size")
  if isinstance(item,dict):
   for key in ("sha256","bytes"):
    if key in item:need(item[key]==pin[key],"Screenshot pin mismatch")
  rows.append({"path":path,**pin})
 return rows
