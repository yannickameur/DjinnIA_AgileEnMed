import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { outputFor } from "./provider-edit-response.js";
import { migrate } from "../server/migrations.js";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
test("migration SQLite idempotente sans perte de consommations", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE sessions(id TEXT,name TEXT);CREATE TABLE teams(id TEXT,session TEXT);CREATE TABLE jobs(id TEXT,team TEXT,status TEXT,cost REAL);INSERT INTO sessions VALUES('s','ancien');INSERT INTO teams VALUES('t','s');INSERT INTO jobs VALUES('j','t','done',.123)",
  );
  db.exec("CREATE TABLE generation_setting(id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL); INSERT INTO generation_setting VALUES(1,'local')");
  db.exec(`CREATE TABLE removed_usage(workshop TEXT,provider TEXT,deleted_at TEXT,calls INTEGER,generations INTEGER,
    repairs INTEGER,input_tokens INTEGER,output_tokens INTEGER,cached_tokens INTEGER,elapsed_ms INTEGER,cost REAL,
    PRIMARY KEY(workshop,provider));
    INSERT INTO removed_usage VALUES('removed','historique','2026-11-22',NULL,2,1,NULL,NULL,NULL,1500,.037)`);
  migrate(db, "qwen3.5:4b");
  assert.equal(db.prepare("SELECT mode FROM generation_setting").get().mode, "local");
  assert.equal(db.prepare("SELECT local_model FROM generation_setting").get().local_model, "qwen3.5:4b");
  db.exec("UPDATE generation_setting SET mode='real',local_model='chosen'");
  migrate(db, "stale-env");
  assert.equal(db.prepare("SELECT mode FROM generation_setting").get().mode, "real");
  assert.equal(db.prepare("SELECT local_model FROM generation_setting").get().local_model, "chosen");
  const usage = db.prepare("SELECT model, calls, repairs, elapsed_ms, cost FROM removed_usage").get();
  assert.deepEqual({ ...usage }, { model: "", calls: null, repairs: 1, elapsed_ms: 1500, cost: 0.037 });
  assert.equal(db.prepare("SELECT archived FROM sessions").get().archived, 0);
  assert.equal(db.prepare("SELECT archived FROM teams").get().archived, 0);
  assert.equal(db.prepare("SELECT cost FROM jobs").get().cost, 0.123);
  assert.equal(db.prepare("SELECT name FROM sessions").get().name, "ancien");
  db.close();
});
test("archives : accès, travaux en cours, coûts, candidates, quotas et plafond actif de 20 équipes", async () => {
  let calls = 0,
    broken = false;
  const fake = createServer(async (q, r) => {
    let payload = "";
    for await (const chunk of q) payload += chunk;
    const input = JSON.parse(JSON.parse(payload).input);
    calls++;
    await sleep(400);
    r.setHeader("Content-Type", "application/json");
    r.end(
      JSON.stringify({
        status: "completed",
        usage: { input_tokens: 100, output_tokens: 200 },
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: outputFor(input, `<html><body>Jeu<script>${broken ? 'throw Error("broken")' : "let lives=3"}</script></body></html>`),
              },
            ],
          },
        ],
      }),
    );
  });
  await new Promise((r) => fake.listen(0, "127.0.0.1", r));
  const dir = await mkdtemp(tmpdir() + "/djinnia-management-"),
    base = "http://localhost:3590";
  const child = spawn(process.execPath, ["server/index.js"], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      APP_ORIGIN: base,
      PORT: "3590",
      GAME_PORT: "3591",
      DB_PATH: dir + "/db.sqlite",
      PUBLIC_APP_URL: "https://workshop.example",
      ADMIN_SECRET: "admin",
      OPENAI_API_KEY: "fake-only-management",
      OPENAI_MODEL: "fake",
      INPUT_EUR_PER_MILLION: "1",
      OUTPUT_EUR_PER_MILLION: "2",
      BUDGET_EUR: "5",
      TEST_PROVIDER_URL: `http://127.0.0.1:${fake.address().port}/v1`,
    },
    stdio: "ignore",
  });
  let cookie = "";
  async function api(path, body, token, authorized = true) {
    const r = await fetch(base + "/api" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Origin: base,
        "X-Djinnia-Admin": "1",
        ...(authorized ? { Cookie: cookie } : {}),
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (path === "/admin/login")
      cookie = r.headers.getSetCookie().at(-1).split(";")[0];
    return { status: r.status, data: await r.json() };
  }
  try {
    for (let i = 0; i < 60; i++) {
      try {
        await api("/config");
        break;
      } catch {
        await sleep(50);
      }
    }
    await api("/admin/login", { secret: "admin" });
    assert.equal((await api("/admin/settings", { mode: "real" })).status, 200);
    const s = (
      await api("/sessions", { name: "Atelier archive", wishLimit: 2 })
    ).data;
    const adminPath = "/admin/sessions/" + s.id;
    const detail = (await api(adminPath)).data;
    assert.equal(detail.share.url, "https://workshop.example/" + s.code);
    const forged = await fetch(base + "/api" + adminPath, {
      headers: { Cookie: cookie, Host: "evil.invalid" },
    }).then((r) => r.json());
    assert.equal(forged.share.url, detail.share.url);
    await api(adminPath + "/preview", { revision: detail.game.revision });
    await api("/sessions/" + s.id + "/publish", {
      revision: detail.game.revision,
    });
    const create = async (name) =>
      (await api("/sessions/" + s.id + "/teams", { name })).data;
    const a = await create("A"),
      b = await create("B");
    const get = (t) => api("/teams/" + t.id, undefined, t.token);
    const wish = (t) =>
      api("/teams/" + t.id + "/wish", { wish: "Étoiles" }, t.token);
    const initial = (await get(a)).data.current;
    assert.equal(
      (await api(adminPath + "/archive", { confirmed: true }, undefined, false))
        .status,
      401,
    );
    assert.equal(
      (await api(adminPath + "/archive", { confirmed: false })).status,
      400,
    );
    const ja = (await wish(a)).data.id;
    for (let i = 0; i < 100; i++) {
      if ((await get(a)).data.jobs[0].status === "building") break;
      await sleep(10);
    }
    const jb = (await wish(b)).data.id;
    await api(adminPath + "/teams/" + b.id + "/archive", { confirmed: true });
    await api(adminPath + "/teams/" + a.id + "/archive", { confirmed: true });
    assert.equal((await get(a)).status, 403);
    assert.equal((await wish(a)).status, 403);
    assert.equal(
      (await api("/teams/" + a.id + "/restore", { version: initial }, a.token))
        .status,
      403,
    );
    assert.equal(
      (await api("/sessions/" + s.id + "/join", { teamId: a.id })).status,
      404,
    );
    assert.equal(
      (await fetch("http://localhost:3591/game/" + initial)).status,
      404,
    );
    assert.equal((await api("/sessions/" + s.id)).data.teams.length, 0);
    await sleep(650);
    await api(adminPath + "/teams/" + a.id + "/restore", {});
    await api(adminPath + "/teams/" + b.id + "/restore", {});
    let ta = (await get(a)).data,
      tb = (await get(b)).data;
    assert.equal(ta.jobs.find((j) => j.id === ja).status, "cancelled");
    assert.equal(tb.jobs.find((j) => j.id === jb).status, "cancelled");
    assert.equal(ta.versions.length, 1);
    assert.equal(ta.quota.used, 1);
    assert.equal(ta.quota.remaining, 1);
    assert.equal(calls, 1);
    const db = new DatabaseSync(dir + "/db.sqlite");
    assert.equal(
      db.prepare("SELECT cost FROM jobs WHERE id=?").get(jb).cost,
      0,
    );
    assert.equal(
      db.prepare("SELECT cost FROM jobs WHERE id=?").get(ja).cost,
      0.0005,
    );
    db.close();
    async function complete(t) {
      const j = await wish(t);
      assert.equal(j.status, 202);
      for (let i = 0; i < 500; i++) {
        const state = (await get(t)).data;
        if (
          ["done", "error"].includes(
            state.jobs.find((x) => x.id === j.data.id).status,
          )
        )
          return state;
        await sleep(30);
      }
      assert.fail("timeout");
    }
    ta = await complete(a);
    assert.equal(ta.quota.remaining, 0);
    const c = ta.candidates[0];
    await api(adminPath + "/teams/" + a.id + "/archive", { confirmed: true });
    assert.equal(
      (
        await api(
          "/teams/" + a.id + "/candidates/" + c.id + "/accept",
          {},
          a.token,
        )
      ).status,
      403,
    );
    await api(adminPath + "/teams/" + a.id + "/restore", {});
    assert.equal((await get(a)).data.candidates[0].id, c.id);
    assert.equal(
      (
        await api(
          "/teams/" + a.id + "/candidates/" + c.id + "/accept",
          {},
          a.token,
        )
      ).status,
      410,
    );
    assert.equal((await wish(a)).status, 429);
    assert.equal(
      (await api("/teams/" + a.id + "/restore", { version: initial }, a.token))
        .status,
      200,
    );
    broken = true;
    tb = await complete(b);
    assert.equal(tb.candidates[0].status, "failed");
    assert.equal(tb.quota.remaining, 0);
    assert.equal(
      (
        await api(
          "/teams/" + b.id + "/candidates/" + tb.candidates[0].id + "/repair",
          {},
          b.token,
        )
      ).status,
      410,
    );
    const before = (await api("/admin")).data.cost;
    await api(adminPath + "/archive", { confirmed: true });
    assert.equal((await api("/sessions/" + s.id)).status, 404);
    assert.equal((await fetch(base + "/session/" + s.id)).status, 404);
    assert.equal((await wish(a)).status, 403);
    assert.equal(
      (
        await api("/sessions/" + s.id + "/teams", {
          name: "new",
        })
      ).status,
      404,
    );
    assert.equal(
      (await api(adminPath + "/teams/" + a.id + "/restore", {})).status,
      409,
    );
    assert.equal((await api("/sessions/" + s.id + "/join", { teamId: a.id })).status, 404);
    await api(adminPath + "/restore", {});
    assert.equal((await get(a)).data.versions.length, 2);
    assert.equal((await api("/admin")).data.cost, before);
    for (let i = 0; i < 18; i++) await create("Extra " + i);
    assert.equal(
      (await api("/sessions/" + s.id + "/teams", { name: "21" }))
        .status,
      409,
    );
    await api(adminPath + "/teams/" + b.id + "/archive", { confirmed: true });
    const extra = await create("Remplaçant");
    assert.ok(extra.id);
    assert.equal(
      (await api(adminPath + "/teams/" + b.id + "/restore", {})).status,
      409,
    );
    await api(adminPath + "/teams/" + extra.id + "/archive", {
      confirmed: true,
    });
    assert.equal(
      (await api(adminPath + "/teams/" + b.id + "/restore", {})).status,
      200,
    );
    assert.equal((await api("/sessions/" + s.id)).data.teams.length, 20);
    assert.equal((await api("/admin")).data.cost, before);
  } finally {
    child.kill();
    await new Promise((r) => child.once("exit", r));
    await new Promise((r) => fake.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});
