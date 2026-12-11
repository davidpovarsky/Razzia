import argparse, ast, datetime, hashlib, json, os, pathlib, signal, subprocess, sys, time

HERE=pathlib.Path(__file__).resolve().parent
SOURCE="84bbd9d81b85a3620879bd1f672814be1153d778"

def sha(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()

def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def identity(pid):
    try:
        text=(pathlib.Path("/proc")/str(pid)/"stat").read_text()
        return {"pid":int(pid),"startTicks":text.rsplit(")",1)[1].split()[19]}
    except (FileNotFoundError,ProcessLookupError):return None

def state(unit):
    result=subprocess.run(["systemctl","show",unit,"--property=MainPID,ControlPID,ActiveState,SubState,ControlGroup,InvocationID,LoadState"],
                          capture_output=True,text=True,timeout=8)
    return {"returncode":result.returncode,"properties":dict(line.split("=",1) for line in result.stdout.splitlines() if "=" in line)}

def terminate(signum,frame):
    raise TimeoutError("Supervisor received signal "+str(signum))

def main():
    parser=argparse.ArgumentParser();parser.add_argument("--receiver",required=True)
    args=parser.parse_args()
    controller=HERE/"source_maintenance.py"
    tree=ast.parse(controller.read_text())
    enabled=[node.value.value for node in tree.body if isinstance(node,ast.Assign) and any(isinstance(target,ast.Name) and target.id=="LAUNCH_ENABLED" for target in node.targets)]
    if enabled!=[True]:
        print(json.dumps({"status":"HELD_NOT_LAUNCHED","source":SOURCE,"testCasesExecuted":0}));return 78
    signal.signal(signal.SIGTERM,terminate)
    receiver=json.loads(pathlib.Path(args.receiver).read_text())
    assert receiver["source"]==SOURCE
    output=pathlib.Path(receiver["evidenceRoot"]);unit=receiver["unit"]
    assert unit.startswith("tadazz-maintained-source-") and unit.endswith(".service")
    group=pathlib.Path("/sys/fs/cgroup/system.slice")/unit
    assert not group.exists() and not (output/"qualification01").exists()
    marker=output/"ONE_ATTEMPT.json"
    with marker.open("x") as stream:
        json.dump({"source":SOURCE,"at":now(),"unit":unit,"controllerSha256":sha(controller),"supervisorPidIdentity":identity(os.getpid())},stream,indent=2)
    marker.chmod(0o600)
    process=None;controller_identity=None;error=None;exit_code=None;cleanup=[]
    started=time.monotonic()
    try:
        with (output/"controller.stdout.log").open("xb") as log:
            process=subprocess.Popen([sys.executable,"-B",str(controller),"--receiver",args.receiver],stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
            controller_identity=identity(process.pid)
            exit_code=process.wait(timeout=330)
    except BaseException as exc:
        error=type(exc).__name__+": "+str(exc)
        if process is not None and controller_identity and identity(process.pid)==controller_identity:
            cleanup.append("Terminated exact owned controller identity to invoke its unit cleanup")
            process.terminate()
            try:exit_code=process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.kill();exit_code=process.wait(timeout=10)
                cleanup.append("Killed only the still-matching owned controller after20s")
    execution_path=output/"qualification01/execution.json"
    execution={}
    if execution_path.exists():
        try:execution=json.loads(execution_path.read_text())
        except Exception as exc:error=(error or "")+"; unreadable execution: "+str(exc)
    assert execution.get("source",SOURCE)==SOURCE and execution.get("unit",unit)==unit
    current=state(unit)["properties"]
    invocation=execution.get("InvocationID")
    if (group.exists() or current.get("MainPID","0")!="0") and invocation and current.get("InvocationID")==invocation:
        cleanup.append("Stopped exact owned matching InvocationID after controller exit")
        subprocess.run(["systemctl","stop",unit],capture_output=True,timeout=15)
    identities=list(execution.get("ownedProcesses",[]))
    for extra in [controller_identity,execution.get("launcherPidIdentity")]:
        if extra and extra not in identities:identities.append(extra)
    probes=[]
    for unused in range(2):
        observed=state(unit);values=observed["properties"]
        live=[item for item in identities if identity(item["pid"])==item]
        closed=not group.exists() and not live and values.get("MainPID","0")=="0" and values.get("ControlPID","0")=="0" and values.get("ActiveState","inactive") in ["inactive","failed"]
        probes.append({"at":now(),"controllerGone":controller_identity is None or identity(controller_identity["pid"])!=controller_identity,"cgroupPresent":group.exists(),"ownedProcessesPresent":live,"unitState":observed,"closed":closed})
        time.sleep(0.5)
    closed=all(item["closed"] and item["controllerGone"] for item in probes)
    passed=exit_code==0 and execution.get("result")=="PASS" and closed and not error and not cleanup
    result={"source":SOURCE,"scope":"Bounded original-tool source repair and residual collection; no application tests or global-CI acceptance",
        "result":"PASS" if passed else "FAIL","status":"PASS_AND_PHYSICALLY_CLOSED" if passed else "FAIL_CLOSED" if closed else "CLOSURE_FAILED",
        "startedControllerIdentity":controller_identity,"exitCode":exit_code,"controllerError":error,"cleanupActions":cleanup,
        "unit":unit,"InvocationID":invocation,"probes":probes,"closurePass":closed,
        "executionSha256":sha(execution_path) if execution_path.exists() else None,"counts":execution.get("counts"),
        "controllerSha256":sha(controller),"supervisorSha256":sha(__file__),"seconds":time.monotonic()-started,
        "finished":now()}
    target=output/"EXTERNAL_FINAL_RESULT.json"
    with target.open("x") as stream:json.dump(result,stream,indent=2);stream.write("\n")
    target.chmod(0o600)
    print(json.dumps({"source":SOURCE,"result":result["result"],"counts":result["counts"],"closurePass":closed,"receipt":str(target),"sha256":sha(target)}))
    return 0 if passed else 1

if __name__=="__main__":
    sys.exit(main())
