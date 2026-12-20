import json
import unittest

import candidate
import release


class SharedPhoneTest(unittest.TestCase):
    def test_upgrade_and_redeploy_preserve_other_lines(self):
        original = {"il": "+972772263533", "uk": "+443306131984"}
        new = candidate.production_phone_lines(json.dumps(original))
        self.assertEqual(json.loads(new), {**original, "uk": "+443331124923"})
        self.assertEqual(candidate.production_phone_lines(new), new)

    def test_unexpected_israeli_line_stops_candidate(self):
        with self.assertRaises(release.ReleaseError):
            candidate.production_phone_lines('{"il":"+972000000000"}')
