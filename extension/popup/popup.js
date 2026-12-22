const version = browser.runtime.getManifest().version;
const release = `https://github.com/shashankgroovy/shiftr/releases/download/v${version}/`;
const setupTab = location.search === "?setup";
if (setupTab) document.body.classList.add("setup-tab");
const themes = {
  "ayu-dark": "Ayu Dark",
  "ayu-mirage": "Ayu Mirage",
  "ayu-light": "Ayu Light",
  "tokyo-night": "Tokyo Night",
  "tokyo-storm": "Tokyo Storm",
  "tokyo-light": "Tokyo Light"
};

const byId = id => document.getElementById(id);
const list = byId("profile-list");
const empty = byId("empty-state");
const setup = byId("setup");
const editor = byId("create-section");
const form = byId("create-form");
const input = byId("create-input");
const submit = byId("create-submit");
const error = byId("error");
let editing = null;
let menuTrigger = null;
let busy = false;
let helperHost;

function showError(message = "") {
  error.textContent = message;
  error.hidden = !message;
}

function applyTheme(theme) {
  document.body.dataset.theme = theme;
  byId("theme-toggle").title = `Change theme (${themes[theme]})`;
}

byId("theme-toggle").addEventListener("click", async () => {
  const keys = Object.keys(themes);
  const theme = keys[(keys.indexOf(document.body.dataset.theme) + 1) % keys.length];
  applyTheme(theme);
  try {
    await browser.storage.local.set({ theme });
  } catch (err) {
    showError(err.message);
  }
});

async function showSetup(outdated, detail = "") {
  const { os, arch } = await browser.runtime.getPlatformInfo();
  const { installType } = await browser.management.getSelf();
  const development = installType === "development" && (os === "linux" || os === "mac");
  const downloads = byId("downloads");
  downloads.replaceChildren();
  function addLink(label, url) {
    const link = element("a", "create-submit setup-btn", label);
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    downloads.append(link);
  }
  if (development) {
    addLink("View test builds", "https://github.com/shashankgroovy/shiftr/actions/workflows/release.yml");
  } else if (os === "mac") {
    if (arch !== "x86-64") addLink("Download for Apple silicon", release + "Shiftr-macOS-arm64.pkg");
    if (arch !== "arm64") addLink("Download for Intel Mac", release + "Shiftr-macOS-x86_64.pkg");
  } else if (os === "linux") {
    addLink("Debian / Ubuntu (.deb)", release + "Shiftr-Linux.deb");
    addLink("Fedora / RHEL (.rpm)", release + "Shiftr-Linux.rpm");
  }
  byId("setup-title").textContent = outdated ? "Update Shiftr Helper" : "Set up Shiftr";
  byId("setup-actions").hidden = !downloads.childElementCount;
  if (development) {
    byId("setup-text").textContent = `Temporary add-on v${version}. Open the matching helper package in dist/ or run ./install.sh from the project folder. Test builds are also available in GitHub Actions.`;
  } else if (!downloads.childElementCount) {
    byId("setup-text").textContent = "Shiftr Helper is available for macOS and Linux only.";
  } else {
    const why = outdated
      ? "Switching still works. Update the helper to edit profiles."
      : "Shiftr needs a local helper to open Firefox profiles.";
    byId("setup-text").textContent = `${why} Download and open the installer, then return to Firefox.`;
  }
  byId("setup-detail").hidden = !detail || /no such native application/i.test(detail);
  byId("setup-detail").textContent = "Firefox reported: " + detail;
  setup.hidden = false;
}

