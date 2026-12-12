import { test } from "node:test";
import assert from "node:assert/strict";
import { testStartup } from "../server/validator.js";
test("navigateur conteneurisé : démarrage, JS invalide, exception et réseau refusé", async () => {
  assert.equal(
    await testStartup("<html><body><button>Jouer</button></body></html>"),
    true,
  );
  for (const [body, reason] of [
    ["<script>let = ;</script>", "script_syntax"],
    ['<script>throw Error("broken")</script>', "script_runtime"],
    ['<script>JSON.parse("invalid JSON")</script>', "script_runtime"],
    ['<div style="display:none">Jeu invisible</div>', "empty_game"],
    ['<img src="https://example.invalid/star.png">', "blocked_resource"],
  ]) {
    let failure;
    assert.equal(await testStartup("<html><body>" + body + "</body></html>", details => { failure = details; }), false);
    assert.equal(failure.validatorReason, reason);
  }
});
