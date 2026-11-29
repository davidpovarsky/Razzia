#!/usr/bin/env python3
"""Create only this worktree's dependency links from already locked cached packages."""
from pathlib import Path
import argparse,hashlib,json,os,time
ROOT=Path('/mnt/development/projects/tadazz-approved-themes-20261129')
SOURCE=Path('/mnt/development/projects/tadazz-gallery-editor-20261128')
CACHE=Path('/mnt/development/projects/tadazz-explore-preview-90c839d-20261126')
QA=ROOT/'.approved-qa'
REL=['','extensions','extensions/src/mcp-app','packages/web','packages/socket','packages/common','packages/e2e']
ALIASES={'extensions':'extensions',**{n:'packages/'+n for n in ['web','socket','common','e2e']}}
def need(ok,message):
 if not ok:raise RuntimeError(message)
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--check-only',action='store_true');args=p.parse_args()
 need(os.geteuid()==ROOT.stat().st_uid,'Run as the worktree owner')
 locks={}
 for name in ['pnpm-lock.yaml','pnpm-workspace.yaml',*[str(Path(r)/'package.json') for r in REL]]:
  a=ROOT/name;b=SOURCE/name
  need(a.is_file() and b.is_file() and sha(a)==sha(b),'Dependency input changed: '+name)
  locks[name]=sha(a)
 links=[];skipped=[]
 def install(src,dest):
  target=src.resolve()
  if not src.exists():
   if src.name=='.bin':skipped.append(str(src));return
   raise RuntimeError('Broken cached dependency: '+str(src))
  need(target.is_relative_to(CACHE),'Dependency target outside verified cache: '+str(target))
  if dest.is_symlink():need(dest.resolve()==target,'Existing dependency points elsewhere: '+str(dest))
  elif dest.exists():raise RuntimeError('Refuse replacing existing dependency: '+str(dest))
  elif args.check_only:raise RuntimeError('Dependency missing: '+str(dest))
  else:dest.symlink_to(target,target_is_directory=target.is_dir())
  links.append({'path':str(dest.relative_to(ROOT)),'target':str(target)})
 for rel in REL:
  src=SOURCE/rel/'node_modules';dst=ROOT/rel/'node_modules'
  need(src.is_dir(),'Source dependencies missing')
  need(not dst.is_symlink(),'Whole node_modules link is forbidden')
  if not args.check_only:dst.mkdir(parents=True,exist_ok=True)
  need(dst.is_dir(),'Local dependency directory missing')
  for entry in src.iterdir():
   if entry.name in ['@razzia','.vite','.vite-temp','.cache','.tmp']:continue
   if entry.name.startswith('@') and entry.is_dir():
    scope=dst/entry.name
    need(not scope.is_symlink(),'Local scope must be a directory')
    if not args.check_only:scope.mkdir(exist_ok=True)
    for dep in entry.iterdir():install(dep,scope/dep.name)
   else:install(entry,dst/entry.name)
  scope=dst/'@razzia'
  need(not scope.is_symlink(),'Workspace scope must be local')
  if not args.check_only:scope.mkdir(exist_ok=True)
  for name,where in ALIASES.items():
   link=scope/name;target=ROOT/where
   if link.is_symlink():need(link.resolve()==target,'Workspace alias points outside this lane')
   elif link.exists():raise RuntimeError('Workspace alias collision')
   elif args.check_only:raise RuntimeError('Workspace alias missing')
   else:link.symlink_to(target,target_is_directory=True)
   need(link.resolve()==target and target.is_dir(),'Workspace resolution failed')
   links.append({'path':str(link.relative_to(ROOT)),'target':str(target),'workspace':True})
 receipt={'at':time.time(),'root':str(ROOT),'source':str(SOURCE),'cache':str(CACHE),'verified':True,
          'sharedPathsModified':False,'networkUsed':False,'lockHashes':locks,'links':links,'skippedBrokenBin':skipped}
 if not args.check_only:(QA/'dependency-linkfarm-receipt.json').write_text(json.dumps(receipt,indent=2,sort_keys=True)+'\n')
 print(json.dumps({'verified':True,'links':len(links),'workspaceAliases':sum(bool(x.get('workspace')) for x in links),'checkOnly':args.check_only,'sharedPathsModified':False,'skipped':skipped}))
if __name__=='__main__':main()
