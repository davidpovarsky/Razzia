import argparse, datetime, hashlib, json, os, pathlib, re, signal, stat, sys, time

SOURCE = "84bbd9d81b85a3620879bd1f672814be1153d778"
MAX_SOURCE_BYTES = 33554432
MAX_FILES = 2048
MAX_DIRECTORIES = 512
MAX_RECEIPT_BYTES = 2097152
MAX_SECONDS = 50
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
START = time.monotonic()

def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def check_time():
    if time.monotonic() - START > MAX_SECONDS:
        raise TimeoutError("Owned evidence export exceeded50s")

def terminated(signum, frame):
    raise TimeoutError("Owned evidence export received signal " + str(signum))

def identity(st):
    return {"dev":st.st_dev,"ino":st.st_ino,"mode":st.st_mode,"uid":st.st_uid,
            "gid":st.st_gid,"nlink":st.st_nlink,"bytes":st.st_size,
            "mtimeNs":st.st_mtime_ns,"ctimeNs":st.st_ctime_ns}

def canonical_sha(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(",",":")).encode()).hexdigest()

def checked_directory(path):
    path=pathlib.Path(path)
    assert path.is_absolute() and str(path)==os.path.normpath(str(path))
    descriptor=os.open("/",DIRECTORY_FLAGS)
    try:
        for component in path.parts[1:]:
            assert component not in ("",".","..")
            following=os.open(component,DIRECTORY_FLAGS,dir_fd=descriptor)
            os.close(descriptor);descriptor=following
        return descriptor
    except BaseException:
        os.close(descriptor);raise

def scan(root_fd, uid):
    files={};directories={"":identity(os.fstat(root_fd))}
    totals={"bytes":0,"files":0,"directories":1}
    def visit(fd, prefix, depth):
        check_time();assert depth<=12,"Evidence nesting exceeds bound"
        for name in sorted(os.listdir(fd)):
            check_time()
            assert name not in (".","..") and "/" not in name and "\0" not in name and "\n" not in name
            relative=name if not prefix else prefix+"/"+name
            observed=os.stat(name,dir_fd=fd,follow_symlinks=False)
            assert observed.st_uid in (0,uid),"Foreign evidence owner: "+relative
            if stat.S_ISDIR(observed.st_mode):
                totals["directories"]+=1
                assert totals["directories"]<=MAX_DIRECTORIES
                child=os.open(name,DIRECTORY_FLAGS,dir_fd=fd)
                try:
                    assert identity(os.fstat(child))==identity(observed),"Directory custody changed"
                    directories[relative]=identity(observed);visit(child,relative,depth+1)
                finally:os.close(child)
            else:
                assert stat.S_ISREG(observed.st_mode) and observed.st_nlink==1,"Not a private regular evidence file: "+relative
                totals["files"]+=1;totals["bytes"]+=observed.st_size
                assert totals["files"]<=MAX_FILES and totals["bytes"]<=MAX_SOURCE_BYTES,"Evidence export size bound"
                files[relative]=identity(observed)
    visit(root_fd,"",0)
    return {"files":files,"directories":directories,"totals":totals}

def source_file(root_fd, relative, snapshot):
    parts=relative.split("/");fd=os.dup(root_fd);prefix=""
    try:
        for component in parts[:-1]:
            prefix=component if not prefix else prefix+"/"+component
            following=os.open(component,DIRECTORY_FLAGS,dir_fd=fd)
            os.close(fd);fd=following
            assert identity(os.fstat(fd))==snapshot["directories"][prefix],"Parent custody changed"
        result=os.open(parts[-1],FILE_FLAGS,dir_fd=fd)
        try:
            assert identity(os.fstat(result))==snapshot["files"][relative],"File custody changed"
        except BaseException:
            os.close(result);raise
        return result
    finally:os.close(fd)

def hash_fd(fd):
    check_time();os.lseek(fd,0,os.SEEK_SET);digest=hashlib.sha256()
    while True:
        check_time();chunk=os.read(fd,1024*1024)
        if not chunk:break
        digest.update(chunk)
    return digest.hexdigest()

def create_directory(parent_fd,name,uid,gid):
    os.mkdir(name,0o700,dir_fd=parent_fd)
    fd=os.open(name,DIRECTORY_FLAGS,dir_fd=parent_fd)
    os.fchown(fd,uid,gid);os.fchmod(fd,0o700)
    st=os.fstat(fd);assert st.st_uid==uid and st.st_gid==gid and stat.S_IMODE(st.st_mode)==0o700
    return fd

