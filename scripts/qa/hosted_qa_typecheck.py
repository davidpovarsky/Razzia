#!/usr/bin/env python3
"""One fresh full QA typecheck; exact three fixture writes, private helper staging, no publication."""
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import stat
import subprocess
import sys
import time

os.umask(0o077)
MANIFEST_PATH = "scripts/qa/hosted-qa-typecheck-inputs.json"
MANIFEST_SHA256 = "261db7e860c17307b812cf8f5b8b160eafe7ee7d719012e98007c7ed13b60350"
GIB = 1024 ** 3
PROPS = (
    "LoadState,ActiveState,SubState,MainPID,ControlGroup,InvocationID,Result,"
    "ExecMainCode,ExecMainStatus,MemoryMax,MemorySwapMax,CPUQuotaPerSecUSec,"
    "TasksMax,RuntimeMaxUSec,TimeoutStopUSec,KillMode,User,Group,UMask,"
    "NoNewPrivileges,ProtectSystem,ProtectHome,PrivateTmp,PrivateDevices,"
    "PrivateNetwork,RestrictAddressFamilies,ReadWritePaths,ReadOnlyPaths,WorkingDirectory"
)

def require(ok, code):
    if not ok:
        raise RuntimeError(code)

def now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

def digest(data):
    return {
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "gitBlob": hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest(),
    }

def stable(s):
    return (s.st_dev, s.st_ino, s.st_mode, s.st_uid, s.st_gid, s.st_nlink,
            s.st_size, s.st_mtime_ns, s.st_ctime_ns)

def read_file(path, limit=16 * 1024 ** 2, owned=False):
    p = Path(path)
    require(p.is_absolute() and p.resolve() == p, "NONCANONICAL_FILE")
    s = p.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_size <= limit, "FILE_TYPE_OR_BOUND")
    if owned:
        require(s.st_uid == os.getuid() and s.st_gid == os.getgid() and s.st_nlink == 1,
                "INDEPENDENT_FILE_OWNER")
    fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        require(stable(os.fstat(fd)) == stable(s), "OPEN_IDENTITY")
        chunks = []
        remaining = limit + 1
        while remaining:
            b = os.read(fd, min(131072, remaining))
            if not b:
                break
            chunks.append(b)
            remaining -= len(b)
        data = b"".join(chunks)
        require(len(data) == s.st_size and len(data) <= limit, "READ_BOUND")
        require(stable(os.fstat(fd)) == stable(s) and stable(p.lstat()) == stable(s), "READ_CHANGED")
    finally:
        os.close(fd)
    row = dict(digest(data), dev=s.st_dev, inode=s.st_ino, uid=s.st_uid, gid=s.st_gid,
               mode=oct(stat.S_IMODE(s.st_mode)), nlink=s.st_nlink,
               mtimeNs=str(s.st_mtime_ns), ctimeNs=str(s.st_ctime_ns))
    return row, data

def json_read(path, limit=16 * 1024 ** 2):
    return json.loads(read_file(path, limit, owned=True)[1])

def private_dir(path):
    p = Path(path)
    p.mkdir(mode=0o700, exist_ok=False)
    s = p.lstat()
    require(p.resolve() == p and stat.S_ISDIR(s.st_mode) and s.st_uid == os.getuid()
            and s.st_gid == os.getgid() and stat.S_IMODE(s.st_mode) == 0o700,
            "NEW_PRIVATE_DIRECTORY")
    return p

def write_file(root, path, data):
    root, p = Path(root), Path(path)
    require(p.is_relative_to(root) and root.resolve() == root and p.parent.resolve() == p.parent,
            "OUTPUT_SCOPE")
    require(p.parent.is_dir(), "OUTPUT_PARENT")
    fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    return read_file(p, max(len(data), 1), owned=True)[0]

def save(root, path, value):
    return write_file(root, path, (json.dumps(value, indent=2, ensure_ascii=False) + "\n").encode())

def publish_ready(root, path):
    return write_file(root, path, b"")

def require_ready(path):
    row, raw = read_file(path, 1, owned=True)
    require(raw == b"" and row["mode"] == "0o600", "COMPLETE_READY_MARKER")

def checked_pin(path, expected, owned=False):
    row, raw = read_file(path, max(expected["bytes"], 1), owned=owned)
    require(all(row[k] == expected[k] for k in ("bytes", "sha256", "gitBlob")), "EXPECTED_FILE_PIN")
    if "mode" in expected:
        mode = "100755" if int(row["mode"], 8) & 0o111 else "100644"
        require(mode == expected["mode"], "EXPECTED_GIT_FILE_MODE")
    return row, raw

def small_command(argv, cwd, env, seconds=10, max_bytes=131072):
    r = subprocess.run(argv, cwd=cwd, env=env, stdout=subprocess.PIPE,
                       stderr=subprocess.PIPE, timeout=seconds)
    require(len(r.stdout) <= max_bytes and len(r.stderr) <= 8192, "COMMAND_OUTPUT_BOUND")
    require(r.returncode == 0, "READ_COMMAND_FAILED")
    return r.stdout.decode("utf-8")

def git_env():
    return {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "LANG": "C.UTF-8",
            "LC_ALL": "C.UTF-8", "GIT_OPTIONAL_LOCKS": "0", "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_NO_LAZY_FETCH": "1", "GIT_TERMINAL_PROMPT": "0"}

def git(repo, *args):
    return small_command(["/usr/bin/git", "-c", "core.fsmonitor=false", *args], repo, git_env())

def context():
    repo = Path(os.environ["GITHUB_WORKSPACE"])
    temp = Path(os.environ["RUNNER_TEMP"])
    require(repo.is_absolute() and repo.resolve() == repo and temp.resolve() == temp, "RUNNER_ROOTS")
    require(os.getuid() > 0 and os.getgid() > 0, "ORDINARY_OWNER")
    env = {k: os.environ.get(k, "") for k in (
        "GITHUB_REPOSITORY", "GITHUB_SHA", "GITHUB_REF", "GITHUB_EVENT_NAME",
        "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT")}
    require(re.fullmatch(r"[0-9a-f]{40}", env["GITHUB_SHA"]) is not None, "EVENT_HEAD")
    require(re.fullmatch(r"[0-9]+", env["GITHUB_RUN_ID"]) is not None
            and env["GITHUB_RUN_ATTEMPT"] == "1", "ORIGINAL_ATTEMPT_ONLY")
    manifest_row, raw = read_file(repo / MANIFEST_PATH, 131072, owned=True)
    require(manifest_row["sha256"] == MANIFEST_SHA256, "MANIFEST_SOURCE_PIN")
    p = json.loads(raw)
    require(p.get("bindingStatus") == "BOUND_FINAL_SOURCE"
            and isinstance(p.get("base"), str) and isinstance(p.get("baseTree"), str)
            and re.fullmatch(r"[0-9a-f]{40}", p["base"]) is not None
            and re.fullmatch(r"[0-9a-f]{40}", p["baseTree"]) is not None,
            "FINAL_RENDERER_SOURCE_BINDING_REQUIRED")
    require(p["schema"] == "TADAZZ_HOSTED_FULL_QA_INPUTS_V1"
            and env["GITHUB_REPOSITORY"] == p["repository"] and env["GITHUB_EVENT_NAME"] == "push"
            and env["GITHUB_REF"] == "refs/heads/" + p["branch"], "OWNED_PUSH_EVENT")
    require(len(p["sources"]) == 2 and {r["path"] for r in p["sources"]}
            == {p["helperPath"], p["specPath"]}, "EXACT_TWO_REVIEWED_SOURCE_PATHS")
    require(p["helperMode"] == "check" and p["expectedProfile"] == "transition"
            and p["applicationExecution"] is False and p["sourcePublicationByJob"] is False
            and p["automaticRetry"] is False, "DECLARATION_ONLY_CONTRACT")
    inputs = p["sources"] + p["configs"] + p["pinnedReadonlyInputs"] + p["fixtureLocaleInputs"]
    require(p["requiredAbsentInputs"] == [
                "extensions/qa/fixture-type-context/legacy-factory-2fa.ts",
                "extensions/qa/fixture-type-context/legacy-factory-declaration-equivalence.ts",
            ] and not set(p["requiredAbsentInputs"]).intersection(r["path"] for r in inputs),
            "EXACT_TRANSITION_ABSENCE_INPUTS")
    require(len(inputs) == len({r["path"] for r in inputs}), "UNIQUE_INPUT_PATHS")
    require(p["requiredCommittedGeneratedInputs"] == [
                "extensions/qa/fixture-type-context/legacy-factory-2fa.d.ts",
                "extensions/qa/fixture-type-context/legacy-factory-2fa.declaration.json",
            ] and set(p["requiredCommittedGeneratedInputs"]).issubset(
                r["path"] for r in p["pinnedReadonlyInputs"]),
            "EXACT_COMMITTED_GENERATED_INPUTS")
    package = json_read(repo / "extensions/package.json", 65536)
    scripts = package.get("scripts", {})
    exact_scripts = {
        "qa:prepare": "node qa/fixture-locales.mjs",
        "qa:legacy:check": "node qa/legacy-factory-declaration.mjs check",
        "qa:typecheck": "pnpm qa:prepare && pnpm qa:legacy:check && node node_modules/typescript/bin/tsc --noEmit --incremental false -p qa/tsconfig.json",
    }
    require(package.get("name") == "@razzia/extensions"
            and p["maintainedScripts"] == exact_scripts
            and all(scripts.get(name) == body for name, body in exact_scripts.items())
            and all(prefix + name not in scripts for name in exact_scripts
                    for prefix in ("pre", "post")), "EXACT_MAINTAINED_FULL_QA_SCRIPTS")
    require(p["fixtureLanguages"] == ["en", "he", "fr", "de", "es", "it", "ja", "tr", "vi"]
            and p["fixtureNamespaces"] == ["extensions", "common", "quizz", "errors"]
            and p["fixtureOutputs"] == [
                "extensions/qa/catalog-inventory-20261204/picker-fixture/fixture-locales.json",
                "extensions/qa/rich-media-picker-20261203/fixture-locales.json",
                "extensions/qa/catalog-admission-20261204/fixture-locales.json",
            ] and len(p["fixtureLocaleInputs"]) == 36,
            "EXACT_ORIGINAL_FIXTURE_PREPARATION_DOMAIN")
    for r in inputs:
        require(re.fullmatch(r"[A-Za-z0-9_.@/-]+", r["path"]) is not None
                and not r["path"].startswith("/") and ".." not in r["path"].split("/"),
                "RELATIVE_INPUT_PATH")
    work = temp / ("tadazz-hosted-full-qa-" + env["GITHUB_RUN_ID"] + "-1")
    return {"repo": repo, "work": work, "state": work / "state",
            "workspace": work / "workspace", "qaTemp": work / "qa-tmp", "emission": None,
            "public": work / "public", "plan": p, "event": env, "manifestPin": manifest_row}

def resources(c):
    mem = next(int(s.split()[1]) * 1024 for s in Path("/proc/meminfo").read_text().splitlines()
               if s.startswith("MemAvailable:"))
    return {"memoryAvailableBytes": mem, "diskAvailableBytes": shutil.disk_usage(c["work"]).free}

def admit_resources(c):
    row = resources(c)
    b = c["plan"]["bounds"]
    require(row["memoryAvailableBytes"] >= b["memoryReserveBytes"]
            and row["diskAvailableBytes"] >= b["diskReserveBytes"], "RESOURCE_RESERVE")
    return row

