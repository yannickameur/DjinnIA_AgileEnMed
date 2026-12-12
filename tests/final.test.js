import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { maxHtmlBytes } from "../server/prompts.js";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { alignment } from "./merged-game-fixture.js";

const document = (content) => "<!doctype html><html><head><meta charset=utf-8></head><body>" + content + "</body></html>";
const red = document(`<h1>Aligner quatre · victoires</h1>
  <button id="move">Jouer colonne 1</button><output id="board"></output><p>Victoires <output id="wins">0</output></p>
  <script>let count=0; move.onclick=()=>{ if(count===4)return; board.textContent+='🔴'; if(++count===4) wins.textContent=1; };</script>
  <!-- ${"R".repeat(80000)} -->`);
const blue = document(`<h1>Aligner quatre · difficulté</h1>
  <label>Difficulté <select id="difficulty"><option>Facile</option><option>Difficile</option></select></label>
  <button id="move">Jouer colonne 2</button><output id="board"></output>
  <script>move.onclick=()=>{ board.textContent = difficulty.value==='Difficile' ? '🔵 🟡' : '🔵'; };</script>
  <!-- ${"B".repeat(82000)} -->`);
const stars = document('<h1>Chasse aux étoiles</h1><button id="star">Attraper une étoile</button><output id="score">0</output><script>star.onclick=()=>score.textContent=Number(score.textContent)+1;</script>');
const commonGame = alignment();
const cartoonGame = alignment({ cartoon: true });
const removalGame = alignment({ removal: true });
const integrated = alignment({ cartoon: true, removal: true, title: "Pions en alliance" });
const corrected = alignment({ cartoon: true, removal: true, title: "Pions en alliance · édition finale" });
const fusionWish = "Réunis les règles et effets en un seul jeu.";
const adventure = document(`
  <h1>Aventure Casablanca</h1><p>Niveau <output id="level">1</output></p>
  <p>Score <output id="score">0</output> · Cœurs <output id="hearts">3</output></p>
  <p id="power">Pouvoir à gagner</p>
  <button id="point">Attraper une étoile</button><button id="boost" disabled>Utiliser le pouvoir</button>
  <p id="credits" hidden>Agile En Med Casablanca · Équipe Rouge · Équipe Bleue · Animation par l’animateur de l’atelier</p>
  <style>@keyframes credits{from{transform:translateY(1rem)}to{transform:translateY(0)}}#credits:not([hidden]){animation:credits 3s}</style>
  <script>
    let score=0, level=1, hearts=3, entry=0, power=false;
    function add(points){
      score+=points;
      document.querySelector('#score').value=score;
      if(score<entry+2)return;
      power=true;
      document.querySelector('#power').textContent='Pouvoir disponible';
      if(level===1){
        entry=score;
        document.querySelector('#level').value=++level;
        document.querySelector('#hearts').value=++hearts;
        boost.disabled=false;
      }else{
        const victory=document.createElement('h2');
        victory.textContent='Victoire ! Score final : '+score;
        document.body.append(victory);
        point.disabled=boost.disabled=true;
        credits.hidden=false;
      }
    }
    point.onclick=()=>add(1);
    boost.onclick=()=>{if(power)add(1)};
  </script>`);

async function checkIntegrated(adventure) {
  await adventure.getByRole("heading", { name: "Pions en alliance" }).waitFor();
  assert.equal(await adventure.getByRole("button", { name: "Niveau suivant" }).count(), 0);
  await adventure.getByText("Créé avec Équipe Rouge · Équipe Bleue").waitFor();
  await adventure.getByRole("button", { name: "Jouer au jeu fusionné" }).click();
  const game = adventure.frameLocator('iframe[title="Jeu fusionné"]');
  const column = n => game.getByRole("button", { name: "Colonne " + n });
  const turn = text => game.getByRole("status").filter({ hasText: text }).waitFor();
  const cell = (row, col) => game.locator("#cell-" + row + "-" + col);
  const reset = game.getByRole("button", { name: "Réinitialiser" });
  const remove = game.getByRole("button", { name: "Retirer le premier rouge" });
  await column(1).click();
  await turn("Tour ordinateur");
  assert.ok(await column(2).isDisabled());
  assert.equal(await cell(0, 0).textContent(), "🔴");
  assert.ok(await cell(0, 0).evaluate(node =>
    node.getAnimations().some(animation => animation.animationName === "cartoon" &&
      animation.effect.getKeyframes().some(frame => frame.transform?.includes("translateY")))));
  await turn("Tour joueur");
  assert.equal(await cell(0, 3).textContent(), "🟡");
  await column(1).click();
  await turn("Tour joueur");
  assert.equal(await cell(1, 0).textContent(), "🔴");
  await remove.click();
  assert.equal(await cell(0, 0).textContent(), "🔴");
  assert.equal(await cell(1, 0).textContent(), "·");
  assert.equal(await cell(1, 3).textContent(), "🟡");
  assert.ok(await remove.isDisabled());
  await reset.click();
  assert.equal(await cell(0, 0).textContent(), "·");
  assert.equal(await cell(0, 3).textContent(), "·");
  for (let move = 0; move < 3; move++) {
    await column(1).click();
    await turn("Tour joueur");
  }
  await column(1).click();
  await turn("Victoire rouge");
  assert.ok(await column(2).isDisabled());
  await reset.click();
  for (const n of [1, 2, 1, 2]) await column(n).click();
  await turn("Victoire jaune");
  await reset.click();
  await turn("Tour joueur");
  assert.equal(await cell(0, 0).textContent(), "·");
}

