import argparse, hashlib, json, pathlib, subprocess, time
def sha(p):return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def main():
    parser=argparse.ArgumentParser()
    for key in ["receiver","plan","scope","output"]:parser.add_argument("--"+key,required=True)
    args=parser.parse_args()
    receiver=json.loads(pathlib.Path(args.receiver).read_text())
    plan=json.loads(pathlib.Path(args.plan).read_text())
    scope=json.loads(pathlib.Path(args.scope).read_text())
    assert plan["rootAdmission"] is True and plan["pendingFinalSourceBinding"] is False
    assert receiver["source"]==plan["source"]==scope["base"]
    assert sha(args.plan)==receiver["planSha256"] and sha(args.scope)==plan["scopeSha256"]
    assert sha(receiver["pnpm"])==receiver["pnpmSha256"]
    source=pathlib.Path(receiver["sourceRoot"])
    output=pathlib.Path(args.output)
    stages=[];failure=None;started=time.monotonic()
    try:
        for spec in plan["commands"]:
            paths=scope[spec["scope"]]
            assert paths and len(paths)==len(set(paths)) and all(p in scope["writablePaths"] for p in paths)
            command=[receiver["node"],receiver["pnpm"],*spec["pnpmArgs"],*paths]
            assert not any(x in command for x in ["--fix-dangerously","--fix-suggestions","--no-ignore"])
            remaining=plan["bounds"]["childSeconds"]-(time.monotonic()-started)-1
            assert remaining>0,"Original whole child deadline exhausted"
            item={"name":spec["name"],"command":command,"scopeCount":len(paths),"startedSeconds":time.monotonic()-started}
            stages.append(item)
            with (output/(spec["name"]+".log")).open("xb")as stream:
                result=subprocess.run(command,cwd=source,stdout=stream,stderr=subprocess.STDOUT,timeout=remaining)
            item["exitCode"]=result.returncode
            item["logSha256"]=sha(output/(spec["name"]+".log"))
            if result.returncode not in spec["allowedExitCodes"]:
                raise RuntimeError("Unexpected original tool exit: "+spec["name"]+" "+str(result.returncode))
    except BaseException as exc:
        failure=type(exc).__name__+": "+str(exc)
    result={"source":plan["source"],"scope":"One default-safe original-tool edit pass; no application cases or full-CI acceptance",
            "stages":stages,"complete":not failure and len(stages)==len(plan["commands"]),"failure":failure,
            "seconds":time.monotonic()-started,"lintAfterPass":bool(stages and stages[-1]["name"]=="lint-after" and stages[-1].get("exitCode")==0),
            "formatCheckPass":any(x["name"]=="format-check" and x.get("exitCode")==0 for x in stages)}
    with (output/"TOOL_RESULTS.json").open("x")as stream:json.dump(result,stream,indent=2);stream.write("\n")
    print(json.dumps({"complete":result["complete"],"lintAfterPass":result["lintAfterPass"],"failure":failure}),flush=True)
    return 0 if result["complete"] and result["lintAfterPass"] and result["formatCheckPass"] else 1
if __name__=="__main__":raise SystemExit(main())