def snapshot(c):
    p, repo = c["plan"], c["repo"]
    rows = []
    for e in p["sources"] + p["configs"] + p["pinnedReadonlyInputs"]:
        row, _ = checked_pin(repo / e["path"], e, owned=True)
        rows.append(dict(path=e["path"], **row))
    for e in p["fixtureLocaleInputs"]:
        row, _ = read_file(repo / e["path"], p["bounds"]["sourceFileMaxBytes"], owned=True)
        require(all(row[k] == e[k] for k in ("bytes", "gitBlob")), "FIXTURE_INPUT_GIT_PIN")
        rows.append(dict(path=e["path"], **row))
    for path in p["controls"].values():
        row, _ = read_file(repo / path, 262144, owned=True)
        rows.append(dict(path=path, **row))
    for path in p["requiredAbsentInputs"]:
        target = repo / path
        require(not (target.exists() or target.is_symlink()),
                "RETIRED_AND_GENERATED_CHECKOUT_PATHS_ABSENT")
        rows.append({"path": path, "absenceRequired": True, "present": False})
    return rows

def external_formatter_context(c):
    excluded = {".gitignore", ".prettierignore", "package.json", "package.yaml",
                "package.yml", "AGENTS.md", "AGENTS.override.md"}
    names = [name for name in c["plan"]["formatterConfigBasenames"] if name not in excluded]
    checked = []
    for parent in sorted(set(c["repo"].parents) | set(c["workspace"].parents)):
        for name in names:
            path = parent / name
            require(not path.exists() and not path.is_symlink(), "EXTERNAL_FORMATTER_CONFIG")
            checked.append(str(path))
    return {"count": len(checked), "paths": checked, "allAbsent": True}

def check_checkout(c):
    p, repo, event = c["plan"], c["repo"], c["event"]
    require(git(repo, "rev-parse", "HEAD").strip() == event["GITHUB_SHA"], "ACTUAL_HEAD")
    require(git(repo, "show", "-s", "--format=%P", "HEAD").strip().split() == [p["base"]],
            "SOLE_BASE_PARENT")
    require(git(repo, "rev-parse", p["base"] + "^{tree}").strip() == p["baseTree"], "BASE_TREE")
    require(git(repo, "status", "--porcelain=v1", "--untracked-files=no") == "", "CLEAN_TRACKED_SOURCE")
    changed = git(repo, "diff-tree", "--no-commit-id", "--name-status", "--no-renames",
                  "-r", p["base"], "HEAD").splitlines()
    actual = sorted([line.split("\t") for line in changed])
    expected = sorted([[r["status"], r["path"]] for r in p["expectedCommitChanges"]])
    require(actual == expected, "EXACT_PREPARATION_COMMIT_SCOPE")
    inputs = p["sources"] + p["configs"] + p["pinnedReadonlyInputs"] + p["fixtureLocaleInputs"]
    tree = git(repo, "ls-tree", "-z", "HEAD", "--", *[r["path"] for r in inputs])
    entries = {}
    for entry in tree.split("\0"):
        if entry:
            meta, path = entry.split("\t", 1)
            mode, kind, sha = meta.split()
            entries[path] = (mode, kind, sha)
    require(all(entries.get(r["path"]) == (r["mode"], "blob", r["gitBlob"]) for r in inputs),
            "COMMITTED_INPUT_BLOBS")
    for row in p["formatterConfigAncestry"]:
        path = repo / row["path"]
        require((path.exists() or path.is_symlink()) == row["present"],
                "EXACT_NORMALIZATION_ANCESTOR_CONTEXT")
    for relative in p["fixtureOutputs"]:
        require(not (repo / relative).exists() and not (repo / relative).is_symlink(),
                "FIXTURE_OUTPUTS_ABSENT_IN_ORIGINAL_CHECKOUT")
    protected = (repo / p["existingSourcePolicy"]["protectedManifest"]).read_text().splitlines()
    protected_paths = {line.split(None, 1)[1].lstrip("*") for line in protected if line.strip()}
    require(len(protected_paths) == 32
            and not protected_paths.intersection(r["path"] for r in p["sources"]), "PROTECTED_32_EXCLUDED")
    return {"head": event["GITHUB_SHA"], "tree": git(repo, "rev-parse", "HEAD^{tree}").strip(),
            "parent": p["base"], "changes": actual, "sourceCount": len(p["sources"]),
            "configCount": len(p["configs"]), "externalFormatterContext": external_formatter_context(c),
            "snapshot": snapshot(c)}

def command_environment(c, admitted_tools, install=False):
    work = c["work"]
    node, pnpm = admitted_tools["node"], admitted_tools["pnpm"]
    env = {"PATH": str(Path(pnpm).parent) + ":" + str(Path(node).parent) + ":/usr/bin:/bin",
           "HOME": str(work / "home"),
           "XDG_CACHE_HOME": str(work / "cache"), "TMPDIR": str(work / "tmp" if install else c["qaTemp"]),
           "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8", "CI": "1", "NO_COLOR": "1",
           "FORCE_COLOR": "0", "PYTHONDONTWRITEBYTECODE": "1"}
    nested_node = shutil.which("node", path=env["PATH"])
    nested_pnpm = shutil.which("pnpm", path=env["PATH"])
    require(nested_node is not None and Path(nested_node).resolve() == Path(node),
            "ADMITTED_NESTED_NODE_PATH")
    require(nested_pnpm is not None and Path(nested_pnpm).resolve() == Path(pnpm),
            "ADMITTED_NESTED_PNPM_PATH")
    if install:
        env.update(npm_config_store_dir=str(work / "store"), npm_config_package_import_method="copy",
                   npm_config_userconfig="/dev/null", npm_config_globalconfig="/dev/null")
    return env

def prepare(c):
    private_dir(c["work"])
    for name in ("state", "qa-tmp", "home", "cache", "tmp", "store"):
        private_dir(c["work"] / name)
    result = {"schema": "HOSTED_TS7_EMISSION_PREPARATION_V1", "startedAt": now(),
              "event": c["event"], "freshHostedInstallation": True, "oldGcpGraphReused": False,
              "ordinaryUid": os.getuid(), "ordinaryGid": os.getgid(), "passed": False}
    try:
        result["resources"] = admit_resources(c)
        result["checkout"] = check_checkout(c)
        tree, raw = source_tree(c)
        result["sourceTreePin"] = write_file(c["work"], c["state"] / "SOURCE_TREE.json", raw)
        result["sourceTreeLeaves"] = len(tree)
        node = Path(shutil.which("node") or "").resolve()
        pnpm = Path(shutil.which("pnpm") or "").resolve()
        require(str(node) != str(Path.cwd()) and str(pnpm) != str(Path.cwd()), "TOOL_PATHS")
        node_row, _ = read_file(node, 200000000)
        require(all(node_row[k] == c["plan"]["toolchain"]["node"][k] for k in ("bytes", "sha256")),
                "ORIGINAL_NODE_BINARY")
        env = command_environment(c, {"node": str(node), "pnpm": str(pnpm)})
        env["TMPDIR"] = str(c["work"] / "tmp")
        require(platform.system() == "Linux" and platform.machine() == "x86_64", "LINUX_X64")
        node_version = small_command([str(node), "--version"], c["repo"], env).strip()
        pnpm_version = small_command([str(pnpm), "--version"], c["repo"], env).strip()
        require(node_version == "v26.15.0" and pnpm_version == "11.29.1", "EXACT_TOOL_VERSIONS")
        pnpm_row, _ = read_file(pnpm, 20000000)
        result["tools"] = {"node": dict(path=str(node), version=node_version, **node_row),
                           "pnpm": dict(path=str(pnpm), version=pnpm_version, **pnpm_row)}
        package_dirs = git(c["repo"], "ls-tree", "-d", "--name-only",
                           "HEAD:packages").splitlines()
        require(all(re.fullmatch(r"[^/]+", s) for s in package_dirs)
                and len(package_dirs) <= 32, "FINITE_WORKSPACE_DIRECTORIES")
        packages = (git(c["repo"], "ls-tree", "--name-only", "HEAD", "--",
                        *["packages/" + s + "/package.json" for s in package_dirs]).splitlines()
                    if package_dirs else [])
        require(all(re.fullmatch(r"packages/[^/]+/package.json", s) for s in packages)
                and len(packages) <= 32, "FINITE_WORKSPACE_PACKAGES")
        relative_dirs = ["node_modules", "extensions/node_modules",
                         "extensions/src/mcp-app/node_modules"]
        relative_dirs += [str(Path(s).parent / "node_modules") for s in packages]
        require(len(set(relative_dirs)) == len(relative_dirs), "UNIQUE_INSTALL_DIRS")
        directories, copy_pin = create_workspace(c, tree, relative_dirs)
        result["installDirectories"] = directories
        result["workspaceCopyPin"] = copy_pin
        result["workspace"] = str(c["workspace"])
        result["privateQaTmpdir"] = str(c["qaTemp"])
        result["threeFixtureFilesPrecreatedEmpty"] = True
        result["passed"] = True
    except Exception as e:
        result["error"] = {"type": type(e).__name__, "code": str(e) if isinstance(e, RuntimeError)
                           else "PREPARATION_EXCEPTION"}
    result["finishedAt"] = now()
    save(c["work"], c["state"] / "PREPARATION.json", result)
    require(result["passed"], "PREPARATION_FAILED")

def dependency_map(c):
    prep = json_read(c["state"] / "PREPARATION.json")
    rows, total = [], 0
    repo = c["workspace"]
    for root in sorted(Path(p) for p in prep["installDirectories"]):
        require(root.resolve() == root, "DEPENDENCY_ROOT")
        rs = root.lstat()
        require(stat.S_ISDIR(rs.st_mode) and rs.st_uid == os.getuid() and rs.st_gid == os.getgid(),
                "DEPENDENCY_ROOT_OWNER")
        rows.append({"path": str(root.relative_to(repo)), "kind": "directory",
                     "dev": rs.st_dev, "inode": rs.st_ino, "mode": oct(stat.S_IMODE(rs.st_mode)),
                     "uid": rs.st_uid, "gid": rs.st_gid, "nlink": rs.st_nlink, "bytes": rs.st_size,
                     "mtimeNs": str(rs.st_mtime_ns), "ctimeNs": str(rs.st_ctime_ns)})
        for base, dirs, files in os.walk(root, followlinks=False):
            for name in sorted(dirs + files):
                f = Path(base) / name
                s = f.lstat()
                require(s.st_uid == os.getuid() and s.st_gid == os.getgid(), "DEPENDENCY_OWNER")
                row = {"path": str(f.relative_to(repo)), "dev": s.st_dev, "inode": s.st_ino,
                       "mode": oct(stat.S_IMODE(s.st_mode)), "uid": s.st_uid, "gid": s.st_gid,
                       "nlink": s.st_nlink, "bytes": s.st_size, "mtimeNs": str(s.st_mtime_ns),
                       "ctimeNs": str(s.st_ctime_ns)}
                if stat.S_ISLNK(s.st_mode):
                    target = os.readlink(f)
                    require(not os.path.isabs(target) and f.resolve(strict=True).is_relative_to(repo),
                            "DEPENDENCY_RELATIVE_LINK_SCOPE")
                    row.update(kind="link", target=target)
                elif stat.S_ISDIR(s.st_mode):
                    row["kind"] = "directory"
                else:
                    require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1, "DEPENDENCY_INDEPENDENT_FILE")
                    pin, _ = read_file(f, 200000000, owned=True)
                    row.update(kind="file", sha256=pin["sha256"])
                    total += s.st_size
                rows.append(row)
                require(len(rows) <= c["plan"]["bounds"]["dependencyEntries"]
                        and total <= c["plan"]["bounds"]["dependencyTotalBytes"], "DEPENDENCY_MAP_BOUND")
    rows.sort(key=lambda r: r["path"])
    require(len({r["path"] for r in rows}) == len(rows), "DEPENDENCY_MAP_DUPLICATE")
    for relative, expected in (("node_modules/prettier/package.json", "3.9.10"),
                               ("node_modules/prettier-plugin-tailwindcss/package.json", "0.8.1"),
                               ("extensions/node_modules/typescript/package.json", "7.0.2")):
        f = (repo / relative).resolve(strict=True)
        require(f.is_relative_to(repo), "PACKAGE_SCOPE")
        obj = json.loads(read_file(f, 262144, owned=True)[1])
        require(obj.get("version") == expected, "LOCKED_EMISSION_TOOL_VERSION")
    for expected in c["plan"]["toolchain"]["fixedFiles"]:
        target = (repo / expected["path"]).resolve(strict=True)
        require(target.is_relative_to(repo), "EXACT_TOOL_FILE_SCOPE")
        row, _ = read_file(target, max(expected["bytes"], 1), owned=True)
        require(all(row[k] == expected[k] for k in ("bytes", "sha256")), "EXACT_EMISSION_TOOL_PIN")
    raw = (json.dumps(rows, separators=(",", ":")) + "\n").encode()
    return {"rows": rows, "entries": len(rows), "fileBytes": total, "mapPin": digest(raw)}, raw

