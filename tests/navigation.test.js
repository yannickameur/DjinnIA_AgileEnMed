import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import QRCode from "qrcode";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test("navigation PC/mobile : connexion, préparation, publication, QR et plein écran", async () => {
  const dir = await mkdtemp(tmpdir() + "/djinnia-nav-"),
    base = "http://localhost:3490";
  let inventoryAvailable = false;
  const ollama = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/models")
      return inventoryAvailable
        ? res.end(JSON.stringify({ data: ["gpt-5.4-mini", "gpt-5.4", "gpt-5.5"].map(id => ({ id })) }))
        : res.writeHead(503).end("{}");
    if (req.url === "/api/tags")
      return res.end(JSON.stringify({ models: [{ name: "qwen3.5:4b" }] }));
    if (req.url === "/api/show")
      return res.end(JSON.stringify({ model_info: { "general.architecture": "qwen", "qwen.context_length": 65536 } }));
    res.writeHead(404).end("{}");
  });
  await new Promise((r) => ollama.listen(0, "127.0.0.1", r));
  const server = spawn(process.execPath, ["server/index.js"], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: "3490",
      GAME_PORT: "3491",
      DB_PATH: dir + "/db.sqlite",
      APP_ORIGIN: base,
      GAME_ORIGIN: "http://localhost:3491",
      ADMIN_SECRET: "nav-admin-test",
      OPENAI_API_KEY: "nav-fake-key",
      OPENAI_MODEL: "",
      OPENAI_EUR_PER_USD: "1",
      TEST_PROVIDER_URL: `http://127.0.0.1:${ollama.address().port}/v1`,
      INPUT_EUR_PER_MILLION: "",
      OUTPUT_EUR_PER_MILLION: "",
      BUDGET_EUR: "5",
      OLLAMA_URL: `http://127.0.0.1:${ollama.address().port}`,
      PUBLIC_APP_URL: "http://192.168.1.50:3490",
    },
    stdio: "ignore",
  });
  let browser;
  try {
    for (let i = 0; i < 100; i++) {
      try {
        await fetch(base + "/api/config");
        break;
      } catch {
        await wait(50);
      }
    }
    assert.equal(
      (await fetch(base + "/admin", { redirect: "manual" })).headers.get(
        "location",
      ),
      "/admin/login",
    );
    assert.equal(
      (
        await fetch(base + "/admin/sessions/not-a-session", {
          redirect: "manual",
        })
      ).status,
      302,
    );
    assert.equal(
      (
        await fetch(base + "/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
      ).status,
      401,
    );
    browser = await chromium.launch({
      headless: true,
      ...(existsSync("/usr/bin/google-chrome")
        ? { executablePath: "/usr/bin/google-chrome" }
        : {}),
      args: ["--no-sandbox"],
    });
    // Only checked-in application code and the explicit fixture below run in this UI test.
    const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        hasTouch: true,
        reducedMotion: "reduce",
      }),
      page = await context.newPage();
    let sha = "";
    try {
      sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {}
    const release = JSON.parse(await readFile("package.json", "utf8")).version;
    const header = page.locator("body .site-header");
    async function checkVersion() {
      assert.equal(await header.count(), 1);
      assert.equal(await header.locator(".brand").getAttribute("href"), "/");
      assert.ok(await header.locator(".site-event").isVisible());
      assert.ok(await header.evaluate((el) => el.scrollWidth <= el.clientWidth));
      const footer = page.locator("footer");
      await footer.waitFor();
      assert.equal((await footer.textContent()).trim(), "DjinnIA " + release + " · " + (sha ? "commit " + sha.slice(0, 7) : "commit inconnu"));
      assert.equal(await footer.locator("a").count(), 0);
      assert.ok(await footer.evaluate((el) => el.scrollWidth <= el.clientWidth));
    }
    async function checkAdminHeading() {
      const logout = page.getByRole("button", { name: "Déconnexion", exact: true });
      await header.getByRole("button", { name: "Déconnexion", exact: true }).waitFor();
      assert.equal(await logout.count(), 1);
      const button = await logout.boundingBox();
      const logo = await header.locator(".brand").boundingBox();
      assert.ok(button.x >= logo.x + logo.width);
      assert.ok(Math.abs(button.y + button.height / 2 - (logo.y + logo.height / 2)) <= 1);
      assert.equal(await page.locator("main").getByRole("button", { name: "Déconnexion" }).count(), 0);
      await checkVersion();
    }
    await page.goto(base);
    await checkVersion();
    assert.equal(await page.getByRole("link", { name: "Connexion", exact: true }).count(), 1);
    assert.equal(await header.getByRole("link", { name: "Connexion", exact: true }).count(), 1);
    assert.equal(await page.locator("input[type=password]").count(), 0);
    assert.equal(
      await page.getByRole("button", { name: "Déconnexion" }).count(),
      0,
    );
    await page.goto(base + "/admin");
    await page.waitForURL("**/admin/login");
    await checkVersion();
    await page.getByLabel("Mot de passe").fill("nav-admin-test");
    await page.getByRole("button", { name: "Connexion", exact: true }).click();
    await page.waitForURL("**/admin");
    await page.setViewportSize({ width: 390, height: 900 });
    await checkAdminHeading();
    await page.getByRole("button", { name: "Menu administration" }).click();
    await page.getByRole("link", { name: "Paramétrage" }).click();
    await page.getByRole("heading", { name: "Génis — Fournisseur IA" }).waitFor();
    assert.ok(await page.getByRole("radio", { name: "Mock" }).isChecked());
    const teamBudget = page.getByLabel("Plafond de dépenses par équipe (€)");
    assert.equal(Number(await teamBudget.inputValue()), 1);
    await teamBudget.fill("1.25");
    await page.getByRole("button", { name: "Enregistrer le plafond de dépenses" }).tap();
    await page.getByText("Plafond de dépenses enregistré.", { exact: true }).waitFor();
    const apply = page.getByRole("button", { name: "Appliquer" });
    const model = page.getByLabel("Modèle Ollama");
    const active = page.getByText("Actif · Local · qwen3.5:4b · Disponible", { exact: true });
    await page.getByRole("radio", { name: "Local" }).check();
    await model.waitFor();
    assert.equal(await apply.isDisabled(), true);
    await page.getByText("Actif · Mock · Disponible").waitFor();
    await model.selectOption("qwen3.5:4b");
    await apply.click();
    await active.waitFor();
    assert.ok(await page.locator(".generation-settings").evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.reload();
    await active.waitFor();
    assert.equal(Number(await teamBudget.inputValue()), 1.25);
    await model.waitFor();
    assert.equal(await model.inputValue(), "qwen3.5:4b");
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.ok(await page.locator(".generation-settings").evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.getByRole("radio", { name: "API" }).check();
    await page.getByText("Impossible de lister les modèles OpenAI.", { exact: false }).waitFor();
    assert.ok(await apply.isDisabled());
    await active.waitFor();
    inventoryAvailable = true;
    await page.getByRole("radio", { name: "Mock" }).check();
    await page.getByRole("radio", { name: "API" }).check();
    const openaiModel = page.getByLabel("Modèle OpenAI");
    await openaiModel.selectOption("gpt-5.5");
    await apply.click();
    await page.getByText("Actif · API · gpt-5.5 · Disponible", { exact: true }).waitFor();
    await page.reload();
    await openaiModel.waitFor();
    assert.equal(await openaiModel.inputValue(), "gpt-5.5");
    await page.getByRole("radio", { name: "Mock" }).check();
    await apply.click();
    await page.getByText("Actif · Mock · Disponible").waitFor();
    await page.goto(base + "/admin");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByText("IA en simulation. Aucun appel fournisseur.").waitFor();
    await page.getByRole("button", { name: "Créer un atelier" }).click();
    await page.getByLabel("Nom de l’atelier").fill("Atelier Cosmos");
    assert.equal(
      await page.getByLabel("Nombre de vœux par équipe").inputValue(),
      "10",
    );
    await page.getByLabel("Nombre de vœux par équipe").fill("2");
    await page.getByRole("button", { name: "Créer", exact: true }).click();
    await page.waitForURL("**/admin/sessions/*");
    const id = page.url().split("/").at(-1);
    const { code } = await (await context.request.get(base + "/api/admin/sessions/" + id)).json();
    const tab = (name) => page.getByRole("tab", { name, exact: true });
    await tab("Atelier").waitFor();
    assert.deepEqual(await page.getByRole("tab").allTextContents(), ["Atelier", "Préparer le jeu", "Équipes", "Grand final", "Consommation IA"]);
    await tab("Atelier").press("ArrowRight");
    await page.waitForURL("**?onglet=preparer");
    await page.getByRole("heading", { name: "Préparer le jeu" }).waitFor();
    assert.equal(await page.getByRole("tabpanel").count(), 1);
    await tab("Préparer le jeu").press("End");
    await page.getByRole("heading", { name: "Budget API" }).waitFor();
    await tab("Consommation IA").press("Home");
    await tab("Atelier").waitFor();
    const adminHeaders = { Origin: base, "X-Djinnia-Admin": "1" };
    assert.equal(
      (
        await context.request.post(base + "/api/sessions/" + id + "/publish", {
          headers: adminHeaders,
          data: {},
        })
      ).status(),
      409,
    );
    assert.equal(
      (await context.request.get(base + "/api/sessions/" + id)).status(),
      404,
    );
    assert.equal(
      (await context.request.get(base + "/session/" + id)).status(),
      404,
    );
    assert.equal(
      await page
        .getByRole("button", { name: "Publier", exact: true })
        .isDisabled(),
      true,
    );
    await tab("Préparer le jeu").click();
    await page
      .getByRole("button", { name: "Prévisualiser", exact: true })
      .click();
    await page.waitForFunction(() => !Array.from(document.querySelectorAll("button"))
      .find((button) => button.textContent === "Aller à la publication").disabled);
    await page.getByRole("button", { name: "Retour à la préparation" }).click();
    await page.getByTitle("Jeu interactif").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Aller à la publication" }).click();
    await page.getByRole("button", { name: "Publier", exact: true }).click();
    await page.getByRole("heading", { name: "QR atelier" }).waitFor();
    await page.getByRole("button", { name: "Projeter le QR code" }).click();
    const projected = page.getByRole("dialog").locator(".qr-projection img");
    const projectedBox = await projected.boundingBox();
    assert.ok(projectedBox.width >= 350 && projectedBox.height >= 350);
    await page
      .getByRole("dialog")
      .getByText("http://192.168.1.50:3490/" + code, { exact: true })
      .waitFor();
    await page.getByRole("button", { name: "Fermer la projection" }).click();
    await tab("Préparer le jeu").click();
    assert.equal(await page.getByRole("radio", { name: "Corriger", exact: true }).count(), 0);
    await page.getByRole("radio", { name: "Modifier le jeu", exact: true }).check();
    const modification = page.getByRole("group", { name: "Type de modification" });
    assert.ok(await modification.getByRole("radio", { name: "Améliorer" }).isChecked());
    await page.getByLabel("Évolution souhaitée").fill("Ajouter un niveau");
    await modification.getByRole("radio", { name: "Corriger" }).check();
    assert.equal(await page.getByLabel("Dysfonctionnement à corriger").inputValue(), "");
    await page.getByText("Décrivez ce qui se passe et le comportement attendu.").waitFor();
    await page.getByRole("radio", { name: "Créer avec DjinnIA" }).check();
    const draft = "Une idée !\n" + "x".repeat(20000);
    await page.getByLabel("Description du jeu").fill(draft);
    await tab("Équipes").click();
    await page.getByRole("heading", { name: "Équipes et créations" }).waitFor();
    assert.equal(await page.getByRole("tabpanel").count(), 1);
    assert.equal(await page.getByLabel("Description du jeu").isVisible(), false);
    await tab("Préparer le jeu").click();
    assert.equal(await page.getByLabel("Description du jeu").inputValue(), draft);
    await page.getByText("La description dépasse 20 000 caractères.").waitFor();
    assert.ok(await page.getByRole("button", { name: "Exaucer mon vœu" }).isDisabled());
    await page.getByRole("radio", { name: "Djinn R Style" }).check();
    await page.getByRole("button", { name: "Sélectionner ce jeu" }).waitFor();
    assert.equal(await page.getByLabel("Description du jeu").count(), 0);
    assert.equal(await page.getByLabel("Importer un fichier HTML").count(), 0);
    await page.getByRole("radio", { name: "Créer avec DjinnIA" }).check();
    assert.equal(await page.getByLabel("Description du jeu").inputValue(), draft);
    await page.getByLabel("Description du jeu").fill("Un djinn attrape des étoiles");
    await page.getByRole("button", { name: "Exaucer mon vœu", exact: true }).click();
    await page.getByText("Jeu créé avec DjinnIA", { exact: true }).waitFor({ timeout: 30000 });
    assert.equal(await page.getByRole("button", { name: "Aller à la publication" }).isDisabled(), true);
    await page.getByRole("button", { name: "Prévisualiser", exact: true }).click();
    await page.frameLocator('iframe[title="Jeu interactif"]').locator("#game").waitFor();
    await page.waitForFunction(() => !Array.from(document.querySelectorAll("button"))
      .find((button) => button.textContent === "Aller à la publication").disabled);
    // Imported fixed-size fixture replaces the selected demo, and needs its own preview.
    const html = `<!doctype html><html><head data-example="a > b"><style>body{margin:0;background:#123;color:white;width:960px;height:640px}button{position:absolute;left:820px;top:550px;width:120px;height:60px}</style></head><body><h1>Cosmos importé</h1><p id="score">0</p><p>Vies : <span id="lives">3</span></p><canvas id="scene" width="400" height="100"></canvas><button onclick="advance()">Jouer ici</button><script>const player={x:20,y:40,w:20,h:20},hazard={x:180,y:40,w:20,h:20},ctx=document.querySelector('#scene').getContext('2d');function draw(){ctx.clearRect(0,0,400,100);ctx.fillStyle='cyan';ctx.fillRect(player.x,player.y,player.w,player.h);ctx.fillStyle='gold';ctx.fillRect(hazard.x,hazard.y,hazard.w,hazard.h)}function advance(){document.querySelector('#score').textContent=Number(document.querySelector('#score').textContent)+1;player.x+=40;if(player.x<hazard.x+hazard.w&&player.x+player.w>hazard.x&&player.y<hazard.y+hazard.h&&player.y+player.h>hazard.y){document.querySelector('#lives').textContent=Number(document.querySelector('#lives').textContent)-1;player.x=20}draw()}draw();</script></body></html>`;
    await page.getByRole("radio", { name: "Importer un jeu HTML" }).check();
    assert.equal(await page.getByLabel("Description du jeu").count(), 0);
    await page.getByLabel("Importer un fichier HTML").setInputFiles({
      name: "cosmos.html",
      mimeType: "text/html",
      buffer: Buffer.from(html),
    });
    await page
      .getByText("cosmos.html", { exact: true })
      .waitFor({ timeout: 30000 });
    assert.equal(
      await page
        .getByRole("button", { name: "Aller à la publication" })
        .isDisabled(),
      true,
    );
    await page
      .getByRole("button", { name: "Prévisualiser", exact: true })
      .click();
    await page.getByRole("button", { name: "Aller à la publication" }).click();
    await page.getByRole("button", { name: "Publier", exact: true }).click();
    await page.waitForResponse(
      (r) => r.url().endsWith("/api/admin") && r.status() === 200,
    );
    await page.reload();
    await page.getByRole("button", { name: "Déconnexion" }).waitFor();
    assert.equal(await page.locator("input[type=password]").count(), 0);
    await page.goto(base + "/admin");
    await page
      .getByRole("link", { name: "Atelier Cosmos", exact: true })
      .waitFor();
    await page.getByText("Publié · 0 équipe(s)").waitFor();
    for (const width of [390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base + "/admin/sessions/" + id);
      await checkAdminHeading();
      await page
        .getByRole("button", { name: "Enregistrer le plafond" })
        .waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      assert.equal(
        await page.getByLabel("Adresse réseau du serveur").count(),
        0,
      );
      const field = await page
          .getByLabel("Nombre de vœux par équipe")
          .boundingBox(),
        save = await page
          .getByRole("button", { name: "Enregistrer le plafond" })
          .boundingBox();
      assert.ok(save.y >= field.y + field.height + 7);
      if (width === 390) {
        const burger = page.getByRole("button", {
          name: "Menu administration",
        });
        await burger.click();
        assert.equal(await burger.getAttribute("aria-expanded"), "true");
        await burger.press("Escape");
        assert.equal(await burger.getAttribute("aria-expanded"), "false");
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    // Existing QR links survive and participant screens have no admin commands, even with an admin cookie.
    await page.goto(base + "/?session=" + id);
    await page.waitForURL("**/session/" + id);
    await checkVersion();
    assert.equal(await page.getByLabel("Ton pseudonyme").count(), 0);
    await page.getByLabel("Nom de la nouvelle équipe").fill("Équipe Cosmos");
    await page.getByRole("button", { name: "Créer mon équipe" }).click();
    await page
      .getByRole("heading", { name: "Équipe Cosmos", exact: true })
      .first()
      .waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Déconnexion" }).count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "Publier", exact: true }).count(),
      0,
    );
    assert.equal(await page.locator(".count").count(), 0);
    const original = await page.evaluate(
      (id) => JSON.parse(localStorage.getItem("team:" + id)),
      id,
    );
    assert.equal(original.code, undefined);
    const originalApi = base + "/api/teams/" + original.id;
    const originalHeaders = { Authorization: "Bearer " + original.token };
    const shareURL = "http://192.168.1.50:3490/" + code;
    const workshopURL = base + "/" + code;
    const galleryURL = workshopURL + "/g";
    const qrURL = (team) => shareURL + "/e/" + team.code;
    const localURL = (qr) => base + new URL(qr).pathname;
    async function checkQR(button, url) {
      const expected = await QRCode.toDataURL(url, {
        width: 700, margin: 4, errorCorrectionLevel: "M",
      });
      assert.ok(await button.locator("img").evaluate(async (displayed, source) => {
        const reference = new Image();
        reference.src = source;
        await Promise.all([displayed.decode(), reference.decode()]);
        const canvas = document.createElement("canvas");
        canvas.width = reference.naturalWidth;
        canvas.height = reference.naturalHeight;
        const context = canvas.getContext("2d");
        context.drawImage(reference, 0, 0);
        const pixels = canvas.toDataURL();
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(displayed, 0, 0);
        return canvas.toDataURL() === pixels;
      }, expected), "Le QR code doit encoder " + url);
    }
    const galleryCard = (tab, name) => tab.locator(".gallery article").filter({
      has: tab.getByRole("heading", { name, exact: true }),
    });
    const publicSession = await (await context.request.get(base + "/api/sessions/" + id)).json();
    const originalLink = publicSession.teams.find(team => team.id === original.id);
    assert.equal(publicSession.shareURL, shareURL);
    assert.equal(await page.locator(".participant-banner time").getAttribute("datetime"), "2026-12-12");
    assert.equal(await page.getByRole("heading", { name: "Atelier Cosmos", exact: true }).count(), 1);
    const enlarge = page.getByRole("button", { name: "QR atelier", exact: true });
    await enlarge.waitFor();
    await checkQR(enlarge, shareURL);
    const ownQR = page.getByRole("button", { name: "QR équipe · Équipe Cosmos", exact: true });
    await checkQR(ownQR, qrURL(originalLink));
    const quitA = header.getByRole("button", { name: "Quitter l’équipe Équipe Cosmos", exact: true });
    for (const width of [390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const date = await page.locator(".participant-banner time").boundingBox();
      const title = await page.getByRole("heading", { name: "Atelier Cosmos", exact: true }).boundingBox();
      const quit = await quitA.boundingBox();
      assert.equal(await page.getByRole("button", { name: "Quitter l’équipe Équipe Cosmos", exact: true }).count(), 1);
      await checkVersion();
      assert.ok(date.y >= title.y + title.height && quit.y < title.y);
      const teamName = await page.locator(".current-team-header h2").boundingBox();
      const qr = await ownQR.boundingBox();
      assert.ok(qr.x >= teamName.x + teamName.width);
      const wishBox = await page.getByLabel("Quel est ton vœu ?").boundingBox();
      const gameBox = await page.getByRole("button", { name: "Jouer à la version actuelle" }).boundingBox();
      assert.ok(teamName.y < wishBox.y && wishBox.y + wishBox.height < gameBox.y);
      await ownQR.click();
      const dialog = page.getByRole("dialog", { name: "QR équipe · Équipe Cosmos" });
      assert.equal(await dialog.getByRole("link").getAttribute("href"), qrURL(originalLink));
      const large = await dialog.locator("img").boundingBox();
      assert.ok(large.width > qr.width && large.width <= width);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await dialog.getByRole("button", { name: "Fermer" }).click();
    }
    await page.setViewportSize({ width: 1280, height: 900 });

    assert.equal(await page.getByRole("button", { name: "Créer une autre équipe" }).count(), 0);
    await quitA.click();
    await page.getByRole("heading", { name: "Rejoindre une équipe existante" }).waitFor();
    assert.equal(await page.evaluate((id) => localStorage.getItem("team:" + id), id), null);
    await page.getByLabel("Nom de la nouvelle équipe").fill("En cours");
    const otherContext = await browser.newContext({
      viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "no-preference",
    });
    const otherPage = await otherContext.newPage();
    await otherPage.goto(base + "/session/" + id);
    await otherPage.getByRole("button", { name: "Rejoindre Équipe Cosmos" }).waitFor();
    assert.equal(await otherPage.getByRole("button", { name: "Déconnexion" }).count(), 0);
    await otherPage.getByLabel("Nom de la nouvelle équipe").fill("Équipe B");
    await otherPage.getByRole("button", { name: "Créer mon équipe" }).tap();
    await otherPage.locator(".main-game").getByRole("heading", { name: "Équipe B" }).waitFor();
    const otherTeam = await otherPage.evaluate((id) => JSON.parse(localStorage.getItem("team:" + id)), id);
    const updatedSession = await (await context.request.get(base + "/api/sessions/" + code)).json();
    const otherLink = updatedSession.teams.find(team => team.id === otherTeam.id);
    const visitor = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const guestPage = await visitor.newPage();
    await guestPage.goto(localURL(shareURL));
    await guestPage.getByRole("heading", { name: "Atelier Cosmos", exact: true }).waitFor();
    await guestPage.getByRole("link", { name: "Galerie des équipes" }).tap();
    await guestPage.waitForURL(galleryURL);
    for (const [team, name] of [[originalLink, "Équipe Cosmos"], [otherLink, "Équipe B"]]) {
      const card = galleryCard(guestPage, name);
      const qr = card.getByRole("button", { name: "QR équipe · " + name });
      await checkQR(qr, qrURL(team));
      await qr.tap();
      const projection = guestPage.getByRole("dialog", { name: "QR équipe · " + name });
      const destination = await projection.getByRole("link").getAttribute("href");
      assert.equal(destination, qrURL(team));
      await guestPage.goto(localURL(destination));
      await guestPage.getByRole("heading", { name, exact: true }).waitFor();
      assert.ok(await guestPage.getByRole("button", { name: "Rejoindre " + name }).isVisible());
      await guestPage.getByRole("link", { name: "Jouer", exact: true }).tap();
      const publicGame = guestPage.frameLocator("iframe");
      await publicGame.getByRole("button", { name: "Jouer ici" }).press("Enter");
      await publicGame.locator("#score").filter({ hasText: /^1$/ }).waitFor();
      assert.equal(await guestPage.getByLabel("Quel est ton vœu ?").count(), 0);
      await guestPage.getByRole("link", { name: "Retour à la fiche équipe" }).tap();
      await guestPage.waitForURL(localURL(destination));
      assert.equal(await guestPage.evaluate((id) => localStorage.getItem("team:" + id), id), null);
      await guestPage.getByRole("link", { name: "Galerie des équipes" }).tap();
      await guestPage.waitForURL(galleryURL);
    }
    assert.equal((await visitor.request.get(base + "/admin/sessions/" + id, { maxRedirects: 0 })).status(), 302);
    await guestPage.goto(localURL(qrURL(otherLink)));
    await guestPage.getByRole("button", { name: "Rejoindre Équipe B" }).tap();
    await guestPage.waitForURL(workshopURL + "#mon-equipe");
    await guestPage.getByRole("heading", { name: "Équipe B", exact: true }).waitFor();
    await guestPage.getByLabel("Quel est ton vœu ?").waitFor();
    await visitor.close();
    await otherPage.getByRole("button", { name: "Jouer à la version actuelle" }).tap();
    const fits = await otherPage.locator(".main-game .reveal-stars").evaluate((stars) => {
      for (const animation of stars.getAnimations()) animation.finish();
      return document.documentElement.scrollWidth <= innerWidth + 1;
    });
    assert.ok(fits, "l’animation de révélation tient dans l’écran mobile");
    await page.getByRole("button", { name: "Rejoindre Équipe B" }).waitFor({ timeout: 8000 });
    assert.equal(await page.getByLabel("Nom de la nouvelle équipe").inputValue(), "En cours");
    await page.getByRole("button", { name: "Actualiser les équipes" }).click();
    assert.equal(await page.getByLabel("Nom de la nouvelle équipe").inputValue(), "En cours");
    await page.getByRole("button", { name: "Rejoindre Équipe Cosmos" }).click();
    await page.locator(".main-game").getByRole("heading", { name: "Équipe Cosmos" }).waitFor();
    assert.equal(await page.locator("input[type=password]").count(), 0);
    assert.equal((await otherContext.request.get(base + "/api/admin")).status(), 401);
    await page.getByRole("button", { name: "Jouer à la version actuelle" }).click();
    const player = page.locator(".main-game .game-player");
    assert.ok((await player.locator("iframe").boundingBox()).height > 360);
    await player.getByLabel("Affichage").selectOption("fixed");
    await player.locator("iframe").waitFor();
    const game = player.frameLocator("iframe");
    await game.getByRole("heading", { name: "Cosmos importé" }).waitFor();
    // The async version label changes the iframe position.
    await player.getByRole("status").waitFor();
    await game.getByRole("button", { name: "Jouer ici" }).click();
    await game.locator("#score").filter({ hasText: "1" }).waitFor();
    assert.equal(await game.locator("#score").textContent(), "1");
    await player
      .getByRole("button", { name: "Plein écran", exact: true })
      .click();
    await page.waitForFunction(() => !!document.fullscreenElement);
    await player
      .getByRole("button", { name: "Quitter le plein écran" })
      .click();
    await page.waitForFunction(
      () =>
        !document.fullscreenElement && !document.querySelector(".is-immersive"),
    );
    // Denied/unsupported native API must use an immersive window, with Escape forwarded from the isolated game.
    await page.evaluate(() => {
      Element.prototype.requestFullscreen = () =>
        Promise.reject(Error("denied"));
    });
    await player
      .getByRole("button", { name: "Plein écran", exact: true })
      .click();
    await page.locator(".is-immersive").waitFor();
    await game.getByRole("button", { name: "Jouer ici" }).press("Escape");
    await page.waitForFunction(() => !document.querySelector(".is-immersive"));
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await wait(100);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await player
        .getByRole("button", { name: "Plein écran", exact: true })
        .click();
      await page.locator(".is-immersive").waitFor();
      const score = Number(await game.locator("#score").textContent());
      // Playwright's cross-frame locator boxes omit the CSS scale applied to the iframe.
      // Tap the real viewport position, then assert the game processed that touch.
      await wait(100);
      const frameBox = await player.locator("iframe").boundingBox();
      const internal = await game
        .getByRole("button", { name: "Jouer ici" })
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        });
      const design = await player
        .locator("iframe")
        .evaluate((el) => ({ width: el.clientWidth, height: el.clientHeight }));
      await page.touchscreen.tap(
        frameBox.x +
          ((internal.x + internal.width / 2) * frameBox.width) / design.width,
        frameBox.y +
          ((internal.y + internal.height / 2) * frameBox.height) /
            design.height,
      );
      await game
        .locator("#score")
        .filter({ hasText: new RegExp("^" + (score + 1) + "$") })
        .waitFor();
      assert.equal(
        Number(await game.locator("#score").textContent()),
        score + 1,
      );
      const bounds = await page.locator(".is-immersive").boundingBox();
      assert.equal(Math.round(bounds.width), viewport.width);
      assert.equal(Math.round(bounds.height), viewport.height);
      await player
        .getByRole("button", { name: "Quitter le plein écran" })
        .click();
    }
    // The first three actions do not collide; the fourth hits the logical canvas obstacle.
    assert.equal(await game.locator("#lives").textContent(), "3");
    await player
      .getByRole("button", { name: "Plein écran", exact: true })
      .click();
    await page.locator(".is-immersive").waitFor();
    await wait(100);
    const hitFrame = await player.locator("iframe").boundingBox(),
      hitRect = await game
        .getByRole("button", { name: "Jouer ici" })
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height };
        }),
      hitDesign = await player
        .locator("iframe")
        .evaluate((el) => ({ w: el.clientWidth, h: el.clientHeight }));
    await page.touchscreen.tap(
      hitFrame.x + ((hitRect.x + hitRect.w / 2) * hitFrame.width) / hitDesign.w,
      hitFrame.y +
        ((hitRect.y + hitRect.h / 2) * hitFrame.height) / hitDesign.h,
    );
    await game.locator("#lives").filter({ hasText: "2" }).waitFor();
    await player
      .getByRole("button", { name: "Quitter le plein écran" })
      .click();
    await page.setViewportSize({ width: 390, height: 844 });
    await player.getByRole("button", { name: "Recommencer" }).tap();
    await game.locator("#score").filter({ hasText: /^0$/ }).waitFor();
    await game.locator("#lives").filter({ hasText: /^3$/ }).waitFor();
    const draftWish = "Des planètes à explorer";
    await page.getByLabel("Quel est ton vœu ?").fill(draftWish);
    const stateA = await (await context.request.get(originalApi, { headers: originalHeaders })).json();
    await page.getByRole("link", { name: "Galerie des équipes" }).tap();
    await galleryCard(page, "Équipe Cosmos").getByText("Mon équipe", { exact: true }).waitFor();
    await galleryCard(page, "Équipe B").getByRole("link", { name: "Fiche de l’équipe" }).tap();
    await page.waitForURL(localURL(qrURL(otherLink)));
    await page.getByRole("link", { name: "Retour à mon équipe" }).waitFor();
    assert.equal(await page.getByRole("button", { name: /^Rejoindre/ }).count(), 0);
    assert.equal(await page.getByLabel("Quel est ton vœu ?").count(), 0);
    assert.equal(await page.getByRole("heading", { name: "Vos versions" }).count(), 0);
    assert.deepEqual(await page.evaluate((id) => JSON.parse(localStorage.getItem("team:" + id)), id), original);
    for (const action of ["wish", "restore"]) {
      assert.equal((await context.request.post(base + "/api/teams/" + otherTeam.id + "/" + action, {
        headers: { ...originalHeaders, Origin: base }, data: { wish: "Interdit", version: stateA.current },
      })).status(), 403);
    }
    await page.getByRole("link", { name: "Galerie des équipes" }).tap();
    await galleryCard(page, "Équipe B").getByRole("link", { name: "Jouer" }).tap();
    await page.waitForURL("**/play/*?from=gallery");
    await checkVersion();
    const borrowed = page.frameLocator("iframe");
    await borrowed.getByRole("button", { name: "Jouer ici" }).press("Enter");
    await borrowed.locator("#score").filter({ hasText: /^1$/ }).waitFor();
    await page.getByRole("button", { name: "Plein écran", exact: true }).tap();
    await page.getByRole("button", { name: "Recommencer" }).tap();
    await page.locator(".is-immersive").getByRole("link", { name: "Retour à la galerie" }).tap();
    await page.waitForURL(galleryURL);
    await galleryCard(page, "Équipe B").getByRole("link", { name: "Jouer" }).tap();
    await page.getByRole("link", { name: "Retour à mon équipe" }).tap();
    await page.waitForURL(workshopURL + "#mon-equipe");
    await page.locator(".main-game").getByRole("heading", { name: "Équipe Cosmos" }).waitFor();
    assert.equal(await page.getByLabel("Quel est ton vœu ?").inputValue(), draftWish);
    assert.deepEqual(await page.evaluate((id) => JSON.parse(localStorage.getItem("team:" + id)), id), original);
    assert.deepEqual(await (await context.request.get(originalApi, { headers: originalHeaders })).json(), stateA);
    // Invalid local credentials must return to joining, not trap the participant.
    await page.evaluate(
      ({ id, original }) =>
        localStorage.setItem(
          "team:" + id,
          JSON.stringify({ ...original, token: "invalid" }),
        ),
      { id, original },
    );
    await page.reload();
    await page.getByRole("button", { name: "Créer mon équipe" }).waitFor();
    await page
      .getByText("Votre ancienne équipe est indisponible.", { exact: false })
      .waitFor();
    await page.getByRole("button", { name: "Rejoindre Équipe Cosmos" }).click();
    await page.getByText("2/2 vœux restants", { exact: true }).waitFor();
    const wishField = page.getByLabel("Quel est ton vœu ?");
    const submitWish = page.getByRole("button", { name: "🧞 Exauce mon vœu !" });
    const openCurrent = page.getByRole("button", { name: "Jouer à la version actuelle" });
    const currentGame = page.locator("#current-game");
    const currentFrame = currentGame.frameLocator("iframe");
    await openCurrent.click();
    const gameButton = currentFrame.getByRole("button", { name: "Jouer ici" });
    assert.equal(await currentFrame.locator("head").getAttribute("data-example"), "a > b");
    await gameButton.press("Enter");
    await currentFrame.locator("#score").filter({ hasText: /^1$/ }).waitFor();
    await page.getByRole("button", { name: "Replier le jeu" }).click();
    assert.equal(await currentGame.isVisible(), false);
    await openCurrent.click();
    assert.equal(await currentFrame.locator("#score").textContent(), "1");
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
    const paste = async text => {
      await page.evaluate(value => navigator.clipboard.writeText(value), text);
      await wishField.focus();
      await page.keyboard.press(process.platform === "darwin" ? "Meta+v" : "Control+v");
    };
    await wishField.fill("");
    await paste("🧞".repeat(1001));
    const pasted = await wishField.inputValue();
    assert.equal(pasted.length, 2000);
    assert.match(pasted, /^(?:🧞){1000}$/u);
    await page.getByText("Limite atteinte", { exact: false }).waitFor();
    await wishField.fill("x".repeat(1999));
    await paste("🧞");
    assert.equal((await wishField.inputValue()).length, 1999);
    await wishField.fill("Une forêt magique\nL’aventure du Djinn 🧞");
    const refusedDraft = await wishField.inputValue();
    const rejectWish = route => route.fulfill({ status: 400, json: { error: "Le contexte du modèle est insuffisant." } });
    await page.route(originalApi + "/wish", rejectWish);
    await submitWish.click();
    await page.getByRole("alert").filter({ hasText: "Le contexte du modèle est insuffisant." }).waitFor();
    assert.equal(await wishField.inputValue(), refusedDraft);
    await page.unroute(originalApi + "/wish", rejectWish);
    await submitWish.click();
    await page.getByText("Votre nouveau jeu est en cours de création").waitFor();
    assert.equal(await openCurrent.getAttribute("aria-expanded"), "false");
    assert.equal(await currentGame.isVisible(), false);
    assert.equal(await submitWish.isDisabled(), true);
    await page.getByRole("button", { name: "Annuler le vœu" }).waitFor();
    await openCurrent.click();
    assert.equal(await currentFrame.locator("#score").textContent(), "1");
    await page.getByText("1/2 vœux restants", { exact: true }).waitFor();
    await page.getByRole("button", { name: /^V2/ }).waitFor({ timeout: 30000 });
    await page.getByText("Votre jeu est prêt !", { exact: false }).waitFor();
    await openCurrent.click();
    await currentFrame.locator("#score").filter({ hasText: /^0$/ }).waitFor();
    const releasePoll = Promise.withResolvers();
    const caughtPoll = Promise.withResolvers();
    const deliveredPoll = Promise.withResolvers();
    let held = false;
    await page.route(originalApi, async (route) => {
      if (route.request().method() !== "GET" || held) return route.continue();
      held = true;
      const response = await route.fetch();
      caughtPoll.resolve(await response.json());
      await releasePoll.promise;
      try {
        await route.fulfill({ response });
      } catch {
        // The newer refresh can abort this request.
      } finally {
        deliveredPoll.resolve();
      }
    });
    assert.equal((await caughtPoll.promise).quota.remaining, 1);
    await page.getByLabel("Quel est ton vœu ?").fill("De nouvelles étoiles");
    await page.getByRole("button", { name: "🧞 Exauce mon vœu !" }).click();
    await page.getByText("0/2 vœux restants", { exact: true }).waitFor();
    await page
      .getByText("Tous vos vœux ont été utilisés", { exact: true })
      .waitFor();
    assert.equal(
      await page.getByLabel("Quel est ton vœu ?").isDisabled(),
      true,
    );
    assert.equal(
      await page
        .getByRole("button", { name: "🧞 Exauce mon vœu !" })
        .isDisabled(),
      true,
    );
    await page.getByRole("button", { name: /^V3/ }).waitFor({ timeout: 30000 });
    assert.equal(
      await page.getByRole("button", { name: "Accepter", exact: true }).count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "Refuser", exact: true }).count(),
      0,
    );
    await page.getByText("Votre jeu est prêt !", { exact: false }).waitFor();
    function jobsInDatabase() {
      const db = new DatabaseSync(dir + "/db.sqlite", { readOnly: true });
      try {
        return db.prepare("SELECT id, kind, status, cost FROM jobs WHERE team=? ORDER BY rowid").all(original.id);
      } finally {
        db.close();
      }
    }
    const jobsBeforeRestore = jobsInDatabase();
    assert.deepEqual(jobsBeforeRestore.map(({ kind, status }) => [kind, status]), [["user", "done"], ["user", "done"]]);
    const originalState = async () => (await context.request.get(originalApi, { headers: originalHeaders })).json();
    const initialState = await originalState();
    const exhausted = { used: 2, limit: 2, remaining: 0 };
    assert.deepEqual(initialState.quota, exhausted);
    await page.getByRole("button", { name: /^V1/ }).click();
    await page.getByRole("button", { name: /^V1.*✓/ }).waitFor();
    await page.evaluate(() => {
      document.body.dataset.quotaRegressed = "false";
      new MutationObserver(() => {
        const quota = document.querySelector(".quota > p");
        if (quota?.textContent.includes("1/2 vœux restants"))
          document.body.dataset.quotaRegressed = "true";
      }).observe(document.querySelector(".quota"), { childList: true, subtree: true, characterData: true });
    });
    releasePoll.resolve();
    await deliveredPoll.promise;
    await wait(250);
    assert.equal(await page.locator("body").getAttribute("data-quota-regressed"), "false", "une ancienne réponse a rétabli un vœu à l’écran");
    const afterV1 = await originalState();
    assert.equal(afterV1.current, initialState.versions[0].id);
    assert.deepEqual(afterV1.quota, exhausted);
    await page.getByRole("button", { name: /^V3/ }).click();
    await page.getByRole("button", { name: /^V3.*✓/ }).waitFor();
    const afterV3 = await originalState();
    assert.equal(afterV3.current, initialState.versions[2].id);
    assert.deepEqual(afterV3.quota, exhausted);
    await page.reload();
    const unchangedQuota = page.getByText("0/2 vœux restants", { exact: true });
    await unchangedQuota.waitFor();
    await page.getByRole("button", { name: "Actualiser les équipes" }).click();
    await unchangedQuota.waitFor();
    await page.getByRole("link", { name: "Galerie des équipes" }).click();
    await galleryCard(page, "Équipe Cosmos").getByRole("link", { name: "Jouer" }).click();
    await header.getByRole("link", { name: "Retour à la galerie" }).click();
    await page.getByRole("link", { name: "Retour à mon équipe" }).click();
    await unchangedQuota.waitFor();
    const quotaBypass = await context.request.post(
      base + "/api/teams/" + original.id + "/wish",
      {
        headers: { ...adminHeaders, Authorization: "Bearer " + original.token },
        data: { wish: "Encore" },
      },
    );
    assert.equal(quotaBypass.status(), 429);
    assert.deepEqual(jobsInDatabase(), jobsBeforeRestore);
    await otherPage.getByText("2/2 vœux restants", { exact: true }).waitFor();
    assert.equal(await otherPage.getByRole("button", { name: /^V2/ }).count(), 0);
    assert.equal((await otherContext.request.post(base + "/api/teams/" + otherTeam.id + "/restore", {
      headers: { Authorization: "Bearer " + otherTeam.token, Origin: base },
      data: { version: afterV3.current },
    })).status(), 404);
    assert.equal(await page.getByRole("button", { name: "Rejoindre Équipe B" }).count(), 0);
    assert.equal(page.url(), workshopURL + "#mon-equipe");
    await quitA.click();
    await page.waitForURL(workshopURL);
    assert.equal(await page.evaluate((id) => localStorage.getItem("team:" + id), id), null);
    await page.getByRole("button", { name: "Rejoindre Équipe B" }).click();
    await page.locator(".main-game").getByRole("heading", { name: "Équipe B" }).waitFor();
    await page.getByText("2/2 vœux restants", { exact: true }).waitFor();
    await header.getByRole("button", { name: "Quitter l’équipe Équipe B", exact: true }).click();
    await page.getByRole("button", { name: "Rejoindre Équipe Cosmos" }).waitFor();
    assert.equal(await page.evaluate((id) => localStorage.getItem("team:" + id), id), null);
    assert.equal((await context.request.get(base + "/api/admin")).status(), 200);
    await page.getByRole("button", { name: "Rejoindre Équipe Cosmos" }).click();
    await unchangedQuota.waitFor();
    const adminPage = await context.newPage();
    await adminPage.goto(base + "/admin/sessions/" + id);
    await adminPage.getByLabel("Nombre de vœux par équipe").fill("3");
    await adminPage.getByRole("button", { name: "Enregistrer le plafond" }).click();
    await page.getByText("1/3 vœux restants", { exact: true }).waitFor();
    await page.getByLabel("Quel est ton vœu ?").fill("De nouvelles comètes");
    await page.getByRole("button", { name: "🧞 Exauce mon vœu !" }).click();
    await page.getByRole("button", { name: /^V4.*✓/ }).waitFor({ timeout: 30000 });
    await page.getByText("0/3 vœux restants", { exact: true }).waitFor();
    await otherPage.getByText("3/3 vœux restants", { exact: true }).waitFor();
    const bLink = localURL(qrURL(otherLink));
    const bProfile = await otherContext.newPage();
    await bProfile.goto(bLink);
    const bQR = bProfile.getByRole("button", { name: "QR équipe · Équipe B" });
    const bPlay = bProfile.getByRole("link", { name: "Jouer", exact: true });
    const oldVersion = await bPlay.getAttribute("href");
    await checkQR(bQR, qrURL(otherLink));
    await otherPage.getByLabel("Quel est ton vœu ?").fill("Des météorites");
    await otherPage.getByRole("button", { name: "🧞 Exauce mon vœu !" }).click();
    await otherPage.getByRole("button", { name: /^V2.*✓/ }).waitFor({ timeout: 30000 });
    await bProfile.waitForFunction((previous) => {
      const current = document.querySelector(".team-profile a[href^='/play/']")?.getAttribute("href");
      return current && current !== previous;
    }, oldVersion);
    assert.equal(bProfile.url(), bLink);
    await checkQR(bQR, qrURL(otherLink));
    const adminWorkshop = base + "/admin/sessions/" + id;
    await adminPage.getByRole("tab", { name: "Équipes", exact: true }).click();
    for (const [team, name] of [[originalLink, "Équipe Cosmos"], [otherLink, "Équipe B"]]) {
      const card = galleryCard(adminPage, name);
      await checkQR(card.getByRole("button", { name: "QR équipe · " + name }), qrURL(team));
      await card.getByRole("link", { name: "Jouer" }).click();
      await adminPage.waitForURL("**/play/*?from=admin-gallery");
      const preview = adminPage.frameLocator("iframe");
      await preview.getByRole("button", { name: "Jouer ici" }).press("Enter");
      await preview.locator("#score").filter({ hasText: /^1$/ }).waitFor();
      assert.equal(await adminPage.getByRole("link", { name: "Retour à mon équipe" }).count(), 0);
      if (team === otherLink) {
        await adminPage.getByRole("button", { name: "Plein écran", exact: true }).click();
        await adminPage.locator(".is-immersive").getByRole("link", { name: "Retour à l’administration" }).click();
      } else {
        await adminPage.locator("header").getByRole("link", { name: "Retour à l’administration" }).click();
      }
      await adminPage.waitForURL(adminWorkshop + "?onglet=equipes");
      assert.equal(await adminPage.getByRole("tab", { name: "Équipes", exact: true }).getAttribute("aria-selected"), "true");
    }
    await adminPage.close();
    assert.equal(await otherPage.getByRole("heading", { name: "Corriger mon jeu" }).count(), 0);
    assert.equal(await otherPage.getByLabel("Plafond de dépenses par équipe (€)").count(), 0);
    await otherContext.close();
    await page.goto(adminWorkshop + "?onglet=equipes");
    const managed = galleryCard(page, "Équipe Cosmos");
    await managed
      .getByRole("button", { name: "Archiver", exact: true })
      .click();
    assert.equal(await page.getByRole("dialog").locator("input").count(), 0);
    await page.getByRole("button", { name: "Confirmer", exact: true }).click();
    await managed.getByText("Équipe archivée", { exact: true }).waitFor();
    assert.equal((await context.request.get(localURL(qrURL(originalLink)))).status(), 404);
    assert.equal((await context.request.get(localURL(qrURL(otherLink)))).status(), 200);
    await page.goto(base + "/session/" + id);
    await page.getByRole("button", { name: "Créer mon équipe" }).waitFor();
    await page.goto(adminWorkshop + "?onglet=equipes");
    await managed.getByRole("button", { name: "Restaurer", exact: true }).click();
    await managed.getByRole("link", { name: "Jouer" }).waitFor();
    assert.equal((await context.request.get(localURL(qrURL(originalLink)))).status(), 200);
    await page.goto(base + "/admin");
    await page
      .locator(".session-list article")
      .getByRole("button", { name: "Archiver cet atelier", exact: true })
      .click();
    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    assert.equal(await page.locator(".session-list article").count(), 1);
    await page
      .locator(".session-list article")
      .getByRole("button", { name: "Archiver cet atelier", exact: true })
      .click();
    await page.getByRole("button", { name: "Confirmer", exact: true }).click();
    await page.waitForFunction(
      () => !document.querySelector(".session-list article"),
    );
    for (const url of [workshopURL, galleryURL, localURL(qrURL(originalLink)), localURL(qrURL(otherLink))])
      assert.equal((await context.request.get(url)).status(), 404);
    assert.equal(
      await page.getByLabel("Afficher les ateliers archivés").count(),
      0,
    );
    if (
      await page
        .getByRole("button", { name: "Menu administration" })
        .isVisible()
    )
      await page.getByRole("button", { name: "Menu administration" }).click();
    await page.getByRole("link", { name: "Archives", exact: true }).click();
    await page.waitForURL("**/admin/archives");
    await checkAdminHeading();
    assert.equal(
      await page.getByRole("button", { name: "Créer un atelier" }).count(),
      0,
    );
    await page
      .locator(".session-list article")
      .getByRole("button", { name: "Restaurer", exact: true })
      .click();
    await page.getByText("Aucun atelier archivé.", { exact: true }).waitFor();
    const returnURL = adminWorkshop + "?onglet=grand-final";
    await page.goto(returnURL);
    const brief = page.getByLabel("Consigne du Grand final");
    await brief.fill("Brouillon Casablanca à retrouver");
    const db = new DatabaseSync(dir + "/db.sqlite");
    try {
      const soon = Date.now() + 120000;
      db.prepare("UPDATE admin_sessions SET expires=?").run(soon);
      await page.reload();
      await page.getByText(/Votre session animateur arrive à expiration/).waitFor();
      assert.equal(await brief.inputValue(), "Brouillon Casablanca à retrouver");
      const renewed = page.waitForResponse(response => response.url().endsWith("/api/admin/session/renew"));
      // On macOS, the End key can move the caret to the beginning instead of
      // the end of a textarea. Position it explicitly before real typing.
      await brief.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
      await brief.pressSequentially(" !");
      assert.equal((await renewed).status(), 200);
      assert.ok(db.prepare("SELECT expires FROM admin_sessions").get().expires > soon);
      db.prepare("UPDATE admin_sessions SET expires=0").run();
      await page.reload();
      await page.waitForURL(url => url.pathname === "/admin/login");
      await page.getByLabel("Mot de passe").fill("nav-admin-test");
      await page.getByRole("button", { name: "Connexion", exact: true }).click();
      await page.waitForURL(returnURL);
      await brief.waitFor();
      assert.equal(await brief.inputValue(), "Brouillon Casablanca à retrouver !");
      assert.ok(!(await page.evaluate(() => JSON.stringify(sessionStorage))).includes("nav-admin-test"));
    } finally {
      db.close();
    }
    await page.goto(base + "/admin");
    await page.getByRole("button", { name: "Déconnexion" }).click();
    await page.waitForURL(base + "/");
    assert.equal(
      (await context.request.get(base + "/api/admin")).status(),
      401,
    );
    await page.goto(base + "/admin/archives");
    await page.waitForURL(url => url.pathname === "/admin/login");
    assert.equal(
      (await context.request.get(base + "/api/teams/not-found")).status(),
      403,
    );
  } finally {
    await browser?.close();
    server.kill();
    await new Promise((r) => server.once("exit", r));
    await new Promise((r) => ollama.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});
