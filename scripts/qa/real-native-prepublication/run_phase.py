import argparse,datetime,json,os,pathlib,re,shutil,signal,subprocess,sys,time
from common import HERE,SOURCE,sha,save,read,controls,verify_source,verify_inputs
from receiver_support import prepare_compile,collect_children,finish_children,probe_children,publish_compiled_binding,verify_compiled_binding,verify_decoder,make_outputs_readable
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def identity(pid):
    try:return {"pid":int(pid),"start":int((pathlib.Path("/proc")/str(pid)/"stat").read_text().rsplit(")",1)[1].split()[19])}
    except (FileNotFoundError,ProcessLookupError):return None
def state(unit):
    p=subprocess.run(["systemctl","show",unit,"--property=MainPID,ControlPID,ActiveState,SubState,ControlGroup,InvocationID,LoadState"],capture_output=True,text=True,timeout=5)
    values=dict(l.split("=",1) for l in p.stdout.splitlines() if "=" in l)
    required={"MainPID","ControlPID","ActiveState","SubState","ControlGroup","InvocationID","LoadState"}
    if p.returncode not in (0,1) or not required.issubset(values):
        raise RuntimeError("Incomplete systemctl observation rc="+str(p.returncode)+": "+p.stderr[:300])
    return values
def signal_received(signum,frame):raise TimeoutError("Supervisor signal "+str(signum))
def validate_build(out,source,specs):
    b=read(out/"BUILD_MANIFEST.json")
    assert b["sourceCommit"]==SOURCE and b["sourceUnchanged"] is True
    expected={r["path"]:r for r in specs["files"]}
    input_names=set()
    for r in b["inputs"]:
        p=pathlib.Path(r["path"]);assert sha(p)==r["sha256"]
        input_names.add(str(p))
        if source in p.parents and "node_modules" not in p.relative_to(source).parts:
            rel=str(p.relative_to(source));assert rel in expected and r["sha256"]==expected[rel]["sha256"],"Unexpected first-party read: "+rel
        else:
            assert "node_modules" in p.parts or p==HERE/"fixture.tsx","Unexpected build input: "+str(p)
    for r in b["outputs"]:assert sha(out/r["name"])==r["sha256"]
    assert b["fixtureSha256"]==sha(HERE/"fixture.tsx")
    return {"actualInputs":len(input_names),"outputs":b["outputs"],"manifestSha256":sha(out/"BUILD_MANIFEST.json")}
