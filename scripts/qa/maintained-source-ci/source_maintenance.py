import argparse, collections, difflib, datetime, hashlib, json, os, pathlib, shutil, signal, subprocess, sys, time

LAUNCH_ENABLED = True
SOURCE = "d20846c8c20e3ec17d68c3d8d3807a9e02764cb2"
BOUNDS = {"MemoryMax":8589934592,"MemorySwapMax":0,"CPUQuota":"100%","TasksMax":128,"childSeconds":150,"RuntimeMaxSec":180,"TimeoutStopSec":10,"monitorSeconds":195,"PrivateNetwork":True,"RestrictAddressFamilies":"AF_UNIX","memoryFloorBytes":10737418240,"diskFloorBytes":1124073472,"evidenceCeilingBytes":33554432}
HERE = pathlib.Path(__file__).resolve().parent

def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()

def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def save(p, value):
    p = pathlib.Path(p)
    assert not p.is_symlink()
    temporary = p.with_name(p.name + ".new")
    with temporary.open("x", encoding="utf8") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")
    temporary.chmod(0o600)
    os.replace(temporary, p)

def sample(root):
    values = dict(line.split(":", 1) for line in pathlib.Path("/proc/meminfo").read_text().splitlines())
    return {"at":now(),"MemAvailable":int(values["MemAvailable"].split()[0])*1024,
            "diskFreeBytes":shutil.disk_usage(root).free,"load":os.getloadavg()}

def process_identity(pid):
    try:
        text = (pathlib.Path("/proc") / str(pid) / "stat").read_text()
        return {"pid":int(pid),"startTicks":text.rsplit(")",1)[1].split()[19]}
    except (FileNotFoundError, ProcessLookupError):
        return None

def unit_state(unit):
    result = subprocess.run(["systemctl","show",unit,
        "--property=LoadState,MainPID,ControlPID,ActiveState,SubState,ControlGroup,InvocationID,Result,ExecMainStatus,MemoryMax,MemorySwapMax,CPUQuotaPerSecUSec,TasksMax,PrivateNetwork,RestrictAddressFamilies,RuntimeMaxUSec,TimeoutStopUSec,KillMode"],
        text=True,capture_output=True,timeout=8)
    values = dict(line.split("=",1) for line in result.stdout.splitlines() if "=" in line)
    return {"returncode":result.returncode,"properties":values,"stderr":result.stderr[-2000:]}

def source_pins(root, expected):
    result = {}
    for item in expected:
        relative = item["path"]
        p = root / relative
        st = p.lstat()
        assert p.is_file() and not p.is_symlink() and st.st_nlink == 1, relative
        assert st.st_size == item["bytes"] and sha(p) == item["sha256"], relative
        result[relative] = {"sha256":item["sha256"],"dev":st.st_dev,"ino":st.st_ino,
                            "nlink":st.st_nlink,"mode":st.st_mode,"uid":st.st_uid,"mtimeNs":st.st_mtime_ns}
    return result

def generated_input_pins(receiver, root, plan, output):
    binding=receiver["generatedInputs"]
    manifest=pathlib.Path(binding["path"])
    assert manifest==output/"receiver-generated-inputs.json"
    assert manifest.is_file() and not manifest.is_symlink() and manifest.stat().st_nlink==1
    assert sha(manifest)==binding["sha256"]
    data=json.loads(manifest.read_text());recipe=plan["qaLocalePreparation"]
    assert data["source"]==SOURCE and data["recipe"]==recipe
    assert data["command"]==[receiver["node"],receiver["pnpm"],*recipe["command"]]
    assert data["exitCode"]==0 and data["trackedSourceAndExistingDependenciesUnchanged"] is True
    assert data["logPath"]==str(output/"receiver-qa-prepare.log")
    assert sha(data["logPath"])==data["logSha256"]
    files=data["files"]
    assert len(files)==3 and [item["path"] for item in files]==recipe["outputs"]
    assert all(0<item["bytes"]<=recipe["perOutputBytesMax"] for item in files)
    assert sum(item["bytes"] for item in files)<=recipe["totalOutputBytesMax"]
    assert len({item["sha256"] for item in files})==1
    retained=pathlib.Path(data["retainedPayload"])
    assert retained==output/"generated-fixture-locales.json"
    assert retained.is_file() and not retained.is_symlink() and retained.stat().st_nlink==1
    assert retained.stat().st_size==files[0]["bytes"]<=recipe["retainedPayloadBytesMax"]
    assert sha(retained)==data["retainedPayloadSha256"]==files[0]["sha256"]
    return source_pins(root,files)

