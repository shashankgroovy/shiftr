<p align="center">
  <img src="images/shiftr-logo-128.png" alt="Shiftr logo" width="80" />
</p>

<h1 align="center">Shiftr</h1>

<p align="center">
  <b>Profile switcher for Firefox</b> — quickly switch, create, rename, and manage your Firefox profiles from a single popup.<br><br>
  <a href="https://addons.mozilla.org/en-GB/firefox/addon/shiftr/">Install from AMO</a>
</p>

Works with the **legacy profile system** (`about:profiles`), **not** the newer `about:profilemanager`.

## Screenshots

<p align="center">
  <img src="images/shiftr-dark.png" alt="Shiftr dark theme" width="270" />
  &nbsp;&nbsp;
  <img src="images/shiftr-light.png" alt="Shiftr light theme" width="270" />
</p>

## Features

- **Switch profiles** — Click a profile to launch it in a new Firefox window
- **Keyboard shortcut** — `Alt+Shift+P` opens the Shiftr popup
- **Quick switch** — Inside the popup, press `1`, `2`, `3`... to jump to a profile by number
- **Create profiles** — Create new profiles directly from the popup without leaving your browser
- **Rename profiles** — Click the three-dot menu on any profile to rename it
- **Set default** — Choose a startup profile. If several Firefox installations share the list, Shiftr directs you to `about:profiles`.
- **Manage profiles** — Quick link to open `about:profiles` for advanced management
- **6 themes** — Cycle through Ayu (Dark, Mirage, Light) and Tokyo Night (Night, Storm, Light) with a single click. Theme choice is persisted across sessions.

## How it works

Shiftr uses Firefox's **Native Messaging** API. A local Python helper (`shiftr_host.py`) reads `profiles.ini`, asks Firefox to create profiles, and launches the selected profile with `firefox -P <name>`. Your existing window stays open. Firefox decides how to handle a profile that is already running.

For renames and default changes, the helper checks the edited file and replaces `profiles.ini` atomically. If it detects another edit, reopen Shiftr to refresh the list. Firefox may require a restart to refresh an already open `about:profiles` page.

## Prerequisites

- **Firefox 142+** (standard desktop installation; Snap and Flatpak paths are unsupported)
- **macOS or Linux** — The macOS packages include Python. Linux packages depend on Python 3.7 or newer. Source installs require Python 3.7+ on either OS.

## Installation

### Quick install (recommended)

