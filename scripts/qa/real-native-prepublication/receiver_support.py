"""Current public receiver bindings; original package/native execution bounds remain authoritative."""
import ctypes.util,datetime,hashlib,json,os,pathlib,re,shutil,subprocess,time
from common import HERE,SOURCE,sha,save,read,verify_source,verify_inputs
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def provision_decoder(evidence):
    """Reuse the repository's hosted Ubuntu FFmpeg recipe inside the original900s preparation."""
    evidence=pathlib.Path(evidence)
    commands=[
        ("decoder-apt-update.log",["sudo","-n","apt-get","update"]),
        ("decoder-apt-install.log",["sudo","-n","apt-get","install","--no-install-recommends","-y","ffmpeg"]),
    ]
    logs=[]
    for name,command in commands:
        log=evidence/name
        with log.open("xb") as f:
            # GNU timeout owns this command group; these tighter setup limits remain inside900s.
            r=subprocess.run(["timeout","--signal=TERM","--kill-after=10s","180s",*command],stdout=f,stderr=subprocess.STDOUT)
        logs.append({"command":command,"path":str(log),"bytes":log.stat().st_size,"sha256":sha(log),"returncode":r.returncode})
        assert r.returncode==0,"Hosted decoder provisioning failed: "+name
    version=subprocess.check_output(["/usr/bin/dpkg-query","-W","-f="+chr(36)+"{Version}","ffmpeg"],text=True,timeout=10).strip()
    metadata=subprocess.check_output(["/usr/bin/apt-cache","show","ffmpeg="+version],text=True,timeout=10)
    policy=subprocess.check_output(["/usr/bin/apt-cache","policy","ffmpeg"],text=True,timeout=10)
    assert version and len(metadata.encode())<=65536 and len(policy.encode())<=65536
    assert "\nVersion: "+version+"\n" in "\n"+metadata
    assert "\nArchitecture: amd64\n" in "\n"+metadata
    assert re.search(r"^SHA256: [a-f0-9]{64}$",metadata,re.M),"APT package metadata has no declared archive digest"
    record={"at":now(),"scope":"Ephemeral Ubuntu24.04 hosted receiver only; no GCP or production installation",
            "recipeSource":"9ac01cf4a1c6f04b8eac908407b20c295a839c6d:.github/workflows/ci.yml:735-743",
            "commands":logs,"package":"ffmpeg","installedVersion":version,"aptPolicy":policy,"aptPackageMetadata":metadata,
            "packageDigestScope":"APT metadata's declared package archive digest; not a retained .deb readback",
            "trust":"Existing signed APT configuration; no source/key/authentication overrides",
            "outerPreparationSeconds":900,"commandSeconds":180,"commandKillGraceSeconds":10,
            "historicalDecoderBinaryEquivalence":False}
    target=evidence/"DECODER_PROVISIONING.json";save(target,record)
    return target
def decoder_snapshot(target):
    """Observe the actual OS decoder, never infer it from the worker's fixed label."""
    provisioned=pathlib.Path(target).with_name("DECODER_PROVISIONING.json");provision=read(provisioned)
    binaries=[pathlib.Path("/usr/bin/ffmpeg"),pathlib.Path("/usr/bin/ffprobe"),pathlib.Path("/usr/bin/python3")]
    files={pathlib.Path("/etc/ld.so.cache").resolve()}
    versions={};linker={}
    for executable in binaries:
        assert executable.is_file(),"Required original media-probe tool absent: "+str(executable)
        real=executable.resolve();assert str(real).startswith("/usr/"),str(real)
        files.add(real)
        cmd=[str(executable),"-version"] if executable.name!="python3" else [str(executable),"--version"]
        r=subprocess.run(cmd,capture_output=True,text=True,timeout=5)
        assert r.returncode==0
        versions[str(executable)]={"realpath":str(real),"stdout":r.stdout[:12000],"stderr":r.stderr[:2000]}
        r=subprocess.run(["/usr/bin/ldd",str(real)],capture_output=True,text=True,timeout=5)
        assert r.returncode==0 and "not found" not in r.stdout
        linker[str(real)]=r.stdout
        for line in r.stdout.splitlines():
            match=re.search(r"=>\s+(/[^\s]+)",line) or re.search(r"^\s*(/[^\s]+)",line)
            if match:
                p=pathlib.Path(match.group(1)).resolve();assert p.is_file();files.add(p)
    # FFmpeg's linked FreeType is also the original Python font-probe dependency.
    freetype=ctypes.util.find_library("freetype")
    assert freetype,"Original FreeType dependency absent"
    assert any("libfreetype.so" in p.name for p in files),"FreeType was not included in the actual linked decoder closure"
    rows=[]
    for p in sorted(files):
        st=p.stat();rows.append({"path":str(p),"bytes":st.st_size,"sha256":sha(p),"mode":st.st_mode & 0o777,"nlink":st.st_nlink})
    query=subprocess.run(["/usr/bin/dpkg-query","-W","-f="+chr(36)+"{Package} "+chr(36)+"{Version} "+chr(36)+"{Architecture}\\n","ffmpeg","libfreetype6"],capture_output=True,text=True,timeout=5)
    assert query.returncode==0
    result={"at":now(),"platform":"Ubuntu24.04 x86_64 hosted receiver","scope":"Actual newly observed decoder executable/library inputs, not historical FFmpeg5.1.9 equivalence","hardcodedBuilderToolchainStringIsNotAnAttestation":True,"versions":versions,"dpkg":query.stdout,"dynamicLinker":linker,"freetype":freetype,"files":rows,"noDecoderInstallation":False,"provisioningReceipt":{"path":str(provisioned),"sha256":sha(provisioned),"installedFfmpegVersion":provision["installedVersion"]}}
    save(target,result);return result
