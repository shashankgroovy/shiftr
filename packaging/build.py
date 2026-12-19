import argparse
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
VERSION = json.loads((ROOT / "extension/manifest.json").read_text())["version"]
HOST = ROOT / "native-host/shiftr_host.py"


def manifest(destination, executable):
    config = json.loads((ROOT / "native-host/shiftr_host.json").read_text())
    # A per-user v1.1 manifest would otherwise shadow the system installation.
    config.update(name="shiftr_helper", path=str(executable))
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(config, indent=2) + "\n")


def macos(work):
    arch = platform.machine()
    if sys.platform != "darwin" or arch not in ("arm64", "x86_64"):
        raise SystemExit("Build the macOS package on an Apple Silicon or Intel Mac.")
    root = work / "root"
    support = root / "Library/Application Support"
    identity = os.getenv("SHIFTR_APP_IDENTITY")
    installer = os.getenv("SHIFTR_INSTALLER_IDENTITY")
    if bool(identity) != bool(installer):
        raise SystemExit("Set both Developer ID identities or neither.")
    subprocess.run([
        sys.executable, "-m", "PyInstaller", "--onedir", "--name", "Shiftr",
        "--distpath", support, "--workpath", work / "build", "--specpath", work,
        *(["--codesign-identity", identity] if identity else []), HOST,
    ], cwd=work, check=True)
    manifest(support / "Mozilla/NativeMessagingHosts/shiftr_helper.json",
             "/Library/Application Support/Shiftr/Shiftr")
    subprocess.run([
        "pkgbuild", "--root", root, "--identifier", "com.shashankgroovy.shiftr.helper",
        "--version", VERSION, "--install-location", "/", "--ownership", "recommended",
        *(["--sign", installer] if installer else []),
        DIST / f"Shiftr-macOS-{arch}.pkg",
    ], check=True)


def linux(work):
    manifest(work / "shiftr_helper.json", "/usr/lib/shiftr/shiftr_host.py")
    shutil.copyfile(HOST, work / HOST.name)
    template = (ROOT / "packaging/nfpm.yaml").read_text()
    (work / "nfpm.yaml").write_text(template.replace("${SHIFTR_VERSION}", VERSION))
    for kind in ("deb", "rpm"):
        subprocess.run([
            "nfpm", "package", "--packager", kind,
            "--target", DIST / f"Shiftr-Linux.{kind}",
        ], cwd=work, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("target", choices=("macos", "linux"))
    args = parser.parse_args()
    DIST.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as directory:
        (macos if args.target == "macos" else linux)(Path(directory))