def failure_diagnostics(unit,source,evidence,phase,rec,since):
    # Read-only evidence, after original physical finalization; never a cleanup gate.
    started=time.monotonic();deadline=started+12;until=time.time()
    fields="MESSAGE,UNIT,JOB_TYPE,JOB_RESULT,MESSAGE_ID,_SYSTEMD_UNIT,_PID,__REALTIME_TIMESTAMP"
    journal=["journalctl","--quiet","--no-pager","--boot","--since=@"+str(int(since)),"--until=@"+str(int(until)+1),"--output=json","--output-fields="+fields]
    properties="Id,LoadState,ActiveState,SubState,Result,LoadError,MainPID,ExecMainCode,ExecMainStatus,InvocationID,Requires,Requisite,BindsTo,After,RequiresMountsFor,WorkingDirectory,FragmentPath,Job"
    commands=[
      ("owned-unit",["systemctl","show",unit,"--property="+properties]),
      ("source-mount",["findmnt","--json","--target",str(source),"--output=TARGET,SOURCE,FSTYPE"]),
      ("owned-unit-journal",journal+["--lines=40","--unit="+unit]),
      ("manager-journal",journal+["--lines=80","_PID=1"]),
    ]
    record={"source":SOURCE,"phase":phase,"unit":unit,"at":now(),"status":"READ_ONLY_POST_CLOSURE_DIAGNOSTICS","sinceEpoch":since,"untilEpoch":until,"maximumSeconds":12,"maximumReceiptBytes":262144,"stdoutLimitBytesEach":16384,"stderrLimitBytesEach":2048,"commands":[],"noServiceOrMountMutation":True,"applicationAcceptanceClaim":False}
    for name,command in commands:
        remaining=deadline-time.monotonic()
        if remaining<=0:
            record["commands"].append({"name":name,"command":command,"status":"NOT_RUN_DIAGNOSTIC_DEADLINE"});continue
        row={"name":name,"command":command};stdout=b"";stderr=b""
        try:
            result=subprocess.run(command,capture_output=True,timeout=min(3,remaining),env={**os.environ,"SYSTEMD_PAGER":"cat","SYSTEMD_COLORS":"0"})
            row.update(status="OBSERVED",returncode=result.returncode);stdout=result.stdout;stderr=result.stderr
        except subprocess.TimeoutExpired as exc:
            row.update(status="DIAGNOSTIC_TIMEOUT",error=type(exc).__name__);stdout=exc.stdout or b"";stderr=exc.stderr or b""
        except BaseException as exc:row.update(status="DIAGNOSTIC_ERROR",error=type(exc).__name__+": "+str(exc)[:512])
        row.update(stdout=stdout[:16384].decode("utf-8","replace"),stderr=stderr[:2048].decode("utf-8","replace"),stdoutBytes=len(stdout),stderrBytes=len(stderr),truncated=len(stdout)>16384 or len(stderr)>2048)
        record["commands"].append(row)
    record["seconds"]=time.monotonic()-started
    record["complete"]=len(record["commands"])==4 and all(r["status"]=="OBSERVED" and r["returncode"]==0 and not r["truncated"] for r in record["commands"])
    assert len((json.dumps(record,indent=2)+"\n").encode())<=262144,"Diagnostic receipt ceiling exceeded"
    target=evidence/(phase+"-systemd-diagnostics.json");save(target,record);os.chown(target,rec["uid"],rec["gid"])
    return {"path":str(target),"sha256":sha(target),"bytes":target.stat().st_size,"complete":record["complete"],"seconds":record["seconds"],"readOnly":True}
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--receiver",required=True);ap.add_argument("--phase",choices=["compile","build","capture"],required=True);a=ap.parse_args()
    plan=read(HERE/"plan.json")
    if plan["enabled"] is not True:print("HELD_NOT_STARTED");return 78
    assert os.geteuid()==0 and plan["source"]==SOURCE
    rec=read(a.receiver);assert rec["source"]==SOURCE and rec["status"]=="PREPARED_NOT_EXECUTED"
    root=pathlib.Path(rec["root"]);source=pathlib.Path(rec["sourceRoot"]);evidence=pathlib.Path(rec["evidenceRoot"])
    assert root.resolve()==root and evidence==root/"evidence" and root.stat().st_uid==rec["uid"]
    assert re.fullmatch("[0-9]+",rec["runId"]) and rec["attempt"]=="1"
    assert rec["controlsSha256"]==controls()
    verify_source(source);verify_inputs(rec["inputManifest"],rec["inputManifestSha256"])
    assert sha(rec["node"])==rec["nodeSha256"]==plan["node"]["sha256"]
    verify_decoder(rec["decoderAttestation"],rec["decoderAttestationSha256"])
    if a.phase!="compile":
        rec=verify_compiled_binding(rec)
        assert sha(rec["locator"])==rec["locatorSha256"]
    specs=read(HERE/"source-files.json")
    build=evidence/"native-build-01";output=evidence/("package-compile-01" if a.phase=="compile" else "native-build-01" if a.phase=="build" else "native-inspection-01")
    if a.phase=="capture":
        previous=read(evidence/"build-FINAL.json")
        assert previous["executionPass"] is True and previous["closurePass"] is True and previous["afterInputPins"] is True
        validate_build(build,source,specs)
    mem=int(next(l.split()[1] for l in pathlib.Path("/proc/meminfo").read_text().splitlines() if l.startswith("MemAvailable:")))*1024
    disk=shutil.disk_usage(evidence).free
    assert mem>=3*1024**3 and disk>=2*1024**3,"Original fresh resource floor"
    unit="tadazz-real-native-"+rec["runId"]+"-"+rec["attempt"]+"-"+a.phase+".service"
    before=state(unit);group=pathlib.Path("/sys/fs/cgroup/system.slice")/unit
    assert not group.exists() and before.get("MainPID","0")=="0" and before.get("LoadState")=="not-found"
    assert not output.exists()
    marker=evidence/(a.phase+"-ONE_ATTEMPT.json")
    save(marker,{"source":SOURCE,"at":now(),"unit":unit,"freshMemAvailable":mem,"freshDiskFree":disk,"originalGuardUnchanged":True})
    os.chown(marker,rec["uid"],rec["gid"])
    tmp=root/"tmp"/a.phase;tmp.mkdir(mode=0o700);os.chown(tmp,rec["uid"],rec["gid"])
    if a.phase=="compile":
        prepare_compile(output,rec,unit)
        command=["systemd-run","--unit="+unit,"--wait","--collect",
          "--property=Type=exec","--property=User=0","--property=Group=0",
          "--property=PrivateNetwork=yes","--property=MemoryMax=1073741824","--property=MemorySwapMax=0",
          "--property=CPUQuota=100%","--property=TasksMax=128","--property=RuntimeMaxSec=140",
          "--property=KillMode=control-group","--property=WorkingDirectory="+str(source),
          "--setenv=TMPDIR="+str(tmp),"--setenv=PATH="+str(pathlib.Path(rec["node"]).parent)+":/usr/bin:/bin",
          "--setenv=PYTHONDONTWRITEBYTECODE=1","--setenv=GIT_NO_LAZY_FETCH=1",
          "/usr/bin/python3","-B",str(HERE/"pack-then-compile.py"),str(output)]
    else:
        command=["systemd-run","--unit="+unit,"--wait","--collect",
          "--property=Type=exec","--property=User="+str(rec["uid"]),"--property=Group="+str(rec["gid"]),
          "--property=PrivateNetwork=yes","--property=MemoryMax=1610612736","--property=MemorySwapMax=0",
          "--property=CPUQuota=100%","--property=TasksMax=128","--property=RuntimeMaxSec=175","--property=TimeoutStopSec=10",
          "--property=KillMode=control-group","--property=NoNewPrivileges=yes","--property=ProtectSystem=strict",
          "--property=ProtectHome=read-only","--property=WorkingDirectory="+str(source),
          "--property=ReadWritePaths="+str(evidence)+" "+str(tmp),
          "--setenv=TADAZZ_NATIVE_NODE="+rec["node"],"--setenv=TADAZZ_NATIVE_BROWSER_CACHE="+rec["browserCache"],
          "--setenv=TMPDIR="+str(tmp),"--setenv=PATH="+str(pathlib.Path(rec["node"]).parent)+":/usr/bin:/bin",
          "--setenv=GIT_NO_LAZY_FETCH=1","/usr/bin/python3","-B",str(HERE/"run-bounded.py"),
          a.phase,str(source),SOURCE,str(output),str(HERE/"native-check.mjs"),str(build),rec["locator"]]
    signal.signal(signal.SIGTERM,signal_received);signal.signal(signal.SIGINT,signal_received)
    process=None;client_identity=None;invocation=None;seen={};cleanup=[];lifecycle_errors=[];error=None;rc=None;started=time.monotonic();child_claims={};diagnostic_since=time.time()
    try:
        with (evidence/(a.phase+"-unit.log")).open("xb") as f:
            os.fchmod(f.fileno(),0o600);os.fchown(f.fileno(),rec["uid"],rec["gid"])
            logged=os.fstat(f.fileno())
            assert logged.st_uid==rec["uid"] and logged.st_gid==rec["gid"] and logged.st_nlink==1 and logged.st_mode & 0o777==0o600
            process=subprocess.Popen(command,stdout=f,stderr=subprocess.STDOUT,start_new_session=True)
            client_identity=identity(process.pid)
            while process.poll() is None:
                current=state(unit)
                if current.get("InvocationID"):invocation=current["InvocationID"]
                tasks=group/"cgroup.procs"
                if tasks.exists():
                    for pid in tasks.read_text().split():
                        obj=identity(pid)
                        if obj:seen[obj["pid"]]=obj
                if a.phase=="compile":collect_children(output,child_claims)
                if time.monotonic()-started>(155 if a.phase=="compile" else 190):raise TimeoutError("Finite receiver supervisor bound exceeded; original child limits unchanged")
                time.sleep(.5)
            rc=process.returncode
    except BaseException as exc:
        error=type(exc).__name__+": "+str(exc)
        lifecycle_errors.append({"stage":"unit-observation","error":error})
    finally:
        # Observation/stop failure must never skip the independent owned client.
        try:
            for cleanup_attempt in range(2):
                try:
                    current=state(unit)
                except BaseException as exc:
                    lifecycle_errors.append({"stage":"cleanup-state","attempt":cleanup_attempt+1,"error":type(exc).__name__+": "+str(exc)})
                    continue
                needs_stop=group.exists() or current.get("MainPID","0")!="0"
                if needs_stop:
                    if invocation and current.get("InvocationID")==invocation:
                        cleanup.append("Stopped only exact owned matching InvocationID")
                        try:
                            stopped=subprocess.run(["systemctl","stop",unit],capture_output=True,text=True,timeout=15)
                            if stopped.returncode!=0:
                                lifecycle_errors.append({"stage":"cleanup-stop","error":"systemctl stop rc="+str(stopped.returncode)+": "+stopped.stderr[:300]})
                        except BaseException as exc:
                            lifecycle_errors.append({"stage":"cleanup-stop","error":type(exc).__name__+": "+str(exc)})
                    else:
                        lifecycle_errors.append({"stage":"cleanup-owner","error":"Live unit has no confirmed matching InvocationID; no unowned unit stop attempted"})
                break
        except BaseException as exc:
            lifecycle_errors.append({"stage":"cleanup-unit-finalizer","error":type(exc).__name__+": "+str(exc)})
        finally:
            if process is not None:
                try:
                    if process.poll() is None:
                        if client_identity and identity(process.pid)==client_identity:
                            process.terminate();cleanup.append("Terminated exact owned systemd-run client identity")
                        else:
                            lifecycle_errors.append({"stage":"cleanup-client-owner","error":"Client identity unavailable or changed; no unverified signal"})
                        try:
                            rc=process.wait(timeout=5)
                        except subprocess.TimeoutExpired:
                            if client_identity and identity(process.pid)==client_identity:
                                process.kill();cleanup.append("Killed exact owned systemd-run client after5s")
                            else:
                                lifecycle_errors.append({"stage":"cleanup-client-kill-owner","error":"Client identity unavailable or changed; no unverified kill"})
                            try:rc=process.wait(timeout=5)
                            except BaseException as exc:lifecycle_errors.append({"stage":"cleanup-client-wait","error":type(exc).__name__+": "+str(exc)})
                    else:rc=process.returncode
                except BaseException as exc:
                    lifecycle_errors.append({"stage":"cleanup-client","error":type(exc).__name__+": "+str(exc)})
    if a.phase=="compile":finish_children(output,child_claims,cleanup,lifecycle_errors)
    report_path=evidence/(output.name+"-RESOURCE_REPORT.json")
    raw=None
    try:
        if report_path.is_file():
            raw=read(report_path)
            for item in raw.get("ownedPidStartIdentities",[]):seen[item["pid"]]=item
    except BaseException as exc:
        lifecycle_errors.append({"stage":"resource-report-read","error":type(exc).__name__+": "+str(exc)})
    probes=[]
    for probe_index in range(2):
        try:
            observed=state(unit)
            live=[v for v in seen.values() if identity(v["pid"])==v]
            client_gone=process is None or process.poll() is not None
            if client_identity:client_gone=client_gone and identity(client_identity["pid"])!=client_identity
            closed=not group.exists() and not live and client_gone and observed["MainPID"]=="0" and observed["ControlPID"]=="0" and observed["ActiveState"] in ["inactive","failed"]
            children=probe_children(child_claims) if a.phase=="compile" else []
            closed=closed and all(p["closed"] for p in children)
            probes.append({"at":now(),"observed":True,"state":observed,"cgroupExists":group.exists(),"matchingProcesses":live,"clientGone":client_gone,"compilerChildren":children,"closed":closed})
        except BaseException as exc:
            lifecycle_errors.append({"stage":"closure-probe","probe":probe_index+1,"error":type(exc).__name__+": "+str(exc)})
            probes.append({"at":now(),"observed":False,"closed":False,"error":type(exc).__name__+": "+str(exc)})
        try:time.sleep(.5)
        except BaseException as exc:lifecycle_errors.append({"stage":"closure-probe-spacing","error":type(exc).__name__+": "+str(exc)})
    closure=all(p["observed"] and p["closed"] for p in probes) and not lifecycle_errors
    pins=False;validation=None
    try:
        verify_source(source);verify_inputs(rec["inputManifest"],rec["inputManifestSha256"]);assert controls()==rec["controlsSha256"]
        verify_decoder(rec["decoderAttestation"],rec["decoderAttestationSha256"])
        if a.phase!="compile":verify_compiled_binding(rec)
        pins=True
        if a.phase=="compile":
            assert rc==0 and closure and not cleanup and not lifecycle_errors
            binding=publish_compiled_binding(output,rec)
            validation={"bindingSha256":sha(output/"COMPILED_BINDING.json"),"packages":2,"actualNewCompilation":True,"originalCompileReceiptSha256":binding["compileReceiptSha256"],"actualDecoderAttestationSha256":rec["decoderAttestationSha256"]}
        elif a.phase=="build":validation=validate_build(output,source,specs)
        else:
            validate_build(build,source,specs);r=read(output/"REPORT.json")
            assert r["sourceCommit"]==SOURCE and r["sourceUnchanged"] is True
            assert len(r["cases"])==28 and len(r["motions"])==2
            assert not r["errors"] and not r["blocked"] and not r["findings"],"Original raw errors/blocked/findings require review"
            phone=[c for c in r["cases"] if c["scene"]=="leaderboard" and c["locale"]=="he" and c["size"]=="phone"]
            assert len(phone)==2 and all(c.get("leaderboardControls",{}).get("passed") is True for c in phone),"Two genuine phone leaderboard controls must pass"
            actual_pngs=sorted(p.name for p in output.glob("*.png"))
            assert len(actual_pngs)==38 and len(set(actual_pngs))==38,"Original34 plus4 additive PNGs required"
            originals=read(HERE/"original-screenshot-names.json")
            assert len(originals)==34 and set(originals).issubset(actual_pngs),"An original screenshot was lost"
            validation={"reportSha256":sha(output/"REPORT.json"),"cases":len(r["cases"]),"motions":len(r["motions"]),"errors":len(r["errors"]),"blocked":len(r["blocked"]),"findings":len(r["findings"]),"phoneLeaderboardControls":2,"screenshots":38}
    except BaseException as exc:error=(error+"; " if error else "")+type(exc).__name__+": "+str(exc)
    passed=rc==0 and raw is not None and raw["returncode"]==0 and raw["normalClosure"] is True and raw["budgetStop"] is None and not raw["cleanupSignals"] and closure and pins and error is None and not cleanup
    if a.phase=="compile":passed=rc==0 and validation is not None and closure and pins and error is None and not cleanup and not lifecycle_errors
    final={"source":SOURCE,"phase":a.phase,"at":now(),"unit":unit,"InvocationID":invocation,"command":command,"unitClientReturncode":rc,"executionPass":passed,"closurePass":closure,"afterInputPins":pins,"error":error,"cleanup":cleanup,"lifecycleErrors":lifecycle_errors,"clientIdentity":client_identity,"probes":probes,"resourceReportSha256":sha(report_path) if raw else None,"originalResourceReport":raw,"validation":validation,"seconds":time.monotonic()-started,"scope":"Prepublication author execution only; no independent visual/rights/content/accessibility/performance approval and no public publication"}
    unit_log=evidence/(a.phase+"-unit.log")
    if unit_log.is_file():
        log_stat=unit_log.stat()
        final["unitLogSealerAccess"]={"uid":log_stat.st_uid,"gid":log_stat.st_gid,"mode":oct(log_stat.st_mode & 0o777),"nlink":log_stat.st_nlink,"sha256":sha(unit_log),"matchesReceiverOwner":log_stat.st_uid==rec["uid"] and log_stat.st_gid==rec["gid"] and log_stat.st_mode & 0o777==0o600}
        assert final["unitLogSealerAccess"]["matchesReceiverOwner"]
    if a.phase=="compile":
        try:make_outputs_readable(output,rec["uid"],rec["gid"])
        except BaseException as exc:
            passed=False;final["executionPass"]=False;final["outputCustodyError"]=type(exc).__name__+": "+str(exc)
    if not passed:
        try:final["failureDiagnostics"]=failure_diagnostics(unit,source,evidence,a.phase,rec,diagnostic_since)
        except BaseException as exc:final["failureDiagnostics"]={"status":"DIAGNOSTIC_UNAVAILABLE","error":type(exc).__name__+": "+str(exc)[:512],"closureUnaffected":True}
    target=evidence/(a.phase+"-FINAL.json");save(target,final);os.chown(target,rec["uid"],rec["gid"])
    print(json.dumps({"source":SOURCE,"phase":a.phase,"executionPass":passed,"closurePass":closure,"receipt":str(target),"sha256":sha(target)}))
    return 0 if passed else 1
if __name__=="__main__":sys.exit(main())
