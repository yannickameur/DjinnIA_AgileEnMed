import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { installAdmin } from "../server/admin.js";
test("session animateur : opaque, durée, CSRF, expiration, déconnexion et limitation", async () => {
  const previous = {
    secret: process.env.ADMIN_SECRET,
    origin: process.env.APP_ORIGIN,
  };
  Object.assign(process.env, {
    ADMIN_SECRET: "admin-private-sentinel",
    APP_ORIGIN: "https://atelier.test",
  });
  const db = new DatabaseSync(":memory:"),
    app = express();
  app.use(express.json());
  const admin = installAdmin(app, db);
  app.get("/protected", admin, (q, r) => r.json({ ok: true }));
  app.post("/protected", admin, (q, r) => r.json({ ok: true }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  let cookie = "";
  const req = (path, body, headers = {}) =>
    fetch("http://127.0.0.1:" + server.address().port + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://atelier.test",
        "X-Djinnia-Admin": "1",
        Cookie: cookie,
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  try {
    assert.equal((await req("/protected")).status, 401);
    assert.equal(
      (
        await req(
          "/api/admin/login",
          { secret: process.env.ADMIN_SECRET },
          { Origin: "https://evil.test" },
        )
      ).status,
      403,
    );
    const login = await req("/api/admin/login", {
      secret: process.env.ADMIN_SECRET,
    });
    assert.equal(login.status, 200);
    const set = login.headers.getSetCookie().at(-1);
    assert.match(set, /HttpOnly/);
    assert.match(set, /Secure/);
    assert.match(set, /SameSite=Strict/);
    assert.match(set, /Max-Age=3600/);
    cookie = set.split(";")[0];
    const json = await login.json();
    assert.deepEqual(Object.keys(json), ["expires"]);
    assert.ok(json.expires > Date.now() + 3590000);
    assert.equal((await req("/protected")).status, 200);
    assert.equal((await (await req("/api/admin/session")).json()).expires, json.expires);
    const shorten = db.prepare("UPDATE admin_sessions SET expires=?");
    const sooner = Date.now() + 120000;
    shorten.run(sooner);
    assert.equal((await req("/api/admin/session")).headers.getSetCookie().length, 0);
    assert.equal((await (await req("/api/admin/session")).json()).expires, sooner);
    assert.equal((await req("/api/admin/session/renew", {}, { "X-Djinnia-Admin": "" })).status, 403);
    const renewUntil = db.prepare("SELECT renew_until FROM admin_sessions").get().renew_until;
    const renewed = await req("/api/admin/session/renew", {});
    assert.match(renewed.headers.getSetCookie()[0], /HttpOnly; Secure; SameSite=Strict/);
    assert.ok((await renewed.json()).expires > sooner);
    assert.equal(db.prepare("SELECT renew_until FROM admin_sessions").get().renew_until, renewUntil);
    const cap = Date.now() + 90000;
    db.prepare("UPDATE admin_sessions SET expires=?,renew_until=?").run(cap - 30000, cap);
    assert.deepEqual(await (await req("/api/admin/session/renew", {})).json(), {
      expires: cap, warningAt: cap - 300000, renewable: false,
    });
    assert.equal(
      (await req("/protected", {}, { "X-Djinnia-Admin": "" })).status,
      403,
    );
    const row = db.prepare("SELECT hash FROM admin_sessions").get();
    assert.ok(!cookie.includes(row.hash));
    db.prepare("UPDATE admin_sessions SET expires=0").run();
    assert.equal((await req("/api/admin/session/renew", {})).status, 401);
    const again = await req("/api/admin/login", {
      secret: process.env.ADMIN_SECRET,
    });
    cookie = again.headers.getSetCookie().at(-1).split(";")[0];
    assert.equal((await req("/protected")).status, 200);
    assert.equal((await req("/api/admin/logout", {})).status, 200);
    assert.equal((await req("/protected")).status, 401);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM admin_sessions").get().n,
      0,
    );
    for (let i = 0; i < 5; i++)
      assert.equal(
        (await req("/api/admin/login", { secret: "wrong" })).status,
        401,
      );
    assert.equal(
      (await req("/api/admin/login", { secret: process.env.ADMIN_SECRET }))
        .status,
      429,
    );
  } finally {
    await new Promise((r) => server.close(r));
    db.close();
    for (const [name, value] of [
      ["ADMIN_SECRET", previous.secret],
      ["APP_ORIGIN", previous.origin],
    ])
      value === undefined
        ? delete process.env[name]
        : (process.env[name] = value);
  }
});
