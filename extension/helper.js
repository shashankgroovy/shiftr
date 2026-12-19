async function findHelper() {
  // A system package must take precedence over any older per-user install.
  for (const host of ["shiftr_helper", "shiftr_host"]) {
    try {
      const result = await browser.runtime.sendNativeMessage(host, { action: "list" });
      return { host, result };
    } catch (err) {
      if (host === "shiftr_host" || !/no such native application/i.test(err.message)) throw err;
    }
  }
}