def dependency_metadata_unchanged(c, rows):
    for row in rows:
        f = c["workspace"] / row["path"]
        s = f.lstat()
        current = [s.st_dev, s.st_ino, oct(stat.S_IMODE(s.st_mode)), s.st_uid, s.st_gid,
                   s.st_nlink, s.st_size, str(s.st_mtime_ns), str(s.st_ctime_ns)]
        expected = [row[k] for k in ("dev", "inode", "mode", "uid", "gid", "nlink",
                                    "bytes", "mtimeNs", "ctimeNs")]
        require(current == expected, "PREADMIT_DEPENDENCY_IDENTITY")
        if row["kind"] == "link":
            require(os.readlink(f) == row["target"]
                    and f.resolve(strict=True).is_relative_to(c["workspace"]), "PREADMIT_LINK_SCOPE")



def show(unit):
    r = subprocess.run(["/usr/bin/systemctl", "show", unit, "--property=" + PROPS],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=5)
    require(len(r.stdout) < 65536 and len(r.stderr) < 8192, "UNIT_OUTPUT_BOUND")
    data = dict(line.split("=", 1) for line in r.stdout.decode().splitlines() if "=" in line)
    require(r.returncode == 0 or (r.returncode == 4 and data.get("LoadState") == "not-found"),
            "UNIT_SHOW_FAILED")
    data["showExitCode"] = r.returncode
    return data

def process_identity(pid):
    base = Path("/proc") / str(pid)
    try:
        raw = (base / "stat").read_text()
        fields = raw[raw.rfind(")") + 2:].split()
        return {"pid": pid, "startTicks": fields[19], "uid": base.stat().st_uid,
                "mountNamespace": os.readlink(base / "ns/mnt"),
                "unifiedCgroup": (base / "cgroup").read_text().strip()}
    except FileNotFoundError:
        return None

def cgroup_read(group):
    require(re.fullmatch(r"/system.slice/[a-z0-9-]+\.service", group) is not None, "CGROUP_PATH")
    path = Path("/sys/fs/cgroup" + group)
    row = {"exists": path.exists()}
    if path.exists():
        for name in ("cgroup.procs", "cgroup.events", "memory.current", "memory.peak",
                     "memory.events", "pids.current", "pids.peak", "pids.events", "cpu.stat"):
            f = path / name
            if f.exists():
                row[name] = f.read_text().strip()
    return row

def closure(unit, identity, group):
    unit_now = show(unit)
    current = process_identity(identity["pid"]) if identity else None
    same = current is not None and current["startTicks"] == identity["startTicks"]
    cg = cgroup_read(group) if group else {"exists": False}
    closed = (identity is not None and group is not None and unit_now.get("MainPID") == "0"
              and unit_now.get("ActiveState") in ("inactive", "failed") and not same
              and not cg.get("cgroup.procs", ""))
    return {"observedAt": now(), "unit": unit_now, "originalPidStillPresent": same,
            "currentPid": current, "cgroup": cg, "closed": closed}

def size_of_state(c):
    size, count = 0, 0
    for base, dirs, files in os.walk(c["state"], followlinks=False):
        for name in dirs + files:
            f = Path(base) / name
            s = f.lstat()
            require(not stat.S_ISLNK(s.st_mode), "STATE_LINK")
            require(stat.S_ISREG(s.st_mode) or stat.S_ISDIR(s.st_mode), "STATE_SPECIAL_FILE")
            count += 1
            if stat.S_ISREG(s.st_mode):
                size += s.st_size
                if name.endswith(".log"):
                    require(s.st_size <= c["plan"]["bounds"]["perLogBytes"], "LOG_BOUND")
    require(count <= 256 and size <= c["plan"]["bounds"]["controlBytes"], "STATE_OUTPUT_BOUND")
    return size

def mount_is_readonly(path):
    p = str(Path(path))
    candidates = []
    for line in Path("/proc/self/mountinfo").read_text().splitlines():
        fields = line.split()
        mp = fields[4].replace(r"\040", " ").replace(r"\134", "\\")
        if p == mp or p.startswith(mp.rstrip("/") + "/"):
            candidates.append((len(mp), "ro" in fields[5].split(",")))
    require(candidates, "MOUNT_INFORMATION")
    return max(candidates)[1]

