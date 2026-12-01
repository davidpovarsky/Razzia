import datetime
import hashlib
import json
import pathlib
import subprocess

root = pathlib.Path('/mnt/development/projects/tadazz-integrated-release-20261201')
qa = root / '.integration-qa'
steps = []

def run(name, args, cwd=root):
    path = qa / ('stripe-locked-' + name + '.log')
    assert not path.exists()
    with path.open('x') as log:
        result = subprocess.run(args, cwd=cwd, stdout=log, stderr=subprocess.STDOUT)
    row = dict(name=name, exitCode=result.returncode, logSha256=hashlib.sha256(path.read_bytes()).hexdigest())
    steps.append(row)
    print(json.dumps(row), flush=True)
    assert result.returncode == 0, path.read_text()[-2000:]

run('preview', ['node', 'qa/build-application-preview.mjs'], root / 'extensions')
subprocess.run(['git', 'diff', '--check'], cwd=root, check=True)
subprocess.run(['git', 'add', 'packages/web/src/features/game/components/tadazz-show/PackageStage.tsx',
    'extensions/src/core/show-library/application-preview-build.json', 'extensions/src/presentation/package-runtime/ThemeSandboxHost.tsx', 'packages/e2e/tests/package-runtime-load.spec.ts', 'extensions/src/presentation/package-runtime/scene-continuity.ts', 'extensions/src/presentation/package-runtime/scene-continuity.test.ts'], cwd=root, check=True)
subprocess.run(['git', '-c', 'user.name=davidpovarsky', '-c', 'user.email=davidpovarski1@gmail.com',
    'commit', '-m', 'fix(runtime): retain locked player choices through wait acknowledgements'], cwd=root, check=True)
revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
assert not subprocess.check_output(['git','status','--porcelain','--untracked-files=no'],cwd=root,text=True).strip()
run('site', ['node', 'extensions/deployment/build-production-site.mjs'])
run('widget', ['node', 'extensions/src/mcp-app/widget/build-full-show.mjs'])
run('native', ['node', 'extensions/deployment/build-native-host.mjs'])
run('web-types', ['node', 'node_modules/typescript/bin/tsc', '-p', 'packages/web/tsconfig.app.json', '--noEmit'])
run('extension-types', ['node', 'node_modules/typescript/bin/tsc', '-p', 'extensions/tsconfig.json', '--noEmit'])
run('ordinary-web', ['env', 'NODE_ENV=production', 'TADAZZ_SITE_ENABLED=false', 'node',
    'node_modules/vite/bin/vite.js', 'build', '--outDir', str(qa/'ordinary-web')], root/'packages/web')
receipt = dict(revision=revision, completedUTC=datetime.datetime.now(datetime.timezone.utc).isoformat(), steps=steps, allPassed=True)
(qa / 'stripe-locked-build-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt), flush=True)
