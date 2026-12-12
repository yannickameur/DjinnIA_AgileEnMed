const { chromium } = require("playwright");
(async () => {
  let html = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) html += chunk;
  const browser = await chromium.launch({
    headless: true,
    chromiumSandbox: false,
  });
  try {
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({
        viewport,
        acceptDownloads: false,
      });
      let failure;
      await context.route("**/*", (route) =>
        route.request().url() === "https://game.invalid/" &&
        route.request().isNavigationRequest()
          ? route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              headers: {
                "Content-Security-Policy":
                  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'",
              },
              body: html,
            })
          : ((failure = "blocked_resource"), route.abort()),
      );
      const page = await context.newPage();
      page.on("pageerror", error => {
        const parseError = error.name === "SyntaxError" && !/^\s+at /m.test(error.stack ?? "");
        failure ??= parseError ? "script_syntax" : "script_runtime";
      });
      page.on("crash", () => (failure = "browser_crash"));
      page.on("requestfailed", () => (failure ??= "blocked_resource"));
      page.on("console", (m) => {
        if (m.type() === "error") failure ??= /content security policy/i.test(m.text())
          ? "blocked_resource" : "script_runtime";
      });
      try {
        await page.goto("https://game.invalid/", { waitUntil: "load", timeout: 6000 });
        await page.waitForTimeout(600);
        const visible = await page.evaluate(() => {
          const body = document.body;
          if (!body?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
          if (body.innerText?.trim()) return true;
          return [...body.querySelectorAll(":not(script,style,link,meta,template,noscript)")].some(element => {
            const { width, height } = element.getBoundingClientRect();
            return width > 0 && height > 0 && element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
          });
        });
        failure ??= visible ? undefined : "empty_game";
      } catch {
        failure ??= "page_load";
      }
      if (failure) return process.stdout.write(failure);
      await context.close();
    }
    process.stdout.write("OK");
  } finally {
    await browser.close();
  }
})().catch(() => {
  process.stdout.write("runner_error");
  process.exitCode = 1;
});