def write_all(fd, data):
    view=memoryview(data)
    while view:
        check_time();written=os.write(fd,view);assert written>0;view=view[written:]

def write_receipt(destination_fd, value, uid, gid):
    content=(json.dumps(value,indent=2)+"\n").encode()
    assert len(content)<=MAX_RECEIPT_BYTES
    fd=os.open("EXPORT_RECEIPT.json",os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=destination_fd)
    try:
        os.fchown(fd,uid,gid)
        view=memoryview(content)
        while view:
            written=os.write(fd,view);assert written>0;view=view[written:]
        os.fsync(fd)
        st=os.fstat(fd);assert st.st_nlink==1 and st.st_uid==uid and st.st_gid==gid and stat.S_IMODE(st.st_mode)==0o600
    finally:os.close(fd)
    return hashlib.sha256(content).hexdigest()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--runner-temp",required=True)
    parser.add_argument("--run-id",required=True)
    parser.add_argument("--attempt",required=True)
    parser.add_argument("--uid",type=int,required=True)
    parser.add_argument("--gid",type=int,required=True)
    parser.add_argument("--repository",required=True)
    parser.add_argument("--controller-commit",required=True)
    parser.add_argument("--job-key",required=True)
    args=parser.parse_args()
    assert os.geteuid()==0
    assert re.fullmatch("[0-9]+",args.run_id) and args.attempt=="1"
    assert args.uid>0 and args.gid>=0 and args.repository=="davidpovarsky/Razzia"
    assert re.fullmatch("[0-9a-f]{40}",args.controller_commit)
    assert re.fullmatch("[A-Za-z0-9_-]+",args.job_key)
    signal.signal(signal.SIGTERM,terminated)
    root=pathlib.Path("/opt/tadazz-maintained-"+args.run_id+"-"+args.attempt)
    source=root/"evidence"
    parent=pathlib.Path(args.runner_temp)
    parent_fd=checked_directory(parent)
    assert os.fstat(parent_fd).st_uid==args.uid,"Runner temporary root owner differs"
    name="tadazz-maintained-autofix-"+args.run_id+"-"+args.attempt+"-sealed-input"
    destination=parent/name
    destination_fd=create_directory(parent_fd,name,args.uid,args.gid)
    os.close(parent_fd)
    record={"scope":"Actual owned evidence copies only; no test result or closure inferred",
            "status":"EXPORT_STARTED","source":SOURCE,"started":now(),
            "repository":args.repository,"runId":args.run_id,"runAttempt":args.attempt,
            "workflowControllerCommit":args.controller_commit,"jobKey":args.job_key,
            "actualGitHubJobId":None,"actualGitHubArtifactId":None,
            "owner":{"uid":args.uid,"gid":args.gid},
            "originalEvidenceRoot":str(source),"exportRoot":str(destination),
            "exporterSha256":hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest(),
            "bounds":{"sourceBytes":MAX_SOURCE_BYTES,"files":MAX_FILES,"directories":MAX_DIRECTORIES,
                      "receiptBytes":MAX_RECEIPT_BYTES,"seconds":MAX_SECONDS},
            "originalsModified":False,"controllerLaunched":False,"files":[],
            "copyAttempts":[],"closureEvidenceCopied":[]}
    source_fd=None;root_fd=None;original_fd=None;open_destinations={}
    error=None
    try:
        check_time()
        if not root.exists():
            assert not root.is_symlink()
            record["status"]="NO_RECEIVER_CREATED"
        else:
            root_fd=checked_directory(root)
            root_st=os.fstat(root_fd)
            assert root_st.st_uid==args.uid and stat.S_IMODE(root_st.st_mode)==0o700
            try:source_fd=os.open("evidence",DIRECTORY_FLAGS,dir_fd=root_fd)
            except FileNotFoundError:
                record["status"]="NO_EVIDENCE_CREATED"
            else:
                assert os.fstat(source_fd).st_uid==args.uid
                before=scan(source_fd,args.uid)
                record["sourceBeforeSnapshotSha256"]=canonical_sha(before)
                record["sourceTotals"]=before["totals"]
                original_fd=create_directory(destination_fd,"original",args.uid,args.gid)
                open_destinations[""]=original_fd
                for relative in sorted(before["files"]):
                    check_time();parts=relative.split("/");prefix=""
                    for component in parts[:-1]:
                        previous=prefix;prefix=component if not prefix else prefix+"/"+component
                        if prefix not in open_destinations:
                            open_destinations[prefix]=create_directory(open_destinations[previous],component,args.uid,args.gid)
                    input_fd=source_file(source_fd,relative,before)
                    output_fd=None
                    attempt={"original":str(source/relative),"export":"original/"+relative,
                             "expectedBytes":before["files"][relative]["bytes"],"status":"STARTED"}
                    record["copyAttempts"].append(attempt)
                    try:
                        before_sha=hash_fd(input_fd)
                        output_fd=os.open(parts[-1],os.O_RDWR|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=open_destinations[prefix])
                        os.fchown(output_fd,args.uid,args.gid)
                        os.lseek(input_fd,0,os.SEEK_SET);copied=0;digest=hashlib.sha256()
                        while True:
                            check_time();chunk=os.read(input_fd,1024*1024)
                            if not chunk:break
                            copied+=len(chunk);assert copied<=before["files"][relative]["bytes"]
                            write_all(output_fd,chunk);digest.update(chunk)
                        os.fsync(output_fd)
                        copy_sha=digest.hexdigest();after_sha=hash_fd(input_fd);export_sha=hash_fd(output_fd)
                        assert copied==before["files"][relative]["bytes"]
                        assert before_sha==copy_sha==after_sha==export_sha,"Evidence bytes changed"
                        assert identity(os.fstat(input_fd))==before["files"][relative],"Evidence identity changed"
                        exported=os.fstat(output_fd)
                        assert exported.st_nlink==1 and exported.st_uid==args.uid and exported.st_gid==args.gid and stat.S_IMODE(exported.st_mode)==0o600
                        entry={"original":str(source/relative),"export":"original/"+relative,"bytes":copied,
                               "sourceBeforeSha256":before_sha,"copiedSha256":copy_sha,
                               "sourceAfterSha256":after_sha,"exportReadbackSha256":export_sha,
                               "sourceUid":before["files"][relative]["uid"],"sourceGid":before["files"][relative]["gid"],
                               "exportUid":args.uid,"exportGid":args.gid,"exportMode":"0600","privateCopy":True}
                        record["files"].append(entry)
                        attempt.update({"status":"BYTE_VERIFIED","bytes":copied,"sha256":export_sha})
                        if relative in ("EXTERNAL_FINAL_RESULT.json","qualification01/PHYSICAL_CLOSURE.json","qualification01/PHYSICAL_CLOSURE_INITIAL.json"):
                            record["closureEvidenceCopied"].append({"path":entry["export"],"sha256":export_sha})
                    except BaseException as exc:
                        attempt["status"]="UNVERIFIED_OR_PARTIAL"
                        attempt["error"]=type(exc).__name__+": "+str(exc)
                        if output_fd is not None:
                            attempt["observedExportBytes"]=os.fstat(output_fd).st_size
                            attempt["readbackVerified"]=False
                        raise
                    finally:
                        os.close(input_fd)
                        if output_fd is not None:os.close(output_fd)
                after=scan(source_fd,args.uid)
                record["sourceAfterSnapshotSha256"]=canonical_sha(after)
                assert before==after,"Evidence tree changed during export"
                assert len(record["files"])==before["totals"]["files"]
                record["status"]="COMPLETE_BYTE_VERIFIED_EXPORT"
    except BaseException as exc:
        error=type(exc).__name__+": "+str(exc)
        record["status"]="INCOMPLETE_EXPORT_FAILURE"
        record["error"]=error
    finally:
        for descriptor in reversed(list(open_destinations.values())):os.close(descriptor)
        if source_fd is not None:os.close(source_fd)
        if root_fd is not None:os.close(root_fd)
        record["finished"]=now();record["seconds"]=time.monotonic()-START
        record["verifiedFileCount"]=len(record["files"])
        record["verifiedBytes"]=sum(row["bytes"] for row in record["files"])
        receipt_sha=write_receipt(destination_fd,record,args.uid,args.gid)
        os.close(destination_fd)
    print(json.dumps({"status":record["status"],"exportRoot":str(destination),
                      "receiptSha256":receipt_sha,"verifiedFiles":len(record["files"]),
                      "qualificationResult":"NOT_INFERRED"}))
    return 1 if error else 0

if __name__=="__main__":
    sys.exit(main())
