import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "native-host"))
import shiftr_host as host


PROFILES = """[Profile0]
Name=Home
IsRelative=1
Path=Profiles/abc.home
Default=1

[Profile1]
Name=Work
IsRelative=0
Path=/Users/test/100% Work
"""
INSTALL = "[InstallABCD]\nDefault=Profiles/abc.home\nLocked=1\n"


class TestHost(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.ini = Path(folder.name) / "profiles.ini"
        self.ini.write_bytes((INSTALL + PROFILES).encode())
        location = patch.object(host, "get_profiles_ini_path", return_value=self.ini)
        location.start()
        self.addCleanup(location.stop)

    def test_rename_preserves_unrelated_content_and_line_endings(self):
        fixture = PROFILES + "\n;Name=Home\n[Other]\nName=Home\n[Profile2]\nName=home\nPath=third"
        original = fixture.replace("\n", "\r\n").encode("utf-8-sig")
        self.ini.write_bytes(original)
        host.Profiles().rename("Home", "My Home")
        self.assertEqual(self.ini.read_bytes(), original.replace(b"Name=Home", b"Name=My Home", 1))

    def test_case_only_rename(self):
        host.Profiles().rename("Home", "HOME")
        self.assertEqual(host.Profiles().list_profiles()["default_profile"], "HOME")

    def test_duplicate_or_invalid_names_do_not_change_file(self):
        original = self.ini.read_bytes()
        for name in ["work", " ", "-P", "bad\n", "X" * 65, "a/b", None, 1]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                host.Profiles().rename("Home", name)
        self.assertEqual(self.ini.read_bytes(), original)

    def test_ambiguous_source_rejected(self):
        self.ini.write_text(PROFILES.replace("Name=Work", "Name=Home"))
        with self.assertRaisesRegex(ValueError, "Multiple"):
            host.Profiles().rename("Home", "Changed")

    def test_install_default_is_independent_of_legacy_flag(self):
        host.Profiles().set_default("Work")
        self.assertEqual(host.Profiles().list_profiles()["default_profile"], "Work")
        self.assertEqual(self.ini.read_text(), INSTALL.replace("Profiles/abc.home", "/Users/test/100% Work") + PROFILES)

    def test_legacy_default_without_final_newline(self):
        self.ini.write_text(PROFILES.rstrip())
        host.Profiles().set_default("Work")
        self.assertEqual(host.Profiles().list_profiles()["default_profile"], "Work")
        self.assertEqual(self.ini.read_text().count("Default=1"), 1)

    def test_multi_install_does_not_guess(self):
        original = self.ini.read_bytes() + b"[InstallEF12]\nDefault=other\n"
        self.ini.write_bytes(original)
        listing = host.Profiles().list_profiles()
        self.assertFalse(listing["can_set_default"])
        self.assertIsNone(listing["default_profile"])
        with self.assertRaisesRegex(ValueError, "about:profiles"):
            host.Profiles().set_default("Work")
        self.assertEqual(self.ini.read_bytes(), original)

    def test_stale_edit_does_not_overwrite_external_changes(self):
        profiles = host.Profiles()
        self.ini.write_text(PROFILES)
        with self.assertRaisesRegex(ValueError, "changed"):
            profiles.rename("Work", "Other")
        self.assertEqual(self.ini.read_text(), PROFILES)

    def test_failed_replace_leaves_original_and_no_temp_file(self):
        original = self.ini.read_bytes()
        with patch.object(host.os, "replace", side_effect=OSError), self.assertRaises(OSError):
            host.Profiles().set_default("Work")
        self.assertEqual(self.ini.read_bytes(), original)
        self.assertEqual(list(self.ini.parent.iterdir()), [self.ini])

    @patch.object(host.subprocess, "Popen")
    def test_launch_requires_registered_non_option_name(self, popen):
        self.ini.write_text(PROFILES + "[Profile2]\nName=--headless\nPath=x\n")
        for name in ["--headless", "Ghost"]:
            with self.assertRaises(ValueError):
                host.handle_message({"action": "launch", "profile": name})
        popen.assert_not_called()
        host.handle_message({"action": "launch", "profile": "Work"})
        self.assertEqual(popen.call_args[0][0], [host.get_firefox_path(), "-P", "Work"])

    @patch.object(host.subprocess, "run")
    def test_create_name_with_spaces(self, run):
        def firefox(argv, **kwargs):
            self.assertEqual(argv[1], "-CreateProfile")
            self.assertNotIn(" ", argv[2])
            with self.ini.open("a") as f:
                f.write(f"[Profile2]\nName={argv[2]}\nPath=Profiles/new\n")
            return subprocess.CompletedProcess(argv, 0, stderr="")
        run.side_effect = firefox
        host.handle_message({"action": "create", "profile": "Side project"})
        self.assertEqual(host.Profiles().find("Side project")["Path"], "Profiles/new")

    @patch.object(host.subprocess, "run")
    def test_create_needs_registration_even_with_exit_zero(self, run):
        run.return_value = subprocess.CompletedProcess([], 0, stderr="")
        with self.assertRaisesRegex(ValueError, "did not register"):
            host.handle_message({"action": "create", "profile": "New"})

    def test_native_message_reports_bad_ini(self):
        self.ini.write_text("broken ini")
        payload = b'{"action":"list"}'
        with patch.object(host.sys, "stdin") as stdin, patch.object(host.sys, "stdout") as stdout:
            stdin.buffer.read.side_effect = [struct.pack("@I", len(payload)), payload]
            host.main()
        header, data = [call[0][0] for call in stdout.buffer.write.call_args_list]
        self.assertEqual(struct.unpack("@I", header)[0], len(data))
        self.assertIn("profiles.ini", json.loads(data)["error"])
