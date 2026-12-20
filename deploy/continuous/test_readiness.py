"""A published Docker socket may briefly reset before Nginx is listening."""
from http.client import RemoteDisconnected
from unittest import TestCase
from unittest.mock import patch

import release


class ColdStartTests(TestCase):
    def test_reset_is_a_failed_probe_that_candidate_can_retry(self):
        for failure in (RemoteDisconnected(), ConnectionResetError(), TimeoutError()):
            with self.subTest(error=type(failure)), patch.object(release, "build_opener") as build:
                opener = build.return_value
                opener.open.side_effect = failure
                with self.assertRaises(release.ReleaseError) as caught:
                    release.probe(3112, "/api/health")
                self.assertIs(caught.exception.__cause__, failure)
                opener.open.assert_called_once()

    def test_responsive_wrong_backend_still_fails(self):
        with patch.object(release, "probe", side_effect=[
            {"status": "ok"}, {"generation": "other", "revision": "a" * 40},
        ]):
            with self.assertRaisesRegex(release.ReleaseError, "identity"):
                release.ready("green", {"port": 3112, "revision": "a" * 40}, "fixture")
