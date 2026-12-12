import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateHtml, hasHtmlDocumentBoundary } from "../server/provider.js";
import { verifyScriptSyntax } from "../server/edits.js";
import { maxImportHtmlBytes } from "../server/prompts.js";

for (const [file, name] of [
  ["djinn-r-style.html", "DJINN R STYLE"],
  ["djinn-mercenaires.html", "Le DjinnIA"],
]) {
  test("jeu de départ intégré : " + name, () => {
    const html = readFileSync(new URL("../server/games/" + file, import.meta.url), "utf8");
    assert.ok(Buffer.byteLength(html) < maxImportHtmlBytes);
    assert.ok(hasHtmlDocumentBoundary(html));
    assert.equal(validateHtml(html), html);
    assert.doesNotThrow(() => verifyScriptSyntax(html));
    assert.match(html, /<canvas\b/i);
    assert.match(html, new RegExp(name, "i"));
  });
}
