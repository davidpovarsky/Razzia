import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

DIRECTORY = Path(__file__).resolve().parent
FAKE = r"""#!/usr/bin/python3
import json,os,sys
from pathlib import Path
path=Path(os.environ["SIP_TEST_STATE"])
state=json.loads(path.read_text())
command=Path(sys.argv[0]).name
args=sys.argv[1:]
state["calls"].append([command,*args])
result=0
if command=="fake-cli":
    if args[0]=="core stop gracefully":
        if state["scenario"]=="drain":state["state"]="inactive"
        if state["scenario"]=="command-error":result=1
    elif args[0]=="core abort shutdown" and state["scenario"]=="race":
        state["state"]="inactive"
    elif args[0]=="core abort shutdown" and state["scenario"]=="abort-error":
        result=1
elif args[0]=="is-active":
    result=0 if state["state"]=="active" else 3
elif args[0]=="show":
    property=args[args.index("-p")+1]
    print(state["state"] if property=="ActiveState" else ("123" if state["state"]=="active" else "0"))
elif args[0]=="start":
    assert args[1]=="tadazz-aa-sip-asterisk.service"
    state["state"]="active"
else:
    raise AssertionError("Unexpected simulated service mutation")
path.write_text(json.dumps(state))
sys.exit(result)
"""


class DrainTest(unittest.TestCase):
    def run_scenario(self, scenario, budget=1):
        with tempfile.TemporaryDirectory(prefix="tadazz-drain-test-") as directory:
            root=Path(directory)
            for name in ["systemctl","fake-cli"]:
                path=root/name
                path.write_text(FAKE)
                path.chmod(0o700)
            state=root/"state.json"
            state.write_text(json.dumps({"scenario":scenario,"state":"active","calls":[]}))
            env={"PATH":str(root)+":/usr/bin:/bin","SIP_TEST_STATE":str(state)}
            command='source "$1"; sip_cli() { fake-cli "$1"; }; sip_graceful_drain "$2"'
            result=subprocess.run(["bash","-eu","-c",command,"fixture",
                                   str(DIRECTORY/"operator-functions.bash"),str(budget)],
                                  env=env,text=True,capture_output=True,timeout=10)
            return result, json.loads(state.read_text())

    def test_clean_drain_stops_without_forcing_calls(self):
        result,state=self.run_scenario("drain")
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(state["state"],"inactive")
        self.assertEqual([call for call in state["calls"] if call[0]=="fake-cli"],
                         [["fake-cli","core stop gracefully"]])
        self.assertFalse(any(call[0]=="systemctl" and call[1] in ["stop","restart","start"]
                             for call in state["calls"]))

    def test_long_calls_cancel_drain_and_defer_update(self):
        result,state=self.run_scenario("busy")
        self.assertEqual(result.returncode,75,result.stderr)
        self.assertEqual(state["state"],"active")
        self.assertIn(["fake-cli","core abort shutdown"],state["calls"])
        self.assertFalse(any(call[:2]==["systemctl","start"] for call in state["calls"]))

    def test_stop_abort_race_restarts_unchanged_service(self):
        result,state=self.run_scenario("race")
        self.assertEqual(result.returncode,75,result.stderr)
        self.assertEqual(state["state"],"active")
        self.assertIn(["systemctl","start","tadazz-aa-sip-asterisk.service"],state["calls"])

    def test_failed_cli_request_also_cancels_any_pending_drain(self):
        result,state=self.run_scenario("command-error")
        self.assertEqual(result.returncode,75,result.stderr)
        self.assertEqual(state["state"],"active")
        self.assertIn(["fake-cli","core abort shutdown"],state["calls"])

    def test_failed_abort_does_not_claim_admission_was_restored(self):
        result,state=self.run_scenario("abort-error")
        self.assertEqual(result.returncode,1,result.stderr)
        self.assertEqual(state["state"],"active")
        self.assertIn("admission state requires inspection",result.stderr)
        self.assertNotIn("original service remains active",result.stderr)
        self.assertFalse(any(call[0]=="systemctl" and call[1] in ["stop","restart","start"]
                             for call in state["calls"]))

    def test_invalid_deadline_does_not_call_any_service(self):
        result,state=self.run_scenario("busy",0)
        self.assertEqual(result.returncode,64)
        self.assertEqual(state["calls"],[])


if __name__=="__main__":
    unittest.main()
