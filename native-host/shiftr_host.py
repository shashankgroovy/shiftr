#!/usr/bin/env python3
import configparser
import json
import os
from pathlib import Path
import platform
import re
import secrets
import struct
import subprocess
import sys
import tempfile

VALID_PROFILE_NAME = re.compile(r"[a-zA-Z0-9 _.\-]{1,64}")


def get_profiles_ini_path():
    system = platform.system()
    if system == "Darwin":
        return os.path.expanduser("~/Library/Application Support/Firefox/profiles.ini")
    elif system == "Linux":
        return os.path.expanduser("~/.mozilla/firefox/profiles.ini")
    elif system == "Windows":
        return os.path.join(os.environ.get("APPDATA", ""), "Mozilla", "Firefox", "profiles.ini")
    return None


def get_firefox_path():
    system = platform.system()
    if system == "Darwin":
        return "/Applications/Firefox.app/Contents/MacOS/firefox"
    elif system == "Linux":
        return "firefox"
    elif system == "Windows":
        candidates = [
            os.path.join(os.environ.get("PROGRAMFILES", ""), "Mozilla Firefox", "firefox.exe"),
            os.path.join(os.environ.get("PROGRAMFILES(X86)", ""), "Mozilla Firefox", "firefox.exe"),
        ]
        for c in candidates:
            if os.path.exists(c):
                return c
        return "firefox.exe"
    return "firefox"


def _parse(data):
    config = configparser.RawConfigParser(delimiters=("=",))
    config.optionxform = str
    config.read_string(data.decode("utf-8-sig"))
    return config


class Profiles:
    def __init__(self):
        path = get_profiles_ini_path()
        if not path:
            raise ValueError("Unsupported Firefox profile location")
        self.path = Path(path).resolve()
        self.data = self.path.read_bytes()
        self.config = _parse(self.data)
        self.profiles = [self.config[s] for s in self.config.sections()
                         if re.fullmatch(r"Profile[0-9]+", s) and self.config[s].get("Name")]
        self.installs = [s for s in self.config.sections() if s.startswith("Install")]

    def find(self, name):
        matches = [p for p in self.profiles if p["Name"] == name]
        if not matches:
            raise ValueError("Profile not found. Reopen Shiftr to refresh the list.")
        if len(matches) > 1:
            raise ValueError("Multiple profiles have this name. Use about:profiles.")
        return matches[0]

    def check_new_name(self, name, exclude=None):
        if (not isinstance(name, str) or not VALID_PROFILE_NAME.fullmatch(name)
                or not name.strip() or name.startswith("-") or name != name.strip()):
            raise ValueError("Use 1–64 letters, numbers, spaces, dots, underscores or hyphens. "
                             "Do not start with a hyphen.")
        if any(p.name != exclude and p["Name"].casefold() == name.casefold() for p in self.profiles):
            raise ValueError("A profile with this name already exists.")

    def list_profiles(self):
        default = None
        if len(self.installs) == 1:
            path = self.config[self.installs[0]].get("Default")
            if path:
                default = next((p["Name"] for p in self.profiles if p.get("Path") == path), None)
        elif not self.installs:
            default = next((p["Name"] for p in self.profiles if p.get("Default") == "1"), None)
        return {
            "profiles": [{"name": p["Name"]} for p in self.profiles],
            "default_profile": default,
            "current_profile": default,  # Shiftr 1.1 reads this key.
            "can_set_default": len(self.installs) <= 1,
        }

    def rename(self, old_name, new_name):
        profile = self.find(old_name)
        self.check_new_name(new_name, exclude=profile.name)
        self._save({profile.name: {"Name": new_name}})

    def set_default(self, name):
        profile = self.find(name)
        if not profile.get("Path"):
            raise ValueError("Profile path is missing.")
        if len(self.installs) > 1:
            raise ValueError("Multiple Firefox installations found. Set the default in about:profiles.")
        if self.installs:
            self._save({self.installs[0]: {"Default": profile["Path"], "Locked": "1"}})
        else:
            self._save({p.name: {"Default": "1" if p.name == profile.name else None}
                        for p in self.profiles if p.name == profile.name or "Default" in p})

    def _save(self, changes):
        # ConfigParser.write drops comments and reformats unrelated sections.
        text = self.data.decode("utf-8-sig")
        newline = "\r\n" if "\r\n" in text else "\n"
        lines = []
        pending = {}
        for line in text.splitlines(keepends=True):
            section = re.match(r"^\s*\[([^]]+)\]", line)
            if section:
                pending = changes.get(section[1], {}).copy()
                lines.append(line)
                if pending:
                    for key, value in pending.items():
                        if key not in self.config[section[1]] and value is not None:
                            if not lines[-1].endswith("\n"):
                                lines.append(newline)
                            lines.append(f"{key}={value}{newline}")
                continue
            key = line.partition("=")[0].strip()
            if key in pending:
                value = pending.pop(key)
                if value is None:
                    continue
                ending = line[len(line.rstrip("\r\n")):]
                line = f"{key}={value}{ending}"
            lines.append(line)

        encoding = "utf-8-sig" if self.data.startswith(b"\xef\xbb\xbf") else "utf-8"
        updated = "".join(lines).encode(encoding)
        for section, fields in changes.items():
            for key, value in fields.items():
                if value is None:
                    self.config.remove_option(section, key)
                else:
                    self.config.set(section, key, value)
        if _parse(updated) != self.config:
            raise ValueError("Cannot safely edit profiles.ini. Use about:profiles.")
        if updated == self.data:
            return
        temp = tempfile.NamedTemporaryFile(dir=self.path.parent, delete=False)
        try:
            with temp:
                temp.write(updated)
                temp.flush()
                os.fsync(temp.fileno())
            if self.path.read_bytes() != self.data:
                raise ValueError("Firefox changed profiles.ini. Reopen Shiftr and try again.")
            os.replace(temp.name, self.path)
        finally:
            if os.path.exists(temp.name):
                os.unlink(temp.name)