def dependency_pins(receiver, root):
    path = pathlib.Path(receiver["dependencies"]["path"])
    assert sha(path) == receiver["dependencies"]["sha256"], "Dependency manifest changed"
    data = json.loads(path.read_text())
    result = {}
    if receiver["dependencies"]["kind"] == "historical-absolute":
        for item in data["files"]:
            p = pathlib.Path(item["path"])
            assert p.is_file() and p.stat().st_size == item["bytes"], str(p)
            assert sha(p) == item["sha256"], str(p)
            result[str(p)] = item["sha256"]
        aliases = json.loads(pathlib.Path(receiver["aliasManifest"]["path"]).read_text())["aliases"]
        assert sha(receiver["aliasManifest"]["path"]) == receiver["aliasManifest"]["sha256"]
        for item in aliases:
            p = root / item["path"]
            assert p.is_symlink() and str(p.resolve()) == item["realpath"], item["path"]
            assert sha(p/"package.json") == item["packageSha256"], item["path"]
            result[item["path"]] = {"target":str(p.resolve()),"packageSha256":item["packageSha256"]}
    else:
        assert receiver["dependencies"]["kind"] == "owned-receiver"
        for item in data["entries"]:
            p = root / item["path"]
            if item["kind"] == "link":
                assert p.is_symlink() and os.readlink(p) == item["target"], item["path"]
                p.resolve().relative_to(root)
                result[item["path"]] = {"link":item["target"]}
            else:
                st=p.lstat()
                assert p.is_file() and not p.is_symlink() and st.st_nlink == 1, item["path"]
                assert st.st_size == item["bytes"] and sha(p) == item["sha256"], item["path"]
                result[item["path"]] = {"sha256":item["sha256"],"ino":st.st_ino,"dev":st.st_dev,"nlink":st.st_nlink}
    return hashlib.sha256(json.dumps(result,sort_keys=True,separators=(",",":")).encode()).hexdigest()

def state_bytes(paths):
    total = 0
    for root in paths:
        if pathlib.Path(root).is_file() and not pathlib.Path(root).is_symlink():
            total += pathlib.Path(root).stat().st_size
            continue
        for directory, dirs, files in os.walk(root,followlinks=False):
            dirs[:] = [name for name in dirs if not (pathlib.Path(directory)/name).is_symlink()]
            for name in files:
                p = pathlib.Path(directory)/name
                if not p.is_symlink():
                    try:total += p.stat().st_size
                    except FileNotFoundError:pass
    return total

def physical_probes(unit, group, seen):
    probes=[]
    for unused in range(2):
        state=unit_state(unit)
        values=state["properties"]
        live=[identity for identity in seen.values() if process_identity(identity["pid"]) == identity]
        closed = not group.exists() and not live and values.get("MainPID","0") == "0" and values.get("ControlPID","0") == "0" and values.get("ActiveState","inactive") in ["inactive","failed"]
        probes.append({"at":now(),"cgroupPresent":group.exists(),"ownedProcessesPresent":live,
                       "unitState":state,"closed":closed})
        time.sleep(0.5)
    return probes

def terminate(signum, frame):
    raise TimeoutError("Controller received signal "+str(signum))

