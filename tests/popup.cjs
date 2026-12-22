const puppeteer = require("puppeteer-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const manifest = require("../extension/manifest.json");

async function test() {
  const browser = await puppeteer.launch({
    browser: "firefox",
    executablePath: process.env.FIREFOX_BIN || "/Applications/Firefox.app/Contents/MacOS/firefox",
    headless: true
  });
  try {
    const page = await browser.newPage();
    const text = selector => page.$eval(selector, el => el.textContent);
    const visible = selector => page.waitForSelector(selector, { visible: true });
    const options = ".profile-item:last-child .profile-menu-btn";
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on("pageerror", err => errors.push(err.message));
    await page.evaluateOnNewDocument(version => {
      window.calls = [];
      window.mode = "missing";
      window.close = () => { window.closedByPopup = true; };
      window.browser = {
        management: { getSelf: async () => ({ installType: window.installType || "normal" }) },
        storage: { local: { get: async () => ({ theme: "ayu-light" }), set: async () => {} } },
        runtime: {
          getManifest: () => ({ version }),
          getPlatformInfo: async () => ({ os: window.os || "mac", arch: "arm64" }),
          async sendNativeMessage(host, msg) {
            const expected = window.mode === "legacy" ? "shiftr_host" : "shiftr_helper";
            if (window.mode === "missing" || host !== expected) throw new Error("No such native application");
            if (msg.action === "list") {
              if (window.mode === "denied") {
                return { error: "[Errno 1] Operation not permitted: '/Users/test/Library/Application Support/Firefox/profiles.ini'" };
              }
              const profiles = [{ name: "Home" }, { name: "Work" }];
              if (window.mode === "legacy") return { profiles, current_profile: "Home" };
              return { profiles, default_profile: "Home", can_set_default: window.mode !== "multiple" };
            }
            window.calls.push(msg);
            if (msg.action === "open_about_profiles") return { error: "Firefox unavailable" };
            if (msg.action === "create") return { error: "Duplicate profile" };
            return {};
          }
        }
      };
    }, manifest.version);
    await page.goto(pathToFileURL(path.resolve(__dirname, "../extension/popup/popup.html")).href);
    await visible("#downloads a");
    const links = () => page.$$eval("#downloads a", els => els.map(el => el.href));
    const base = `https://github.com/shashankgroovy/shiftr/releases/download/v${manifest.version}/`;
    assert.deepEqual(await links(), [base + "Shiftr-macOS-arm64.pkg"]);
    await page.evaluate(() => { window.mode = "denied"; });
    await page.click("#setup-retry");
    assert.deepEqual(await links(), []);
    assert.match(await text("#setup-text"), /Files & Folders/);
    assert.doesNotMatch(await text("body"), /\/Users\/test/);
    await page.evaluate(() => { window.mode = "normal"; });
    await page.click("#setup-retry");
    await visible(".profile-launch");
    assert.equal(await page.$eval("#setup", el => el.hidden), true);
    await page.reload();
    await visible("#downloads a");
    await page.evaluate(() => { window.installType = "development"; });
    await page.click("#setup-retry");
    assert.deepEqual(await links(), ["https://github.com/shashankgroovy/shiftr/actions/workflows/release.yml"]);
    assert.match(await text("#setup-text"), /dist\//);
    await page.evaluate(() => { window.installType = "normal"; });
    await page.evaluate(() => { window.os = "linux"; });
    await page.click("#setup-retry");
    assert.deepEqual(await links(), [base + "Shiftr-Linux.deb", base + "Shiftr-Linux.rpm"]);
    async function retry(mode) {
      await page.evaluate(m => { window.mode = m; }, mode);
      await page.click("#setup-retry");
      await visible(".profile-launch");
    }
    await retry("legacy");
    assert.equal(await page.$(".profile-menu-btn"), null);
    assert.equal(await page.$eval("#create-section", el => el.hidden), true);
    await page.evaluate(() => {
      window.mode = "multiple";
      window.dispatchEvent(new Event("focus"));
    });
    await visible(options);
    await page.click(options);
    assert.doesNotMatch(await text(".profile-menu"), /Set as Default/);
    await page.keyboard.press("Escape");
    await page.reload();
    await retry("normal");
    assert.equal(await text(".profile-badge"), "default");
    await page.click("#theme-toggle");
    assert.equal(await page.$eval("body", el => el.dataset.theme), "tokyo-night");
    await page.focus(options);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.type("#create-input", "Work 2");
    await page.keyboard.press("Escape");
    assert.deepEqual(await page.evaluate(() => window.calls), []);
    await page.click(options);
    await page.click(".profile-menu-option");
    await page.type("#create-input", "Work 2");
    await page.keyboard.press("Enter");
    await visible("#create-btn");
    await page.click(options);
    await page.click(".profile-menu-option:nth-child(2)");
    await page.click("#create-btn");
    await page.type("#create-input", "Home");
    await page.keyboard.press("Enter");
    await visible("#error");
    assert.equal(await text("#error"), "Duplicate profile");
    await page.click("#create-cancel");
    await page.click("#manage-link");
    await visible("#error");
    assert.equal(await text("#error"), "Firefox unavailable");
    await page.keyboard.press("2");
    await page.waitForFunction(() => window.closedByPopup);
    assert.deepEqual(await page.evaluate(() => window.calls), [
      { action: "rename", old_name: "Work", new_name: "Work 2" },
      { action: "set_default", profile: "Work" },
      { action: "create", profile: "Home" },
      { action: "open_about_profiles" },
      { action: "launch", profile: "Work" }
    ]);
    assert.deepEqual(errors, []);
    console.log(`${await browser.version()}: popup checks passed`);
  } finally {
    await browser.close();
  }
}

test().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