function showProfileError(message) {
  // The installed 1.2.0 helper returns a Python error string without an error code.
  if (helperHost !== "shiftr_helper" ||
      !/^\[Errno 1\] .*\/Library\/Application Support\/Firefox\/profiles\.ini['"]$/.test(message)) {
    showError(message);
    return;
  }
  list.hidden = empty.hidden = editor.hidden = true;
  byId("heading").textContent = "Shiftr";
  byId("setup-title").textContent = "Allow access to Firefox profiles";
  byId("setup-text").textContent =
    "The helper is installed. macOS blocked access to Firefox’s profile list. " +
    "In System Settings → Privacy & Security → Files & Folders, check Shiftr’s access to Firefox data. " +
    "If asked to choose a folder, select ~/Library/Application Support/Firefox. Then return here.";
  byId("downloads").replaceChildren();
  byId("setup-actions").hidden = false;
  byId("setup-detail").hidden = true;
  setup.hidden = false;
}

async function loadProfiles(focusName) {
  showError();
  closeMenu();
  let result;
  try {
    const helper = await findHelper();
    helperHost = helper.host;
    result = helper.result;
  } catch (err) {
    byId("footer").hidden = true;
    list.hidden = empty.hidden = editor.hidden = true;
    await showSetup(false, err.message);
    return;
  }

  setup.hidden = true;
  byId("footer").hidden = false;
  if (result.error || !Array.isArray(result.profiles)) {
    list.hidden = empty.hidden = editor.hidden = true;
    showProfileError(result.error || "Unexpected response from Shiftr helper.");
    return;
  }

  const { profiles, default_profile, can_set_default } = result;
  const outdated = typeof can_set_default !== "boolean";
  if (setupTab) {
    byId("heading").textContent = outdated ? "Shiftr" : "Shiftr is ready";
  } else {
    byId("heading").textContent = "Switch Profile";
  }
  list.replaceChildren();
  list.hidden = !profiles.length;
  editor.hidden = outdated;
  empty.hidden = outdated || (profiles.length > 1 && can_set_default);
  empty.textContent = !can_set_default
    ? "Multiple Firefox installations found. Set the default in Manage Profiles."
    : profiles.length ? "Create another profile to switch between them." : "No profiles found. Create one below.";
  profiles.forEach(({ name }, index) => {
    const row = profileRow(name, index, name === default_profile, !outdated, can_set_default);
    list.append(row);
    if (name === focusName) row.querySelector(".profile-launch").focus();
  });
  if (outdated) await showSetup(true);
}

async function retrySetup() {
  const retry = byId("setup-retry");
  if (setup.hidden || busy || retry.disabled) return;
  retry.disabled = true;
  retry.textContent = "Checking…";
  try {
    await loadProfiles();
  } finally {
    retry.disabled = false;
    retry.textContent = "Check again";
  }
}

byId("setup-retry").addEventListener("click", retrySetup);
window.addEventListener("focus", retrySetup);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) retrySetup();
});

async function perform(message, focusName) {
  if (busy) return;
  busy = true;
  showError();
  try {
    const result = await browser.runtime.sendNativeMessage(helperHost, message);
    if (result.error) {
      showProfileError(result.error);
      return;
    }
    if (focusName === undefined) {
      window.close();
    } else {
      closeEditor();
      await loadProfiles(focusName);
    }
  } catch (err) {
    showError(err.message);
  } finally {
    busy = false;
  }
}

