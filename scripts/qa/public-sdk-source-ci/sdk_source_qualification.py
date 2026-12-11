import argparse, collections, datetime, hashlib, json, os, pathlib, shutil, signal, subprocess, sys, time

LAUNCH_ENABLED = True
SOURCE = "ce6ddfb924e30b39b8bd87b0fb6af99096f31df7"
BOUNDS = {"MemoryMax":1610612736,"MemorySwapMax":0,"CPUQuota":"100%","TasksMax":128,"childSeconds":150,"RuntimeMaxSec":180,"TimeoutStopSec":10,"monitorSeconds":195,"PrivateNetwork":True,"RestrictAddressFamilies":"AF_UNIX","memoryFloorBytes":3221225472,"diskFloorBytes":1124073472,"evidenceCeilingBytes":33554432}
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
    assert plan["rootAdmission"] is True and isinstance(plan["independentControllerReview"],str) and len(plan["independentControllerReview"])==64
    assert receiver["planSha256"] == sha(HERE/"plan.json")
    assert sha(HERE/"source-files.json") == plan["sourceFilesSha256"]
    specification=json.loads((HERE/"source-files.json").read_text())
    assert specification["source"] == SOURCE and len(specification["files"]) == plan["sourceCount"]
    root=pathlib.Path(receiver["sourceRoot"]).resolve()
    output=pathlib.Path(receiver["evidenceRoot"]).resolve()
    temporary=pathlib.Path(receiver["temporaryRoot"])
    assert root.is_dir() and not root.is_symlink() and output.is_dir() and not output.is_symlink()
    assert not temporary.exists() and len(str(temporary))+60 < 108
    assert receiver["unit"].startswith("tadazz-sdk-source-") and receiver["unit"].endswith(".service")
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
    resources=sample(root)
    assert resources["MemAvailable"]>=BOUNDS["memoryFloorBytes"] and resources["diskFreeBytes"]>=BOUNDS["diskFloorBytes"], resources
    assert state_bytes([output])<BOUNDS["evidenceCeilingBytes"]
    run.mkdir(mode=0o700);temporary.mkdir(mode=0o700)
    uid,gid=int(receiver["uid"]),int(receiver["gid"])
    os.chown(run,uid,gid);os.chown(temporary,uid,gid)
    for name in ["cache","data"]:
        d=run/name;d.mkdir(mode=0o700);os.chown(d,uid,gid)
    writable=[run,temporary,root/"node_modules/.vite-temp",root/"extensions/node_modules/.vite-temp"]
    for p in writable[2:]:
        assert p.is_dir() and not p.is_symlink()
    test_files=[group["path"].removeprefix("extensions/") for group in plan["testGroups"]]
    expected_names=[group["suite"]+" "+name for group in plan["testGroups"] for name in group["caseNames"]]
    assert len(expected_names)==28 and len(set(expected_names))==28
    assert all(sha(root/group["path"])==group["sha256"] for group in plan["testGroups"])
    command=[str(node),str(root/"node_modules/vitest/vitest.mjs"),"run","--config","vitest.config.ts",
             *test_files,"--maxWorkers=1","--no-file-parallelism","--retry=0",
             "--reporter=default","--reporter=json","--reporter=junit",
             "--outputFile.json="+str(run/"report.json"),"--outputFile.junit="+str(run/"junit.xml")]
    properties=["PrivateNetwork=yes","PrivateTmp=yes","ProtectSystem=strict","ProtectHome=yes",
        "NoNewPrivileges=yes","RestrictAddressFamilies=AF_UNIX","MemoryMax=1610612736",
        "MemorySwapMax=0","CPUQuota=100%","TasksMax=128","KillMode=control-group",
        "RuntimeMaxSec=180","TimeoutStopSec=10","UMask=0077","User="+str(uid),"Group="+str(gid),
        "ReadWritePaths="+" ".join(str(p) for p in writable)]
    environment=["PATH="+str(node.parent)+":/usr/bin:/bin","CI=true","NODE_ENV=test",
        "TMPDIR="+str(temporary),"TMP="+str(temporary),"TEMP="+str(temporary),
        "XDG_CACHE_HOME="+str(run/"cache"),"XDG_DATA_HOME="+str(run/"data"),
        "NODE_OPTIONS=--max-old-space-size=1024"]
    launcher=["systemd-run","--wait","--pipe","--collect","--unit="+unit,
        "--working-directory="+str(root/"extensions"),*["--property="+p for p in properties],
        "/usr/bin/env","-i",*environment,"/usr/bin/timeout","--signal=TERM","--kill-after=10s","150s",*command]
    record={"source":SOURCE,"scope":"28 source-bound synthetic author cases; not original real SDK build/publication/browser acceptance",
        "started":now(),"command":launcher,"testCommand":command,"unit":unit,"resourcesBefore":resources,
        "sourcePinCount":len(before),"dependencyDigestBefore":dep_before,"cleanupActions":[],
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
                        assert values.get("MemoryMax")=="1610612736" and values.get("MemorySwapMax")=="0"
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
        try:record["sourceUnchanged"]=source_pins(root,specification["files"])==before
        except Exception as exc:
            record["sourceUnchanged"]=False;record["sourceRecheckError"]=type(exc).__name__+": "+str(exc)
        try:record["dependenciesUnchanged"]=dependency_pins(receiver,root)==dep_before
        except Exception as exc:
            record["dependenciesUnchanged"]=False;record["dependencyRecheckError"]=type(exc).__name__+": "+str(exc)
        raw=None
        if (run/"report.json").is_file():
            try:raw=json.loads((run/"report.json").read_text())
            except Exception as exc:record["reportParseError"]=type(exc).__name__+": "+str(exc)
        if isinstance(raw,dict):
            cases=[a for result in raw.get("testResults",[]) for a in result.get("assertionResults",[])]
            record["counts"]=dict(collections.Counter(a["status"] for a in cases))
            record["cases"]=[{"name":a["fullName"],"status":a["status"],"failureMessages":a.get("failureMessages",[])} for a in cases]
            record["namesExact"]=sorted(a["fullName"] for a in cases)==sorted(expected_names)
            actual_files=sorted(str(pathlib.Path(x["name"]).resolve()) for x in raw.get("testResults",[]))
            record["fileSetExact"]=actual_files==sorted(str((root/group["path"]).resolve()) for group in plan["testGroups"])
            record["rawSuccess"]=raw.get("success") is True
            record["runtimeErrorsAbsent"]=raw.get("numRuntimeErrorTestSuites",0)==0 and not raw.get("unhandledErrors",[])
            record["reportSha256"]=sha(run/"report.json")
        record["finished"]=now();record["resourcesAfter"]=sample(root)
        record["logSha256"]=sha(run/"stdout.log") if (run/"stdout.log").exists() else None
        record["result"]="PASS" if record.get("exitCode")==0 and record.get("rawSuccess") and record.get("counts")=={"passed":28} and record.get("namesExact") and record.get("fileSetExact") and record.get("runtimeErrorsAbsent") and record["InvocationID"] and record["actualUnitProperties"] and record["closurePass"] and record["sourceUnchanged"] and record["dependenciesUnchanged"] and not record["cleanupActions"] and not record.get("controllerError") else "FAIL"
        save(run/"execution.json",record)
        save(run/"PHYSICAL_CLOSURE.json",{"source":SOURCE,"unit":unit,"InvocationID":record["InvocationID"],"probes":record["physicalClosure"],"closurePass":record["closurePass"],"result":record["result"],"executionSha256":sha(run/"execution.json")})
    print(json.dumps({"result":record["result"],"source":SOURCE,"counts":record.get("counts"),"closurePass":record["closurePass"],"receipt":str(run/"execution.json"),"sha256":sha(run/"execution.json")}))
    return 0 if record["result"]=="PASS" else 1

if __name__=="__main__":
    sys.exit(main())
