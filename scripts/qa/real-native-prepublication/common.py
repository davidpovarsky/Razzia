import hashlib,json,os,pathlib,subprocess,stat
HERE=pathlib.Path(__file__).resolve().parent
SOURCE="9ac01cf4a1c6f04b8eac908407b20c295a839c6d"
def sha(p):
    h=hashlib.sha256()
    with pathlib.Path(p).open("rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()
def save(p,v):
    p=pathlib.Path(p)
    with p.open("x") as f:json.dump(v,f,indent=2);f.write("\n")
    p.chmod(0o600)
def read(p):return json.loads(pathlib.Path(p).read_text())
def controls():
    pins=read(HERE/"controls.json")
    for row in pins:
        p=HERE/row["path"]
        assert p.is_file() and not p.is_symlink() and sha(p)==row["sha256"],"Control changed: "+str(p)
    return sha(HERE/"controls.json")
def verify_source(source):
    plan=read(HERE/"plan.json")
    assert sha(HERE/"source-files.json")==plan["sourceFilesSha256"]
    specs=read(HERE/"source-files.json")
    assert specs["source"]==SOURCE and len(specs["files"])==plan["sourceCount"]
    assert subprocess.check_output(["git","--no-lazy-fetch","-c","safe.directory="+str(source),"-C",str(source),"rev-parse","HEAD"],text=True,timeout=5).strip()==SOURCE
    for row in specs["files"]:
        rel=pathlib.PurePosixPath(row["path"])
        assert not rel.is_absolute() and ".." not in rel.parts
        p=source/str(rel)
        assert p.is_file() and not p.is_symlink() and p.stat().st_nlink==1
        assert p.stat().st_size==row["bytes"] and sha(p)==row["sha256"],"Source changed: "+str(rel)
    return len(specs["files"])
def inventory(roots,allowed):
    rows=[]
    allowed=[pathlib.Path(p).resolve() for p in allowed]
    def confined(p):
        p=p.resolve()
        assert any(p==r or r in p.parents for r in allowed),"Input link escapes owned roots: "+str(p)
    for prefix in roots:
        prefix=pathlib.Path(prefix)
        assert prefix.is_dir() and not prefix.is_symlink()
        for current,dirs,files in os.walk(prefix,followlinks=False):
            dirs[:]=sorted(d for d in dirs if d!=".git")
            for name in sorted(dirs+files):
                p=pathlib.Path(current)/name
                st=p.lstat()
                if stat.S_ISLNK(st.st_mode):
                    confined(p);rows.append({"path":str(p),"kind":"link","target":os.readlink(p),"resolved":str(p.resolve())})
                elif stat.S_ISREG(st.st_mode):
                    assert st.st_nlink==1,"Shared input inode: "+str(p)
                    rows.append({"path":str(p),"kind":"file","bytes":st.st_size,"sha256":sha(p)})
                elif not stat.S_ISDIR(st.st_mode):raise AssertionError("Unsupported input: "+str(p))
    return sorted(rows,key=lambda r:r["path"])
def verify_inputs(p,expected):
    assert sha(p)==expected,"Input manifest changed"
    rows=read(p)
    for r in rows:
        f=pathlib.Path(r["path"])
        if r["kind"]=="link":
            assert f.is_symlink() and os.readlink(f)==r["target"] and str(f.resolve())==r["resolved"]
        else:
            assert f.is_file() and not f.is_symlink() and f.stat().st_nlink==1
            assert f.stat().st_size==r["bytes"] and sha(f)==r["sha256"],"Input changed: "+str(f)
    return len(rows)
