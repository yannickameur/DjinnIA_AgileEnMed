import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { chromium } from "playwright";
import { renderMock } from "../server/mock.js";
import { mockInfo, presentGame } from "../shared/presentation.js";
const starter = readFileSync(
  new URL("../server/starter.html", import.meta.url),
  "utf8",
);
test("présentation des anciens MOCK sans recouvrement ni mutation du snapshot", () => {
  const old =
    '<!doctype html><html><body><button>Jouer</button><!-- DJINNIA MOCK START --><style>body{background:purple}</style><aside id="djinnia-mock-version"><strong>MOCK · V3 · Planète violette</strong></aside><!-- DJINNIA MOCK END --></body></html>';
  const displayed = presentGame(old);
  assert.equal(mockInfo(displayed).version, 3);
  assert.ok(!displayed.includes("<aside"));
  assert.ok(old.includes("<aside"));
  assert.match(displayed, /background:purple/);
  assert.equal(presentGame(displayed), displayed);
});
test("démo V1/V2/V3 : cibles entièrement accessibles et touchables après chaque redimensionnement", async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(existsSync("/usr/bin/google-chrome")
      ? { executablePath: "/usr/bin/google-chrome" }
      : {}),
    args: ["--no-sandbox"],
  });
  try {
    const context = await browser.newContext({ hasTouch: true });

    for (const v of [1, 2, 3]) {
      const page = await context.newPage();
      // Only this checked-in demo fixture runs on the host; AI documents use the Docker validator.

      await page.setContent(presentGame(renderMock(starter, v)));
      let score = 0;
      for (const viewport of [
        { width: 1280, height: 720 },
        { width: 390, height: 500 },
        { width: 844, height: 200 },
      ]) {
        await page.setViewportSize(viewport);
        await page.waitForTimeout(80);
        assert.equal(
          await page.locator("aside#djinnia-mock-version").count(),
          0,
        );
        for (let i = 0; i < 5; i++) {
          const star = await page.locator("#star").boundingBox(),
            arena = await page.locator("#arena").boundingBox();
          assert.ok(
            star.x >= arena.x - 1 &&
              star.y >= arena.y - 1 &&
              star.x + star.width <= arena.x + arena.width + 1 &&
              star.y + star.height <= arena.y + arena.height + 1,
          );
          await page.locator("#star").tap();
          score++;
          await page
            .locator("#score")
            .filter({ hasText: new RegExp("^" + score + "$") })
            .waitFor({ timeout: 3000 });
          assert.equal(
            Number(await page.locator("#score").textContent()),
            score,
          );
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