test("Grand final : ordre, jeux interactifs, narration, révisions et téléchargement hors ligne", async () => {
  const data = await mkdtemp(join(tmpdir(), "djinnia-final-"));
  const adminSecret = "admin-final-test-only";
  const apiKey = "openai-final-test-only";
  const base = "http://localhost:3910", games = "http://localhost:3911";
  const headers = { Origin: base, "X-Djinnia-Admin": "1" };
  const requests = [];
  let logs = "";
  const narrated = Promise.withResolvers(), release = Promise.withResolvers();
  const interrupted = Promise.withResolvers(), releaseInterrupted = Promise.withResolvers();
  const provider = createServer(async (q, r) => {
    r.setHeader("Content-Type", "application/json");
    if (q.url === "/v1/models")
      return r.end(JSON.stringify({ data: [{ id: "gpt-5.4-mini" }, { id: "gpt-5.4" }, { id: "gpt-5.5" }] }));
    if (q.url !== "/v1/responses") return r.writeHead(404).end("{}");
    const chunks = [];
    for await (const chunk of q) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    requests.push(body);
    const { wish, requireFusion } = JSON.parse(body.input);
    if (wish === "Rejet du fournisseur") {
      r.setHeader("x-request-id", "req_0123456789abcdef");
      return r.writeHead(400).end(JSON.stringify({ error: {
        code: "invalid_value", param: "text.format", message: "Informations privées " + apiKey,
      } }));
    }
    const attempt = requests.length;
    if (attempt === 1) {
      narrated.resolve(body);
      await release.promise;
    }
    if (attempt === 3) {
      interrupted.resolve();
      await releaseInterrupted.promise;
    }
    const output = requireFusion && wish.startsWith("Fais un seul jeu")
      ? JSON.stringify({ status: "merged", title: "Aventure Casablanca", html: adventure, reason: "" })
      : wish === fusionWish || wish === "Change le titre"
      ? JSON.stringify({ status: "merged", title: wish === fusionWish ? "Pions en alliance" : "Pions en alliance · édition finale", html: wish === fusionWish ? integrated : corrected, reason: "" })
      : wish === "Jeux incompatibles"
      ? JSON.stringify({ status: "incompatible", title: "", html: "", reason: "Les règles de victoire sont incompatibles." })
      : attempt === 1 || ["Succession renvoyée par erreur", "Raconte la traversée"].includes(wish) ? JSON.stringify({ status: "sequence",
      title: "L’Odyssée des alliances", intro: "Monte à bord de la navette.", end: "L’alliance est scellée.",
      theme: "aurore", transitions: ["Continue ton voyage vers l’équipe Bleue."],
    }) : "<html><body>Réponse invalide</body></html>";
    r.end(JSON.stringify({
      status: "completed", usage: { input_tokens: 100, output_tokens: 200, input_tokens_details: { cached_tokens: 32 } },
      output: [{ type: "message", content: [{ type: "output_text", text: output }] }],
    }));
  });
  await new Promise(resolve => provider.listen(0, "127.0.0.1", resolve));
  let server, ended, browser, db;
  async function start() {
    server = spawn(process.execPath, ["server/index.js"], { stdio: ["ignore", "pipe", "ignore"], env: {
      ...process.env, NODE_ENV: "test", PORT: "3910", GAME_PORT: "3911", APP_ORIGIN: base, GAME_ORIGIN: games,
      DB_PATH: join(data, "test.sqlite"), ADMIN_SECRET: adminSecret, OPENAI_API_KEY: apiKey,
      TEST_PROVIDER_URL: "http://127.0.0.1:" + provider.address().port + "/v1",
      BUDGET_EUR: ".65", OPENAI_EUR_PER_USD: "1", OPENAI_MODEL: "gpt-5.4-mini",
      INPUT_EUR_PER_MILLION: ".75", OUTPUT_EUR_PER_MILLION: "4.5", OPENAI_CONTEXT_TOKENS: "262144",
      PUBLIC_APP_URL: "http://192.168.1.50:3910",
    } });
    server.stdout.on("data", chunk => { logs += chunk; });
    ended = once(server, "exit");
    for (let attempt = 0; attempt < 100; attempt++) {
      if ((await fetch(base + "/api/config").catch(() => null))?.ok) return;
      await delay(50);
    }
    assert.fail("Le serveur n’a pas démarré.");
  }
  async function stop() {
    server.kill();
    await ended;
  }
  async function play(adventure, redAction, blueAction, input = "click") {
    await adventure.getByRole("button", { name: "Commencer l’aventure" })[input]();
    await adventure.getByRole("heading", { name: "Équipe Rouge", exact: true }).waitFor();
    await redAction(adventure.frameLocator("iframe"), input);
    await adventure.getByRole("button", { name: "Rejouer ce niveau" })[input]();
    await adventure.frameLocator("iframe").locator("#wins").filter({ hasText: /^0$/ }).waitFor();
    await adventure.getByRole("button", { name: "Niveau suivant" })[input]();
    await adventure.getByRole("heading", { name: "Prochain niveau · Équipe Bleue" }).waitFor();
    await adventure.getByRole("button", { name: "Jouer ce niveau" })[input]();
    await blueAction(adventure.frameLocator("iframe"), input);
    await adventure.getByRole("button", { name: "Voir la conclusion" })[input]();
    await adventure.getByRole("heading", { name: "Conclusion" }).waitFor();
    await adventure.getByRole("button", { name: "Recommencer l’aventure" })[input]();
    await adventure.getByRole("button", { name: "Commencer l’aventure" }).waitFor();
  }
  const playRed = async (frame, input) => {
    for (let move = 0; move < 4; move++) await frame.getByRole("button", { name: "Jouer colonne 1" })[input]();
    assert.equal(await frame.locator("#wins").textContent(), "1");
  };
  const playBlue = async (frame, input) => {
    await frame.getByLabel("Difficulté").selectOption("Difficile");
    await frame.getByRole("button", { name: "Jouer colonne 2" })[input]();
    assert.equal(await frame.locator("#board").textContent(), "🔵 🟡");
  };
  try {
    await start();
    browser = await chromium.launch({
      ...(existsSync("/usr/bin/google-chrome") ? { executablePath: "/usr/bin/google-chrome" } : {}),
      args: ["--no-sandbox"],
    });
    const admin = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const request = (path, body) => body === undefined ? admin.request.get(base + "/api" + path)
      : admin.request.post(base + "/api" + path, { headers, data: body });
    const ok = async (path, body) => {
      const response = await request(path, body);
      assert.ok(response.ok(), path + " " + response.status() + " " + (response.ok() ? "" : await response.text()));
      return response.json();
    };
    await ok("/admin/login", { secret: adminSecret });
    const { id, code } = await ok("/sessions", { name: "Casablanca · Recette" });
    db = new DatabaseSync(join(data, "test.sqlite"));
    // Publish a fixture through SQLite. This test covers the final, not the initial preparation.
    db.prepare("UPDATE sessions SET published=1 WHERE id=?").run(id);
    const session = "/sessions/" + id, workshop = "/session/" + id;
    const final = "/admin" + session + "/grand-final";
    const download = workshop + "/grand-final/telecharger";
    const createTeam = name => ok(session + "/teams", { name });
    const a = await createTeam("Équipe Rouge"), b = await createTeam("Équipe Bleue");
    const version = db.prepare("SELECT current FROM teams WHERE id=?");
    const av = version.get(a.id).current, bv = version.get(b.id).current;
    const setHtml = db.prepare("UPDATE versions SET html=?,wish=? WHERE id=?");
    setHtml.run(red, "Compteur de victoires", av);
    setHtml.run(blue, "Niveaux de difficulté", bv);
    db.prepare("INSERT INTO versions VALUES(?,?,?,?)").run("fixture-stars", b.id, stars, "Une chasse aux étoiles");
    const levels = [{ team: a.id, version: av }, { team: b.id, version: bv }];
    const state = () => ok(final);
    async function completed(expected = "done") {
      for (let n = 0; n < 200; n++) {
        const value = await state();
        if (["done", "error"].includes(value.job?.status)) {
          assert.equal(value.job.status, expected, value.job.error);
          return value;
        }
        await delay(100);
      }
      assert.fail("Assemblage non terminé");
    }
    assert.equal((await fetch(base + "/api" + final)).status, 401);
    assert.equal((await request(final, { levels: [] })).status(), 400);
    assert.equal((await fetch(base + download)).status, 404);
    const page = await admin.newPage();
    const finalTabURL = base + "/admin" + session + "?onglet=grand-final";
    const tab = name => page.getByRole("tab", { name, exact: true });
    await page.goto(finalTabURL);
    const section = page.getByRole("region", { name: "Grand final" });
    assert.ok(await section.getByRole("button", { name: "Assembler les jeux" }).isDisabled());
    await section.getByRole("button", { name: "Aperçu de Équipe Rouge" }).tap();
    await section.frameLocator("iframe").getByRole("heading", { name: "Aligner quatre · victoires" }).waitFor();
    await section.getByLabel("Équipe Bleue · V1").check();
    await section.getByLabel("Équipe Rouge · V1").check();
    await section.getByRole("button", { name: "Monter Équipe Rouge" }).tap();
    const mockWish = "Finissez votre aventure spatiale en alliance. " + "x".repeat(680);
    await section.getByLabel("Consigne du Grand final").fill(mockWish);
    await tab("Atelier").tap();
    await tab("Grand final").tap();
    assert.equal(await section.getByLabel("Consigne du Grand final").inputValue(), mockWish);
    assert.ok(await section.getByLabel("Équipe Rouge · V1").isChecked());
    assert.equal(await page.getByRole("tabpanel").count(), 1);
    const submitted = page.waitForResponse(response => response.url().endsWith(final) && response.request().method() === "POST");
    await section.getByRole("button", { name: "Assembler les jeux" }).tap();
    const submission = await submitted;
    assert.equal(submission.status(), 202, await submission.text());
    await completed();
    await section.getByRole("heading", { name: /Brouillon · La traversée/ }).waitFor();
    const original = (await state()).state.draft;
    assert.equal((await fetch(base + download)).status, 404);
    assert.equal((await request(final + "/publish", { revision: original })).status(), 409);
    await section.getByRole("button", { name: "Prévisualiser le Grand final" }).tap();
    const dialog = page.getByRole("dialog", { name: "Prévisualisation du Grand final" });
    await play(dialog.frameLocator("iframe"), playRed, playBlue);
    await dialog.getByRole("button", { name: "Valider la prévisualisation" }).tap();
    await section.getByRole("button", { name: "Publier le Grand final" }).tap();
    await section.getByText("Le grand final est disponible").waitFor();
    await section.getByRole("link", { name: "Le grand final est disponible" }).tap();
    await page.getByRole("link", { name: "Retour à l’administration" }).tap();
    await page.waitForURL(finalTabURL);
    await tab("Atelier").tap();
    await page.getByRole("button", { name: "Projeter le QR code" }).tap();
    const qrDestination = await page.getByRole("dialog").getByRole("link").getAttribute("href");
    assert.equal(qrDestination, "http://192.168.1.50:3910/" + code);
    await page.getByRole("button", { name: "Fermer la projection" }).tap();
    await tab("Grand final").tap();

    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, acceptDownloads: true });
    const visitor = await mobile.newPage();
    // Reach the QR's path using the local host of the test server.
    await visitor.goto(base + new URL(qrDestination).pathname);
    const announcement = tab => tab.getByRole("region", { name: "Le grand final est disponible" });
    await announcement(visitor).getByText("La traversée des mondes", { exact: true }).waitFor();
    assert.equal(await visitor.evaluate(id => localStorage.getItem("team:" + id), id), null);
    const saved = visitor.waitForEvent("download");
    await announcement(visitor).getByRole("link", { name: "Télécharger le jeu" }).tap();
    const file = await saved;
    assert.equal(file.suggestedFilename(), "grand-final-la-traversee-des-mondes.html");
    const local = join(data, file.suggestedFilename());
    await file.saveAs(local);
    const contents = await readFile(local, "utf8");
    const publishedHtml = db.prepare("SELECT html FROM final_revisions WHERE id=?");
    assert.equal(contents, publishedHtml.get(original).html);
    assert.ok(Buffer.byteLength(contents) > 150000);
    function checkPrivate(html) {
      for (const value of [id, av, bv, a.id, b.id, a.token, b.token, apiKey, adminSecret, "/api/", "localhost"])
        assert.ok(!html.includes(value));
    }
    checkPrivate(contents);
    await announcement(visitor).getByRole("link", { name: "Jouer au Grand final" }).tap();
    await play(visitor.frameLocator("iframe"), playRed, playBlue, "tap");
    await visitor.getByRole("link", { name: "Retour à l’atelier" }).tap();
    await visitor.getByRole("link", { name: "Galerie des équipes" }).tap();
    await visitor.setViewportSize({ width: 844, height: 390 });
    await announcement(visitor).getByRole("link", { name: "Jouer au Grand final" }).tap();
    await play(visitor.frameLocator("iframe"), playRed, playBlue, "tap");
    assert.ok(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await visitor.getByRole("link", { name: "Retour à la galerie" }).tap();
    await visitor.waitForURL(base + "/" + code + "/g");
    assert.equal(await visitor.evaluate(id => localStorage.getItem("team:" + id), id), null);

    const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, acceptDownloads: true });
    const member = await memberContext.newPage();
    await member.goto(base + workshop);
    await member.getByRole("button", { name: "Rejoindre Équipe Rouge" }).tap();
    const quota = member.getByText(/vœux restants/).first();
    await quota.waitFor();
    const quotaText = await quota.textContent();
    const teamState = async () => (await memberContext.request.get(base + "/api/teams/" + a.id, {
      headers: { Authorization: "Bearer " + a.token },
    })).json();
    const beforePlay = await teamState();
    assert.ok(beforePlay.quota);
    const memberDownload = member.waitForEvent("download");
    await announcement(member).getByRole("link", { name: "Télécharger le jeu" }).tap();
    assert.equal((await memberDownload).suggestedFilename(), file.suggestedFilename());
    await announcement(member).getByRole("link", { name: "Jouer au Grand final" }).tap();
    await member.waitForURL(base + "/" + code + "/f");
    const memberGame = member.frameLocator("iframe");
    await memberGame.getByRole("button", { name: "Commencer l’aventure" }).click();
    await playRed(memberGame.frameLocator("iframe"), "click");
    await member.getByRole("link", { name: "Retour à l’atelier" }).tap();
    await member.getByRole("heading", { name: "Équipe Rouge", exact: true }).waitFor();
    assert.equal(await quota.textContent(), quotaText);
    assert.deepEqual(await teamState(), beforePlay);
    assert.equal(await member.evaluate(id => JSON.parse(localStorage.getItem("team:" + id)).id, id), a.id);
    await memberContext.close();

    const offline = await browser.newContext({ offline: true, viewport: { width: 390, height: 844 }, hasTouch: true });
    const localPage = await offline.newPage();
    const remote = [];
    localPage.on("request", request => { if (/^https?:/.test(request.url())) remote.push(request.url()); });
    await localPage.goto(pathToFileURL(local).href);
    const embedded = JSON.parse(await localPage.locator("#adventure").textContent()).levels;
    assert.equal(await localPage.locator("#narration").textContent(), "Votre mission. " + mockWish);
    for (const level of embedded) checkPrivate(Buffer.from(level.document, "base64").toString("utf8"));
    await play(localPage, playRed, playBlue, "tap");
    assert.deepEqual(remote, []);
    await offline.close();

    await ok("/admin/settings", { mode: "real" });
    assert.equal((await request(final, { levels, model: "gpt-5.5" })).status(), 402);
    assert.equal(requests.length, 0);
    await ok(final, { revision: original, wish: "Révise la narration", model: "gpt-5.4" });
    const payload = JSON.parse((await narrated.promise).input);
    assert.equal(await (await fetch(base + download)).text(), contents);
    await page.reload();
    await page.waitForURL(finalTabURL);
    await tab("Grand final").getByText("En cours").waitFor();
    assert.equal(await tab("Grand final").getAttribute("aria-selected"), "true");
    await tab("Consommation IA").tap();
    await tab("Grand final").getByText("En cours").waitFor();
    assert.deepEqual(payload.levels, [
      { name: "Équipe Rouge", summary: "Compteur de victoires" },
      { name: "Équipe Bleue", summary: "Niveaux de difficulté" },
    ]);
    assert.equal(payload.base, undefined);
    assert.equal(payload.sources, undefined);
    assert.ok(payload.previous.title);
    const restored = await admin.request.post(base + "/api/teams/" + b.id + "/restore", {
      headers: { ...headers, Authorization: "Bearer " + b.token }, data: { version: "fixture-stars" },
    });
    assert.equal(restored.status(), 200);
    release.resolve();
    const revised = await completed();
    await tab("Grand final").tap();
    await section.getByRole("heading", { name: /L’Odyssée des alliances/ }).waitFor();
    const revision = revised.state.draft;
    assert.notEqual(revision, original);
    assert.equal(revised.state.published, original);
    assert.notEqual(publishedHtml.get(revision).html, contents);
    assert.equal(await (await fetch(base + download)).text(), contents);
    assert.equal(revised.revisions[0].levels[1].version, bv);
    assert.equal(revised.revisions[0].title, "L’Odyssée des alliances");
    assert.equal(revised.job.metrics.calls, 1);
    assert.equal(revised.job.metrics.attempts[0].model, "gpt-5.4");
    assert.ok(Math.abs(revised.job.metrics.estimatedCost - 0.003178) < 1e-10);
    assert.equal(requests[0].max_output_tokens, 4000);
    assert.equal(requests[0].text.format.type, "json_schema");
    assert.ok(requests[0].text.format.strict);
    await ok(final, { revision, wish: "Réponse illisible" });
    const malformed = await completed("error");
    assert.equal(malformed.state.draft, revision);
    assert.match(malformed.job.error, /réponse IA est mal formée/);
    assert.equal(requests.length, 2);
    await ok(final, { revision, wish: "Interrompre cette génération" });
    await interrupted.promise;
    await stop();
    releaseInterrupted.resolve();
    await start();
    const afterRestart = await state();
    assert.equal(afterRestart.state.draft, revision);
    assert.equal(afterRestart.state.published, original);
    assert.equal(afterRestart.job.status, "error");
    assert.match(afterRestart.job.error, /Redémarrage/);
    await ok(final, { revision, wish: "Rejet du fournisseur" });
    const rejected = await completed("error");
    assert.match(rejected.job.error, /OpenAI a rejeté la requête \(HTTP 400\)/);
    assert.equal(rejected.state.draft, revision);
    assert.equal(rejected.state.published, original);
    assert.equal(rejected.job.metrics.estimatedCost, null);
    assert.ok(rejected.job.metrics.reservedCost > 0 && rejected.job.metrics.elapsed >= 0);
    assert.match(logs, /"httpStatus":400,"apiCode":"invalid_value","parameter":"text.format","requestId":"req_0123456789abcdef"/);
    assert.ok(!logs.includes(apiKey));
    await page.reload();
    await section.getByText("Dernier assemblage · Échec", { exact: true }).waitFor();
    assert.equal(await section.getByText(/OpenAI a rejeté la requête/).isVisible(), false);
    await section.getByText("Dernier assemblage · Échec", { exact: true }).tap();
    await section.getByText(/OpenAI a rejeté la requête/).waitFor();
    await section.getByText(/Montant réservé avant appel/).filter({ visible: true }).waitFor();
    await ok("/admin/settings", { mode: "mock" });
    assert.equal((await request(final, { levels })).status(), 409);
    await ok(final, { levels: [levels[0], { team: b.id, version: "fixture-stars" }] });
    const mixed = await completed();
    const mixedRevision = mixed.state.draft;
    await ok(final + "/preview", { revision: mixedRevision });
    await ok(final + "/publish", { revision: mixedRevision });
    await visitor.goto(base + workshop + "/grand-final");
    await play(visitor.frameLocator("iframe"), playRed, async frame => {
      await frame.getByRole("button", { name: "Attraper une étoile" }).click();
      assert.equal(await frame.locator("#score").textContent(), "1");
    });

    await ok(final, { levels: [levels[0]] });
    assert.equal((await completed()).revisions[0].levels.length, 1);
    await ok(final + "/restore", { revision: original });
    await stop();
    await start();
    assert.deepEqual((await state()).state, { draft: original, previewed: 1, published: mixedRevision });
    await ok(final + "/publish", { revision: original });
    assert.equal(await (await fetch(base + download)).text(), contents);
    assert.deepEqual([version.get(a.id).current, version.get(b.id).current], [av, "fixture-stars"]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE team IN (?,?)").get(a.id, b.id).n, 0);
    await ok("/admin/settings", { mode: "real" });
    db.prepare("UPDATE sessions SET html=? WHERE id=?").run(commonGame, id);
    const tooMuch = document("#".repeat(240000));
    setHtml.run(tooMuch, "Source volumineuse", av);
    setHtml.run(tooMuch, "Source volumineuse", "fixture-stars");
    const mixedLevels = [levels[0], { team: b.id, version: "fixture-stars" }];
    const callsBefore = requests.length;
    const overflow = await request(final, { levels: mixedLevels, wish: fusionWish });
    assert.equal(overflow.status(), 400);
    assert.match((await overflow.json()).error, /dépassent le contexte configuré/);
    assert.equal(requests.length, callsBefore);
    setHtml.run(cartoonGame, "Effet de descente cartoon", av);
    setHtml.run(removalGame, "Retirer le premier jeton rouge", "fixture-stars");
    await page.reload();
    await section.getByLabel("Équipe Rouge · V1").check();
    await section.getByLabel("Équipe Bleue · V2").check();
    await section.getByRole("radio", { name: "Fusion unifiée" }).check();
    await section.getByLabel("Consigne du Grand final").fill("Jeux incompatibles");
    await section.getByRole("button", { name: "Assembler les jeux" }).tap();
    await section.getByRole("alert").filter({ hasText: /Les règles de victoire sont incompatibles/ }).waitFor();
    assert.equal((await state()).state.published, original);
    await section.getByLabel("Consigne du Grand final").fill(fusionWish);
    await section.getByRole("button", { name: "Assembler les jeux" }).tap();
    await section.getByRole("heading", { name: "Brouillon · Pions en alliance", exact: true }).waitFor();
    await section.getByText("Le dernier assemblage a réussi.", { exact: true }).waitFor();
    assert.equal(await section.getByRole("alert").count(), 0);
    await section.getByText(/Assemblages précédents en échec ou annulés/).tap();
    const failed = (await state()).pastFailures.find(job => job.error.includes("Les règles de victoire"));
    await section.getByText("Assemblage " + failed.id.slice(0, 8), { exact: true }).tap();
    await section.getByText(/Les règles de victoire sont incompatibles/).waitFor();
    const fusionPayload = JSON.parse(requests.at(-1).input);
    assert.equal(fusionPayload.base, commonGame);
    assert.deepEqual(fusionPayload.sources.map(source => source.html), [cartoonGame, removalGame]);
    const fusedId = (await state()).state.draft;
    assert.equal((await state()).revisions[0].result, "merged");
    assert.equal((await request(final + "/publish", { revision: fusedId })).status(), 409);
    await section.getByRole("button", { name: "Prévisualiser le Grand final" }).tap();
    await checkIntegrated(dialog.frameLocator("iframe"));
    await dialog.getByRole("button", { name: "Valider la prévisualisation" }).tap();
    const publishedFusion = page.waitForResponse(response => response.url().endsWith(final + "/publish"));
    await section.getByRole("button", { name: "Publier le Grand final" }).tap();
    assert.equal((await publishedFusion).status(), 200);
    await visitor.goto(base + workshop);
    const mergedDownload = visitor.waitForEvent("download");
    await visitor.getByRole("link", { name: "Télécharger le jeu" }).tap();
    const mergedFile = await mergedDownload;
    assert.equal(mergedFile.suggestedFilename(), "grand-final-pions-en-alliance.html");
    await mergedFile.saveAs(join(data, mergedFile.suggestedFilename()));
    const mergedOffline = await browser.newContext({ offline: true });
    const mergedPage = await mergedOffline.newPage();
    const mergedPath = join(data, mergedFile.suggestedFilename());
    assert.equal(await readFile(mergedPath, "utf8"), publishedHtml.get(fusedId).html);
    const mergedRemote = [];
    mergedPage.on("request", request => { if (/^https?:/.test(request.url())) mergedRemote.push(request.url()); });
    await mergedPage.goto(pathToFileURL(mergedPath).href);
    const mergedSource = JSON.parse(await mergedPage.locator("#data").textContent()).document;
    checkPrivate(Buffer.from(mergedSource, "base64").toString("utf8"));
    await checkIntegrated(mergedPage);
    assert.deepEqual(mergedRemote, []);
    await mergedOffline.close();
    await ok(final, { revision: fusedId, wish: "Change le titre" });
    const revisedFusion = await completed();
    assert.equal(JSON.parse(requests.at(-1).input).previous.html, integrated);
    assert.equal(revisedFusion.revisions[0].title, "Pions en alliance · édition finale");
    assert.equal(revisedFusion.state.published, fusedId);
    await ok(final + "/restore", { revision: original });
    assert.equal((await state()).state.draft, original);
    assert.equal((await state()).revisions.find(item => item.id === original).result, "sequence");
    assert.deepEqual(db.prepare("SELECT html FROM versions WHERE id IN (?,?) ORDER BY rowid").all(av, "fixture-stars").map(row => row.html), [cartoonGame, removalGame]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE team IN (?,?)").get(a.id, b.id).n, 0);
    await ok(final, { levels: mixedLevels, wish: "Succession renvoyée par erreur", mode: "merged" });
    assert.match((await completed("error")).job.error, /fusion unifiée est requise/);
    assert.equal((await state()).state.published, fusedId);
    const example = section.getByRole("button", { name: "Aventure à niveaux avec progression" });
    const brief = section.getByLabel("Consigne du Grand final");
    await brief.fill("Consigne à conserver");
    page.once("dialog", dialog => dialog.dismiss());
    await example.tap();
    assert.equal(await brief.inputValue(), "Consigne à conserver");
    page.once("dialog", dialog => dialog.accept());
    await example.tap();
    assert.match(await brief.inputValue(), /Le score doit continuer à s'additionner/);
    await page.reload();
    assert.ok(await section.getByRole("radio", { name: "Fusion unifiée" }).isChecked());
    await section.getByRole("button", { name: "Assembler les jeux" }).tap();
    await section.getByRole("heading", { name: "Brouillon · Aventure Casablanca", exact: true }).waitFor();
    const adventureState = await state();
    const adventureRevision = adventureState.state.draft;
    assert.equal(adventureState.state.published, fusedId);
    assert.equal(JSON.parse(requests.at(-1).input).requireFusion, true);
    assert.match(requests.at(-1).instructions, /shared score[\s\S]*score at level entry[\s\S]*scrolling credits/);
    await ok(final + "/preview", { revision: adventureRevision });
    await ok(final + "/publish", { revision: adventureRevision });
    const adventureFile = join(data, "aventure-casablanca.html");
    const downloaded = await fetch(base + download);
    assert.equal(downloaded.status, 200);
    await writeFile(adventureFile, Buffer.from(await downloaded.arrayBuffer()));
    const offlineAdventure = await browser.newContext({ offline: true, viewport: { width: 390, height: 844 }, hasTouch: true });
    const adventurePage = await offlineAdventure.newPage();
    await adventurePage.goto(pathToFileURL(adventureFile).href);
    await adventurePage.getByRole("button", { name: "Jouer au jeu fusionné" }).tap();
    const game = adventurePage.frameLocator("iframe");
    const point = game.getByRole("button", { name: "Attraper une étoile" });
    await point.tap();
    await point.tap();
    assert.equal(await game.locator("#level").textContent(), "2");
    assert.equal(await game.locator("#score").textContent(), "2");
    assert.equal(await game.locator("#hearts").textContent(), "4");
    await game.getByRole("button", { name: "Utiliser le pouvoir" }).tap();
    assert.equal(await game.locator("#score").textContent(), "3");
    assert.equal(await game.locator("#credits").isVisible(), false);
    await point.tap();
    await game.getByRole("heading", { name: "Victoire ! Score final : 4" }).waitFor();
    await game.locator("#credits").filter({ hasText: /Agile En Med Casablanca.*Équipe Rouge.*Équipe Bleue.*animateur/ }).waitFor();
    await offlineAdventure.close();
    setHtml.run(tooMuch, "Source volumineuse", av);
    setHtml.run(tooMuch, "Source volumineuse", "fixture-stars");
    await ok(final, { levels: mixedLevels, wish: "Raconte la traversée", mode: "sequence" });
    const sequence = await completed();
    assert.equal(sequence.revisions[0].result, "sequence");
    assert.equal(sequence.state.published, adventureRevision);
    const sequenceRequest = requests.at(-1);
    assert.equal(sequenceRequest.max_output_tokens, 4000);
    assert.equal(sequenceRequest.text.format.name, "grand_final");
    const sequencePayload = JSON.parse(sequenceRequest.input);
    assert.deepEqual(Object.keys(sequencePayload).sort(), ["levels", "wish"]);
    assert.ok(sequencePayload.levels.every(item => !("html" in item)));
    assert.equal((await request(final, { revision: sequence.state.draft, wish: "Fusion", mode: "merged" })).status(), 409);
    await ok(final, { levels: mixedLevels, wish: fusionWish, mode: "sequence" });
    assert.match((await completed("error")).job.error, /réponse IA est mal formée/);
    assert.equal((await state()).state.draft, sequence.state.draft);
    assert.equal(setHtml.run(document("X".repeat(maxHtmlBytes)), "Surdimensionné", av).changes, 1);
    assert.equal((await request(final, { levels: [levels[0]] })).status(), 413);
    setHtml.run(document("<p>" + b.token + "</p>"), "À refuser", av);
    assert.equal((await request(final, { levels: [levels[0]] })).status(), 422);
    setHtml.run(red, "Compteur de victoires", av);
    await ok("/admin" + session + "/teams/" + a.id + "/archive", { confirmed: true });
    assert.equal((await request(final, { levels: [levels[0]] })).status(), 409);
    await ok("/admin" + session + "/archive", { confirmed: true });
    assert.equal((await fetch(base + download)).status, 404);
    assert.equal((await fetch(games + "/grand-final/" + id)).status, 404);
    await ok("/admin" + session + "/purge", { confirmed: true });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM final_revisions").get().n, 0);
  } finally {
    release.resolve();
    releaseInterrupted.resolve();
    db?.close();
    await browser?.close();
    if (server) await stop();
    await new Promise(resolve => provider.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});
