"""Execute the launch verifier's actual CSP assertion on synthetic manifests.

No verifier, SSH, browser, Docker or build process is executed.
"""
import ast
import copy
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
RUNNER = ROOT / "extensions/qa/phase3-native-consent/production-launch-verify.py"


def launch_csp_check():
    outer = ast.parse(RUNNER.read_text())
    remote = next(item.value.value for item in outer.body
                  if isinstance(item, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "REMOTE"
                                                          for target in item.targets))
    tree = ast.parse(remote)
    assertions = []
    for item in tree.body:
        if not isinstance(item, ast.Assert):
            continue
        expression = item.test
        if (isinstance(expression, ast.Compare) and isinstance(expression.left, ast.Subscript) and
                isinstance(expression.left.value, ast.Name) and expression.left.value.id == "widget_manifest" and
                isinstance(expression.left.slice, ast.Constant) and expression.left.slice.value == "csp"):
            assertions.append(item)
    if len(assertions) != 1:
        raise AssertionError("Exactly one complete widget CSP equality gate is required")
    expression = assertions[0].test
    if len(expression.ops) != 1 or not isinstance(expression.ops[0], ast.Eq):
        raise AssertionError("A subset or count gate cannot replace exact CSP equality")
    return compile(ast.fix_missing_locations(ast.Module(body=assertions, type_ignores=[])), str(RUNNER), "exec")


class ProductionLaunchCspTests(unittest.TestCase):
    def setUp(self):
        self.check = launch_csp_check()
        self.csp = {"connectDomains": ["https://tadazz.com"], "resourceDomains": ["https://tadazz.com"],
                    "frameDomains": ["https://www.tadazz.com"], "baseUriDomains": ["https://tadazz.com"]}

    def accepts(self, csp):
        exec(self.check, {"widget_manifest": {"csp": csp}})

    def test_exact_current_isolated_runtime_contract_is_accepted(self):
        self.accepts(self.csp)

    def test_legacy_empty_foreign_wildcard_duplicate_and_expanded_frame_origins_fail(self):
        values = [[], ["https://tadazz.com"], ["https://foreign.example"], ["http://www.tadazz.com"],
                  ["https://*.tadazz.com"], ["*"], ["https://www.tadazz.com", "https://foreign.example"],
                  ["https://www.tadazz.com", "https://www.tadazz.com"], ["https://www.tadazz.com:443"],
                  ["https://www.tadazz.com/path"], ["https://www.tadazz.com?ticket=no"]]
        for value in values:
            with self.subTest(frameDomains=value):
                csp = copy.deepcopy(self.csp)
                csp["frameDomains"] = value
                with self.assertRaises(AssertionError):
                    self.accepts(csp)

    def test_connect_resource_and_base_origins_remain_exact(self):
        for field in ("connectDomains", "resourceDomains", "baseUriDomains"):
            for value in ([], ["*"], ["https://www.tadazz.com"],
                          ["https://tadazz.com", "https://foreign.example"]):
                with self.subTest(field=field, value=value):
                    csp = copy.deepcopy(self.csp)
                    csp[field] = value
                    with self.assertRaises(AssertionError):
                        self.accepts(csp)

    def test_missing_or_unreviewed_csp_fields_fail(self):
        missing = copy.deepcopy(self.csp)
        del missing["frameDomains"]
        extra = {**self.csp, "unreviewedDomains": ["https://foreign.example"]}
        for value in (missing, extra):
            with self.subTest(value=value), self.assertRaises(AssertionError):
                self.accepts(value)



    def test_exact_origin_is_forwarded_and_fixture_rejects_missing_or_wrong_values(self):
        import re
        import subprocess
        fixture = (ROOT / "extensions/qa/phase3-native-consent/production-launch.nodecheck.ts").read_text()
        declaration = re.search(r'const runtimeOrigin = "[^"]+"', fixture).group(0)
        body = re.search(r"function checkedRuntimeOrigin\(value: string \| undefined\): string \{[\s\S]*?\n\}", fixture).group(0)
        body = body.replace("value: string | undefined", "value").replace("): string {", ") {")
        code = 'import assert from "node:assert/strict";\n' + declaration + "\n" + body + """
for (const value of [undefined, "", "https://tadazz.com", "http://www.tadazz.com",
                     "https://foreign.example", "https://*.tadazz.com"]) {
  assert.throws(() => checkedRuntimeOrigin(value));
}
assert.equal(checkedRuntimeOrigin("https://www.tadazz.com"), "https://www.tadazz.com");
"""
        result = subprocess.run(["node", "--input-type=module", "-"], input=code, text=True,
                                capture_output=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertRegex(fixture, r"TADAZZ_PACKAGE_RUNTIME_ORIGIN: checkedRuntimeOrigin\(\s*process\.env\.TADAZZ_PACKAGE_RUNTIME_ORIGIN,")
        runner = RUNNER.read_text()
        self.assertIn("'TADAZZ_PACKAGE_RUNTIME_ORIGIN=https://www.tadazz.com','-e'", runner)

    def test_synthetic_stage_smoke_receives_same_precise_runtime_origin(self):
        source = ROOT / "extensions/deployment/stage-mcp-site.py"
        tree = ast.parse(source.read_text())
        function = next(item for item in tree.body if isinstance(item, ast.FunctionDef) and item.name == "synthetic_smoke")
        environment = next(item.value for item in function.body if isinstance(item, ast.Assign)
                           and any(isinstance(target, ast.Name) and target.id == "environment" for target in item.targets))
        values = {key.value: value for key, value in zip(environment.keys, environment.values)}
        value = values["TADAZZ_PACKAGE_RUNTIME_ORIGIN"]
        constant = next(item.value.value for item in tree.body if isinstance(item, ast.Assign)
                        and any(isinstance(target, ast.Name) and target.id == "PACKAGE_RUNTIME_ORIGIN" for target in item.targets))
        actual = eval(compile(ast.Expression(value), str(source), "eval"), {"PACKAGE_RUNTIME_ORIGIN": constant})
        self.assertEqual(actual, "https://www.tadazz.com")


if __name__ == "__main__":
    unittest.main()
