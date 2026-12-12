import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { renderMock } from "../server/mock.js";
import { maxHtmlBytes } from "../server/prompts.js";
const initial = readFileSync(
  new URL("../server/starter.html", import.meta.url),
  "utf8",
);
test("MOCK déterministe, versions visibles, vœu échappé et gameplay conservé", () => {
  const versions = [1, 2, 3].map((n) =>
    renderMock(initial, n, "<script>alert(1)</script>"),
  );
  for (const [index, html] of versions.entries()) {
    assert.equal(
      html,
      renderMock(initial, index + 1, "<script>alert(1)</script>"),
    );
    assert.match(html, new RegExp(`MOCK · V${index + 1}`));
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    assert.equal(script, initial.match(/<script>([\s\S]*?)<\/script>/)[1]);
    // Execute only the checked-in starter script against minimal DOM doubles.
    const star = { style: {}, offsetWidth: 72, offsetHeight: 84 },
      score = { textContent: "0" },
      arena = { clientWidth: 390, clientHeight: 200 };
    runInNewContext(script, {
      document: {
        querySelector: (s) =>
          s === "#star" ? star : s === "#arena" ? arena : score,
      },
      Math,
      addEventListener: () => {},
    });
    star.onclick();
    star.onclick();
    assert.equal(score.textContent, 2);
    assert.ok(star.style.left.endsWith("px"));
  }
  assert.equal(new Set(versions).size, 3);
  assert.match(versions[0], /Nuit étoilée/);
  assert.match(versions[1], /Forêt magique/);
  assert.match(versions[2], /Planète violette/);
  assert.equal(
    renderMock(renderMock(initial, 1), 3, "Bonjour"),
    renderMock(initial, 3, "Bonjour"),
  );
  const full = initial.replace("</body>", " ".repeat(maxHtmlBytes - Buffer.byteLength(initial)) + "</body>");
  assert.equal(Buffer.byteLength(full), maxHtmlBytes);
  assert.equal(renderMock(full, 2, "Un jeu aux limites 🧞"), full);
  const script = '<script>const texte = "</body>";</script>';
  assert.ok(renderMock("<html><body>" + script + "</body></html>", 2).includes(script));
});
