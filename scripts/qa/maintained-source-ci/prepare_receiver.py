import argparse, base64, datetime, hashlib, json, os, pathlib, re, shutil, subprocess, tarfile, urllib.request

HERE=pathlib.Path(__file__).resolve().parent
SOURCE="d20846c8c20e3ec17d68c3d8d3807a9e02764cb2"

def sha(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()

def save(path, data):
    with pathlib.Path(path).open("x",encoding="utf8") as stream:
        json.dump(data,stream,indent=2);stream.write("\n")
    pathlib.Path(path).chmod(0o600)

def stage(evidence, name, **details):
    record={"source":SOURCE,"stage":name,
            "at":datetime.datetime.now(datetime.timezone.utc).isoformat(),**details}
    save(evidence/("RECEIVER_STAGE_"+name+".json"),record)
    print(json.dumps(record),flush=True)

def download(url, target, expected, algorithm="sha256"):
    with urllib.request.urlopen(url,timeout=60) as response:
        assert response.status==200
        digest=hashlib.new(algorithm)
        with target.open("xb") as stream:
            while True:
                chunk=response.read(1024*1024)
                if not chunk:break
                digest.update(chunk);stream.write(chunk)
    actual=base64.b64encode(digest.digest()).decode() if algorithm=="sha512" else digest.hexdigest()
    assert actual==expected,"Official archive integrity mismatch"
    return target.stat().st_size

def prepare_fixture_locales(source, node, pnpm, environment, evidence, plan, specs, dependencies):
    recipe=plan["qaLocalePreparation"]
    assert recipe["command"]==["--dir","extensions","qa:prepare"]
    assert recipe["generator"]=="extensions/qa/fixture-locales.mjs"
    assert recipe["outputs"]==[
        "extensions/qa/catalog-inventory-20261204/picker-fixture/fixture-locales.json",
        "extensions/qa/rich-media-picker-20261203/fixture-locales.json",
        "extensions/qa/catalog-admission-20261204/fixture-locales.json"]
    assert recipe["perOutputBytesMax"]==667465 and recipe["totalOutputBytesMax"]==2002395
    assert recipe["childSecondsMax"]==30 and recipe["preparationOuterSecondsUnchanged"]==650
    assert recipe["retainedPayloadCount"]==1 and recipe["retainedPayloadBytesMax"]==667465
    selected={item["path"]:item for item in specs["files"]}
    assert len(recipe["inputPins"])==38 and len({item["path"] for item in recipe["inputPins"]})==38
    for pin in recipe["inputPins"]:
        assert pin["path"] in selected
        assert all(selected[pin["path"]][key]==pin[key] for key in ["bytes","sha256"])
        target=source/pin["path"]
        assert target.is_file() and not target.is_symlink() and target.stat().st_nlink==1
        assert target.stat().st_size==pin["bytes"] and sha(target)==pin["sha256"]
    package=json.loads((source/"extensions/package.json").read_text())
    assert package["scripts"]["qa:prepare"]==recipe["script"]
    assert not set(recipe["outputs"])&set(selected)
    def names():
        result=set()
        for directory,dirs,files in os.walk(source,followlinks=False):
            dirs[:]=[name for name in dirs if name!="node_modules"]
            result.update(str((pathlib.Path(directory)/name).relative_to(source)) for name in files)
        return result
    names_before=names()
    for relative in recipe["outputs"]:
        target=source/relative
        assert not target.exists() and not target.is_symlink()
        parent=target.parent
        while parent!=source:
            assert parent.is_dir() and not parent.is_symlink()
            parent=parent.parent
    command=[str(node),str(pnpm),*recipe["command"]]
    stage(evidence,"11_QA_PREPARE_BEGIN",command=command,
          outputCount=3,outputBytesUpperBound=recipe["totalOutputBytesMax"],
          originalPreparationOuterSeconds=650,childSecondsMax=30)
    log_path=evidence/"receiver-qa-prepare.log"
    with log_path.open("xb") as log:
        log_path.chmod(0o600)
        result=subprocess.run(command,cwd=source,env=environment,stdout=log,
                              stderr=subprocess.STDOUT,timeout=recipe["childSecondsMax"])
    assert result.returncode==0,"Existing qa:prepare failed; no original-tool admission"
    assert names()==names_before|set(recipe["outputs"]),"QA preparation wrote an undeclared source path"
    rows=[];payload=None
    for relative in recipe["outputs"]:
        path=source/relative;st=path.lstat()
        assert path.is_file() and not path.is_symlink() and st.st_nlink==1 and st.st_uid==os.getuid()
        assert 0<st.st_size<=recipe["perOutputBytesMax"]
        data=path.read_bytes()
        if payload is None:payload=data
        else:assert data==payload,"Original locale recipe outputs are not byte-identical"
        path.chmod(0o600)
        rows.append({"path":relative,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()})
    assert sum(row["bytes"] for row in rows)<=recipe["totalOutputBytesMax"]
    for item in specs["files"]:
        path=source/item["path"];st=path.lstat()
        assert path.is_file() and not path.is_symlink() and st.st_nlink==1
        assert st.st_uid==os.getuid() and st.st_mode&0o777==0o600
        assert st.st_size==item["bytes"] and sha(path)==item["sha256"],item["path"]
    for item in dependencies:
        path=source/item["path"]
        if item["kind"]=="link":
            assert path.is_symlink() and os.readlink(path)==item["target"]
            path.resolve().relative_to(source)
        else:
            st=path.lstat()
            assert path.is_file() and not path.is_symlink() and st.st_nlink==1
            assert st.st_size==item["bytes"] and sha(path)==item["sha256"],item["path"]
    retained=evidence/"generated-fixture-locales.json"
    with retained.open("xb") as stream:stream.write(payload)
    retained.chmod(0o600)
    assert retained.stat().st_nlink==1 and retained.read_bytes()==payload
    manifest=evidence/"receiver-generated-inputs.json"
    save(manifest,{"source":SOURCE,"recipe":recipe,"command":command,"exitCode":result.returncode,
         "logPath":str(log_path),"logSha256":sha(log_path),"files":rows,
         "retainedPayload":str(retained),"retainedPayloadSha256":sha(retained),
         "trackedSourceAndExistingDependenciesUnchanged":True})
    stage(evidence,"12_QA_PREPARE_COMPLETE",exitCode=result.returncode,
          generatedFiles=len(rows),generatedBytes=sum(row["bytes"] for row in rows),
          generatedManifestSha256=sha(manifest),qaPrepareLogSha256=sha(log_path))
    return {"path":str(manifest),"sha256":sha(manifest)}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--git-root",required=True)
    parser.add_argument("--root",required=True)
    parser.add_argument("--run-id",required=True)
    parser.add_argument("--attempt",required=True)
    args=parser.parse_args()
    assert re.fullmatch("[0-9]+",args.run_id) and args.attempt=="1","No unreviewed automatic rerun"
    root=pathlib.Path(args.root)
    assert str(root)=="/opt/tadazz-maintained-"+args.run_id+"-"+args.attempt
    assert root.is_dir() and not root.is_symlink() and root.stat().st_uid==os.getuid()
    assert not list(root.iterdir()),"One owned receiver only"
    git=pathlib.Path(args.git_root)
    actual=subprocess.check_output(["git","-C",str(git),"rev-parse","HEAD"],text=True).strip()
    assert actual==SOURCE
    plan=json.loads((HERE/"plan.json").read_text())
    assert plan["source"]==SOURCE
    assert sha(HERE/"source-files.json")==plan["sourceFilesSha256"]
    specs=json.loads((HERE/"source-files.json").read_text())
    assert specs["source"]==SOURCE and len(specs["files"])==plan["sourceCount"]
    assert plan["pendingFinalSourceBinding"] is False and plan["rootAdmission"] is True
    evidence=root/"evidence";evidence.mkdir(mode=0o700)
    source=root/"source";source.mkdir(mode=0o700)
    tools=root/"tools";tools.mkdir(mode=0o700)
    record={"source":SOURCE,"status":"PREPARING_NOT_ADMITTED","at":datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "gitHead":actual,"controllerCommit":os.environ.get("GITHUB_SHA"),
            "runId":args.run_id,"attempt":args.attempt,"uid":os.getuid(),"gid":os.getgid(),
            "noGcpArtifactTransfer":True,"noPrivateQaTransfer":True,"noApplicationBuild":True,
            "lockFrozen":True,"ignoreScripts":True,"runtimeCasesExecuted":0}
    save(evidence/"RECEIVER_PREPARATION_START.json",record)
    git_binary=pathlib.Path(shutil.which("git") or "")
    assert git_binary.is_file(),"Git executable is unavailable"
    git_version=subprocess.check_output([str(git_binary),"--version"],text=True,timeout=5).strip()
    assert git_version=="git version 2.56.1","Receiver Git version differs from the observed hosted source"
    local_git_environment=dict(os.environ)
    local_git_environment.update({"GIT_NO_LAZY_FETCH":"1","GIT_TERMINAL_PROMPT":"0"})
    assert subprocess.check_output([str(git_binary),"--no-lazy-fetch","-C",str(git),"rev-parse","HEAD"],
                                  env=local_git_environment,text=True,timeout=5).strip()==SOURCE
    patterns=[]
    for item in specs["files"]:
        relative=pathlib.PurePosixPath(item["path"])
        assert not relative.is_absolute() and ".." not in relative.parts
        assert "\n" not in str(relative) and "\0" not in str(relative)
        literal=str(relative)
        for special in ["\\","*","?","[","]"]:
            literal=literal.replace(special,"\\"+special)
        patterns.append("/"+literal)
    assert len(patterns)==len(set(patterns))==plan["sourceCount"]
    stage(evidence,"01_GIT_BULK_BEGIN",selectedPaths=len(patterns),gitVersion=git_version,
          gitBinarySha256=sha(git_binary),source=SOURCE)
    fetch_environment=dict(os.environ)
    fetch_environment["GIT_TERMINAL_PROMPT"]="0"
    fetch_environment.pop("GIT_NO_LAZY_FETCH",None)
    with (evidence/"receiver-source-materialization.log").open("xb") as log:
        fetched=subprocess.run([str(git_binary),"-C",str(git),"sparse-checkout","set","--no-cone","--stdin"],
                               input="\n".join(patterns)+"\n",text=True,env=fetch_environment,
                               stdout=log,stderr=subprocess.STDOUT,timeout=120)
    assert fetched.returncode==0,"Exact sparse bulk materialization failed; no per-blob fallback"
    assert subprocess.check_output([str(git_binary),"--no-lazy-fetch","-C",str(git),"rev-parse","HEAD"],
                                  env=local_git_environment,text=True,timeout=5).strip()==SOURCE
    stage(evidence,"02_GIT_BULK_COMPLETE",selectedPaths=len(patterns),
          materializationLogSha256=sha(evidence/"receiver-source-materialization.log"))
    batch=subprocess.Popen([str(git_binary),"--no-lazy-fetch","-C",str(git),"cat-file","--batch"],
                           env=local_git_environment,stdin=subprocess.PIPE,stdout=subprocess.PIPE)
    try:
        for item in specs["files"]:
            relative=pathlib.PurePosixPath(item["path"])
            assert not relative.is_absolute() and ".." not in relative.parts
            assert "\n" not in str(relative) and "\0" not in str(relative)
            batch.stdin.write((SOURCE+":"+str(relative)+"\n").encode());batch.stdin.flush()
            fields=batch.stdout.readline().decode().split()
            assert fields==[item["gitBlob"],"blob",str(item["bytes"])],item["path"]
            content=batch.stdout.read(item["bytes"]);assert batch.stdout.read(1)==b"\n"
            assert hashlib.sha256(content).hexdigest()==item["sha256"],item["path"]
            target=source/str(relative);target.parent.mkdir(parents=True,mode=0o700,exist_ok=True)
            with target.open("xb") as stream:stream.write(content)
            target.chmod(0o600);assert target.stat().st_nlink==1
    finally:
        batch.stdin.close()
        try:assert batch.wait(timeout=10)==0
        except subprocess.TimeoutExpired:
            batch.terminate()
            try:batch.wait(timeout=5)
            except subprocess.TimeoutExpired:batch.kill();batch.wait(timeout=5)
            raise
    assert sha(source/"pnpm-lock.yaml")==plan["lockSha256"]
    stage(evidence,"03_SOURCE_BYTES_VERIFIED",sourceFiles=len(specs["files"]))
    archive=tools/"node.tar.xz"
    stage(evidence,"04_NODE_ARCHIVE_BEGIN",expectedSha256=plan["node"]["archiveSha256"])
    download(plan["node"]["archiveUrl"],archive,plan["node"]["archiveSha256"])
    with tarfile.open(archive,"r:xz") as tar:tar.extractall(tools,filter="data")
    node=tools/"node-v24.22.0-linux-x64/bin/node"
    assert sha(node)==plan["node"]["sha256"],"Node bytes differ from the exact original24.22.0 pin"
    assert subprocess.check_output([str(node),"--version"],text=True).strip()==plan["node"]["version"]
    stage(evidence,"05_NODE_VERIFIED",nodeSha256=sha(node),version=plan["node"]["version"])
    pnpm_archive=tools/"pnpm.tgz"
    stage(evidence,"06_PNPM_ARCHIVE_BEGIN",version=plan["pnpm"]["version"])
    download(plan["pnpm"]["tarballUrl"],pnpm_archive,plan["pnpm"]["integrity"].split("-",1)[1],"sha512")
    pnpm_root=tools/"pnpm";pnpm_root.mkdir(mode=0o700)
    with tarfile.open(pnpm_archive,"r:gz") as tar:tar.extractall(pnpm_root,filter="data")
    pnpm=pnpm_root/"package/bin/pnpm.cjs"
    assert subprocess.check_output([str(node),str(pnpm),"--version"],text=True).strip()==plan["pnpm"]["version"]
    prep_config=root/"preparation-config";prep_config.mkdir(mode=0o700)
    for name in ["user.npmrc","global.npmrc"]:(prep_config/name).write_text("")
    environment={"PATH":str(node.parent)+":/usr/bin:/bin","CI":"true",
        "XDG_CONFIG_HOME":str(prep_config),"XDG_CACHE_HOME":str(root/"preparation-cache"),
        "NPM_CONFIG_USERCONFIG":str(prep_config/"user.npmrc"),
        "NPM_CONFIG_GLOBALCONFIG":str(prep_config/"global.npmrc"),
        "npm_config_update_notifier":"false"}
    command=[str(node),str(pnpm),"install","--frozen-lockfile","--ignore-scripts",
             "--store-dir",str(root/"pnpm-store"),"--package-import-method=copy"]
    stage(evidence,"07_FROZEN_INSTALL_BEGIN",pnpmVersion=plan["pnpm"]["version"],
          frozenLockSha256=plan["lockSha256"],originalInstallTimeoutSeconds=480)
    with (evidence/"receiver-install.log").open("xb") as log:
        result=subprocess.run(command,cwd=source,env=environment,stdout=log,stderr=subprocess.STDOUT,timeout=480)
    assert result.returncode==0,"Receiver install failed; no test admission"
    stage(evidence,"08_FROZEN_INSTALL_COMPLETE",exitCode=result.returncode,
          installLogSha256=sha(evidence/"receiver-install.log"))
    assert sha(source/"pnpm-lock.yaml")==plan["lockSha256"]
    for item in specs["files"]:
        path=source/item["path"]
        assert path.is_file() and not path.is_symlink() and path.stat().st_nlink==1
        assert sha(path)==item["sha256"],item["path"]
    stage(evidence,"09_SOURCE_AFTER_INSTALL_VERIFIED",sourceFiles=len(specs["files"]))
    verified=[]
    for pin in plan["toolPins"]:
        path=source/pin["path"];assert sha(path)==pin["sha256"],pin["path"]
        verified.append({"path":pin["path"],"sha256":pin["sha256"],"actualResolved":str(path.resolve())})
    for name in ["node_modules/.vite-temp","extensions/node_modules/.vite-temp"]:
        path=source/name;assert not path.is_symlink();path.mkdir(mode=0o700,parents=True,exist_ok=True)
    stage(evidence,"10_TOOLS_VERIFIED",toolPins=len(verified))
    for name in ["perform_source_edits.py","plan.json","scope.json"]:
        origin=HERE/name;target=tools/name
        assert origin.is_file() and not origin.is_symlink()
        with target.open("xb")as stream:stream.write(origin.read_bytes())
        target.chmod(0o600)
    assert sha(tools/"perform_source_edits.py")==plan["childDriverSha256"]
    assert sha(tools/"scope.json")==plan["scopeSha256"]
    entries=[]
    for path in sorted(source.rglob("*")):
        relative=path.relative_to(source)
        if "node_modules" not in relative.parts:continue
        if ".vite-temp" in relative.parts:continue
        if path.is_symlink():
            path.resolve().relative_to(source)
            entries.append({"kind":"link","path":str(relative),"target":os.readlink(path)})
        elif path.is_file():
            st=path.stat();assert st.st_nlink==1,str(relative)
            entries.append({"kind":"file","path":str(relative),"bytes":st.st_size,"sha256":sha(path)})
    assert entries and sum(item["kind"]=="file" for item in entries)>1000
    manifest=evidence/"receiver-dependencies.json"
    save(manifest,{"source":SOURCE,"scope":"Actual new frozen-lock receiver inputs; no old GCP dependency identity claimed beyond separately verified exact original tool files","entries":entries})
    generated=prepare_fixture_locales(source,node,pnpm,environment,evidence,plan,specs,entries)
    receiver={"source":SOURCE,"sourceRoot":str(source),"evidenceRoot":str(evidence),"temporaryRoot":str(root/"t"),
        "node":str(node),"pnpm":str(pnpm),"pnpmSha256":sha(pnpm),"childDriver":str(tools/"perform_source_edits.py"),"privatePlan":str(tools/"plan.json"),"privateScope":str(tools/"scope.json"),"uid":os.getuid(),"gid":os.getgid(),
        "unit":"tadazz-maintained-source-"+args.run_id+"-"+args.attempt+".service",
        "planSha256":sha(HERE/"plan.json"),
        "dependencies":{"kind":"owned-receiver","path":str(manifest),"sha256":sha(manifest)},
        "generatedInputs":generated,
        "scope":"Independent public-source GitHub receiver; held maintained-source editing receiver; no GCP/application/browser acceptance."}
    save(root/"receiver.json",receiver)
    record.update({"status":"RECEIVER_PREPARED_NOT_TESTED","sourceFiles":len(specs["files"]),
        "nodeSha256":sha(node),"nodeArchiveSha256":sha(archive),"pnpmVersion":plan["pnpm"]["version"],
        "pnpmEntrypointSha256":sha(pnpm),"pnpmArchiveSha256":sha(pnpm_archive),
        "installArgv":command,"installExitCode":result.returncode,"installLogSha256":sha(evidence/"receiver-install.log"),
        "toolPinsVerified":verified,"dependencyFiles":sum(x["kind"]=="file" for x in entries),
        "dependencyLinks":sum(x["kind"]=="link" for x in entries),"dependencyManifestSha256":sha(manifest),
        "generatedInputManifestSha256":generated["sha256"],"generatedInputCount":3,
        "receiverSha256":sha(root/"receiver.json"),"finished":datetime.datetime.now(datetime.timezone.utc).isoformat()})
    save(evidence/"RECEIVER_PREPARATION_FINAL.json",record)
    print(json.dumps({"status":record["status"],"source":SOURCE,"sourceFiles":len(specs["files"]),
        "dependencyFiles":record["dependencyFiles"],"receiver":str(root/"receiver.json"),
        "receiverSha256":sha(root/"receiver.json"),"runtimeCasesExecuted":0}))

if __name__=="__main__":
    main()