def worker(config_path, expected_sha):
    config_file = Path(config_path)
    row, raw = read_file(config_file, 65536, owned=True)
    require(row["sha256"] == expected_sha, "WORKER_CONFIG_PIN")
    cfg = json.loads(raw)
    root, phase = Path(cfg["work"]), Path(cfg["phaseDirectory"])
    require(config_file == phase / "command.json" and phase.is_relative_to(root), "WORKER_SCOPE")
    identity = process_identity(os.getpid())
    require(identity is not None and os.getuid() == cfg["uid"] and os.getgid() == cfg["gid"],
            "WORKER_OWNER")
    readonly = {p: mount_is_readonly(p) for p in cfg["requiredReadonly"]}
    writable = {p: mount_is_readonly(p) is False for p in cfg["requiredWritable"]}
    save(root, phase / "wrapper-start.json",
         {"identity": identity, "nonce": cfg["nonce"], "readonly": readonly, "writable": writable})
    publish_ready(root, phase / "wrapper-start.ready")
    deadline = time.monotonic() + 15
    admission = phase / "ADMIT.json"
    while not (phase / "ADMIT.ready").exists():
        require(time.monotonic() < deadline, "ADMISSION_TIMEOUT")
        time.sleep(0.05)
    require_ready(phase / "ADMIT.ready")
    a = json_read(admission, 8192)
    require(a["nonce"] == cfg["nonce"] and a["unit"] == cfg["unit"]
            and a["command"] == cfg["command"] and a["pid"] == os.getpid(), "ADMISSION_IDENTITY")
    require(identity["unifiedCgroup"] == "0::/system.slice/" + cfg["unit"]
            and all(readonly.values()) and all(writable.values()), "WORKER_KERNEL_BOUNDARY")
    require(next(int(s.split()[1]) * 1024 for s in Path("/proc/meminfo").read_text().splitlines()
                 if s.startswith("MemAvailable:")) >= 4 * GIB
            and shutil.disk_usage(root).free >= 4 * GIB, "WORKER_RESOURCE_RESERVE")
    log = phase / "STAGE1.log"
    start, timed, returned, error = now(), False, None, None
    with os.fdopen(os.open(log, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as out:
        try:
            returned = subprocess.run(cfg["command"], cwd=cfg["cwd"], env=cfg["environment"],
                                      stdout=out, stderr=subprocess.STDOUT, timeout=cfg["childSeconds"])
        except subprocess.TimeoutExpired:
            timed = True
        except Exception as exc:
            error = type(exc).__name__
    entry = {"stage": cfg["phase"], "argv": cfg["command"], "startedAt": start, "finishedAt": now(),
             "boundSeconds": cfg["childSeconds"], "naturalExit": not timed and error is None,
             "exitCode": None if returned is None else returned.returncode,
             "timedOut": timed, "executionErrorType": error}
    try:
        entry["logPin"] = read_file(log, 16 * 1024 ** 2, owned=True)[0]
    except Exception as exc:
        entry["logReadErrorType"] = type(exc).__name__
    save(root, phase / "STAGE1.json", entry)
    require(not timed and error is None and returned is not None and returned.returncode == 0
            and "logReadErrorType" not in entry, "ORIGINAL_COMMAND_FAILED")
    save(root, phase / "COMMAND_RESULTS.json", {"allNaturalZero": True, "commands": [entry]})

def run_phase(c, name):
    require(name in ("install", "qa"), "PHASE")
    prep = json_read(c["state"] / "PREPARATION.json")
    require(prep["passed"], "PREPARATION_REQUIRED")
    if name == "qa":
        require(json_read(c["state"] / "install" / "RESULT.json")["passed"], "INSTALL_REQUIRED")
    p, b = c["plan"], c["plan"]["bounds"]
    phase = private_dir(c["state"] / name)
    tools = prep["tools"]
    node, pnpm = tools["node"]["path"], tools["pnpm"]["path"]
    install = name == "install"
    unit = "tadazz-hosted-full-qa-" + c["event"]["GITHUB_RUN_ID"] + "-1-" + name + ".service"
    cfg = {
        "phase": name, "unit": unit, "uid": os.getuid(), "gid": os.getgid(),
        "work": str(c["work"]), "privateQaTmpdir": str(c["qaTemp"]), "phaseDirectory": str(phase),
        "nonce": os.urandom(16).hex(), "node": node,
        "cwd": str(c["workspace"]),
        "command": [pnpm, "install", "--frozen-lockfile", "--ignore-scripts"] if install else
                   [pnpm, "--dir", "extensions", "qa:typecheck"],
        "childSeconds": b["dependencyCommandSeconds"] if install else b["emissionCommandSeconds"],
        "seconds": b["dependencyUnitSeconds"] if install else b["emissionUnitSeconds"],
        "memory": b["dependencyMemoryMax"] if install else b["emissionMemoryMax"],
        "cpu": b["dependencyCpuPercent"] if install else b["emissionCpuPercent"],
        "tasks": b["dependencyTasksMax"] if install else b["emissionTasksMax"],
        "environment": command_environment(c, {"node": node, "pnpm": pnpm}, install),
    }
    rw = ([str(phase), str(c["work"] / "home"), str(c["work"] / "cache"),
           str(c["work"] / "tmp"), str(c["work"] / "store")] + prep["installDirectories"]) if install else [
                str(phase), str(c["work"] / "home"), str(c["work"] / "cache"),
                str(c["qaTemp"]), *[str(c["workspace"] / path) for path in p["fixtureOutputs"]]]
    ro = [str(c["repo"]), str(c["workspace"]), str(Path(node).parent), str(Path(pnpm).parent)]
    cfg["requiredReadonly"] = [str(c["repo"] / p["controls"]["controller"]),
                               str(c["repo"] / MANIFEST_PATH), str(c["repo"]), str(c["workspace"]), node, pnpm]
    if not install:
        cfg["requiredReadonly"] += [str(c["repo"]), *prep["installDirectories"],
                                    str((c["workspace"] / p["toolchain"]["nativeExecutable"]).resolve(strict=True))]
    cfg["requiredWritable"] = rw
    result = {"schema": "HOSTED_TS7_EMISSION_PHASE_V1", "phase": name, "startedAt": now(),
              "event": c["event"], "unit": unit, "limits": {k: cfg[k] for k in
                ("seconds", "memory", "cpu", "tasks", "childSeconds")},
              "swapMax": 0, "stopSeconds": 5, "automaticRetry": False, "passed": False,
              "oldGcpGraphReused": False}
    process = None
    identity = group = invocation = None
    forced, log = False, None
    before_dependencies = None
    try:
        result["resourcesBefore"] = admit_resources(c)
        result["checkoutBefore"] = check_checkout(c)
        require(result["checkoutBefore"] == prep["checkout"], "CHECKOUT_PREPARATION_BOOKEND")
        for key in ("node", "pnpm"):
            current, _ = read_file(tools[key]["path"], 200000000)
            require(all(current[k] == tools[key][k] for k in current), "TOOL_PRE_BOOKEND")
        result["workspaceBeforePin"] = workspace_bookend(c, name + "-before", empty_fixtures=True)
        if not install:
            before_dependencies, dep_raw = dependency_map(c)
            dep_expected = json_read(c["state"] / "DEPENDENCY_ADMISSION.json")
            require(before_dependencies["mapPin"] == dep_expected["mapPin"], "FRESH_GRAPH_BOOKEND")
            result["dependencyBefore"] = {k: v for k, v in before_dependencies.items() if k != "rows"}
            require(os.listdir(c["qaTemp"]) == [], "FRESH_PRIVATE_QA_TMPDIR")
            require(discover_helper(c) is None, "FRESH_HELPER_OUTPUT_CHILD")
            result["helperOutputBefore"] = helper_inventory(c)
        require(show(unit).get("LoadState") == "not-found", "UNIT_MUST_BE_ABSENT")
        config_pin = save(c["work"], phase / "command.json", cfg)
        ro += [str(phase / "command.json")]
        families = "AF_UNIX AF_INET AF_INET6" if install else "AF_UNIX"
        argv = ["sudo", "-n", "/usr/bin/systemd-run", "--quiet", "--wait", "--collect", "--pipe",
                "--unit=" + unit, "--property=User=" + str(os.getuid()),
                "--property=Group=" + str(os.getgid()), "--property=UMask=0077",
                "--property=MemoryMax=" + str(cfg["memory"]), "--property=MemorySwapMax=0",
                "--property=CPUQuota=" + str(cfg["cpu"]) + "%", "--property=TasksMax=" + str(cfg["tasks"]),
                "--property=RuntimeMaxSec=" + str(cfg["seconds"]), "--property=TimeoutStopSec=5",
                "--property=KillMode=control-group", "--property=NoNewPrivileges=yes",
                "--property=ProtectSystem=strict", "--property=ProtectHome=read-only",
                "--property=PrivateTmp=yes", "--property=PrivateDevices=yes",
                "--property=PrivateNetwork=" + ("no" if install else "yes"),
                "--property=RestrictAddressFamilies=" + families,
                "--property=ReadOnlyPaths=" + " ".join(ro), "--property=ReadWritePaths=" + " ".join(rw),
                "--property=WorkingDirectory=" + cfg["cwd"],
                "/usr/bin/python3", "-B", str(c["repo"] / p["controls"]["controller"]),
                "--worker", str(phase / "command.json"), config_pin["sha256"]]
        result["launchArgv"] = argv
        save(c["work"], phase / "INTENT.json", result)
        log = os.fdopen(os.open(phase / "UNIT.log", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb")
        process = subprocess.Popen(argv, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        start = time.monotonic()
        while not (phase / "wrapper-start.ready").exists():
            require(process.poll() is None, "UNIT_EXIT_BEFORE_WRAPPER")
            require(time.monotonic() - start < 15, "WRAPPER_START_TIMEOUT")
            time.sleep(0.1)
        require_ready(phase / "wrapper-start.ready")
        wrapper = json_read(phase / "wrapper-start.json", 65536)
        identity = wrapper["identity"]
        effective = show(unit)
        group, invocation = effective.get("ControlGroup"), effective.get("InvocationID")
        require(group == "/system.slice/" + unit and re.fullmatch(r"[0-9a-f]{32}", invocation or "")
                and effective.get("MainPID") == str(identity["pid"]), "OWNED_UNIT_IDENTITY")
        result.update(identity=identity, controlGroup=group, invocationId=invocation,
                      effectiveBeforeAdmission=effective, wrapper=wrapper)
        expected = {"User": str(os.getuid()), "Group": str(os.getgid()), "UMask": "0077",
                    "MemoryMax": str(cfg["memory"]), "MemorySwapMax": "0",
                    "CPUQuotaPerSecUSec": str(cfg["cpu"] // 100) + "s", "TasksMax": str(cfg["tasks"]),
                    "RuntimeMaxUSec": "5min" if install else "3min", "TimeoutStopUSec": "5s",
                    "KillMode": "control-group", "NoNewPrivileges": "yes", "ProtectSystem": "strict",
                    "ProtectHome": "read-only", "PrivateTmp": "yes", "PrivateDevices": "yes",
                    "PrivateNetwork": "no" if install else "yes", "WorkingDirectory": cfg["cwd"],
                    "ActiveState": "active"}
        require(all(effective.get(k) == v for k, v in expected.items()), "EFFECTIVE_UNIT_LIMITS")
        require(set(effective.get("RestrictAddressFamilies", "").split()) == set(families.split())
                and set(effective.get("ReadOnlyPaths", "").split()) == set(ro)
                and set(effective.get("ReadWritePaths", "").split()) == set(rw), "EFFECTIVE_PATH_NETWORK_SETS")
        current_identity = process_identity(identity["pid"])
        cg = cgroup_read(group)
        require(current_identity == identity and identity["uid"] == os.getuid()
                and identity["unifiedCgroup"] == "0::" + group and cg["exists"]
                and str(identity["pid"]) in cg.get("cgroup.procs", "").split()
                and wrapper["nonce"] == cfg["nonce"] and all(wrapper["readonly"].values())
                and all(wrapper["writable"].values()), "PREADMIT_CGROUP_MOUNT_IDENTITY")
        admit_resources(c)
        require(snapshot(c) == prep["checkout"]["snapshot"], "PREADMIT_SOURCE_BOOKEND")
        workspace_bookend(c, name + "-preadmit", empty_fixtures=True, metadata_only=True)
        if before_dependencies:
            dependency_metadata_unchanged(c, before_dependencies["rows"])
            require(helper_inventory(c) == result["helperOutputBefore"], "PREADMIT_ABSENT_HELPER_CHILD")
        save(c["work"], phase / "ADMIT.json", {"nonce": cfg["nonce"], "unit": unit,
             "invocationId": invocation, "pid": identity["pid"], "command": cfg["command"]})
        publish_ready(c["work"], phase / "ADMIT.ready")
        samples = 0
        with os.fdopen(os.open(phase / "samples.jsonl", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "w") as out:
            while process.poll() is None:
                require(time.monotonic() - start < cfg["seconds"] + 15, "PHASE_WALL_BOUND")
                sample = {"seconds": round(time.monotonic() - start, 3), "resources": admit_resources(c),
                          "cgroup": cgroup_read(group), "stateBytes": size_of_state(c),
                           "helperOutput": None if install else helper_inventory(c),
                           "privateQaTemp": None if install else {
                               k: v for k, v in qa_temp_inventory(c).items() if k != "rows"}}
                out.write(json.dumps(sample) + "\n")
                out.flush()
                samples += 1
                result["lastSample"] = sample
                time.sleep(0.5)
        result["sampleCount"] = samples
        result["exitCode"] = process.returncode
        result["naturalZero"] = process.returncode == 0
    except Exception as e:
        result["error"] = {"type": type(e).__name__, "code": str(e) if isinstance(e, RuntimeError)
                           else "PHASE_EXCEPTION"}
    finally:
        if process is not None and process.poll() is None:
            try:
                current = show(unit)
                if invocation and current.get("InvocationID") == invocation and current.get("ControlGroup") == group:
                    forced = True
                    stopped = subprocess.run(["sudo", "-n", "/usr/bin/systemctl", "stop", unit],
                                             capture_output=True, timeout=12)
                    result["ownedStop"] = {"exitCode": stopped.returncode,
                                          "stdout": stopped.stdout.decode(errors="replace")[:8192],
                                          "stderr": stopped.stderr.decode(errors="replace")[:8192]}
                else:
                    result["ownedStop"] = {"notAttempted": True, "reason": "identity_unconfirmed"}
                process.wait(timeout=12)
            except Exception as e:
                result["stopErrorType"] = type(e).__name__
        if log:
            log.close()
        result["forcedStop"] = forced
        result["exitCode"] = None if process is None else process.poll()
        result["closure"] = []
        for _ in range(2):
            try:
                result["closure"].append(closure(unit, identity, group))
            except Exception as e:
                result["closure"].append({"closed": False, "errorType": type(e).__name__})
            time.sleep(0.5)
        result["physicallyClosed"] = all(x["closed"] for x in result["closure"])
        try:
            result["checkoutAfter"] = check_checkout(c)
            require(result["checkoutAfter"] == prep["checkout"], "CHECKOUT_POST_BOOKEND")
            result["workspaceAfterPin"] = workspace_bookend(c, name + "-after", empty_fixtures=install)
            for key in ("node", "pnpm"):
                current, _ = read_file(tools[key]["path"], 200000000)
                require(all(current[k] == tools[key][k] for k in current), "TOOL_POST_BOOKEND")
            if result.get("naturalZero") and result["physicallyClosed"] and not forced and "error" not in result:
                commands = json_read(phase / "COMMAND_RESULTS.json")
                require(commands["allNaturalZero"] and len(commands["commands"]) == 1,
                        "ORIGINAL_COMMAND_RECEIPTS")
                if install:
                    dep, raw = dependency_map(c)
                    write_file(c["work"], c["state"] / "DEPENDENCY_MAP.json", raw)
                    admission = {k: v for k, v in dep.items() if k != "rows"}
                    save(c["work"], c["state"] / "DEPENDENCY_ADMISSION.json", admission)
                    result["dependencyAfter"] = admission
                else:
                    dep, raw = dependency_map(c)
                    require(dep["mapPin"] == before_dependencies["mapPin"], "DEPENDENCY_POST_BOOKEND")
                    result["dependencyAfter"] = {k: v for k, v in dep.items() if k != "rows"}
                    validated = full_qa_validation(c, dep["rows"])
                    result["fullQaValidationPin"] = save(c["work"], c["state"] / "FULL_QA_VALIDATION.json", validated)
                    result["helperValidationPin"] = save(c["work"], c["state"] / "HELPER_VALIDATION.json", validated["helper"])
                    result["helperOutputAfter"] = helper_inventory(c)
                    result["generated"] = validated["generated"]
                    result["fullQaQualified"] = True
                result["passed"] = True
            elif not install and before_dependencies is not None:
                dep, _ = dependency_map(c)
                require(dep["mapPin"] == before_dependencies["mapPin"], "FAILED_DEPENDENCY_POST_BOOKEND")
                result["dependencyAfter"] = {k: v for k, v in dep.items() if k != "rows"}
                result["failedHelperOutputAfter"] = helper_inventory(c)
                result["failedPrivateQaTempPin"] = save(c["work"], c["state"] / "QA_TEMP_INVENTORY.json", qa_temp_inventory(c))
        except Exception as e:
            result["postError"] = {"type": type(e).__name__, "code": str(e) if isinstance(e, RuntimeError)
                                  else "POST_BOOKEND_EXCEPTION"}
            result["passed"] = False
        result["resourcesAfter"] = resources(c)
        result["finishedAt"] = now()
        try:
            result["terminalStateBytes"] = size_of_state(c)
        except Exception as e:
            result["passed"] = False
            result["terminalOutputError"] = {"type": type(e).__name__,
                "code": str(e) if isinstance(e, RuntimeError) else "TERMINAL_OUTPUT_EXCEPTION"}
        terminal_raw = (json.dumps(result, indent=2, ensure_ascii=False) + "\n").encode()
        if len(terminal_raw) > 262144:
            result = {"schema": "HOSTED_TS7_EMISSION_BOUNDED_TERMINAL_FAILURE_V1",
                "phase": name, "unit": unit, "event": c["event"], "passed": False,
                "exitCode": result["exitCode"], "forcedStop": forced,
                "physicallyClosed": result["physicallyClosed"], "closure": result["closure"],
                "error": result.get("error"), "postError": result.get("postError"),
                "terminalOutputError": result.get("terminalOutputError"),
                "terminalReceiptError": "TERMINAL_RESULT_BOUND",
                "unwrittenFullResultPin": digest(terminal_raw), "finishedAt": now()}
            terminal_raw = (json.dumps(result, indent=2, ensure_ascii=False) + "\n").encode()
        require(len(terminal_raw) <= 262144, "BOUNDED_TERMINAL_FAILURE_RECEIPT")
        write_file(c["work"], phase / "RESULT.json", terminal_raw)
        print(json.dumps({"phase": name, "passed": result["passed"], "exitCode": result["exitCode"],
                          "physicallyClosed": result["physicallyClosed"], "forcedStop": forced,
                          "error": result.get("error"), "postError": result.get("postError")}), flush=True)
    require(result["passed"], "PHASE_FAILED")


def export(c):
    if not c["work"].exists():
        private_dir(c["work"])
        private_dir(c["state"])
    public = private_dir(c["public"])
    attempted, errors, sources, outputs = {}, [], [], []

    def put(name, data):
        require(re.fullmatch(r"[A-Za-z0-9_.-]+", name) is not None and name not in attempted,
                "UNIQUE_PUBLIC_MEMBER_NAME")
        expected = digest(data)
        attempted[name] = expected
        require(len(attempted) <= c["plan"]["bounds"]["publicMembers"]
                and sum(row["bytes"] for row in attempted.values())
                <= c["plan"]["bounds"]["publicArtifactBytes"], "PLANNED_PUBLIC_ARTIFACT_BOUND")
        write_file(c["work"], public / name, data)
        return {"member": name, **expected}

    for i, entry in enumerate(c["plan"]["sources"], 1):
        try:
            _, raw = checked_pin(c["repo"] / entry["path"], entry, owned=True)
            sources.append({"path": entry["path"], **put("SOURCE-%02d.utf8" % i, raw)})
        except Exception as exc:
            errors.append({"source": entry["path"], "type": type(exc).__name__})
    all_inputs = {row["path"]: row for row in
                  c["plan"]["sources"] + c["plan"]["configs"] + c["plan"]["pinnedReadonlyInputs"]}
    for i, path in enumerate(c["plan"]["exportContextPaths"], 1):
        try:
            _, raw = checked_pin(c["repo"] / path, all_inputs[path], owned=True)
            put("CONTEXT-%02d.utf8" % i, raw)
        except Exception as exc:
            errors.append({"context": path, "type": type(exc).__name__})
    for i, entry in enumerate(c["plan"]["fixtureLocaleInputs"], 1):
        try:
            pin, raw = read_file(c["repo"] / entry["path"], c["plan"]["bounds"]["sourceFileMaxBytes"], owned=True)
            require(all(pin[k] == entry[k] for k in ("bytes", "gitBlob")), "EXPORTED_LOCALE_INPUT_PIN")
            put("LOCALE-%02d.utf8" % i, raw)
        except Exception as exc:
            errors.append({"localeInput": entry["path"], "type": type(exc).__name__})
    for name, path in c["plan"]["controls"].items():
        try:
            _, raw = read_file(c["repo"] / path, 262144, owned=True)
            put("CONTROL-" + name + ".utf8", raw)
        except Exception as exc:
            errors.append({"control": name, "type": type(exc).__name__})
    state_names = ["PREPARATION.json", "SOURCE_TREE.json", "DEPENDENCY_MAP.json",
                   "DEPENDENCY_ADMISSION.json", "RESOLVED_INPUT_BINDINGS.json",
                    "HELPER_VALIDATION.json", "FULL_QA_VALIDATION.json", "FIXTURE_VALIDATION.json",
                    "QA_TEMP_INVENTORY.json", "WORKSPACE_COPY.json", "WORKSPACE_install-before.json",
                    "WORKSPACE_install-after.json", "WORKSPACE_qa-before.json", "WORKSPACE_qa-after.json"]
    for name in ("install", "qa"):
        state_names += [name + "/" + filename for filename in (
            "command.json", "INTENT.json", "wrapper-start.json", "wrapper-start.ready",
            "ADMIT.json", "ADMIT.ready", "UNIT.log", "samples.jsonl", "STAGE1.log",
            "STAGE1.json", "COMMAND_RESULTS.json", "RESULT.json")]
    for relative in state_names:
        path = c["state"] / relative
        if path.exists() or path.is_symlink():
            try:
                _, raw = read_file(path, c["plan"]["bounds"]["controlBytes"], owned=True)
                put("EVIDENCE-" + relative.replace("/", "-"), raw)
            except Exception as exc:
                errors.append({"evidence": relative, "type": type(exc).__name__})
    phase_result = None
    try:
        path = c["state"] / "qa" / "RESULT.json"
        if path.exists() or path.is_symlink():
            phase_result = json_read(path)
    except Exception as exc:
        errors.append({"evidence": "qa/RESULT.json", "type": type(exc).__name__})
    helper_result = None
    helper_root = None
    if phase_result is not None and phase_result.get("physicallyClosed") is True:
        try:
            helper_root = discover_helper(c)
            for i, relative in enumerate(c["plan"]["fixtureOutputs"], 1):
                path = c["workspace"] / relative
                if path.exists() or path.is_symlink():
                    _, raw = read_file(path, c["plan"]["bounds"]["sourceFileMaxBytes"], owned=True)
                    outputs.append({"path": relative, **put("FIXTURE-%02d.json" % i, raw)})
        except Exception as exc:
            errors.append({"qaOutputs": "fixture-or-helper-directory", "type": type(exc).__name__})
    if phase_result is not None and phase_result.get("physicallyClosed") is True and helper_root is not None:
        for entry in c["plan"]["helperPublicFiles"]:
            relative = entry["path"]
            path = c["emission"] / relative
            if path.exists() or path.is_symlink():
                try:
                    _, raw = read_file(path, entry["maxBytes"], owned=True)
                    record = put("HELPER-" + relative.replace("/", "-"), raw)
                    outputs.append({"path": relative, **record})
                except Exception as exc:
                    errors.append({"helperEvidence": relative, "type": type(exc).__name__})
        try:
            result_path = c["emission"] / "RESULT.json"
            if result_path.exists() or result_path.is_symlink():
                helper_result = json_read(result_path, 8 * 1024 ** 2)
            for i, row in enumerate(emitted_files(c), 1):
                _, raw = read_file(Path(row["absolute"]), 16 * 1024 ** 2, owned=True)
                outputs.append({"path": "emitted/" + row["path"],
                                **put("DECLARATION-%04d.utf8" % i, raw)})
        except Exception as exc:
            errors.append({"helperEvidence": "declaration-inventory", "type": type(exc).__name__})
    actual, _ = public_inventory(c, set(attempted))
    for name, expected in attempted.items():
        if actual.get(name) != expected:
            errors.append({"member": name, "type": "INCOMPLETE_PUBLIC_COPY",
                           "expected": expected, "actual": actual.get(name)})
    # Include actual safe partial writes in the index. They can never qualify.
    phase_passed = phase_result is not None and phase_result.get("passed") is True
    helper_passed = helper_result is not None and helper_result.get("passed") is True
    present_helper = {row["path"] for row in outputs}
    required_helper = {row["path"] for row in c["plan"]["helperPublicFiles"] if row["requiredOnSuccess"]}
    required_complete = required_helper.issubset(present_helper)
    fixture_complete = set(c["plan"]["fixtureOutputs"]).issubset(present_helper)
    if phase_passed and (not helper_passed or not required_complete or not fixture_complete
                         or phase_result.get("fullQaQualified") is not True):
        errors.append({"type": "MISSING_SUCCESSFUL_HELPER_EVIDENCE"})
    summary = {
        "schema": "HOSTED_TS7_EMISSION_PUBLIC_CARRIER_V1", "event": c["event"],
        "base": c["plan"]["base"], "createdAt": now(),
        "emissionPassed": phase_passed, "helperPassed": helper_passed,
        "carrierComplete": not errors, "requiredHelperEvidenceComplete": required_complete,
        "errors": errors, "sources": sources, "outputs": outputs,
        "contextPaths": c["plan"]["exportContextPaths"],
        "actualRetainedPayload": [{"name": name, **pin} for name, pin in sorted(actual.items())],
        "declarationAdopted": False, "fullQaQualified": phase_passed and not errors,
        "maintainedTarget": "pnpm --dir extensions qa:typecheck",
        "fixtureEvidenceComplete": fixture_complete,
        "nativeProducerExecuted": False, "applicationTestsRun": False,
        "oldPrivateEvidenceAccessed": False, "historicalEvidenceBodiesExported": False,
        "oldGcpGraphReused": False, "sourcePublicationByJob": False,
        "artifactBoundBytes": c["plan"]["bounds"]["publicArtifactBytes"],
        "workflowOutcomes": {key: os.environ.get("TS7_EMISSION_" + key + "_OUTCOME", "NOT_OBSERVED")
                             for key in ("PNPM", "NODE", "PREPARE", "INSTALL", "EMISSION")},
    }
    put("RESULT.json", (json.dumps(summary, indent=2) + "\n").encode())
    retained, total = public_inventory(c, set(attempted))
    require(set(retained) == set(actual) | {"RESULT.json"}
            and all(retained[name] == pin for name, pin in actual.items())
            and retained["RESULT.json"] == attempted["RESULT.json"], "RETAINED_PAYLOAD_BOOKEND")
    index = {
        "schema": "HOSTED_TS7_EMISSION_ARTIFACT_INDEX_V1", "event": c["event"],
        "memberCountExcludingIndexPair": len(retained),
        "members": [{"name": name, **pin} for name, pin in sorted(retained.items())],
        "indexPair": ["INDEX.json", "INDEX.sha256"], "format": "complete regular flat files",
        "totalBytesExcludingIndexPair": total,
    }
    index_raw = (json.dumps(index, indent=2) + "\n").encode()
    index_hash = (hashlib.sha256(index_raw).hexdigest() + "  INDEX.json\n").encode()
    write_file(c["work"], public / "INDEX.json", index_raw)
    write_file(c["work"], public / "INDEX.sha256", index_hash)
    final, total = public_inventory(c, set(retained) | {"INDEX.json", "INDEX.sha256"})
    require(set(final) == set(retained) | {"INDEX.json", "INDEX.sha256"}
            and all(final[name] == pin for name, pin in retained.items())
            and final["INDEX.json"] == digest(index_raw)
            and final["INDEX.sha256"] == digest(index_hash), "EXACT_FINAL_PUBLIC_INDEX")
    print(json.dumps({"schema": summary["schema"], "emissionPassed": phase_passed,
                      "helperPassed": helper_passed, "carrierComplete": not errors,
                      "artifactBytes": total, "indexSha256": hashlib.sha256(index_raw).hexdigest()}),
          flush=True)
    # Safe bounded failure carriers remain failures; the final workflow gate rejects them.
    # A bounded incomplete/failure carrier is uploaded; the separate final workflow gate rejects it.

def source_tree(c):
    raw = small_command(["/usr/bin/git", "-c", "core.fsmonitor=false", "ls-tree",
                         "-r", "-z", "-l", "HEAD"], c["repo"], git_env(),
                        max_bytes=c["plan"]["bounds"]["sourceTreeBytes"])
    rows = []
    for entry in raw.split("\0"):
        if not entry:
            continue
        meta, path = entry.split("\t", 1)
        mode, kind, blob, size = meta.split()
        require(kind == "blob" and mode in ("100644", "100755")
                and re.fullmatch(r"[0-9a-f]{40}", blob) is not None and size.isdecimal()
                and path and not path.startswith("/") and ".." not in path.split("/"),
                "TRACKED_SOURCE_TREE_ENTRY")
        rows.append({"path": path, "mode": mode, "gitBlob": blob, "bytes": int(size)})
    require(len(rows) == c["plan"]["expectedTreeLeafCount"]
            and len(rows) == len({r["path"] for r in rows}), "TRACKED_SOURCE_TREE_COUNT")
    rows.sort(key=lambda r: r["path"])
    encoded = (json.dumps(rows, separators=(",", ":")) + "\n").encode()
    require(len(encoded) <= c["plan"]["bounds"]["sourceMapBytes"], "TRACKED_SOURCE_MAP_BOUND")
    return rows, encoded

def helper_inventory(c):
    root = discover_helper(c)
    if root is None:
        return {"present": False, "entries": 0, "bytes": 0}
    rs = root.lstat()
    require(root.resolve() == root and stat.S_ISDIR(rs.st_mode)
            and rs.st_uid == os.getuid() and rs.st_gid == os.getgid()
            and stat.S_IMODE(rs.st_mode) == 0o700, "HELPER_ROOT_CANONICAL")
    entries, total, links = 0, 0, 0
    for base, dirs, files in os.walk(root, followlinks=False):
        for name in dirs + files:
            path = Path(base) / name
            s = path.lstat()
            entries += 1
            require(s.st_uid == os.getuid() and s.st_gid == os.getgid(), "HELPER_OUTPUT_OWNER")
            if stat.S_ISLNK(s.st_mode):
                require(path.is_relative_to(root / "source")
                        and path.resolve(strict=True).is_relative_to(c["workspace"]),
                        "HELPER_STAGE_LINK_SCOPE")
                links += 1
            elif stat.S_ISDIR(s.st_mode):
                require(stat.S_IMODE(s.st_mode) == 0o700, "HELPER_OUTPUT_DIRECTORY_MODE")
            else:
                require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1
                        and stat.S_IMODE(s.st_mode) == 0o600, "HELPER_OUTPUT_INDEPENDENT_FILE")
                total += s.st_size
                require(s.st_size <= c["plan"]["bounds"]["helperFileBytes"], "HELPER_FILE_BOUND")
                if path.parent == root and re.fullmatch(r"COMMAND-[0-9]{2}\.stdout", name):
                    require(s.st_size <= 4 * 1024 ** 2, "HELPER_STDOUT_BOUND")
                if path.parent == root and re.fullmatch(r"COMMAND-[0-9]{2}\.stderr", name):
                    require(s.st_size <= 1024 ** 2, "HELPER_STDERR_BOUND")
            require(entries <= c["plan"]["bounds"]["helperEntries"]
                    and total <= c["plan"]["bounds"]["helperBytes"], "HELPER_TOTAL_OUTPUT_BOUND")
    return {"present": True, "entries": entries, "bytes": total, "links": links}

def helper_validation(c, dependency_rows):
    root, repo = discover_helper(c, required=True), c["workspace"]
    result = json_read(root / "RESULT.json", 8 * 1024 ** 2)
    require(result.get("schema") == "legacy-factory-native-declaration-result-v1"
            and result.get("mode") == "check" and result.get("profile") == "transition"
            and result.get("passed") is True and result.get("errorCode") is None
            and result.get("inputBookendsMatched") is True
            and result.get("declarationAdopted") is False
            and result.get("nativeProducerExecuted") is False
            and result.get("fullQaQualified") is False
            and result.get("externalResourceEnvelopeVerifiedHere") is False,
            "EXACT_EMISSION_HELPER_RESULT")
    names = ["native-compiler-version", "resolved-input-list", "native-declaration-emission",
             "original-prettier-normalization", "binding-input-list", "strict-export-binding"]
    commands = result.get("commands", [])
    require([row.get("name") for row in commands] == names, "EXACT_SIX_HELPER_COMMANDS")
    for i, command in enumerate(commands, 1):
        require(command.get("sequence") == i and command.get("naturalCompletion") is True
                and command.get("exitCode") == 0 and command.get("exitSignal") is None
                and command.get("forced") is None and command.get("executionError") is None
                and command.get("closure") is not None, "HELPER_COMMAND_NATURAL_CLOSURE")
        require(command == json_read(root / ("COMMAND-%02d.json" % i)),
                "HELPER_COMMAND_RECEIPT_IDENTITY")
        for suffix in ("stdout", "stderr"):
            observed, raw = read_file(root / ("COMMAND-%02d.%s" % (i, suffix)),
                                     4 * 1024 ** 2 if suffix == "stdout" else 1024 ** 2, owned=True)
            expected = command[suffix]
            require(all(observed[k] == expected[k] for k in ("bytes", "sha256", "gitBlob"))
                    and expected.get("retainedComplete") is True
                    and expected.get("observedBytes") == len(raw), "HELPER_COMPLETE_COMMAND_OUTPUT")
            if suffix == "stderr":
                require(raw == b"", "HELPER_SUCCESS_STDERR_EMPTY")
    spec = json_read(repo / c["plan"]["specPath"], 131072)
    native = str((repo / c["plan"]["toolchain"]["nativeExecutable"]).resolve(strict=True))
    node = json_read(c["state"] / "PREPARATION.json")["tools"]["node"]["path"]
    source = root / "source"
    emission_args = ["--pretty", "false", "--incremental", "false",
                     "-p", str(source / "extensions/qa/legacy-emission.tsconfig.json")]
    binding_args = ["--pretty", "false", "--incremental", "false",
                    "-p", str(source / "extensions/qa/legacy-binding.tsconfig.json")]
    expected_argv = [
        [native, "--version"],
        [native, *emission_args, "--listFilesOnly"],
        [native, *emission_args, "--listFiles", "--listEmittedFiles"],
        [node, str(repo / spec["toolchain"]["prettierCli"]),
         "--config", str(repo / ".prettierrc.json"),
         "--ignore-path", str(repo / ".prettierignore"),
         "--stdin-filepath", str(repo / spec["declarationPath"])],
        [native, *binding_args, "--listFilesOnly"],
        [native, *binding_args, "--listFiles"],
    ]
    require([row["argv"] for row in commands] == expected_argv
            and all(row["cwd"] == str(source) for row in commands), "EXACT_HELPER_ARGV_AND_CWD")
    source_rows = json_read(c["state"] / "SOURCE_TREE.json", c["plan"]["bounds"]["sourceMapBytes"])
    source_index = {row["path"]: row for row in source_rows}
    dependency_index = {row["path"]: row for row in dependency_rows}
    bindings = []
    for prefix in ("EMISSION", "BINDING"):
        before = json_read(root / (prefix + "_INPUTS_BEFORE.json"), 8 * 1024 ** 2)
        after = json_read(root / (prefix + "_INPUTS_AFTER.json"), 8 * 1024 ** 2)
        require(before == after and 0 < len(before) <= 4096, "RESOLVED_INPUT_PHYSICAL_BOOKEND")
        total = 0
        for row in before:
            physical = Path(row["physical"]["canonical"])
            actual, _ = read_file(physical, 16 * 1024 ** 2, owned=True)
            require(all(actual[k] == row[k] for k in ("bytes", "sha256", "gitBlob")),
                    "RESOLVED_INPUT_CONTENT_BOOKEND")
            total += actual["bytes"]
            if physical.is_relative_to(repo):
                relative = str(physical.relative_to(repo))
                expected = source_index.get(relative)
                if expected:
                    require(all(actual[k] == expected[k] for k in ("bytes", "gitBlob")),
                            "RESOLVED_CURRENT_SOURCE_BLOB")
                    origin = "exact-current-tracked-source"
                elif relative in c.get("validatedFixtureInputs", {}):
                    expected = c["validatedFixtureInputs"][relative]
                    require(all(actual[k] == expected[k] for k in ("bytes", "sha256", "gitBlob")),
                            "RESOLVED_EXACT_PREPARED_FIXTURE")
                    origin = "exact-maintained-fixture-preparation"
                else:
                    expected = dependency_index.get(relative)
                    require(expected is not None and expected["kind"] == "file"
                            and actual["bytes"] == expected["bytes"]
                            and actual["sha256"] == expected["sha256"], "RESOLVED_FRESH_DEPENDENCY")
                    origin = "fresh-frozen-lock-dependency"
            else:
                require(physical.is_relative_to(source), "RESOLVED_STAGE_SCOPE")
                origin = "helper-owned-staging"
            bindings.append({"phase": prefix, "path": row["path"], "origin": origin,
                             **{k: actual[k] for k in ("bytes", "sha256", "gitBlob")}})
        require(total <= 256 * 1024 ** 2, "RESOLVED_INPUT_TOTAL_BOUND")
    require(json_read(root / "INPUTS_BEFORE.json", 8 * 1024 ** 2)
            == json_read(root / "INPUTS_AFTER.json", 8 * 1024 ** 2), "FIXED_HELPER_INPUT_BOOKEND")
    observed_node = json_read(root / "INPUTS_BEFORE.json", 8 * 1024 ** 2).get("node", {})
    admitted_node = json_read(c["state"] / "PREPARATION.json")["tools"]["node"]
    require(isinstance(observed_node, dict)
            and all(observed_node.get(k) == admitted_node[k]
                    for k in ("bytes", "sha256", "gitBlob"))
            and observed_node.get("version") == admitted_node["version"]
            and observed_node.get("physical", {}).get("canonical") == admitted_node["path"],
            "COMMON_CHECK_NODE_BINDING")
    staging = json_read(root / "STAGING.json", 8 * 1024 ** 2)
    copied = json_read(root / "COPIED_SOURCE_BOOKENDS.json", 8 * 1024 ** 2)
    require(staging["copiedFileCount"] == len(copied) == c["plan"]["expectedCopiedSourceCount"]
            and staging["copiedFileCount"] <= 512 and staging["copiedTotalBytes"] <= 8 * 1024 ** 2
            and staging["copiedFileLimit"] == 512 and staging["copiedByteLimit"] == 8 * 1024 ** 2,
            "EXACT_BOUNDED_SOURCE_COPY_COUNT")
    require(staging["copiedFiles"] == [
        {key: row[key] for key in ("path", "bytes", "sha256", "gitBlob")} for row in copied
    ], "COPIED_SOURCE_MAP_BOOKEND")
    for row in copied:
        expected = source_index.get(row["path"])
        require(expected is not None and all(row[key] == expected[key] for key in ("bytes", "gitBlob")),
                "COPIED_CURRENT_SOURCE_BLOB")
        before, _ = read_file(repo / row["path"], 16 * 1024 ** 2, owned=True)
        after, _ = read_file(source / row["path"], 16 * 1024 ** 2, owned=True)
        require(all(before[key] == row[key] == after[key] for key in ("bytes", "sha256", "gitBlob"))
                and (before["dev"], before["inode"]) != (after["dev"], after["inode"]),
                "COPIED_SOURCE_CONTENT_AND_INDEPENDENCE")
    native_before = json_read(root / "NATIVE_COMPILER_BEFORE.json")
    require(native_before == json_read(root / "NATIVE_COMPILER_AFTER.json")
            and native_before["platform"] == "linux" and native_before["arch"] == "x64"
            and native_before["packageName"] == "@typescript/typescript-linux-x64"
            and native_before["directInvocationUsesOriginalSelectedNativeCli"] is True,
            "EXACT_NATIVE_COMPILER_BOOKEND")
    for key in ("bytes", "sha256"):
        require(native_before["executablePin"][key]
                == c["plan"]["toolchain"]["nativeExecutablePin"][key], "EXACT_NATIVE_COMPILER_PIN")
    generated = {}
    for filename, key in (("GENERATED.raw.d.ts", "raw"), ("GENERATED.d.ts", "normalized"),
                          ("GENERATED.declaration.json", "receipt")):
        pin, _ = read_file(root / filename, 8 * 1024 ** 2, owned=True)
        require(all(pin[k] == result["generated"][key][k] for k in ("bytes", "sha256", "gitBlob")),
                "ACTUAL_GENERATED_PIN")
        generated[key] = {k: pin[k] for k in ("bytes", "sha256", "gitBlob")}
    receipt = json_read(root / "GENERATED.declaration.json", 8 * 1024 ** 2)
    spec_pin = read_file(repo / c["plan"]["specPath"], 131072, owned=True)[0]
    helper_pin = read_file(repo / c["plan"]["helperPath"], 131072, owned=True)[0]
    require(all(receipt["sourceContract"][k] == spec_pin[k] for k in ("bytes", "sha256", "gitBlob"))
            and all(receipt["helperSource"][k] == helper_pin[k] for k in ("bytes", "sha256", "gitBlob"))
            and receipt["profile"] == "transition" and receipt["declarationOnly"] is True
            and receipt["unchangedNativeProducer"] is True
            and receipt["originalFullQaResultNotImplied"] is True, "FINAL_SPEC_BOUND_RECEIPT")
    emitted = emitted_files(c)
    original_inventory = json_read(root / "EMITTED_INVENTORY.json", 8 * 1024 ** 2)
    require([{k: row[k] for k in ("path", "absolute", "bytes", "sha256", "gitBlob")}
             for row in emitted] == sorted(original_inventory, key=lambda row: row["path"]),
            "COMPLETE_DECLARATION_OUTPUT_INVENTORY")
    raw = (json.dumps(bindings, separators=(",", ":")) + "\n").encode()
    pin = write_file(c["work"], c["state"] / "RESOLVED_INPUT_BINDINGS.json", raw)
    return {"helperPassed": True, "commandCount": len(commands), "generated": generated,
            "emittedFiles": len(emitted), "emittedBytes": sum(row["bytes"] for row in emitted),
            "sourceDependencyBindings": len(bindings), "bindingsPin": pin,
            "profile": "transition", "declarationAdopted": False, "fullQaQualified": False,
            "nativeProducerExecuted": False}

def emitted_files(c):
    root = c["emission"] / "emitted"
    if not root.exists() and not root.is_symlink():
        return []
    require(root.resolve() == root and root.is_dir(), "EMITTED_DIRECTORY")
    rows, total = [], 0
    for base, dirs, files in os.walk(root, followlinks=False):
        dirs.sort()
        files.sort()
        require(len(Path(base).relative_to(root).parts) <= 64, "EMITTED_DIRECTORY_DEPTH")
        for name in dirs:
            directory = Path(base) / name
            s = directory.lstat()
            require(stat.S_ISDIR(s.st_mode) and s.st_uid == os.getuid() and s.st_gid == os.getgid()
                    and stat.S_IMODE(s.st_mode) == 0o700, "EMITTED_PRIVATE_DIRECTORY")
        for name in files:
            path = Path(base) / name
            require(re.fullmatch(r".+\.d\.(ts|mts|cts)", name) is not None, "DECLARATION_FILE_ONLY")
            pin, _ = read_file(path, 16 * 1024 ** 2, owned=True)
            require(pin["mode"] == "0o600", "EMITTED_PRIVATE_FILE")
            total += pin["bytes"]
            rows.append({"path": str(path.relative_to(root)), "absolute": str(path),
                         **{k: pin[k] for k in ("bytes", "sha256", "gitBlob")}})
            require(len(rows) <= 2048 and total <= 64 * 1024 ** 2, "DECLARATION_OUTPUT_BOUND")
    rows.sort(key=lambda r: r["path"])
    return rows

def public_inventory(c, expected_names):
    rows, total = {}, 0
    for path in c["public"].iterdir():
        require(path.name in expected_names and len(rows) < c["plan"]["bounds"]["publicMembers"],
                "EXACT_PUBLIC_MEMBER_SCOPE")
        pin, _ = read_file(path, c["plan"]["bounds"]["publicArtifactBytes"], owned=True)
        require(pin["mode"] == "0o600", "PRIVATE_PUBLIC_FILE")
        total += pin["bytes"]
        require(total <= c["plan"]["bounds"]["publicArtifactBytes"], "ACTUAL_PUBLIC_BYTE_BOUND")
        rows[path.name] = {k: pin[k] for k in ("bytes", "sha256", "gitBlob")}
    return rows, total

def stream_source_pin(path, expected, destination=None):
    """Read one admitted tracked file in bounded chunks; optionally copy it once."""
    path = Path(path)
    require(path.resolve() == path and path.parent.resolve() == path.parent,
            "WORKSPACE_SOURCE_CANONICAL")
    before = path.lstat()
    require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1
            and before.st_uid == os.getuid() and before.st_gid == os.getgid()
            and before.st_size == expected["bytes"], "WORKSPACE_SOURCE_FILE")
    mode = "100755" if before.st_mode & 0o111 else "100644"
    require(mode == expected["mode"], "WORKSPACE_SOURCE_MODE")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    output = None
    try:
        require(stable(os.fstat(fd)) == stable(before), "WORKSPACE_SOURCE_OPEN")
        if destination is not None:
            destination = Path(destination)
            require(destination.parent.resolve() == destination.parent,
                    "WORKSPACE_COPY_PARENT")
            output = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                             0o700 if mode == "100755" else 0o600)
        sha = hashlib.sha256()
        blob = hashlib.sha1(b"blob " + str(before.st_size).encode() + b"\0")
        total = 0
        while True:
            block = os.read(fd, 131072)
            if not block:
                break
            total += len(block)
            require(total <= expected["bytes"], "WORKSPACE_COPY_BYTE_BOUND")
            sha.update(block)
            blob.update(block)
            if output is not None:
                pending = memoryview(block)
                while pending:
                    written = os.write(output, pending)
                    require(written > 0, "WORKSPACE_COPY_SHORT_WRITE")
                    pending = pending[written:]
        require(total == expected["bytes"] and blob.hexdigest() == expected["gitBlob"],
                "WORKSPACE_TRACKED_BLOB")
        require(stable(os.fstat(fd)) == stable(before) and stable(path.lstat()) == stable(before),
                "WORKSPACE_SOURCE_READ_BOOKEND")
        if output is not None:
            os.fsync(output)
    finally:
        os.close(fd)
        if output is not None:
            os.close(output)
    return {"bytes": total, "sha256": sha.hexdigest(), "gitBlob": blob.hexdigest(),
            "dev": before.st_dev, "inode": before.st_ino, "uid": before.st_uid,
            "gid": before.st_gid, "nlink": before.st_nlink,
            "mode": oct(stat.S_IMODE(before.st_mode)),
            "mtimeNs": str(before.st_mtime_ns), "ctimeNs": str(before.st_ctime_ns)}

def workspace_namespace(c, install_directories):
    """List the complete private namespace, delegating only exact dependency roots."""
    root = c["workspace"]
    require(root.resolve() == root and stat.S_IMODE(root.lstat().st_mode) == 0o700,
            "WORKSPACE_ROOT")
    dependencies = {str(Path(p).relative_to(root)) for p in install_directories}
    entries = []
    for base, dirs, files in os.walk(root, followlinks=False):
        for name in sorted(dirs + files):
            path = Path(base) / name
            relative = path.relative_to(root).as_posix()
            s = path.lstat()
            require(s.st_uid == os.getuid() and s.st_gid == os.getgid()
                    and not stat.S_ISLNK(s.st_mode), "WORKSPACE_NAMESPACE_OWNER_TYPE")
            if relative in dependencies:
                require(stat.S_ISDIR(s.st_mode), "WORKSPACE_DEPENDENCY_ROOT")
                dirs.remove(name)
                entries.append({"path": relative, "kind": "dependency-root"})
            elif stat.S_ISDIR(s.st_mode):
                require(stat.S_IMODE(s.st_mode) == 0o700, "WORKSPACE_DIRECTORY_MODE")
                entries.append({"path": relative, "kind": "directory"})
            else:
                require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1,
                        "WORKSPACE_NAMESPACE_REGULAR")
                entries.append({"path": relative, "kind": "file"})
            require(len(entries) <= c["plan"]["bounds"]["dependencyEntries"],
                    "WORKSPACE_NAMESPACE_BOUND")
    entries.sort(key=lambda row: row["path"])
    require(not (root / ".git").exists() and not (root / ".git").is_symlink(),
            "WORKSPACE_HAS_NO_GIT_METADATA")
    return entries

def create_workspace(c, tree, install_relative):
    root = private_dir(c["workspace"])
    require(sum(row["bytes"] for row in tree) <= c["plan"]["bounds"]["dependencyTotalBytes"],
            "WORKSPACE_TOTAL_COPY_BOUND")
    expected_directories = set()
    for row in tree:
        path = Path(row["path"])
        require(".git" not in path.parts and "node_modules" not in path.parts,
                "WORKSPACE_TRACKED_NAMESPACE")
        expected_directories.update(p.as_posix() for p in path.parents if p.as_posix() != ".")
    for relative in sorted(expected_directories, key=lambda value: (value.count("/"), value)):
        private_dir(root / relative)
    copies = []
    for row in tree:
        original = stream_source_pin(c["repo"] / row["path"], row, root / row["path"])
        copied = stream_source_pin(root / row["path"], row)
        require(all(original[key] == copied[key] for key in ("bytes", "sha256", "gitBlob"))
                and (original["dev"], original["inode"]) != (copied["dev"], copied["inode"]),
                "WORKSPACE_COPY_INDEPENDENCE")
        copies.append({"path": row["path"], "gitMode": row["mode"],
                       "original": original, "copy": copied})
    output_rows = []
    tracked = {row["path"] for row in tree}
    for relative in c["plan"]["fixtureOutputs"]:
        require(relative not in tracked and (root / relative).parent.is_dir(),
                "FIXTURE_OUTPUT_UNTRACKED_EXISTING_PARENT")
        pin = write_file(c["work"], root / relative, b"")
        output_rows.append({"path": relative, "initial": pin})
    install_directories = []
    for relative in install_relative:
        require(relative not in tracked and (root / relative).parent.is_dir(),
                "WORKSPACE_INSTALL_PARENT")
        private_dir(root / relative)
        install_directories.append(str(root / relative))
    namespace = workspace_namespace(c, install_directories)
    expected = ([{"path": row["path"], "kind": "file"} for row in tree]
                + [{"path": path, "kind": "file"} for path in c["plan"]["fixtureOutputs"]]
                + [{"path": path, "kind": "directory"} for path in expected_directories]
                + [{"path": path, "kind": "dependency-root"} for path in install_relative])
    require(namespace == sorted(expected, key=lambda row: row["path"]),
            "EXACT_WORKSPACE_NAMESPACE")
    ledger = {"schema": "FULL_QA_FRESH_WORKSPACE_V1", "checkout": str(c["repo"]),
              "workspace": str(root), "trackedCopies": copies, "fixtureOutputs": output_rows,
              "namespace": namespace, "installDirectories": install_directories,
              "trackedFileCount": len(copies), "trackedFileBytes": sum(r["bytes"] for r in tree),
              "gitMetadataCopied": False, "hardlinksUsed": False}
    pin = save(c["work"], c["state"] / "WORKSPACE_COPY.json", ledger)
    return install_directories, pin

def workspace_bookend(c, label, empty_fixtures=False, metadata_only=False):
    ledger = json_read(c["state"] / "WORKSPACE_COPY.json", c["plan"]["bounds"]["controlBytes"])
    require(workspace_namespace(c, ledger["installDirectories"]) == ledger["namespace"],
            "WORKSPACE_EXACT_NAMESPACE_BOOKEND")
    for row in ledger["trackedCopies"]:
        expected = dict(row["original"], mode=row["gitMode"])
        for base, key in ((c["repo"], "original"), (c["workspace"], "copy")):
            path = base / row["path"]
            if metadata_only:
                s = path.lstat()
                observed = {"dev": s.st_dev, "inode": s.st_ino, "uid": s.st_uid,
                            "gid": s.st_gid, "nlink": s.st_nlink, "bytes": s.st_size,
                            "mode": oct(stat.S_IMODE(s.st_mode)),
                            "mtimeNs": str(s.st_mtime_ns), "ctimeNs": str(s.st_ctime_ns)}
                require(path.resolve() == path and stat.S_ISREG(s.st_mode)
                        and all(observed[k] == row[key][k] for k in observed),
                        "WORKSPACE_PREADMIT_IDENTITY")
            else:
                require(stream_source_pin(path, expected) == row[key],
                        "WORKSPACE_COMPLETE_SOURCE_BOOKEND")
    fixture_rows = []
    for row in ledger["fixtureOutputs"]:
        observed, raw = read_file(c["workspace"] / row["path"],
                                  c["plan"]["bounds"]["sourceFileMaxBytes"], owned=True)
        require(all(observed[k] == row["initial"][k]
                    for k in ("dev", "inode", "uid", "gid", "mode", "nlink")),
                "EXACT_ADMITTED_FIXTURE_OUTPUT_INODE")
        if empty_fixtures:
            require(raw == b"" and observed == row["initial"], "FIXTURE_OUTPUT_NOT_YET_WRITTEN")
        fixture_rows.append({"path": row["path"], **observed})
    result = {"schema": "FULL_QA_WORKSPACE_BOOKEND_V1", "label": label,
              "trackedFileCount": ledger["trackedFileCount"],
              "trackedFileBytes": ledger["trackedFileBytes"], "allTrackedCopiesUnchanged": True,
              "originalCheckoutUnchanged": True, "namespaceExact": True,
              "fixtureOutputs": fixture_rows, "metadataOnly": metadata_only,
              "observedAt": now()}
    if metadata_only:
        return result
    return save(c["work"], c["state"] / ("WORKSPACE_" + label + ".json"), result)

def discover_helper(c, required=False):
    parent = c["qaTemp"]
    if not parent.exists():
        require(not required, "HELPER_TEMP_PARENT_MISSING")
        return None
    require(parent.resolve() == parent and stat.S_IMODE(parent.lstat().st_mode) == 0o700,
            "PRIVATE_QA_TMPDIR")
    found = []
    for name in sorted(os.listdir(parent)):
        if name.startswith("tadazz-legacy-declaration-"):
            path = parent / name
            s = path.lstat()
            require(re.fullmatch(r"tadazz-legacy-declaration-[A-Za-z0-9_-]{1,64}", name)
                    and stat.S_ISDIR(s.st_mode) and path.resolve() == path
                    and s.st_uid == os.getuid() and s.st_gid == os.getgid()
                    and stat.S_IMODE(s.st_mode) == 0o700, "AUTO_HELPER_DIRECTORY")
            found.append(path)
    require(len(found) <= 1 and (not required or len(found) == 1), "ONE_MAINTAINED_HELPER_INVOCATION")
    if found:
        c["emission"] = found[0]
        return found[0]
    return None

def qa_temp_inventory(c):
    root = c["qaTemp"]
    helper = discover_helper(c)
    rows, total = [], 0
    for base, dirs, files in os.walk(root, followlinks=False):
        for name in sorted(dirs + files):
            path = Path(base) / name
            s = path.lstat()
            require(s.st_uid == os.getuid() and s.st_gid == os.getgid(), "QA_TEMP_OWNER")
            row = {"path": path.relative_to(root).as_posix(), "bytes": s.st_size,
                   "mode": oct(stat.S_IMODE(s.st_mode))}
            if stat.S_ISLNK(s.st_mode):
                require(helper is not None and path.is_relative_to(helper / "source")
                        and path.resolve(strict=True).is_relative_to(c["workspace"]),
                        "QA_TEMP_STAGE_LINK_SCOPE")
                row.update(kind="link", target=os.readlink(path))
            elif stat.S_ISDIR(s.st_mode):
                require(stat.S_IMODE(s.st_mode) == 0o700, "QA_TEMP_DIRECTORY_MODE")
                row["kind"] = "directory"
            else:
                require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1
                        and stat.S_IMODE(s.st_mode) == 0o600
                        and s.st_size <= c["plan"]["bounds"]["helperFileBytes"], "QA_TEMP_FILE")
                row["kind"] = "file"
                total += s.st_size
            rows.append(row)
            require(len(rows) <= c["plan"]["bounds"]["helperEntries"]
                    and total <= c["plan"]["bounds"]["helperBytes"], "QA_TEMP_BOUND")
    return {"rows": rows, "entries": len(rows), "bytes": total,
            "helperDirectory": None if helper is None else str(helper)}

def fixture_validation(c):
    root = c["workspace"]
    tree = {r["path"]: r for r in json_read(c["state"] / "SOURCE_TREE.json",
                                            c["plan"]["bounds"]["sourceMapBytes"])}
    resources, observed_inputs = {}, []
    for locale in c["plan"]["fixtureLanguages"]:
        resources[locale] = {}
        for namespace in c["plan"]["fixtureNamespaces"]:
            relative = ("extensions/src/locales/" + locale + "/extensions.json"
                        if namespace == "extensions" else
                        "packages/web/src/locales/" + locale + "/" + namespace + ".json")
            pin, raw = read_file(root / relative, c["plan"]["bounds"]["sourceFileMaxBytes"], owned=True)
            require(all(pin[k] == tree[relative][k] for k in ("bytes", "gitBlob")),
                    "EXACT_FIXTURE_LOCALE_INPUT")
            resources[locale][namespace] = json.loads(raw)
            observed_inputs.append({"path": relative, **pin})
    require([row["path"] for row in observed_inputs]
            == [row["path"] for row in c["plan"]["fixtureLocaleInputs"]], "EXACT_36_LOCALE_ORDER")
    outputs, first = [], None
    expected = json.dumps(resources, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    for relative in c["plan"]["fixtureOutputs"]:
        pin, raw = read_file(root / relative, c["plan"]["bounds"]["sourceFileMaxBytes"], owned=True)
        require(raw and not raw.endswith(b"\n"), "FIXTURE_OUTPUT_NONEMPTY_NO_LF")
        actual = json.loads(raw)
        require(isinstance(actual, dict) and list(actual) == c["plan"]["fixtureLanguages"]
                and all(isinstance(actual[locale], dict)
                        and list(actual[locale]) == c["plan"]["fixtureNamespaces"]
                        for locale in c["plan"]["fixtureLanguages"])
                and json.dumps(actual, sort_keys=True, ensure_ascii=False,
                               separators=(",", ":")) == expected,
                "ORIGINAL_LOCALE_RECIPE_CONTENT")
        require(first is None or raw == first, "IDENTICAL_THREE_FIXTURE_OUTPUTS")
        first = raw
        outputs.append({"path": relative, **pin})
    return {"inputCount": len(observed_inputs), "inputs": observed_inputs,
            "outputCount": len(outputs), "outputs": outputs,
            "originalProducerExecutedThroughMaintainedScript": True,
            "sameBytes": True, "noFinalLf": True}

def full_qa_validation(c, dependency_rows):
    phase = c["state"] / "qa"
    command = json_read(phase / "STAGE1.json")
    pnpm = json_read(c["state"] / "PREPARATION.json")["tools"]["pnpm"]["path"]
    require(command["argv"] == [pnpm, "--dir", "extensions", "qa:typecheck"]
            and command["naturalExit"] is True and command["exitCode"] == 0
            and command["timedOut"] is False and command["executionErrorType"] is None,
            "ORIGINAL_FULL_QA_COMMAND_NATURAL_ZERO")
    root = discover_helper(c, required=True)
    _, raw = read_file(phase / "STAGE1.log", c["plan"]["bounds"]["perLogBytes"], owned=True)
    markers = []
    for line in raw.decode("utf-8").splitlines():
        if line.startswith('{"schema":"legacy-factory-native-declaration-result-v1"'):
            markers.append(json.loads(line))
    require(len(markers) == 1 and markers[0].get("mode") == "check"
            and markers[0].get("passed") is True and markers[0].get("errorCode") is None
            and markers[0].get("evidenceDirectory") == str(root), "MAINTAINED_HELPER_STDOUT_BINDING")
    fixture_result = fixture_validation(c)
    c["validatedFixtureInputs"] = {row["path"]: row for row in fixture_result["outputs"]}
    helper = helper_validation(c, dependency_rows)
    temp = qa_temp_inventory(c)
    temp_pin = save(c["work"], c["state"] / "QA_TEMP_INVENTORY.json", temp)
    fixture_pin = save(c["work"], c["state"] / "FIXTURE_VALIDATION.json", fixture_result)
    return {"maintainedFullQaPassed": True, "preparationAndLegacyCheckAndTscNaturalZero": True,
            "exactScript": c["plan"]["maintainedScripts"]["qa:typecheck"],
            "fullQaCompilerArgv": ["node", "node_modules/typescript/bin/tsc", "--noEmit",
                                   "--incremental", "false", "-p", "qa/tsconfig.json"],
            "fullQaCompilerExitObservedViaExactAndChain": True,
            "separateFinalCompilerReceiptAvailable": False,
            "helper": helper, "fixturesPin": fixture_pin, "privateTempInventoryPin": temp_pin,
            "generated": helper["generated"], "fullQaQualified": True,
            "applicationTestsRun": False, "nativeProducerExecuted": False}


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "--worker":
        worker(sys.argv[2], sys.argv[3])
        return
    require(len(sys.argv) == 2 and sys.argv[1] in ("prepare", "install", "qa", "export"), "COMMAND")
    c = context()
    action = sys.argv[1]
    if action == "prepare":
        prepare(c)
    elif action == "export":
        export(c)
    else:
        run_phase(c, action)

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"schema": "HOSTED_TS7_EMISSION_FAILURE_V1", "type": type(exc).__name__,
                          "code": str(exc) if isinstance(exc, RuntimeError) else "CONTROLLER_EXCEPTION"}), flush=True)
        raise SystemExit(1)