1. Install Shiftr from [addons.mozilla.org](https://addons.mozilla.org/en-GB/firefox/addon/shiftr/)
2. If the helper is missing, Shiftr opens a setup tab. Download the installer shown for your Mac, or choose `.deb` (Debian/Ubuntu) or `.rpm` (Fedora/RHEL) on Linux.
3. Open the downloaded file and approve the installation. Return to the setup tab or reopen Shiftr. Your profiles appear automatically.

[Firefox requires native helpers to be installed by the operating system](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Native_messaging). The package registers the helper once for the computer. You don't need to run a terminal command or install it again for each Firefox profile. On managed devices, administrators can deploy the package before installing the extension to skip setup entirely.

Firefox updates the extension separately from the helper. If **Update Shiftr Helper** appears, you can still switch profiles. Install the new package to enable editing. The package takes precedence over a per-user `install.sh` installation.

To uninstall the system helper, remove `shiftr-helper` in your Linux package manager. On macOS, remove `/Library/Application Support/Shiftr` and `/Library/Application Support/Mozilla/NativeMessagingHosts/shiftr_helper.json` using Finder. `uninstall.sh` only removes the older per-user setup.

### Install from source

#### Step 1: Clone the repository

```bash
git clone https://github.com/shashankgroovy/shiftr.git
cd shiftr
```

#### Step 2: Install the native messaging host

```bash
./install.sh
```

This does two things:
1. Makes `native-host/shiftr_host.py` executable
2. Writes a manifest file to Firefox's native messaging hosts directory:
   - **macOS:** `~/Library/Application Support/Mozilla/NativeMessagingHosts/`
   - **Linux:** `~/.mozilla/native-messaging-hosts/`

The manifest tells Firefox where to find the Python script and which extension is allowed to use it.

#### Step 3: Load the extension in Firefox

Since this is an unsigned extension, load it as a temporary add-on:

1. Open Firefox
2. Go to `about:debugging#/runtime/this-firefox`
3. Click **Load Temporary Add-on...**
4. Navigate to the `extension/` folder and select **`manifest.json`**

The Shiftr icon (swap arrows) will appear in your toolbar.

> **Note:** Temporary add-ons are removed when Firefox restarts. You'll need to reload it each time. See [Permanent Installation](#permanent-installation) below to avoid this.

#### Step 4: Verify it works

1. Click the Shiftr icon in the toolbar — you should see your profiles listed
2. Click a profile name to launch Firefox with that profile
3. Try the keyboard shortcut `Alt+Shift+P` to open the popup
4. Click the palette icon in the header to cycle through themes

## Usage

| Action | How |
|---|---|
| Open Shiftr | Click toolbar icon **or** press `Alt+Shift+P` |
| Switch to a profile | Click the profile name in the popup |
| Quick switch by number | Press `1` for first profile, `2` for second, etc. |
| Create a new profile | Click **+ New Profile**, type a name, press Enter or click Create |
| Rename a profile | Click `⋮` → **Rename**, edit the name, then press Enter or click **Save** |
| Set default profile | Click the `⋮` menu → **Set as Default** |
| Open about:profiles | Click **Manage Profiles** at the bottom of the popup |
| Change theme | Click the palette icon in the top-right corner of the popup |

Use Tab to move between buttons, Enter or Space to activate one, and Escape to close a menu or cancel an edit. The **default** badge identifies the startup profile. The current window can belong to a different profile.

## Themes

Six built-in themes, cycled with the palette button:

| Theme | Style |
|---|---|
| Ayu Dark | Deep dark, warm gold accent |
| Ayu Mirage | Blue-grey dark, bright gold accent |
| Ayu Light | Clean white, orange accent |
| Tokyo Night | Indigo dark, blue accent |
| Tokyo Storm | Lighter indigo, blue accent |
| Tokyo Night Light | Cool grey light, deep blue accent |

Your theme choice is saved and persists across popup opens and browser restarts.

## Testing

From the repository root, run `python3 -m unittest discover -s tests -v`. The tests use temporary files and simulate Firefox commands.

The optional popup test uses headless Firefox with simulated extension APIs. With Node.js installed, run:

```bash
npm install --no-save --no-package-lock puppeteer-core@24.37.5
node tests/popup.cjs
```

Set `FIREFOX_BIN` to the Firefox executable on Linux or for a nonstandard macOS installation.

## Building

To build a distributable `.zip`:

```bash
cd extension
npx web-ext build
```

The output will be at `extension/web-ext-artifacts/shiftr-1.2.0.zip`. [GitHub Actions](packaging/README.md#github-releases) builds test artifacts on PRs and publishes new versions on `main`. Check the helper downloads before distributing the extension. Temporary add-ons show local setup instructions and a link to test builds.

To lint the extension for AMO compliance:

```bash
cd extension
npx web-ext lint
```

## Permanent Installation

Temporary add-ons are fine for testing but get removed on restart. To install permanently:

### Option A: Use web-ext for development

```bash
cd extension
npx web-ext run
```

This launches Firefox with the extension auto-loaded and auto-reloaded on file changes.

### Option B: Sign and distribute

Sign via Mozilla's Add-on Developer Hub:

```bash
cd extension
npx web-ext sign --api-key=YOUR_KEY --api-secret=YOUR_SECRET
```

Or submit to [addons.mozilla.org](https://addons.mozilla.org) for public distribution.

> **Note:** The helper is installed separately on each machine (see [Quick install](#quick-install-recommended)).

## Customising the keyboard shortcut

If `Alt+Shift+P` conflicts with another extension or tool, you can change it in Firefox:

1. Go to `about:addons`
2. Click the gear icon (top right) and select **Manage Extension Shortcuts**
3. Find **Shiftr** and set your preferred shortcut

## Troubleshooting

### macOS blocks access to `profiles.ini`

If Shiftr reports `Operation not permitted` for `profiles.ini`, the helper is already running. In **System Settings → Privacy & Security → Files & Folders**, look for **Shiftr** and check its access to Firefox data. On macOS 27.3 or later, if offered **Choose Folder**, press `⌘⇧G` and enter `~/Library/Application Support/Firefox`. This directory also contains private browser data. Grant access only if you trust the installed helper. Reopen Shiftr after changing the setting.

See [Apple’s instructions for allowing specific protected folders](https://support.apple.com/en-us/149699). Avoid granting unrestricted Full Disk Access. Reinstalling the package or changing Unix file permissions does not grant macOS privacy consent.

### "Cannot connect to native host" error

- Finish the installer and click **Check again**.
- Verify the system manifest exists and points to an executable:
  - macOS: `/Library/Application Support/Mozilla/NativeMessagingHosts/shiftr_helper.json`
  - Linux: `/usr/lib/mozilla/native-messaging-hosts/shiftr_helper.json` or the equivalent under `/usr/lib64/`
- For source installations check the per-user locations in [Install from source](#install-from-source).

### No profiles listed

- Shiftr reads from `profiles.ini`, which is managed by `about:profiles` (the legacy system)
- If you created profiles using the newer `about:profilemanager`, they won't appear here
- Verify your legacy profiles exist: open `about:profiles` in Firefox
- Check that `profiles.ini` is readable:
  - macOS: `cat ~/Library/Application\ Support/Firefox/profiles.ini`
  - Linux: `cat ~/.mozilla/firefox/profiles.ini`

### Profile launches but opens a new window in the same profile

- Check the selected name in `about:profiles`. Ensure each profile has a unique name. Firefox ignores the old `-no-remote` flag.

### Create profile fails or times out

- Firefox must be findable at the expected path:
  - macOS: `/Applications/Firefox.app`
  - Linux: `firefox` on PATH
- New names must be unique, contain 1–64 ASCII letters, numbers, spaces, hyphens, underscores or dots, and cannot start with a hyphen.
- Firefox treats a space in `-CreateProfile` as a directory separator. For multiword names Shiftr creates a temporary `shiftr-…` name, then renames it. If interrupted, check `about:profiles` before retrying.

## about:profiles vs about:profilemanager

Firefox has two profile systems:

- **`about:profiles`** (legacy) — Profiles stored in `profiles.ini`. This is what Shiftr reads and manages. Profiles created here are independent Firefox instances with separate bookmarks, history, extensions, etc.
- **`about:profilemanager`** (new) — A newer profile system introduced in recent Firefox versions with a different UI and storage mechanism. Shiftr does **not** support these profiles.

If you're unsure which system you use, open `about:profiles` in Firefox. If you see your profiles listed there, Shiftr will work for you.

## Project structure

```
shiftr/
├── extension/
│   ├── manifest.json          # Extension manifest (permissions, shortcut, metadata)
│   ├── background.js          # Listens for keyboard shortcut, opens popup
│   ├── helper.js              # Detects system and per-user helpers
│   ├── popup/
│   │   ├── popup.html         # Popup UI shell
│   │   ├── popup.css          # 6 theme definitions + base styles using CSS variables
│   │   └── popup.js           # Profile listing, switching, creation, renaming, theming
│   └── icons/
│       ├── icon-48.svg        # Toolbar icon (white swap arrows, transparent bg)
│       ├── icon-96.svg        # High-DPI toolbar icon
│       ├── icon-ext-48.svg    # Extensions page icon (dark bg)
│       └── icon-ext-96.svg    # High-DPI extensions page icon
├── native-host/
│   ├── shiftr_host.py         # Native messaging host (reads/writes profiles.ini)
│   └── shiftr_host.json       # Manifest template (install.sh generates the real one)
├── install.sh                 # Registers native messaging host with Firefox (from a checkout or via curl | bash)
├── uninstall.sh               # Removes the per-user native messaging host
├── packaging/                 # System installers for macOS and Linux
├── LICENSE                    # MIT License
└── README.md
```

## License

[MIT](LICENSE)
