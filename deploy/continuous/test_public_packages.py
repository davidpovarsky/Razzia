import unittest

import candidate
import release


class PublicPackagesTest(unittest.TestCase):
    def test_adds_a_design_and_keeps_the_live_ones(self):
        names = ["office-plot-twist", "staff-party"]
        self.assertEqual(candidate.public_packages(names, "office-plot-twist"), "office-plot-twist,staff-party")

    def test_refuses_to_drop_or_accept_malformed_names(self):
        for names, current in ((["staff-party"], "office-plot-twist"), ([], ""), ("staff-party", ""),
                               (["staff-party", "staff-party"], ""), (["staff-party,other"], ""), (["A=b"], "")):
            with self.assertRaises(release.ReleaseError):
                candidate.public_packages(names, current)
