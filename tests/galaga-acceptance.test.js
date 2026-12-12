import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { testStartup } from "../server/validator.js";

const file = process.env.DJINNIA_LIONS_HTML;

test("Djinn Galaga Lions : trois perles, pouvoir guidé, bouclier, lion et redémarrage au toucher",
  { skip: !file && "Fournir le HTML de recette local avec DJINNIA_LIONS_HTML" }, async () => {
    const html = readFileSync(file, "utf8");
    assert.equal(await testStartup(html), true);
    const browser = await chromium.launch({
      ...(existsSync("/usr/bin/google-chrome") ? { executablePath: "/usr/bin/google-chrome" } : {}),
      args: ["--no-sandbox"],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, offline: true });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      // Advance the game's own update loop in small, deterministic frames.
      await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
      await page.goto("data:text/html;charset=utf-8;base64," + Buffer.from(html).toString("base64"));
      await page.locator("#go").tap({ force: true });
      const canvas = await page.locator("#c").boundingBox();
      await page.touchscreen.tap(canvas.x + canvas.width * 0.8, canvas.y + canvas.height * 0.8);
      assert.equal(await page.evaluate(() => { update(0.033); return state === "play" && P.x > W / 2; }), true);

      const progress = await page.evaluate(() => {
        kills = 9;
        spS = spE = 100;
        update(0);
        const early = powerups.length;
        kills++;
        update(0);
        const pearl = powerups[0];
        bullets = [{ x: pearl.x, y: pearl.y }];
        update(0);
        const bulletDidNotCollect = powers === 0 && powerups.length === 1;
        function pickUp() {
          for (let i = 0; i < 250 && !powerups.length; i++) update(0.033);
          const item = powerups[0];
          if (!item) return null;
          item.x = P.x;
          item.y = P.y - 12;
          const before = powers;
          update(0);
          return [before, powers, powerups.length];
        }
        pearl.y = H + 31;
        update(0);
        const first = pickUp();
        bullets = [];
        fireCd = 0;
        update(0);
        const head = bullets.some(b => b.head);
        const second = pickUp();
        const far = { sx: 75, x: 75, y: 180, vy: 0, amp: 0, spin: 0, ph: 0, hp: 3, fl: 0 };
        const near = { ...far, sx: P.x + 70, x: P.x + 70, y: P.y - 145, hp: 1 };
        foes = [far, near];
        bullets = [];
        fireCd = 100;
        for (let i = 0; i < 120 && near.hp; i++) update(0.033);
        const guided = near.hp === 0 && far.hp === 3 && kills === 11;
        foes = [];
        const third = pickUp();
        for (let i = 0; i < 120; i++) update(0.033);
        const noFourth = !powerups.length && powers === 3;
        return { early, bulletDidNotCollect, first, head, second, guided, third, noFourth };
      });
      assert.deepEqual(progress, {
        early: 0, bulletDidNotCollect: true, first: [0, 1, 0],
        head: true, second: [1, 2, 0], guided: true, third: [2, 3, 0], noFourth: true,
      });

      assert.deepEqual(await page.evaluate(() => {
        const before = hearts;
        const hits = [];
        let visibleExplosion = false;
        for (let i = 0; i < 4; i++) {
          const count = parts.length;
          eb = [{ x: P.x, y: P.y - 8, vx: 0, vy: 0 }];
          update(0);
          hits.push([hearts - before, eb.length]);
          if (i === 2) visibleExplosion = parts.length - count >= 20;
        }
        return { hits, visibleExplosion };
      }), { hits: [[0, 0], [0, 0], [0, 0], [-1, 0]], visibleExplosion: true });
      assert.deepEqual(await page.evaluate(() => {
        const before = score;
        time = 0;
        update(0);
        const initialHp = bossObj.hp;
        const attack = () => {
          bullets = [{ x: bossObj.x - 58, y: bossObj.y + 52 }];
          update(0);
        };
        attack();
        const firstHit = bossObj.hp;
        for (let i = 0; i < 9; i++) attack();
        return { initialHp, firstHit, score: score - before, state };
      }), { initialHp: 10, firstHit: 9, score: 400, state: "end" });
      await page.locator("#again").waitFor({ state: "visible" });
      await page.locator("#again").tap({ force: true });
      assert.deepEqual(await page.evaluate(() => [state, score, hearts, powers, powerups.length, bossObj]),
        ["play", 0, 3, 0, 0, null]);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
