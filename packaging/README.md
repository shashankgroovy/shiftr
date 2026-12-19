# Shiftr Helper packages

Run from the repository root. The build reads the version and extension ID from the checkout. The OS installer places the helper and its native messaging manifest together. No installation script runs in Firefox.

## macOS

Build once with arm64 Python and once with x86_64 Python on macOS. Use Python 3.12 and PyInstaller 6.16.0. For local testing:

```sh
uv run --no-project --python 3.12 --with pyinstaller==6.16.0 python packaging/build.py macos
```

For release, set `SHIFTR_APP_IDENTITY` to your Developer ID Application identity and `SHIFTR_INSTALLER_IDENTITY` to your Developer ID Installer identity **before rebuilding both**. With a configured `notarytool` keychain profile, notarize and staple each signed package:

```sh
for pkg in dist/Shiftr-macOS-*.pkg; do
  xcrun notarytool submit "$pkg" --keychain-profile Shiftr --wait || exit 1
  xcrun stapler staple "$pkg" || exit 1
  spctl --assess --type install -vv "$pkg" || exit 1
done
```

## Linux

With [nFPM](https://nfpm.goreleaser.com/) 2.49.2 on `PATH`, run `python3 packaging/build.py linux`. Both packages use the distribution's Python 3. Test installation and removal on Debian and Fedora with a standard desktop Firefox installation.

## Release

Attach all four files from `dist/` to the GitHub release for the extension's exact `v<version>` tag, before submitting to AMO:

- `Shiftr-macOS-arm64.pkg`
- `Shiftr-macOS-x86_64.pkg`
- `Shiftr-Linux.deb`
- `Shiftr-Linux.rpm`

Check the setup tab on a clean installation, confirm that the downloads resolve, and verify the list appears after returning to Firefox. The system manifest uses `shiftr_helper` so a stale user-level `shiftr_host` cannot shadow it.
