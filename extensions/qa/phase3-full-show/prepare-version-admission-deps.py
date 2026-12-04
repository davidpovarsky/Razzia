"""Recreate only this isolated checkout's dependency links from an existing pnpm store.
Usage: python3 prepare-deps.py CHECKOUT READONLY_SOURCE_CHECKOUT
No installs, shared writes, package/lockfile edits, or source checkout changes.
"""
from pathlib import Path
import json, sys
root, source = (Path(v).resolve() for v in sys.argv[1:3])
assert root != source and (root / ".git").is_file()
store = source / "node_modules/.pnpm"
assert store.is_dir()
preferred = {"typescript":"7.0.2", "tsx":"4.23.15", "nanoid":"6.0.2"}
for rel in [".", "extensions", "packages/web", "packages/common", "packages/socket", "packages/e2e"]:
    dest = root / rel / "node_modules"
    if dest.is_symlink():
        dest.unlink()
    dest.mkdir(exist_ok=True)
    manifest = json.loads((root / rel / "package.json").read_text())
    declared = {**manifest.get("dependencies", {}), **manifest.get("devDependencies", {}), **manifest.get("peerDependencies", {})}
    for name in declared:
        link = dest / name
        if name.startswith("@razzia/"):
            ident = name.split("/")[1]
            target = root / ("extensions" if ident == "extensions" else "packages/" + ident)
        else:
            candidates = [p for p in store.glob(name.replace("/", "+") + "@*/node_modules/" + name) if p.exists()]
            if len(candidates) != 1:
                versions = {p: json.loads((p / "package.json").read_text())["version"] for p in candidates}
                exact = [p for p in candidates if versions[p] == declared[name]]
                selected = exact or [p for p in candidates if versions[p] == preferred.get(name)]
                if len(selected) != 1:
                    admitted = selected or candidates
                    for consumer in [source / rel, source / "extensions", source / "packages/web", source]:
                        existing = consumer / "node_modules" / name
                        if not existing.exists(): continue
                        matched = [p for p in admitted if p.resolve() == existing.resolve()]
                        if len(matched) == 1:
                            selected = matched
                            break
                if len(selected) != 1:
                    raise RuntimeError("Ambiguous or missing dependency: " + name)
                candidates = selected
            target = candidates[0]
        if link.is_symlink():
            if link.resolve() == target.resolve(): continue
            link.unlink()
        if link.exists():
            raise RuntimeError("Refusing to replace non-link dependency: " + str(link))
        link.parent.mkdir(parents=True, exist_ok=True)
        link.symlink_to(target, target_is_directory=True)
    print(rel, "linked", len(declared), "dependencies")