def verify_decoder(path,expected):
    assert sha(path)==expected,"Actual decoder attestation changed"
    record=read(path)
    assert sha(record["provisioningReceipt"]["path"])==record["provisioningReceipt"]["sha256"],"Decoder provisioning receipt changed"
    for binary,value in record["versions"].items():assert str(pathlib.Path(binary).resolve())==value["realpath"]
    for row in record["files"]:
        p=pathlib.Path(row["path"]);st=p.stat()
        assert p.is_file() and str(p.resolve())==row["path"] and st.st_size==row["bytes"] and sha(p)==row["sha256"],"Actual decoder input changed: "+str(p)
        assert (st.st_mode & 0o777)==row["mode"] and st.st_nlink==row["nlink"]
    return len(record["files"])
def prepare_compile(out,rec,unit):
    plan=read(HERE/"plan.json");source=pathlib.Path(rec["sourceRoot"])
    assert re.fullmatch(r"/mnt/development/projects/tadazz-external-parity-native-[0-9]+-1",str(source))
    assert source.resolve()==source and not out.exists()
    out.mkdir(mode=0o700)
    baseline=read(HERE/"baseline-output-hashes.json")
    assert baseline["source"]=="8940ee97283bfc0b1c91a162f3f46b2d47a54b0e"
    packages=[]
    store=source/".parity-evidence/config/extensions/packages"
    assert not store.exists(),"No previous compilation store admitted"
    for item in read(HERE/"package-inputs.json")["packages"]:
        package=source/item["sourcePath"]
        assert sha(package/"manifest.json")==item["manifestSha256"]
        for row in item["files"]:assert sha(package/row["path"])==row["sha256"] and (package/row["path"]).stat().st_size==row["bytes"]
        archive=out/(item["id"]+"-"+item["version"]+".tadazz")
        command=[rec["node"],"--max-old-space-size=512","--import",str(source/"extensions/node_modules/tsx/dist/loader.mjs"),str(source/"extensions/qa/package-authoring.ts"),"pack",str(package),str(archive)]
        job=store/("0"*64)/"jobs"/item["id"]
        packages.append({"id":item["id"],"version":item["version"],"sourcePath":item["sourcePath"],"path":str(archive),"command":command,"job":str(job)})
    specs=read(HERE/"source-files.json")
    pins=[{"path":r["path"],"sha256":r["sha256"]} for r in specs["files"]]
    pins.extend({"path":r["path"],"sha256":r["sha256"]} for r in plan["toolPins"])
    parity=[{"path":p,"currentSha":sha(source/p)} for p in ["extensions/qa/package-builder.ts","extensions/qa/package-media-probe.ts","extensions/src/presentation/package-runtime/sdk.tsx","scripts/qa/package-build-worker-systemd.py"]]
    prepared={"sourceRoot":str(source),"sourceHead":SOURCE,"candidateSourceRoot":str(source),"candidateCommit":SOURCE,"store":str(store),"packages":packages,"unit":unit,"node":rec["node"],"receiver":rec,"compilerParityPins":parity,"baselinePackages":baseline["packages"],"maxSeconds":140,"maxCombinedOwnedRssBytes":1073741824,"workerMemoryMaxBytes":805306368,"workerRuntimeMaxSeconds":45,"workerTasksMax":48,"newCompilerSourceBound":True,"compileTmp":str(pathlib.Path(rec["root"])/"tmp/package-compile")}
    save(out/"PREPARED_PLAN.json",prepared);save(out/"DEPENDENCY_PREFLIGHT.json",{"pins":pins,"completeReceiverManifest":rec["inputManifest"],"sha256":rec["inputManifestSha256"]})
    return prepared
