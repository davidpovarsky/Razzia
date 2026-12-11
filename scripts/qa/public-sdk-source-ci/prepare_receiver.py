import argparse, base64, datetime, hashlib, json, os, pathlib, re, shutil, subprocess, tarfile, urllib.request

HERE=pathlib.Path(__file__).resolve().parent
SOURCE="ae80be17efa8699e7f15a7b13a3d4433c91afb02"

def sha(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()

def save(path, data):
    with pathlib.Path(path).open("x",encoding="utf8") as stream:
        json.dump(data,stream,indent=2);stream.write("\n")
    pathlib.Path(path).chmod(0o600)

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

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--git-root",required=True)
    parser.add_argument("--root",required=True)
    parser.add_argument("--run-id",required=True)
    parser.add_argument("--attempt",required=True)
    args=parser.parse_args()
    assert re.fullmatch("[0-9]+",args.run_id) and args.attempt=="1","No unreviewed automatic rerun"
    root=pathlib.Path(args.root)
    assert str(root)=="/opt/tadazz-sdk-"+args.run_id+"-"+args.attempt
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
    evidence=root/"evidence";evidence.mkdir(mode=0o700)
    source=root/"source";source.mkdir(mode=0o700)
    tools=root/"tools";tools.mkdir(mode=0o700)
    record={"source":SOURCE,"status":"PREPARING_NOT_ADMITTED","at":datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "gitHead":actual,"controllerCommit":os.environ.get("GITHUB_SHA"),
            "runId":args.run_id,"attempt":args.attempt,"uid":os.getuid(),"gid":os.getgid(),
            "noGcpArtifactTransfer":True,"noPrivateQaTransfer":True,"noApplicationBuild":True,
            "lockFrozen":True,"ignoreScripts":True,"runtimeCasesExecuted":0}
    save(evidence/"RECEIVER_PREPARATION_START.json",record)
    batch=subprocess.Popen(["git","-C",str(git),"cat-file","--batch"],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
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
    archive=tools/"node.tar.xz"
    download(plan["node"]["archiveUrl"],archive,plan["node"]["archiveSha256"])
    with tarfile.open(archive,"r:xz") as tar:tar.extractall(tools,filter="data")
    node=tools/"node-v24.22.0-linux-x64/bin/node"
    assert sha(node)==plan["node"]["sha256"],"Node bytes differ from the exact original24.22.0 pin"
    assert subprocess.check_output([str(node),"--version"],text=True).strip()==plan["node"]["version"]
    pnpm_archive=tools/"pnpm.tgz"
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
    with (evidence/"receiver-install.log").open("xb") as log:
        result=subprocess.run(command,cwd=source,env=environment,stdout=log,stderr=subprocess.STDOUT,timeout=480)
    assert result.returncode==0,"Receiver install failed; no test admission"
    assert sha(source/"pnpm-lock.yaml")==plan["lockSha256"]
    for item in specs["files"]:
        path=source/item["path"]
        assert path.is_file() and not path.is_symlink() and path.stat().st_nlink==1
        assert sha(path)==item["sha256"],item["path"]
    verified=[]
    for pin in plan["toolPins"]:
        path=source/pin["path"];assert sha(path)==pin["sha256"],pin["path"]
        verified.append({"path":pin["path"],"sha256":pin["sha256"],"actualResolved":str(path.resolve())})
    for name in ["node_modules/.vite-temp","extensions/node_modules/.vite-temp"]:
        path=source/name;assert not path.is_symlink();path.mkdir(mode=0o700,parents=True,exist_ok=True)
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
    save(manifest,{"source":SOURCE,"scope":"Actual new frozen-lock receiver inputs; no old GCP dependency identity claimed beyond the seven separately verified exact tool files","entries":entries})
    receiver={"source":SOURCE,"sourceRoot":str(source),"evidenceRoot":str(evidence),"temporaryRoot":str(root/"t"),
        "node":str(node),"uid":os.getuid(),"gid":os.getgid(),
        "unit":"tadazz-sdk-source-"+args.run_id+"-"+args.attempt+".service",
        "planSha256":sha(HERE/"plan.json"),
        "dependencies":{"kind":"owned-receiver","path":str(manifest),"sha256":sha(manifest)},
        "scope":"Independent public-source GitHub receiver; not GCP execution, actual SDK build or browser acceptance."}
    save(root/"receiver.json",receiver)
    record.update({"status":"RECEIVER_PREPARED_NOT_TESTED","sourceFiles":len(specs["files"]),
        "nodeSha256":sha(node),"nodeArchiveSha256":sha(archive),"pnpmVersion":plan["pnpm"]["version"],
        "pnpmEntrypointSha256":sha(pnpm),"pnpmArchiveSha256":sha(pnpm_archive),
        "installArgv":command,"installExitCode":result.returncode,"installLogSha256":sha(evidence/"receiver-install.log"),
        "toolPinsVerified":verified,"dependencyFiles":sum(x["kind"]=="file" for x in entries),
        "dependencyLinks":sum(x["kind"]=="link" for x in entries),"dependencyManifestSha256":sha(manifest),
        "receiverSha256":sha(root/"receiver.json"),"finished":datetime.datetime.now(datetime.timezone.utc).isoformat()})
    save(evidence/"RECEIVER_PREPARATION_FINAL.json",record)
    print(json.dumps({"status":record["status"],"source":SOURCE,"sourceFiles":len(specs["files"]),
        "dependencyFiles":record["dependencyFiles"],"receiver":str(root/"receiver.json"),
        "receiverSha256":sha(root/"receiver.json"),"runtimeCasesExecuted":0}))

if __name__=="__main__":
    main()
