import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { applyEdits, prepareEdit, scriptSyntaxIssue, verifyScriptSyntax, wishSteps } from "../server/edits.js";
import { editOutputTokens, maxHtmlBytes, requiredContext } from "../server/prompts.js";
import { testStartup } from "../server/validator.js";

test("une modification ciblée préserve un jeu de 256 Kio, autonome et jouable au toucher", async () => {
  const game = `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
<button id="go">Jouer</button><button id="star">Étoile</button><output id="score">0</output>
<script>
let points=0;
const score=document.querySelector('#score');
function reset(){points=0;score.textContent=points}
function collectStar(){points+=1;score.textContent=points}
document.querySelector('#go').onclick=reset;
document.querySelector('#star').onclick=collectStar;
</script><!--PADDING--></body></html>`;
  const html = game.replace("PADDING", "x".repeat(maxHtmlBytes - Buffer.byteLength(game) + 7));
  assert.equal(Buffer.byteLength(html), maxHtmlBytes);
  const wish = "Dans collectStar, les étoiles valent deux points";
  const first = prepareEdit("MODIFY", html, wish, undefined, "", 32768);
  assert.ok(first.omitted > 0);
  assert.ok(requiredContext(first.prompt, editOutputTokens) <= 32768);
  assert.ok(first.prompt.input.length < html.length / 3);
  const change = (scope, find, replace) => ({
    block: scope.blocks.find(({ code }) => code.includes(find)).id, find, replace,
  });
  const edit = change(first, "points+=1", "points+=2");
  const result = applyEdits(html, first.blocks, JSON.stringify({ edits: [edit], next: "" }));
  assert.equal(result.html, html.replace("points+=1", "points+=2"));
  const second = prepareEdit("MODIFY", result.html, wish, undefined, "", 32768);
  const updated = applyEdits(result.html, second.blocks,
    JSON.stringify({ edits: [change(second, "points+=2", "points+=3")], next: "" })).html;
  assert.equal(updated, html.replace("points+=1", "points+=3"));
  verifyScriptSyntax(updated);
  assert.equal(await testStartup(updated), true);
  const unsafe = updated.replace("<!--", "<script>fetch('https://example.invalid/blocked')</script><!--").replace(/x{100}/, "x".repeat(12));
  assert.ok(Buffer.byteLength(unsafe) <= maxHtmlBytes);
  let blocked;
  assert.equal(await testStartup(unsafe, result => { blocked = result.validatorReason; }), false);
  assert.equal(blocked, "blocked_resource");

  const browser = await chromium.launch({
    ...(existsSync("/usr/bin/google-chrome") ? { executablePath: "/usr/bin/google-chrome" } : {}),
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, offline: true });
    await page.goto("data:text/html;charset=utf-8;base64," + Buffer.from(updated).toString("base64"));
    await page.getByRole("button", { name: "Étoile" }).tap();
    assert.equal(await page.locator("#score").innerText(), "3");
    await page.getByRole("button", { name: "Jouer" }).tap();
    assert.equal(await page.locator("#score").innerText(), "0");
  } finally {
    await browser.close();
  }
});

test("un patch refuse un ancrage absent, ambigu, invisible ou chevauchant", () => {
  const html = "<html><body><p>star star</p><p>moon</p></body></html>";
  const { blocks } = prepareEdit("MODIFY", html, "Une lune", undefined, "", 32768);
  const e = { block: blocks[0].id, find: "moon", replace: "soleil" };
  for (const edits of [[{ ...e, find: "star" }], [{ ...e, find: "absent" }], [{ ...e, block: "b999" }],
    [e, { ...e, find: "<p>moon</p>" }], [e, e], [{ ...e, find: "" }], [{ ...e, find: "@1-2" }]]) {
    assert.throws(() => applyEdits(html, blocks, JSON.stringify({ edits, next: "" })), /invalid_edit/);
  }
  const lineEdit = { block: blocks[0].id, find: "@1", replace: html.replace("moon", "soleil") };
  assert.equal(applyEdits(html, blocks, JSON.stringify({ edits: [lineEdit], next: "" })).html, lineEdit.replace);
  assert.deepEqual(wishSteps("Changer le jeu\n\n1. A\n2. B\n3. C"), ["A", "B", "C"]);
  const short = prepareEdit("MODIFY", html, "Une lune", undefined, "", 4096);
  assert.equal(short.blocks.length, 0);
  assert.ok(requiredContext(short.prompt, editOutputTokens) > 4096);
});

test("édition JavaScript : fonctions, accolades, chaînes et frontières", () => {
  const html = `<html><body><script>
function collision(a, b) { return a.x === b.x; }
function pickup(item) { return item; }
</script></body></html>`;
  const { blocks } = prepareEdit("MODIFY", html, "Change la collecte", undefined, "", 32768);
  const code = blocks.find(block => block.kind === "js");
  const edit = (find, replace) => ({ block: code.id, find, replace });
  const patch = (...edits) => applyEdits(html, blocks, JSON.stringify({ edits, next: "" })).html;
  const updated = patch(
    edit("function collision(a, b) { return a.x === b.x; }", "function collision(a, b) { return Math.abs(a.x - b.x) < 4; }"),
    edit("return item;", `item.label = "L’été \\"magique\\" \\\\ ✨"; return item;`),
  );
  assert.equal(scriptSyntaxIssue(updated), null);
  for (const [find, replacement, expected] of [
    ["return item; }", "return item;", "unclosed_brace"],
    ["return item;", "return (item;", "unexpected_token"],
    ["return item;", 'return "été;', "unterminated_string"],
  ]) {
    const issue = scriptSyntaxIssue(patch(edit(find, replacement)));
    assert.equal(issue.kind, expected);
    assert.equal(issue.script, 1);
    assert.ok(issue.line > 1 && issue.column > 0);
  }
  assert.throws(() => patch(edit("}\n</script>", "}")), /invalid_edit/);
});