function element(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function profileRow(name, index, isDefault, canEdit, canSetDefault) {
  const row = element("div", isDefault ? "profile-item default" : "profile-item");
  const launch = element("button", "profile-launch");
  launch.title = name;
  launch.addEventListener("click", () => perform({ action: "launch", profile: name }));
  const avatar = element("span", "profile-avatar", Array.from(name)[0]?.toUpperCase());
  avatar.setAttribute("aria-hidden", "true");
  avatar.style.background = `var(--avatar-${index % 8 + 1})`;
  const info = element("span", "profile-info");
  info.append(element("span", "profile-name", name));
  if (isDefault) info.append(element("span", "profile-badge", "default"));
  launch.append(avatar, info);
  if (index < 9) {
    const shortcut = element("span", "profile-shortcut", String(index + 1));
    shortcut.setAttribute("aria-hidden", "true");
    launch.setAttribute("aria-keyshortcuts", shortcut.textContent);
    launch.append(shortcut);
  }
  row.append(launch);
  if (canEdit) {
    const options = element("button", "profile-menu-btn", "⋮");
    options.setAttribute("aria-label", `Options for ${name}`);
    options.setAttribute("aria-expanded", "false");
    options.addEventListener("click", event => {
      event.stopPropagation();
      toggleMenu(options, name, canSetDefault && !isDefault);
    });
    row.append(options);
  }
  return row;
}

function closeMenu() {
  menuTrigger?.setAttribute("aria-expanded", "false");
  menuTrigger = null;
  byId("profile-menu")?.remove();
}

function toggleMenu(trigger, name, allowDefault) {
  const same = trigger === menuTrigger;
  closeMenu();
  if (same || busy) return;
  menuTrigger = trigger;
  trigger.setAttribute("aria-expanded", "true");
  const menu = element("div", "profile-menu");
  menu.id = "profile-menu";
  const rename = element("button", "profile-menu-option", "Rename");
  rename.addEventListener("click", () => openEditor(name));
  menu.append(rename);
  if (allowDefault) {
    const setDefault = element("button", "profile-menu-option", "Set as Default");
    setDefault.addEventListener("click", () => perform({ action: "set_default", profile: name }, name));
    menu.append(setDefault);
  }
  trigger.after(menu);
  const rect = trigger.getBoundingClientRect();
  menu.style.left = `${rect.left - menu.offsetWidth - 4}px`;
  menu.style.top = `${Math.max(0, rect.top + (rect.height - menu.offsetHeight) / 2)}px`;
  rename.focus({ preventScroll: true });
}

document.addEventListener("click", closeMenu);
document.addEventListener("focusin", event => {
  if (menuTrigger && event.target !== menuTrigger && !event.target.closest(".profile-menu")) closeMenu();
});
list.addEventListener("scroll", closeMenu);

function openEditor(name = null) {
  if (busy) return;
  showError();
  editing = name;
  byId("create-btn").hidden = true;
  byId("name-label").textContent = name === null ? "New profile" : `Rename ${name}`;
  submit.textContent = name === null ? "Create" : "Save";
  form.hidden = false;
  input.value = name ?? "";
  input.focus();
  input.select();
}

function closeEditor() {
  editing = null;
  form.hidden = true;
  byId("create-btn").hidden = false;
  showError();
}

byId("create-btn").addEventListener("click", () => openEditor());
byId("create-cancel").addEventListener("click", () => {
  const target = editing === null ? byId("create-btn") :
    Array.from(list.querySelectorAll(".profile-launch")).find(button => button.title === editing);
  closeEditor();
  target?.focus();
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (busy) return;
  const name = input.value.trim();
  if (!name) {
    showError("Enter a profile name.");
    return;
  }
  if (name === editing) {
    byId("create-cancel").click();
    return;
  }
  const message = editing === null
    ? { action: "create", profile: name }
    : { action: "rename", old_name: editing, new_name: name };
  input.disabled = submit.disabled = byId("create-cancel").disabled = true;
  submit.textContent = "Saving…";
  await perform(message, name);
  input.disabled = submit.disabled = byId("create-cancel").disabled = false;
  submit.textContent = editing === null ? "Create" : "Save";
  if (!form.hidden) input.focus();
});

byId("manage-link").addEventListener("click", event => {
  event.preventDefault();
  perform({ action: "open_about_profiles" });
});

document.addEventListener("keydown", event => {
  if (busy || event.isComposing || event.repeat) return;
  if (event.key === "Escape" && (menuTrigger || !form.hidden)) {
    event.preventDefault();
    if (menuTrigger) {
      menuTrigger.focus();
      closeMenu();
    } else {
      byId("create-cancel").click();
    }
    return;
  }
  if (menuTrigger || !form.hidden || list.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
  if (/^[1-9]$/.test(event.key)) {
    event.preventDefault();
    list.children[Number(event.key) - 1]?.querySelector(".profile-launch")?.click();
  }
});

browser.storage.local.get("theme").then(({ theme }) => {
  if (Object.hasOwn(themes, theme)) applyTheme(theme);
}).catch(() => applyTheme("tokyo-night"));
loadProfiles();
