import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { asDocumentRequest, outputFor } from "./provider-edit-response.js";
test("Responses simulé : historique, erreurs, coûts, budget et absence de secret", async () => {
  const sentinel = "test-secret-never-public-123",
    requests = [];
  let mode = "ok";
  const fake = createServer(async (q, r) => {
    let body = "";
    for await (const chunk of q) body += chunk;
    const input = JSON.parse(body);
    requests.push(input);
    r.setHeader("Content-Type", "application/json");
    if (mode === "error") {
      r.statusCode = 500;
      return r.end(JSON.stringify({ error: { message: sentinel } }));
    }
    const text =
      mode === "leak"
        ? `<html><body>${sentinel}</body></html>`
        : `<html><body><h1>Space ${requests.length}</h1><script>let lives=3;let shield=true;</script></body></html>`;
    r.end(
      JSON.stringify({
        id: "resp_test",
        status: "completed",
        usage: { input_tokens: 100, output_tokens: 200 },
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: outputFor(JSON.parse(input.input), text) }],
          },
        ],
      }),
    );
  });
  await new Promise((r) => fake.listen(0, "127.0.0.1", r));
  const dir = await mkdtemp(tmpdir() + "/djinnia-real-");
  const child = spawn(process.execPath, ["server/index.js"], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      TEST_PROVIDER_URL: `http://127.0.0.1:${fake.address().port}/v1`,
      APP_ORIGIN: "http://localhost:3290",
      PORT: "3290",
      GAME_PORT: "3291",
      DB_PATH: dir + "/db.sqlite",
      ADMIN_SECRET: "admin-test",
      OPENAI_API_KEY: sentinel,
      OPENAI_MODEL: "fake-code",
      INPUT_EUR_PER_MILLION: "1",
      OUTPUT_EUR_PER_MILLION: "2",
      BUDGET_EUR: ".026",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", (b) => (logs += b));
  child.stderr.on("data", (b) => (logs += b));
  let cookie = "";
  const api = async (path, body, token) => {
    if (path.endsWith("/publish")) {
      const sid = path.split("/")[2];
      const detail = await api("/admin/sessions/" + sid, undefined, token);
      const revision = detail.data.game.revision;
      await api("/admin/sessions/" + sid + "/preview", { revision }, token);
      body = { revision };
    }
    const r = await fetch("http://localhost:3290/api" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        Origin: "http://localhost:3290",
        "X-Djinnia-Admin": "1",
        ...(token === "admin-test" ? { Cookie: cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (path === "/admin/login")
      cookie = r.headers.getSetCookie().at(-1)?.split(";")[0] || "";
    const text = await r.text();
    assert.ok(!text.includes(sentinel));
    return { status: r.status, data: JSON.parse(text) };
  };
  try {
    for (let i = 0; i < 60; i++) {
      try {
        await api("/config");
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    await api("/admin/login", { secret: "admin-test" });
    const settings = await api("/admin/settings", { mode: "real" }, "admin-test");
    assert.equal(settings.status, 200);
    assert.equal(settings.data.available, true);
    assert.equal(settings.data.model, "fake-code");
    assert.equal(requests.length, 0);
    const s = (await api("/sessions", {}, "admin-test")).data;
    // Keep the source small so this test can exercise the budget near its limit.
    const html = await readFile("server/starter.html", "utf8");
    assert.equal((await api("/admin/sessions/" + s.id + "/prepare", { html }, "admin-test")).status, 200);
    await api("/sessions/" + s.id + "/publish", {}, "admin-test");
    const t = (
      await api("/sessions/" + s.id + "/teams", { name: "A" })
    ).data;
    const get = () => api("/teams/" + t.id, undefined, t.token);
    const initial = (await get()).data.current;
    async function wish() {
      const source = (await get()).data.current;
      const a = await api(
        "/teams/" + t.id + "/wish",
        { wish: "Ajoute des météorites" },
        t.token,
      );
      if (a.status !== 202) return a;
      for (let i = 0; i < 1000; i++) {
        const state = (await get()).data;
        if (
          state.jobs.some(
            (j) => j.id === a.data.id && ["done", "error"].includes(j.status),
          )
        ) {
          return (await get()).data;
        }
        await new Promise((r) => setTimeout(r, 30));
      }
      assert.fail("timeout");
    }
    const v2 = await wish();
    assert.equal(v2.versions.length, 2);
    assert.match(asDocumentRequest(JSON.parse(requests[0].input)).html, /Attrape/);
    assert.equal(requests[0].store, false);
    const v3 = await wish();
    assert.equal(v3.versions.length, 3);
    assert.match(asDocumentRequest(JSON.parse(requests[1].input)).html, /Space 1/);
    await api("/teams/" + t.id + "/restore", { version: initial }, t.token);
    assert.equal((await get()).data.current, initial);
    await api("/teams/" + t.id + "/restore", { version: v3.current }, t.token);
    mode = "leak";
    const rejected = await wish();
    assert.equal(rejected.current, v3.current);
    assert.equal(rejected.versions.length, 3);
    mode = "error";
    const failed = await wish();
    assert.equal(failed.current, v3.current);
    assert.equal(failed.jobs.at(-1).status, "error");
    assert.match(failed.jobs.at(-1).error, /génération IA est indisponible/);
    const blocked = await wish();
    assert.equal(blocked.status, 402);
    assert.match(blocked.data.error, /Budget global insuffisant/);
    assert.equal((await get()).data.quota.used, failed.quota.used);
    const admin = (await api("/admin", undefined, "admin-test")).data;
    assert.ok(admin.cost > 0);
    assert.deepEqual(admin.ai, { mode: "real", issues: [], providerUnavailable: true });
    assert.ok(!JSON.stringify(admin).includes(sentinel));
    assert.equal(admin.teams[0].generations, 4);
    assert.equal(admin.teams[0].cost, admin.cost);
    await api("/sessions/" + s.id);
    assert.equal((await api("/admin")).status, 401);
    const game = await fetch("http://localhost:3291/game/" + v3.current).then(
      (r) => r.text(),
    );
    assert.ok(!game.includes(sentinel));
    assert.ok(!logs.includes(sentinel));
    async function scan(path) {
      for (const file of await readdir(path, { withFileTypes: true })) {
        const full = path + "/" + file.name;
        if (file.isDirectory()) await scan(full);
        else
          assert.ok(!(await readFile(full, "utf8")).includes(sentinel), full);
      }
    }
    await scan("dist");
  } finally {
    child.kill();
    await new Promise((r) => child.once("exit", r));
    await new Promise((r) => fake.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});
