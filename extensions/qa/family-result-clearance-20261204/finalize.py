from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys

source = Path(sys.argv[1])
full = Path(sys.argv[2])
qa = source / 'extensions/qa/family-result-clearance-20261204'
file = 'extensions/src/presentation/family-mixup/family-mixup.css'
base = 'a3a3f5b7e007efb026714bf19a56031914c98d46'
rule = (qa / 'scoped-rule.css').read_text()
original = subprocess.check_output(['git', 'show', base + ':' + file], cwd=source, text=True)
current = (source / file).read_text()
assert current.count(rule) == 1
assert current.replace(rule, '', 1) == original, 'The product diff must be exactly the reviewed rule'
subprocess.run(['git', 'diff', '--check', '--', file], cwd=source, check=True)
parser = subprocess.run(['node', '-e', "const fs=require('node:fs'); const esbuild=require('esbuild'); const out=esbuild.transformSync(fs.readFileSync(process.argv[1],'utf8'),{loader:'css',sourcefile:process.argv[1]}); console.log(JSON.stringify({warnings:out.warnings}));", str(source / file)], cwd=source / 'extensions', capture_output=True, text=True)
assert parser.returncode == 0, parser.stderr
(qa / 'css-parser.log').write_text(parser.stdout + parser.stderr)

baseline = qa / 'baseline'
baseline.mkdir(exist_ok=True)
for name in ['family-badge-baseline.json', 'family-badge-baseline.mjs', 'family-badge-baseline.log']:
    shutil.copy2(full / name, baseline / name)
shutil.copytree(full / 'screenshots/family-badge-baseline', baseline / 'screenshots/family-badge-baseline', dirs_exist_ok=True)
shutil.copy2(full / 'candidate-a3a3f5b7/candidate-server.json', qa / 'native-base-server-snapshot.json')

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

reports = []
for engine in ['chromium', 'webkit']:
    path = qa / ('family-gap-' + engine + '.json')
    result = json.loads(path.read_text())
    assert result['complete'] and not result['failures'] and not result['pageErrors'] and not result['blocked']
    assert len(result['checks']) == 120
    assert len([item for item in result['checks'] if item['knownFailure']]) == 4
    reports.append({'engine': engine, 'browser': result['browser'], 'passedStates': len(result['checks']), 'reproducedAndFixedStates': 4, 'receipt': path.name, 'sha256': digest(path)})
before = json.loads((baseline / 'family-badge-baseline.json').read_text())
assert len(before['cases']) == 6 and not before['errors']
assert all(item['overlaps'] and len(item['state']['numbers']) == 4 for item in before['cases'])
screenshots = [{'path': str(path.relative_to(qa)), 'bytes': path.stat().st_size, 'sha256': digest(path)} for path in sorted(qa.rglob('*.jpg'))]
(qa / 'screenshot-manifest.json').write_text(json.dumps(screenshots, indent=2) + '\n')
acceptance = {
    'baseRevision': base,
    'changedProductFiles': [file],
    'productFileSha256': digest(source / file),
    'ruleSha256': digest(qa / 'scoped-rule.css'),
    'diagnosis': 'In picture-plus-image-answer Family grids, an upper-row hanging number plate overlaps a lower-row above-card result badge. Exact native0bb, productionb67 and uniona3 reproduce identical12.6667 desktop pixels for chapters33 and210. The a3 full sweep also reproduced both at mobile.',
    'change': 'Give only the picture-plus-image-answer grid (excluding the existing five-answer layout)64 logical CSS pixels between rows. All original content, number order, image sizes, result bars and correct-answer pulse code are preserved.',
    'verification': reports,
    'productDeltaExactlyOneRule': True,
    'cssParserExitCode': parser.returncode,
    'gitDiffCheckExitCode': 0,
    'baselineReceipt': 'baseline/family-badge-baseline.json',
    'baselineReceiptSha256': digest(baseline / 'family-badge-baseline.json'),
    'visualReview': ['screenshots/family-gap-chromium/desktop-33-after.jpg', 'screenshots/family-gap-webkit/mobile-210-after.jpg'],
    'screenshotManifestSha256': digest(qa / 'screenshot-manifest.json'),
    'limits': [
        'Focused runs inject only the exact new CSS rule into the digest-verified a3 native renderer. Parent integration must build and verify the next compiled runtime before claiming deployed fix.',
        'Baseline cross-revision comparison covers the two desktop failures; desktop/mobile fix acceptance covers both views on a3.',
        'The first diagnostic used a nonmatching number selector; that invalid diagnostic is preserved in the original full-QA directory and is not counted as acceptance.',
        'No TypeScript or runtime state code changed; the parent-reported frozen a3 full type checks and tests remain the base evidence. This checkpoint adds CSS parsing, exact-diff validation and240 real-browser states.',
        'No live or private game contents were changed. The newly approved Family title is a separate parent-owned commit and is preserved by this CSS-only change.',
    ],
}
(qa / 'acceptance.json').write_text(json.dumps(acceptance, indent=2) + '\n')
(qa / 'README.md').write_text('''# Family image answer row clearance

The result badge above the lower-right answer covered the number plate of the upper-right answer in public Family questions6 and39. The exact preserved0bb, b67 and a3 native bundles reproduce the same12.6667px desktop overlap. The a3 phase sweep also caught both at mobile.

The product change is one scoped CSS rule:64px row gap for a Family question with a question picture and image answers, excluding the separate five-answer layout. The verified product file differs from a3 by exactly this rule. Existing result bars, correct-answer motion, answer numbering and authored media are untouched.

Chromium and WebKit each passed120 states: every Family result/recap plus all subphases of affected picture/image-answer cards, at desktop and mobile. All four known failures per browser were reproduced before the rule and eliminated after it. Unrelated answer grids retain their geometry. The reviewed screenshots show clear number plates and a readable result badge.

These focused source checks use the exact compiled a3 renderer plus the committed rule injected into its isolated shadow root. They are not a new compiled-binary claim. Parent integration still owns the release build and exact next-binary smoke check. No customer game or production data was edited.

Evidence: acceptance.json, two family-gap browser receipts, baseline comparison, source rule and screenshot-manifest.json. The runner needs the existing native public-provider candidate server through QA_SERVER_MANIFEST and QA_BROWSER=chromium|webkit; its fixture is the full-preview acceptance harness. WebKit uses the already installed owned Playwright cache.
''')
print(json.dumps({'receipt': str(qa / 'acceptance.json'), 'sha256': digest(qa / 'acceptance.json'), 'screenshots': len(screenshots), 'verification': reports}))