def main():
    signal.signal(signal.SIGTERM,terminate)
    parser=argparse.ArgumentParser()
    parser.add_argument("--receiver",required=True)
    args=parser.parse_args()
    if not LAUNCH_ENABLED:
        print(json.dumps({"status":"HELD_NOT_LAUNCHED","source":SOURCE,"testCasesExecuted":0}))
        return 78
    receiver=json.loads(pathlib.Path(args.receiver).read_text())
    plan=json.loads((HERE/"plan.json").read_text())
    assert plan["source"] == SOURCE and plan["bounds"] == BOUNDS and receiver["source"] == SOURCE
    assert plan["rootAdmission"] is True and plan["pendingFinalSourceBinding"] is False and isinstance(plan["independentControllerReview"],str) and len(plan["independentControllerReview"])==64
    assert sha(HERE/"scope.json")==plan["scopeSha256"]
    scope=json.loads((HERE/"scope.json").read_text())
    assert scope["base"]==SOURCE
    writable_paths=scope["writablePaths"]
    assert len(writable_paths)==len(set(writable_paths)) and set(scope["lintPaths"])<=set(writable_paths) and set(scope["formatPaths"])==set(writable_paths)
    assert not set(writable_paths)&set(scope["immutableManifest"]["rows"])
    for pin in plan["configPins"]:
        assert pin["path"] not in writable_paths
    assert receiver["planSha256"] == sha(HERE/"plan.json")
    assert sha(HERE/"source-files.json") == plan["sourceFilesSha256"]
    specification=json.loads((HERE/"source-files.json").read_text())
    assert specification["source"] == SOURCE and len(specification["files"]) == plan["sourceCount"]
    root=pathlib.Path(receiver["sourceRoot"]).resolve()
    output=pathlib.Path(receiver["evidenceRoot"]).resolve()
    temporary=pathlib.Path(receiver["temporaryRoot"])
    assert root.is_dir() and not root.is_symlink() and output.is_dir() and not output.is_symlink()
    assert not temporary.exists() and len(str(temporary))+60 < 108
    assert receiver["unit"].startswith("tadazz-maintained-source-") and receiver["unit"].endswith(".service")
    unit=receiver["unit"];group=pathlib.Path("/sys/fs/cgroup/system.slice")/unit
    assert not group.exists()
    assert unit_state(unit)["properties"].get("ActiveState","inactive") in ["inactive","failed"]
    run=output/"qualification01"
    assert not run.exists(), "One attempt only"
    for d in [root, root/"extensions", root/"packages/socket", root/"packages/web"]:
        for name in [".env",".env.local",".env.test",".env.test.local"]:
            assert not (d/name).exists(), str(d/name)
    for rel in ["extensions/dist","packages/web/dist","packages/socket/dist","out","build"]:
        assert not (root/rel).exists(), "Compiled/full-site inputs are outside this source-only gate: "+rel
    node=pathlib.Path(receiver["node"])
    assert sha(node)==plan["node"]["sha256"]
    for pin in plan["toolPins"]:
        assert sha(root/pin["path"]) == pin["sha256"], pin["path"]
    assert sha(root/plan["config"]) == plan["configSha256"]
    assert sha(root/"pnpm-lock.yaml") == plan["lockSha256"]
    before=source_pins(root,specification["files"]);dep_before=dependency_pins(receiver,root)
    assert not set(plan["qaLocalePreparation"]["outputs"])&set(writable_paths)
    generated_before=generated_input_pins(receiver,root,plan,output)
    for pin in plan["configPins"]:assert sha(root/pin["path"])==pin["sha256"]
    for p,h in scope["immutableManifest"]["rows"].items():assert sha(root/p)==h
    assert sha(receiver["pnpm"])==receiver["pnpmSha256"]
    assert sha(receiver["childDriver"])==plan["childDriverSha256"]
    assert sha(receiver["privatePlan"])==sha(HERE/"plan.json") and sha(receiver["privateScope"])==plan["scopeSha256"]
    original_bytes={p:(root/p).read_bytes() for p in writable_paths}
    resources=sample(root)
    assert resources["MemAvailable"]>=BOUNDS["memoryFloorBytes"] and resources["diskFreeBytes"]>=BOUNDS["diskFloorBytes"], resources
    assert state_bytes([output])<BOUNDS["evidenceCeilingBytes"]
    run.mkdir(mode=0o700);temporary.mkdir(mode=0o700)
    uid,gid=int(receiver["uid"]),int(receiver["gid"])
    os.chown(run,uid,gid);os.chown(temporary,uid,gid)
    for name in ["cache","data","config"]:
        d=run/name;d.mkdir(mode=0o700);os.chown(d,uid,gid)
    for name in ["user.npmrc","global.npmrc"]:
        target=run/"config"/name
        with target.open("x") as stream:stream.write("")
        target.chmod(0o600);os.chown(target,uid,gid)
    preimages=output/"preimages";preimages.mkdir(mode=0o700)
    for relative,data in original_bytes.items():
        target=preimages/relative;target.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
        with target.open("xb")as stream:stream.write(data)
        target.chmod(0o600);assert target.stat().st_nlink==1
    writable=[run,temporary,*[root/p for p in writable_paths]]
    assert all(p.is_file() and not p.is_symlink() and p.stat().st_nlink==1 for p in writable[2:])
    command=["/usr/bin/python3","-B",receiver["childDriver"],"--receiver",args.receiver,
             "--plan",receiver["privatePlan"],"--scope",receiver["privateScope"],"--output",str(run)]
    properties=["PrivateNetwork=yes","PrivateTmp=yes","ProtectSystem=strict","ProtectHome=yes",
        "NoNewPrivileges=yes","RestrictAddressFamilies=AF_UNIX","MemoryMax=8589934592",
        "MemorySwapMax=0","CPUQuota=100%","TasksMax=128","KillMode=control-group",
        "RuntimeMaxSec=180","TimeoutStopSec=10","UMask=0077","User="+str(uid),"Group="+str(gid),
        "ReadWritePaths="+" ".join(str(p) for p in writable)]
    environment=["PATH="+str(node.parent)+":/usr/bin:/bin","CI=true",
        "TMPDIR="+str(temporary),"TMP="+str(temporary),"TEMP="+str(temporary),
        "XDG_CACHE_HOME="+str(run/"cache"),"XDG_DATA_HOME="+str(run/"data"),
        "XDG_CONFIG_HOME="+str(run/"config"),
        "NPM_CONFIG_USERCONFIG="+str(run/"config"/"user.npmrc"),
        "NPM_CONFIG_GLOBALCONFIG="+str(run/"config"/"global.npmrc"),
        "NODE_OPTIONS=--max-old-space-size=1024"]
    launcher=["systemd-run","--wait","--pipe","--collect","--unit="+unit,
        "--working-directory="+str(root),*["--property="+p for p in properties],
        "/usr/bin/env","-i",*environment,"/usr/bin/timeout","--signal=TERM","--kill-after=10s","150s",*command]
    record={"source":SOURCE,"scope":"Original-tool bounded maintained-source edit pass; actual residuals retained, no application cases or whole-CI acceptance",
        "started":now(),"command":launcher,"testCommand":command,"unit":unit,"resourcesBefore":resources,
        "sourcePinCount":len(before),"dependencyDigestBefore":dep_before,"cleanupActions":[],
        "generatedInputCount":len(generated_before),"generatedInputManifestSha256":receiver["generatedInputs"]["sha256"],
        "controllerPidIdentity":process_identity(os.getpid()),"InvocationID":None,"actualUnitProperties":None,
        "receiverProfileSha256":sha(args.receiver),"controllerSha256":sha(__file__),
        "planSha256":sha(HERE/"plan.json"),"sourceFilesSha256":sha(HERE/"source-files.json")}
    save(run/"execution.json",record)
    seen={};start=time.monotonic();process=None
    try:
        with (run/"stdout.log").open("xb") as log:
            process=subprocess.Popen(launcher,stdout=log,stderr=subprocess.STDOUT)
            record["launcherPidIdentity"]=process_identity(process.pid)
            if record["launcherPidIdentity"]:
                ident=record["launcherPidIdentity"];seen[(ident["pid"],ident["startTicks"])]=ident
            while process.poll() is None:
                current=unit_state(unit);values=current["properties"]
                invocation=values.get("InvocationID")
                if invocation:
                    if record["InvocationID"] is None:
                        record["InvocationID"]=invocation
                        save(run/"execution.json",record)
                    assert invocation==record["InvocationID"], "Owned unit identity changed"
                    if values.get("MainPID","0")!="0":
                        record["actualUnitProperties"]=values
                        assert values.get("MemoryMax")=="8589934592" and values.get("MemorySwapMax")=="0"
                        assert values.get("TasksMax")=="128" and values.get("CPUQuotaPerSecUSec")=="1s"
                        assert values.get("PrivateNetwork")=="yes" and values.get("KillMode")=="control-group"
                        assert values.get("RuntimeMaxUSec")=="3min" and values.get("TimeoutStopUSec")=="10s"
                        assert "AF_UNIX" in values.get("RestrictAddressFamilies","") and "AF_INET" not in values.get("RestrictAddressFamilies","")
                try:current_pids=(group/"cgroup.procs").read_text().split()
                except FileNotFoundError:current_pids=[]
                if current_pids:
                    for pid in current_pids:
                        identity=process_identity(pid)
                        if identity:
                            seen[(identity["pid"],identity["startTicks"])]=identity
                            try:
                                if pathlib.Path(os.readlink(pathlib.Path("/proc")/pid/"exe")).resolve()==node.resolve():
                                    record.setdefault("nodeProcesses",{})[pid]=identity
                            except (FileNotFoundError,ProcessLookupError):pass
                if time.monotonic()-start>BOUNDS["monitorSeconds"] or state_bytes([output,temporary,*writable[2:]])>BOUNDS["evidenceCeilingBytes"] or shutil.disk_usage(root).free<1073741824:
                    record["cleanupActions"].append("Stopped this exact owned unit on finite wall/output guard")
                    if record["InvocationID"]:
                        assert unit_state(unit)["properties"].get("InvocationID")==record["InvocationID"]
                    subprocess.run(["systemctl","stop",unit],capture_output=True,timeout=15)
                    break
                time.sleep(0.2)
            record["exitCode"]=process.wait(timeout=15)
    except BaseException as exc:
        record["controllerError"]=type(exc).__name__+": "+str(exc)
        current=unit_state(unit)["properties"]
        if current.get("InvocationID") and current.get("InvocationID")==record["InvocationID"]:
            record["cleanupActions"].append("Stopped exact matching InvocationID after controller failure")
            subprocess.run(["systemctl","stop",unit],capture_output=True,timeout=15)
        if process is not None:
            try:record["exitCode"]=process.wait(timeout=15)
            except subprocess.TimeoutExpired:record["launcherStillPresent"]=process_identity(process.pid)
    finally:
        record["seconds"]=time.monotonic()-start
        record["ownedProcesses"]=list(seen.values())
        record["physicalClosure"]=physical_probes(unit,group,seen)
        record["closurePass"]=all(x["closed"] for x in record["physicalClosure"])
        save(run/"PHYSICAL_CLOSURE_INITIAL.json",{"source":SOURCE,"unit":unit,"InvocationID":record["InvocationID"],"probes":record["physicalClosure"],"closurePass":record["closurePass"]})
        try:
            changes=[];patches=[];postimages=output/"candidate"
            for item in specification["files"]:
                relative=item["path"];path=root/relative;st=path.lstat()
                assert path.is_file() and not path.is_symlink() and st.st_nlink==1,relative
                assert st.st_uid==before[relative]["uid"] and st.st_mode==before[relative]["mode"],relative
                current=sha(path)
                if relative not in writable_paths:
                    assert current==item["sha256"],"Non-allowlisted source changed: "+relative
                elif current!=item["sha256"]:
                    data=path.read_bytes()
                    target=postimages/relative;target.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
                    with target.open("xb")as stream:stream.write(data)
                    target.chmod(0o600)
                    changes.append({"path":relative,"beforeSha256":item["sha256"],"afterSha256":current,"bytes":len(data),"nlink":st.st_nlink})
                    patches.extend(difflib.unified_diff(original_bytes[relative].decode().splitlines(True),data.decode().splitlines(True),fromfile="a/"+relative,tofile="b/"+relative))
            assert all(sha(root/p)==h for p,h in scope["immutableManifest"]["rows"].items())
            assert all(sha(root/p["path"])==p["sha256"] for p in plan["configPins"])
            record["sourceWriteScopePreserved"]=True
            record["immutableAndConfigsUnchanged"]=True
            record["changes"]=changes
            with (output/"SOURCE_CHANGES.patch").open("x")as stream:stream.writelines(patches)
            (output/"SOURCE_CHANGES.patch").chmod(0o600)
            record["patchSha256"]=sha(output/"SOURCE_CHANGES.patch")
        except Exception as exc:
            record["sourceWriteScopePreserved"]=False;record["sourceRecheckError"]=type(exc).__name__+": "+str(exc)
        try:record["generatedInputsUnchanged"]=generated_input_pins(receiver,root,plan,output)==generated_before
        except Exception as exc:
            record["generatedInputsUnchanged"]=False;record["generatedInputRecheckError"]=type(exc).__name__+": "+str(exc)
        try:record["dependenciesUnchanged"]=dependency_pins(receiver,root)==dep_before
        except Exception as exc:
            record["dependenciesUnchanged"]=False;record["dependencyRecheckError"]=type(exc).__name__+": "+str(exc)
        raw=None
        if (run/"TOOL_RESULTS.json").is_file():
            try:raw=json.loads((run/"TOOL_RESULTS.json").read_text())
            except Exception as exc:record["reportParseError"]=type(exc).__name__+": "+str(exc)
        if isinstance(raw,dict):
            assert raw["source"]==SOURCE
            record["toolResults"]=raw
            record["toolResultsSha256"]=sha(run/"TOOL_RESULTS.json")
            record["stepsComplete"]=raw.get("complete") is True
            record["lintAfterPass"]=raw.get("lintAfterPass") is True
            record["formatCheckPass"]=raw.get("formatCheckPass") is True
        record["applicationCasesExecuted"]=0
        record["candidateReviewable"]=bool(record.get("sourceWriteScopePreserved") and record.get("immutableAndConfigsUnchanged") and record.get("dependenciesUnchanged") and record.get("generatedInputsUnchanged") and record.get("stepsComplete") and record.get("closurePass") and not record.get("cleanupActions") and not record.get("controllerError"))
        record["finished"]=now();record["resourcesAfter"]=sample(root)
        record["logSha256"]=sha(run/"stdout.log") if (run/"stdout.log").exists() else None
        record["result"]="PASS" if record.get("exitCode")==0 and record.get("lintAfterPass") and record.get("formatCheckPass") and record["candidateReviewable"] and record["InvocationID"] and record["actualUnitProperties"] else "FAIL"
        record["wholeRepositoryLintOrFormatClaim"]=False
        record["candidateRequiresIndependentDiffReview"]=True
        save(run/"execution.json",record)
        save(run/"PHYSICAL_CLOSURE.json",{"source":SOURCE,"unit":unit,"InvocationID":record["InvocationID"],"probes":record["physicalClosure"],"closurePass":record["closurePass"],"result":record["result"],"executionSha256":sha(run/"execution.json")})
    print(json.dumps({"result":record["result"],"source":SOURCE,"counts":record.get("counts"),"closurePass":record["closurePass"],"receipt":str(run/"execution.json"),"sha256":sha(run/"execution.json")}))
    return 0 if record["result"]=="PASS" else 1

if __name__=="__main__":
    sys.exit(main())