def child_state(unit):
    fields="MainPID,ControlPID,ActiveState,SubState,ControlGroup,InvocationID,LoadState,RootDirectory"
    p=subprocess.run(["systemctl","show",unit,"--property="+fields],capture_output=True,text=True,timeout=5)
    s=dict(l.split("=",1) for l in p.stdout.splitlines() if "=" in l)
    if p.returncode not in (0,1) or not set(fields.split(",")).issubset(s):raise RuntimeError("Incomplete child unit observation: "+unit)
    return s
def process_identity(pid):
    try:return {"pid":int(pid),"starttime":(pathlib.Path("/proc")/str(pid)/"stat").read_text().rsplit(")",1)[1].split()[19]}
    except (FileNotFoundError,ProcessLookupError):return None
def collect_children(out,claims,discover=False):
    receipt=out/"COMPILE_RECEIPT.json"
    if receipt.is_file():
        data=read(receipt)
        for unit,value in data.get("childUnits",{}).items():
            assert re.fullmatch(r"tadazz-parity-build-[a-f0-9]{32}\.service",unit)
            observed=value["observed"];assert observed["RootDirectory"].startswith(str(out.parent.parent/"tmp/package-compile")+"/tadazz-parity-builder-")
            assert observed.get("InvocationID"),"Observed child lacks InvocationID"
            claim={"unit":unit,"InvocationID":observed["InvocationID"],"root":observed["RootDirectory"],"group":observed["ControlGroup"],"identity":value["identity"]}
            if unit in claims:assert claims[unit]==claim
            else:claims[unit]=claim
    if discover:
        r=subprocess.run(["systemctl","list-units","--all","--type=service","--no-legend","--plain","tadazz-parity-build-*.service"],capture_output=True,text=True,timeout=5)
        assert r.returncode==0
        names=[line.split()[0] for line in r.stdout.splitlines() if line.strip()]
        assert len(names)<=32,"Unexpected receiver child-unit population"
        for unit in names:
            if not re.fullmatch(r"tadazz-parity-build-[a-f0-9]{32}\.service",unit):continue
            s=child_state(unit)
            if not s["RootDirectory"].startswith(str(out.parent.parent/"tmp/package-compile")+"/tadazz-parity-builder-"):continue
            if unit in claims:
                if s["MainPID"]!="0":assert s["InvocationID"]==claims[unit]["InvocationID"]
                continue
            assert s["InvocationID"] and s["MainPID"]!="0" and s["ControlGroup"]=="/system.slice/"+unit
            ident=process_identity(s["MainPID"]);assert ident
            claims[unit]={"unit":unit,"InvocationID":s["InvocationID"],"root":s["RootDirectory"],"group":s["ControlGroup"],"identity":ident}
    return claims
def finish_children(out,claims,cleanup,errors):
    try:collect_children(out,claims,True)
    except BaseException as e:errors.append({"stage":"compile-child-discovery","error":type(e).__name__+": "+str(e)})
    for unit,claim in list(claims.items()):
        try:
            s=child_state(unit);group=pathlib.Path("/sys/fs/cgroup")/claim["group"].lstrip("/")
            if group.exists() or s["MainPID"]!="0":
                assert s["InvocationID"]==claim["InvocationID"] and s["RootDirectory"]==claim["root"],"Owned child identity changed; no signal"
                cleanup.append({"stage":"compile-child-stop","unit":unit,"InvocationID":claim["InvocationID"]})
                r=subprocess.run(["systemctl","stop",unit],capture_output=True,text=True,timeout=8)
                assert r.returncode==0,"Owned child stop failed"
        except BaseException as e:errors.append({"stage":"compile-child-cleanup","unit":unit,"error":type(e).__name__+": "+str(e)})
def probe_children(claims):
    probes=[]
    for unit,claim in sorted(claims.items()):
        s=child_state(unit);group=pathlib.Path("/sys/fs/cgroup")/claim["group"].lstrip("/")
        gone=process_identity(claim["identity"]["pid"])!=claim["identity"]
        closed=not group.exists() and gone and s["MainPID"]=="0" and s["ControlPID"]=="0" and s["ActiveState"] in ["inactive","failed"]
        probes.append({"unit":unit,"state":s,"cgroupAbsent":not group.exists(),"exactIdentityAbsent":gone,"closed":closed})
    return probes
