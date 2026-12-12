import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
test("deux équipes : isolation, génération, restauration, partage et sécurité", async () => {
  const dir = await mkdtemp(tmpdir() + "/djinnia-");
  const p = spawn(process.execPath, ["server/index.js"], {
    env: {
      ...process.env,
      PORT: "3190",
      GAME_PORT: "3191",
      DB_PATH: dir + "/test.sqlite",
      ADMIN_SECRET: "test",
      APP_ORIGIN: "http://localhost:3190",
    },
    stdio: "ignore",
  });
  let cookie = "";
  async function api(path, body, token) {
    if (path.endsWith("/publish")) {
      const sid = path.split("/")[2];
      const detail = await api("/admin/sessions/" + sid, undefined, token);
      const revision = detail.data.game.revision;
      await api("/admin/sessions/" + sid + "/preview", { revision }, token);
      body = { revision };
    }
    const r = await fetch("http://localhost:3190/api" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        Origin: "http://localhost:3190",
        "X-Djinnia-Admin": "1",
        ...(token === "test" ? { Cookie: cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (path === "/admin/login")
      cookie = r.headers.getSetCookie().at(-1)?.split(";")[0] || "";
    return { status: r.status, data: await r.json() };
  }
  try {
    for (let i = 0; i < 600; i++) {
      try {
        await api("/config");
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    assert.equal((await api("/sessions", {})).status, 401);
    await api("/admin/login", { secret: "test" });
    const s = (await api("/sessions", {}, "test")).data;
    await api("/sessions/" + s.id + "/publish", {}, "test");
    assert.equal((await api("/sessions/" + s.id + "/teams", { name: " " })).status, 400);
    const a = (
        await api("/sessions/" + s.id + "/teams", { name: "A" })
      ).data,
      b = (
        await api("/sessions/" + s.id + "/teams", { name: "B" })
      ).data;
    const get = (t) => api("/teams/" + t.id, undefined, t.token);
    const va = (await get(a)).data.current,
      vb = (await get(b)).data.current;
    const html = (v) =>
      fetch("http://localhost:3191/game/" + v).then((r) => r.text());
    assert.equal(await html(va), await html(vb));
    assert.equal(
      (await api("/teams/" + b.id + "/wish", { wish: "Triche" }, a.token))
        .status,
      403,
    );
    await Promise.all(
      [a, b].map((t) =>
        api("/teams/" + t.id + "/wish", { wish: "Des bonbons" }, t.token),
      ),
    );
    for (let i = 0; i < 600; i++) {
      if ((await get(b)).data.jobs[0].status === "done") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const aa = (await get(a)).data,
      bb = (await get(b)).data;
    assert.equal(aa.versions.length, 2);
    assert.equal(bb.versions.length, 2);
    assert.equal(await html(aa.current), await html(bb.current));
    assert.equal(
      (
        await api(
          "/teams/" + a.id + "/restore",
          { version: bb.current },
          a.token,
        )
      ).status,
      404,
    );
    await api("/teams/" + a.id + "/restore", { version: va }, a.token);
    assert.equal((await get(a)).data.current, va);
    assert.equal((await get(b)).data.current, bb.current);
    const snapshots = new Map([
      [va, await html(va)],
      [aa.current, await html(aa.current)],
    ]);
    assert.match(snapshots.get(va), /MOCK · V1/);
    assert.match(snapshots.get(aa.current), /MOCK · V2/);
    async function generate(t, wish) {
      const accepted = await api("/teams/" + t.id + "/wish", { wish }, t.token);
      assert.equal(accepted.status, 202);
      for (let i = 0; i < 1000; i++) {
        const state = (await get(t)).data;
        const job = state.jobs.find((j) => j.id === accepted.data.id);
        if (job.status === "done") return state;
        assert.notEqual(job.status, "error");
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.fail("Generation timed out");
    }
    // Generate V3 after restoring V1: numbering follows history, not current version.
    const a3 = await generate(a, "Une planète violette");
    snapshots.set(a3.current, await html(a3.current));
    assert.match(snapshots.get(a3.current), /MOCK · V3/);
    assert.equal(a3.versions.length, 3);
    assert.equal(
      (snapshots.get(a3.current).match(/id="djinnia-mock-version"/g) || [])
        .length,
      1,
    );
    for (const target of [va, a3.current, aa.current, va, a3.current]) {
      assert.equal(
        (await api("/teams/" + a.id + "/restore", { version: target }, a.token))
          .status,
        200,
      );
      const restored = (await get(a)).data;
      assert.equal(restored.current, target);
      assert.equal(await html(restored.current), snapshots.get(target));
      assert.equal(restored.versions.length, 3);
      assert.equal((await get(b)).data.current, bb.current);
      const gallery = (await api("/sessions/" + s.id)).data.teams;
      assert.equal(gallery.find((t) => t.id === a.id).current, target);
      assert.equal(gallery.find((t) => t.id === b.id).current, bb.current);
    }
    const b3 = await generate(b, "Autre souhait");
    const b3html = await html(b3.current);
    assert.notEqual(b3html, snapshots.get(a3.current));
    for (const target of [vb, b3.current]) {
      assert.equal(
        (await api("/teams/" + b.id + "/restore", { version: target }, b.token))
          .status,
        200,
      );
      assert.equal((await get(b)).data.current, target);
      assert.equal(
        await html(target),
        target === vb ? snapshots.get(va) : b3html,
      );
      assert.equal((await get(a)).data.current, a3.current);
      const gallery = (await api("/sessions/" + s.id)).data.teams;
      assert.equal(gallery.find((t) => t.id === b.id).current, target);
      assert.equal(gallery.find((t) => t.id === a.id).current, a3.current);
    }
    for (let n = 3; n <= 10; n++) await generate(a, "Vœu " + n);
    const full = (await get(a)).data;
    assert.deepEqual(full.quota, { used: 10, limit: 10, remaining: 0 });
    assert.equal(full.versions.length, 11);
    assert.equal((await api("/teams/" + a.id + "/restore", { version: va }, a.token)).status, 200);
    assert.equal(
      (await api("/teams/" + a.id + "/wish", { wish: "Encore" }, a.token))
        .status,
      429,
    );
    const restored = (await get(a)).data;
    assert.equal(restored.current, va);
    assert.deepEqual(restored.quota, full.quota);
    assert.deepEqual(restored.jobs, full.jobs);
    assert.equal((await api("/teams/" + a.id + "/correct", { wish: "Corrige", version: va }, a.token)).status, 410);
    const gallery = (await api("/sessions/" + s.id)).data;
    assert.equal(gallery.teams.length, 2);
    for (const t of gallery.teams) {
      assert.deepEqual(Object.keys(t).sort(), ["code", "current", "gameCode", "id", "name"]);
      assert.match(t.code, /^[A-Z2-9]{4}$/);
      assert.match(t.gameCode, /^[A-Z2-9]{4}$/);
    }
    const r = await fetch("http://localhost:3191/game/" + va);
    assert.match(
      r.headers.get("content-security-policy"),
      /sandbox allow-scripts/,
    );
    const legacy = new DatabaseSync(dir + "/test.sqlite");
    try {
      legacy.prepare("UPDATE teams SET code=?,pseudo=? WHERE id=?").run("ancien-code", "Ancien pseudo", a.id);
      const join = (body) => api("/sessions/" + s.id + "/join", body);
      assert.equal((await join({})).status, 400);
      assert.equal((await join({ teamId: "inconnue" })).status, 404);
      assert.deepEqual((await join({ teamId: a.id })).data, a);
      assert.equal((await get(a)).data.code, gallery.teams.find(t => t.id === a.id).code);
      assert.equal((await get(a)).data.pseudo, undefined);
      assert.equal(legacy.prepare("SELECT code FROM teams WHERE id=?").get(a.id).code, "ancien-code");
      assert.equal((await api("/teams/" + a.id, undefined, b.token)).status, 403);
      assert.equal((await api("/admin", undefined, a.token)).status, 401);
      assert.equal((await api("/sessions", {}, a.token)).status, 401);
      const other = (await api("/sessions", {}, "test")).data;
      assert.equal((await api("/sessions/" + other.id + "/join", { teamId: a.id })).status, 404);
      await api("/sessions/" + other.id + "/publish", {}, "test");
      assert.equal((await api("/sessions/" + other.id + "/join", { teamId: a.id })).status, 404);
    } finally {
      legacy.close();
    }
  } finally {
    p.kill();
    await new Promise((r) => p.once("exit", r));
    await rm(dir, { recursive: true, force: true });
  }
});
