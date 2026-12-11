import argparse,base64,datetime,hashlib,json,os,pathlib,platform,re,shutil,subprocess,sys,tarfile,time,urllib.request
from common import HERE,SOURCE,sha,save,read,controls,verify_source,inventory
from receiver_support import decoder_snapshot,provision_decoder
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def download(url,target,digest,algorithm="sha256",ceiling=100*1024**2):
    h=hashlib.new(algorithm);total=0
    with urllib.request.urlopen(url,timeout=60) as response,target.open("xb") as f:
        while True:
            b=response.read(1024*1024)
            if not b:break
            total+=len(b);assert total<=ceiling
            h.update(b);f.write(b)
    actual=h.hexdigest() if algorithm=="sha256" else base64.b64encode(h.digest()).decode()
    assert actual==digest,"Downloaded tool integrity differs"
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--source",required=True);ap.add_argument("--root",required=True)
    ap.add_argument("--run-id",required=True);ap.add_argument("--attempt",required=True);a=ap.parse_args()
    plan=read(HERE/"plan.json")
    if plan["enabled"] is not True:print("HELD_NOT_STARTED");return 78
    assert plan["source"]==SOURCE and re.fullmatch("[0-9]+",a.run_id) and a.attempt=="1"
    assert platform.system()=="Linux" and platform.machine()=="x86_64"
    release=dict(l.split("=",1) for l in pathlib.Path("/etc/os-release").read_text().splitlines() if "=" in l)
    assert release["ID"].strip('"')=="ubuntu" and release["VERSION_ID"].strip('"')=="24.04"
    source=pathlib.Path(a.source).resolve();root=pathlib.Path(a.root)
    assert root.is_absolute() and root.parent.resolve()==root.parent and not root.exists()
    assert root.name=="tadazz-real-native-"+a.run_id+"-"+a.attempt
    root.mkdir(mode=0o700);evidence=root/"evidence";evidence.mkdir(mode=0o700)
    for n in ["tools","inputs","tmp","browsers","pnpm-store"]:(root/n).mkdir(mode=0o700)
    phase="start";started=time.monotonic()
    save(evidence/"PREPARATION_START.json",{"source":SOURCE,"at":now(),"runId":a.run_id,"attempt":a.attempt,"controllerCommit":os.environ.get("GITHUB_SHA"),"platform":platform.platform(),"uid":os.getuid(),"caseCount":0,"phase":"PREPARATION_ONLY","controlsSha256":controls()})
    try:
        phase="standard hosted decoder provisioning"
        provision_decoder(evidence)
        phase="bulk public source checkout"
        assert subprocess.check_output(["git","--version"],text=True,timeout=5).strip()==plan["gitVersion"]
        assert sha(HERE/"source-files.json")==plan["sourceFilesSha256"]
        specs=read(HERE/"source-files.json");assert specs["source"]==SOURCE
        assert subprocess.check_output(["git","-C",str(source),"rev-parse","HEAD"],text=True,timeout=5).strip()==SOURCE
        patterns=[]
        for row in specs["files"]:
            rel=pathlib.PurePosixPath(row["path"]);assert not rel.is_absolute() and ".." not in rel.parts
            literal=str(rel);assert "\n" not in literal and "\0" not in literal
            for c in ["\\","*","?","[","]"]:literal=literal.replace(c,"\\"+c)
            patterns.append("/"+literal)
        assert len(patterns)==len(set(patterns))==plan["sourceCount"]
        fetch_env=dict(os.environ);fetch_env.pop("GIT_NO_LAZY_FETCH",None);fetch_env["GIT_TERMINAL_PROMPT"]="0"
        with (evidence/"bulk-source.log").open("xb") as f:
            result=subprocess.run(["git","-C",str(source),"sparse-checkout","set","--no-cone","--stdin"],input=("\n".join(patterns)+"\n").encode(),env=fetch_env,stdout=f,stderr=subprocess.STDOUT,timeout=120)
        assert result.returncode==0,"Bulk source checkout failed; no lazy per-blob fallback"
        verify_source(source)
        save(evidence/"01_SOURCE_READY.json",{"source":SOURCE,"paths":len(patterns),"logSha256":sha(evidence/"bulk-source.log"),"at":now()})
        phase="owned original-worker source projection"
        projected=pathlib.Path("/mnt/development/projects")/("tadazz-external-parity-native-"+a.run_id+"-"+a.attempt)
        assert not projected.exists() and re.fullmatch(r"/mnt/development/projects/tadazz-external-parity-native-[0-9]+-1",str(projected))
        creator='import os,pathlib,sys; p=pathlib.Path(sys.argv[1]); assert not p.exists(); p.parent.mkdir(parents=True,exist_ok=True); p.mkdir(mode=0o755); os.chown(p,int(sys.argv[2]),int(sys.argv[3]))'
        subprocess.run(["sudo","-n","/usr/bin/python3","-c",creator,str(projected),str(os.getuid()),str(os.getgid())],check=True,timeout=10)
        assert projected.stat().st_uid==os.getuid() and not projected.is_symlink()
        shutil.copytree(source,projected,symlinks=True,dirs_exist_ok=True)
        source=projected;verify_source(source)
        save(evidence/"01B_WORKER_SOURCE_PROJECTION.json",{"source":SOURCE,"path":str(source),"nlinkPolicy":1,"samePublicCheckout":True,"noOriginalWorkerPathGuardChanged":True,"at":now()})
        phase="pinned tools"
        node_archive=root/"tools/node.tar.xz";download(plan["node"]["archiveUrl"],node_archive,plan["node"]["archiveSha256"])
        with tarfile.open(node_archive,"r:xz") as t:t.extractall(root/"tools",filter="data")
        node=root/"tools/node-v24.22.0-linux-x64/bin/node"
        assert sha(node)==plan["node"]["sha256"]
        assert subprocess.check_output([str(node),"--version"],text=True,timeout=5).strip()==plan["node"]["version"]
        pnpm_archive=root/"tools/pnpm.tgz";download(plan["pnpm"]["tarballUrl"],pnpm_archive,plan["pnpm"]["integrity"].split("-",1)[1],"sha512")
        pnpm_root=root/"tools/pnpm";pnpm_root.mkdir()
        with tarfile.open(pnpm_archive,"r:gz") as t:t.extractall(pnpm_root,filter="data")
        pnpm=pnpm_root/"package/bin/pnpm.cjs"
        assert subprocess.check_output([str(node),str(pnpm),"--version"],text=True,timeout=5).strip()==plan["pnpm"]["version"]
        env=dict(os.environ);env.update({"PATH":str(node.parent)+":/usr/bin:/bin","CI":"true","PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD":"1","GIT_NO_LAZY_FETCH":"1","GIT_TERMINAL_PROMPT":"0"})
        phase="owned frozen-lock dependency preparation"
        assert sha(source/"pnpm-lock.yaml")==plan["lockSha256"]
        cmd=[str(node),str(pnpm),"install","--frozen-lockfile","--ignore-scripts","--store-dir",str(root/"pnpm-store"),"--package-import-method=copy"]
        with (evidence/"dependencies.log").open("xb") as f:r=subprocess.run(cmd,cwd=source,env=env,stdout=f,stderr=subprocess.STDOUT,timeout=480)
        assert r.returncode==0,"Frozen install failed"
        verify_source(source)
        resolver='const{createRequire}=require("node:module");const path=require("node:path");const q=createRequire(path.join(process.argv[1],"extensions/package.json"));const t=q.resolve("@playwright/test/package.json");const p=createRequire(t).resolve("playwright/package.json");const c=createRequire(p).resolve("playwright-core/package.json");console.log(JSON.stringify({test:t,playwright:p,core:c,esbuild:q.resolve("esbuild/package.json"),react:q.resolve("react/package.json"),reactDom:q.resolve("react-dom/package.json"),zod:q.resolve("zod/package.json")}));'
        resolved=json.loads(subprocess.check_output([str(node),"-e",resolver,str(source)],env=env,text=True,timeout=10))
        expected={"test":"1.64.0","playwright":"1.64.0","core":"1.64.0","esbuild":"0.28.2","react":"19.3.0","reactDom":"19.3.0","zod":"4.6.6"}
        for k,v in expected.items():assert read(resolved[k])["version"]==v,k
        for pin in plan["toolPins"]:assert sha(source/pin["path"])==pin["sha256"],pin["path"]
        browser_info=read(pathlib.Path(resolved["core"]).parent/"browsers.json")
        chromium=next(x for x in browser_info["browsers"] if x["name"]=="chromium")
        assert chromium["revision"]=="1248","Original browser revision differs"
        save(evidence/"02_DEPENDENCIES_READY.json",{"at":now(),"resolved":resolved,"versions":expected,"browserManifestSha256":sha(pathlib.Path(resolved["core"]).parent/"browsers.json"),"chromium":chromium,"newReceiverGraph":True})
        phase="pinned browser and existing workflow OS prerequisites"
        env.pop("PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD",None);env["PLAYWRIGHT_BROWSERS_PATH"]=str(root/"browsers")
        cli=pathlib.Path(resolved["playwright"]).parent/"cli.js"
        with (evidence/"browser-preparation.log").open("xb") as f:r=subprocess.run([str(node),str(cli),"install","--with-deps","chromium"],env=env,stdout=f,stderr=subprocess.STDOUT,timeout=240)
        assert r.returncode==0,"Browser preparation failed"
        assert (root/"browsers/chromium_headless_shell-1248").is_dir()
        phase="actual receiver decoder provenance"
        decoder=evidence/"ACTUAL_DECODER_INPUTS.json";decoder_snapshot(decoder)
        phase="exact genuine package-source admission"
        package_inputs=read(HERE/"package-inputs.json")
        assert package_inputs["source"]==SOURCE and len(package_inputs["packages"])==2
        for item in package_inputs["packages"]:
            package=source/item["sourcePath"];assert sha(package/"manifest.json")==item["manifestSha256"]
            for f in item["files"]:
                p=package/f["path"];assert p.is_file() and not p.is_symlink() and p.stat().st_nlink==1
                assert p.stat().st_size==f["bytes"] and sha(p)==f["sha256"]
        phase="complete owned input seal"
        verify_source(source);controlsha=controls()
        rows=inventory([source,root/"tools",root/"inputs",root/"browsers"],[source,root])
        save(root/"input-manifest.json",rows)
        record={"source":SOURCE,"status":"PREPARED_NOT_EXECUTED","root":str(root),"sourceRoot":str(source),"evidenceRoot":str(evidence),"node":str(node),"nodeSha256":sha(node),"browserCache":str(root/"browsers"),"inputManifest":str(root/"input-manifest.json"),"inputManifestSha256":sha(root/"input-manifest.json"),"decoderAttestation":str(decoder),"decoderAttestationSha256":sha(decoder),"controlsSha256":controlsha,"uid":os.getuid(),"gid":os.getgid(),"runId":a.run_id,"attempt":a.attempt,"controllerCommit":os.environ.get("GITHUB_SHA"),"toolResolution":resolved,"at":now(),"elapsedSeconds":time.monotonic()-started,"casesExecuted":0}
        save(root/"receiver.json",record);save(evidence/"PREPARATION_COMPLETE.json",record)
        return 0
    except BaseException as e:
        save(evidence/"PREPARATION_FAILED.json",{"source":SOURCE,"phase":phase,"error":type(e).__name__+": "+str(e),"at":now(),"seconds":time.monotonic()-started,"casesExecuted":0})
        raise
if __name__=="__main__":sys.exit(main())