def publish_compiled_binding(out,rec):
    receipt=read(out/"COMPILE_RECEIPT.json");pack=read(out/"PACK_RECEIPT.json")
    assert receipt["passed"] is True and pack["passed"] is True
    assert receipt["sourceAndDependencyPinsUnchanged"] is True and receipt["forcedCleanup"] is False
    assert receipt["workerClosed"] is True and receipt["allObservedChildrenClosed"] is True
    assert len(receipt["packages"])==len(pack["packages"])==2 and len(receipt["childUnits"])==2
    assert receipt["elapsedSeconds"]<130 and receipt["peakCombinedOwnedMemoryBytes"]<=1073741824
    locator={"sourceRoot":rec["sourceRoot"],"sourceCommit":SOURCE,"scope":"Actual newly compiled original packages; no public approval or installation","compileReceiptSha256":sha(out/"COMPILE_RECEIPT.json"),"packages":[]}
    rows=[]
    for p in receipt["packages"]:
        assert p["passed"] is True and p["jsIdenticalToBaseline"] is True and p["assetsIdenticalToBaseline"] is True and p["cssIdenticalToBaseline"] is False
        target=out/p["id"];target.mkdir(mode=0o700)
        for original,name in [(p["archive"],"source.tadazz"),(p["bundle"],"bundle.json"),(str(pathlib.Path(p["job"])/"result.json"),"result.json"),(p["proof"],"qa-sandbox-proof.json")]:
            src=pathlib.Path(original);assert src.is_file() and not src.is_symlink() and src.stat().st_nlink==1
            dst=target/name
            with src.open("rb") as inp,dst.open("xb") as output:shutil.copyfileobj(inp,output,1024*1024)
            assert sha(src)==sha(dst)
            rows.append({"path":str(dst),"kind":"file","sha256":sha(dst),"bytes":dst.stat().st_size})
        result=read(target/"result.json")
        assert result["sourceDigest"]==sha(target/"source.tadazz")==p["archiveSha256"]
        assert result["outputDigest"]==sha(target/"bundle.json")==p["bundleSha256"] and result["mediaValidated"] is True
        locator["packages"].append({"id":p["id"],"version":p["version"],"sourceArchive":str(target/"source.tadazz"),"sourceDigest":result["sourceDigest"],"retainedNativeBundle":str(target/"bundle.json"),"nativeBundleSha256":result["outputDigest"],"actualNewCompilation":True})
    save(out/"compiled-locator.json",locator)
    rows.append({"path":str(out/"compiled-locator.json"),"kind":"file","sha256":sha(out/"compiled-locator.json"),"bytes":(out/"compiled-locator.json").stat().st_size})
    save(out/"compiled-inputs.json",rows)
    binding={"source":SOURCE,"locator":str(out/"compiled-locator.json"),"locatorSha256":sha(out/"compiled-locator.json"),"inputManifest":str(out/"compiled-inputs.json"),"inputManifestSha256":sha(out/"compiled-inputs.json"),"compileReceiptSha256":sha(out/"COMPILE_RECEIPT.json"),"packReceiptSha256":sha(out/"PACK_RECEIPT.json"),"actualDecoderAttestation":rec["decoderAttestation"],"actualDecoderSha256":rec["decoderAttestationSha256"],"scope":"New authentic build outputs; not independent package approval"}
    save(out/"COMPILED_BINDING.json",binding)
    return binding
def verify_compiled_binding(rec):
    root=pathlib.Path(rec["evidenceRoot"]);out=root/"package-compile-01"
    final=read(root/"compile-FINAL.json")
    assert final["executionPass"] is True and final["closurePass"] is True and final["afterInputPins"] is True
    binding=read(out/"COMPILED_BINDING.json")
    assert binding["source"]==SOURCE and sha(out/"COMPILED_BINDING.json")==final["validation"]["bindingSha256"]
    verify_inputs(binding["inputManifest"],binding["inputManifestSha256"])
    assert sha(binding["locator"])==binding["locatorSha256"]
    assert sha(out/"COMPILE_RECEIPT.json")==binding["compileReceiptSha256"] and sha(out/"PACK_RECEIPT.json")==binding["packReceiptSha256"]
    return {**rec,"locator":binding["locator"],"locatorSha256":binding["locatorSha256"]}
def make_outputs_readable(out,uid,gid):
    """Only this new owned output tree; preserve original source and historical evidence."""
    for current,dirs,files in os.walk(out,followlinks=False):
        p=pathlib.Path(current);assert not p.is_symlink();os.chown(p,uid,gid);p.chmod(0o700)
        for n in dirs:assert not (p/n).is_symlink()
        for n in files:
            f=p/n;st=f.lstat();assert f.is_file() and not f.is_symlink() and st.st_nlink==1
            os.chown(f,uid,gid);f.chmod(0o600)
