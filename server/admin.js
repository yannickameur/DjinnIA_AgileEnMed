import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
export function installAdmin(
  app,
  db,
  { allowedOrigins = new Set([process.env.APP_ORIGIN]) } = {},
) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS admin_sessions(hash TEXT PRIMARY KEY,expires INTEGER);CREATE TABLE IF NOT EXISTS login_attempts(ip TEXT PRIMARY KEY,count INTEGER,reset INTEGER)",
  );
  const hash = (x) => createHash("sha256").update(x).digest("hex");
  const duration =
    process.env.NODE_ENV === "test"
      ? Number(process.env.TEST_SESSION_MS || 3600000)
      : 3600000;
  const maximumDuration = 8 * duration;
  const warningPeriod = Math.min(300000, duration / 2);
  if (!db.prepare("PRAGMA table_info(admin_sessions)").all().some(column => column.name === "renew_until")) {
    db.exec("ALTER TABLE admin_sessions ADD COLUMN renew_until INTEGER");
    db.prepare("UPDATE admin_sessions SET renew_until=expires+?").run(maximumDuration - duration);
  }
  const sessionStatus = ({ expires, renew_until }) => ({
    expires,
    warningAt: expires - warningPeriod,
    renewable: expires < renew_until,
  });
  const secure = process.env.APP_ORIGIN?.startsWith("https://");
  const cookie = "djinnia_admin";
  const setCookie = (r, value, maxAge) =>
    r.cookie(cookie, value, {
      httpOnly: true,
      sameSite: "strict",
      secure,
      path: "/",
      maxAge,
    });
  const token = (q) =>
    (q.headers.cookie || "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookie + "="))
      ?.slice(cookie.length + 1) || "";
  const csrf = (q, r, n) =>
    allowedOrigins.has(q.headers.origin) && q.headers["x-djinnia-admin"] === "1"
      ? n()
      : r.status(403).json({ error: "Requête animateur refusée" });
  const admin = (q, r, n) => {
    r.set("Cache-Control", "no-store");
    const row = db
      .prepare("SELECT expires,renew_until FROM admin_sessions WHERE hash=?")
      .get(hash(token(q)));
    if (!row || row.expires <= Date.now()) {
      db.prepare("DELETE FROM admin_sessions WHERE expires<=?").run(Date.now());
      if (row) console.info(JSON.stringify({ event: "admin_session_expired", time: new Date().toISOString() }));
      if (q.path.startsWith("/admin")) return r.redirect(q.originalUrl === "/admin"
        ? "/admin/login" : "/admin/login?retour=" + encodeURIComponent(q.originalUrl));
      return r
        .status(401)
        .json({ error: "Session animateur expirée. Reconnectez-vous." });
    }
    q.adminSession = row;
    if (q.method !== "GET") return csrf(q, r, n);
    n();
  };
  app.post("/api/admin/login", csrf, (q, r) => {
    const now = Date.now(),
      ip = q.socket.remoteAddress || "unknown";
    let a = db.prepare("SELECT * FROM login_attempts WHERE ip=?").get(ip);
    if (!a || a.reset <= now) a = { count: 0, reset: now + 900000 };
    if (a.count >= 5)
      return r
        .status(429)
        .json({ error: "Trop de tentatives. Réessayez dans 15 minutes." });
    db.prepare("INSERT OR REPLACE INTO login_attempts VALUES(?,?,?)").run(
      ip,
      a.count + 1,
      a.reset,
    );
    const expected = process.env.ADMIN_SECRET,
      provided = typeof q.body.secret === "string" ? q.body.secret : "";
    if (
      !expected ||
      !timingSafeEqual(Buffer.from(hash(expected)), Buffer.from(hash(provided)))
    )
      return r.status(401).json({ error: "Connexion refusée" });
    db.prepare("DELETE FROM login_attempts WHERE ip=?").run(ip);
    const opaque = randomBytes(32).toString("hex");
    db.prepare("DELETE FROM admin_sessions WHERE hash=? OR expires<=?").run(
      hash(token(q)),
      now,
    );
    db.prepare("INSERT INTO admin_sessions(hash,expires,renew_until) VALUES(?,?,?)").run(
      hash(opaque),
      now + duration,
      now + maximumDuration,
    );
    r.clearCookie(cookie, {
      path: "/api",
      httpOnly: true,
      sameSite: "strict",
      secure,
    });
    setCookie(r, opaque, duration);
    r.set("Cache-Control", "no-store").json({ expires: now + duration });
  });
  app.get("/api/admin/session", admin, (q, r) => {
    r.json(sessionStatus(q.adminSession));
  });
  app.post("/api/admin/session/renew", admin, (q, r) => {
    const now = Date.now();
    const session = q.adminSession;
    if (session.expires <= now) return r.status(401).json({ error: "Session animateur expirée. Reconnectez-vous." });
    if (session.expires < session.renew_until && session.expires - now <= warningPeriod) {
      session.expires = Math.min(now + duration, session.renew_until);
      db.prepare("UPDATE admin_sessions SET expires=? WHERE hash=?").run(session.expires, hash(token(q)));
      setCookie(r, token(q), session.expires - now);
    }
    r.json(sessionStatus(session));
  });
  app.post("/api/admin/logout", csrf, (q, r) => {
    db.prepare("DELETE FROM admin_sessions WHERE hash=?").run(hash(token(q)));
    r.clearCookie(cookie, {
      path: "/api",
      httpOnly: true,
      sameSite: "strict",
      secure,
    });
    setCookie(r, "", 0);
    r.json({ ok: true });
  });
  return admin;
}
