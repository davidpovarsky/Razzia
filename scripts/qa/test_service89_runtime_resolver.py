import unittest

import ci_support_service as service


class RuntimeResolverTests(unittest.TestCase):
    def test_only_ubuntu_systemd_runpath(self):
        for helper in service.SYSTEMD_HELPERS:
            service.check_runpath(helper, [29], [service.SYSTEMD_LIBDIR])
        service.check_runpath("/usr/bin/other", [], [])

    def test_unreviewed_resolvers_fail(self):
        path = service.SYSTEMD_LIBDIR
        for name, tags, paths in [
            ("other", [29], [path]), ("systemctl", [15], [path]),
            ("systemctl", [29, 29], [path, path]),
            ("systemctl", [29], [path + ":/tmp"]),
            ("systemctl", [29], ["$ORIGIN"]),
        ]:
            with self.subTest(name=name, tags=tags, paths=paths):
                with self.assertRaises(RuntimeError):
                    service.check_runpath("/usr/bin/" + name, tags, paths)