def _spawn_firefox(*args):
    subprocess.Popen(
        [get_firefox_path(), *args],
        start_new_session=True,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def create_profile(profiles, name):
    profiles.check_new_name(name)
    # Firefox parses "-CreateProfile" at the first space as "name directory".
    initial = "shiftr-" + secrets.token_hex(8) if " " in name else name
    profiles.check_new_name(initial)
    result = subprocess.run(
        [get_firefox_path(), "-CreateProfile", initial],
        stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=10,
    )
    updated = Profiles()
    if not any(p["Name"] == initial for p in updated.profiles):
        raise ValueError(result.stderr.strip() or "Firefox did not register the new profile.")
    if initial != name:
        try:
            updated.rename(initial, name)
        except (ValueError, OSError, configparser.Error) as err:
            raise ValueError(f"Created '{initial}'. Rename it in about:profiles. {err}") from err


def read_message():
    raw_length = sys.stdin.buffer.read(4)
    if not raw_length:
        sys.exit(0)
    if len(raw_length) != 4:
        raise ValueError("Incomplete native message header")
    length = struct.unpack("@I", raw_length)[0]
    if length > 65536:
        raise ValueError("Native message too large")
    message = sys.stdin.buffer.read(length)
    if len(message) != length:
        raise ValueError("Incomplete native message")
    return json.loads(message.decode("utf-8"))


def send_message(obj):
    encoded = json.dumps(obj).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("@I", len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()


def handle_message(msg):
    if not isinstance(msg, dict):
        raise ValueError("Expected a native message object")
    action = msg.get("action")
    if action == "open_about_profiles":
        _spawn_firefox("-url", "about:profiles")
        return {}
    profiles = Profiles()
    name = msg.get("profile")
    if action == "list":
        return profiles.list_profiles()
    elif action == "rename":
        profiles.rename(msg.get("old_name"), msg.get("new_name"))
    elif action == "set_default":
        profiles.set_default(name)
    elif action == "create":
        create_profile(profiles, name)
    elif action == "launch":
        profiles.find(name)
        if name.startswith("-") or (os.name == "nt" and name.startswith("/")):
            raise ValueError("Rename this profile before launching it with Firefox.")
        _spawn_firefox("-P", name)
    else:
        raise ValueError("Unknown action")
    return {}


def main():
    try:
        response = handle_message(read_message())
    except subprocess.TimeoutExpired:
        response = {"error": "Firefox timed out. Check about:profiles before trying again."}
    except (configparser.Error, UnicodeDecodeError):
        response = {"error": "Could not parse profiles.ini. Check it in about:profiles."}
    except (ValueError, OSError) as err:
        response = {"error": str(err)}
    send_message(response)


if __name__ == "__main__":
    main()
