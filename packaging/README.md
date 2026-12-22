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

## GitHub releases

The [release workflow](../.github/workflows/release.yml) tests the host, lints the extension and builds the extension ZIP and all four installers. On pull requests, download the **Shiftr-macOS** or **Shiftr-Linux-and-extension** artifact from the workflow run. Extract the artifact before opening the installer.

On a push to `main` or a manual run against `main`, the workflow creates `v<version>` at the tested commit and publishes a GitHub release with the extension ZIP, `SHA256SUMS` and these exact filenames:

- `Shiftr-macOS-arm64.pkg`
- `Shiftr-macOS-x86_64.pkg`
- `Shiftr-Linux.deb`
- `Shiftr-Linux.rpm`

Keep `extension/manifest.json` and `SHIFTR_VERSION` in `install.sh` in sync. Bump both to ship changes. Published versions are skipped; a conflicting tag or draft requires manual review. Do not pre-create the tag. To retry after a build failure, use **Actions → Build and release Shiftr → Run workflow** on `main`.

### Apple signing

Without signing secrets, the workflow publishes unsigned macOS test packages with a warning. Gatekeeper can block these downloads. For public distribution configure all seven repository Actions secrets **before** merging a new version:

- `SHIFTR_SIGNING_P12`: base64-encoded PKCS#12 export of both Developer ID certificates and their private keys
- `SHIFTR_SIGNING_PASSWORD`: password for that export
- `SHIFTR_APP_IDENTITY` and `SHIFTR_INSTALLER_IDENTITY`: full Developer ID Application and Installer names
- `SHIFTR_APPLE_ID`, `SHIFTR_TEAM_ID` and `SHIFTR_APP_PASSWORD`: Apple account email, team ID and app-specific password for notarization

Partial credentials fail the build. Signing and notarization run only on `main`. Check all four downloads and verify the helper on a clean installation before submitting to AMO. AMO signing and submission remain separate.
