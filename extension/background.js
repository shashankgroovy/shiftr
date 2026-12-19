browser.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== "install") return;
  const { os } = await browser.runtime.getPlatformInfo();
  if (os !== "mac" && os !== "linux") return;
  const helper = await findHelper().catch(() => null);
  if (typeof helper?.result?.can_set_default !== "boolean") {
    await browser.tabs.create({ url: browser.runtime.getURL("popup/popup.html?setup") });
  }
});

browser.commands.onCommand.addListener((command) => {
  if (command === "switch-profile") {
    browser.action.openPopup();
  }
});
