import express from "express";
import { DatabaseSync } from "node:sqlite";
import { randomUUID as id, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import { composePrompt, contextMargin, editOutputTokens, finalOutputTokens, maxHtmlBytes, maxImportHtmlBytes, maxOutputTokens, minPromptAllowance, promptVersion, requiredContext } from "./prompts.js";
import { applyEdits, maxEditSteps, prepareEdit, scriptSyntaxIssue, verifyScriptSyntax, wishSteps } from "./edits.js";
import { assemble, finalFilename, maxFinalTeams, mergedDocument, mockNarrative, readFusion, readNarrative } from "./final.js";
import { budgetLimit, configIssues, containsServerSecret, countApiInput, generateGame, generateLocal, generationConfig, hasHtmlDocumentBoundary, listLocalModels, listWorkshopApiModels, localContext, OllamaError, ollamaUnavailable, openAiFailure, validateHtml, workshopApiConfig } from "./provider.js";
import { installAdmin } from "./admin.js";
import { testStartup } from "./validator.js";
import { migrate } from "./migrations.js";
import { addLinkCode, linkCode, resolveLink } from "./linkCodes.js";
import { isLinkCode } from "../shared/linkCodes.js";
import { discoverNetwork, privateIPv4 } from "./network.js";
import { escapeBridge, mockInfo, withGamePrelude } from "../shared/presentation.js";
import { validWish } from "../shared/wishes.js";
import { renderMock } from "./mock.js";
const aiUnavailable = "La génération IA est indisponible. Contactez l’animateur.";
const teamWishesUnavailable = "Les vœux de votre équipe sont momentanément indisponibles. Contactez l’animateur.";
let providerUnavailable = false;
let runningWorkshop = null;
let runningWish;
const secret = () => randomBytes(24).toString("hex"),
  db = new DatabaseSync(process.env.DB_PATH || "djinnia.sqlite");
db.exec(
  `PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,name TEXT,html TEXT,published INTEGER DEFAULT 0); CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY,session TEXT,name TEXT,pseudo TEXT,token TEXT,code TEXT,current TEXT); CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY,team TEXT,html TEXT,wish TEXT); CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,team TEXT,wish TEXT,status TEXT,cost REAL,error TEXT);`,
);

const network = discoverNetwork({
  port: Number(process.env.PORT || 3000),
  publicURL: process.env.PUBLIC_APP_URL,
  blockedValues: [process.env.OPENAI_API_KEY, process.env.ADMIN_SECRET],
});
const allowedOrigins = new Set(
  [
    process.env.APP_ORIGIN,
    network.configured,
    ...network.options.map((o) => o.url),
  ].filter(Boolean),
);
const all = (s, ...p) => db.prepare(s).all(...p),
  one = (s, ...p) => db.prepare(s).get(...p),
  run = (s, ...p) => db.prepare(s).run(...p);
db.exec(
  `CREATE TABLE IF NOT EXISTS candidates(id TEXT PRIMARY KEY,team TEXT,job TEXT,base TEXT,html TEXT,status TEXT,repair_used INTEGER DEFAULT 0);CREATE TABLE IF NOT EXISTS repairs(job TEXT PRIMARY KEY,candidate TEXT);CREATE TABLE IF NOT EXISTS preparations(session TEXT PRIMARY KEY,html TEXT,name TEXT,revision TEXT,previewed INTEGER DEFAULT 0);`,
);
migrate(db, process.env.OLLAMA_MODEL?.trim());
const codeFor = (kind, resource) => linkCode(db, kind, resource);
const publicId = (kind, ref) => resolveLink(db, kind, ref);
const workshopId = ref => publicId("workshop", ref);
const teamLinks = team => ({
  ...team,
  code: codeFor("team", team.id),
  gameCode: team.current ? codeFor("game", team.current) : null,
});
const savedSettings = () => one("SELECT mode,local_model,api_model FROM generation_setting WHERE id=1") ??
  { mode: "mock", local_model: null, api_model: null };
const teamBudgetCents = () => one("SELECT team_budget_cents FROM generation_setting WHERE id=1")?.team_budget_cents ?? 100;
function withinTeamBudget(team, reserve, job = null) {
  const { used } = one("SELECT COALESCE(SUM(cost),0) AS used FROM jobs WHERE team=? AND id IS NOT ?", team, job);
  const limit = teamBudgetCents() / 100;
  return Number(used.toFixed(9)) < limit && Number((used + reserve).toFixed(9)) <= limit;
}
const currentConfig = () => {
  const { mode, local_model, api_model } = savedSettings();
  return generationConfig(mode, local_model, api_model);
};
// Legacy queued jobs have no reliable provider or price snapshot.
run("UPDATE jobs SET status='error',cost=0,error='Configuration antérieure : relancez la génération.' WHERE status='queued' AND provider_config IS NULL");

run(
  "UPDATE jobs SET status='error',cost=CASE WHEN provider_called=0 THEN 0 ELSE cost END,error='Redémarrage : votre jeu est conservé.' WHERE status IN ('running','building','testing','repairing')",
);
run(
  "UPDATE jobs SET status='repairing',error=NULL WHERE kind IN ('user','create') AND status!='cancelled' AND id IN (SELECT wish_id FROM jobs WHERE kind='repair' AND status='queued')",
);
run("UPDATE candidates SET status='failed' WHERE status='testing'");
const app = express(),
  games = express();
app.use((q, r, n) => {
  const json = r.json.bind(r);
  r.json = (value) => {
    const key = process.env.OPENAI_API_KEY;
    return json(
      key
        ? JSON.parse(JSON.stringify(value, (name, item) =>
            typeof item === "string" ? item.replaceAll(key, "[redacted]") : item))
        : value,
    );
  };
  n();
});
const parseJson = express.json({ limit: "200kb" });
const parseHtmlImport = express.json({ limit: 6 * maxImportHtmlBytes + 10000 });
app.use((q, r, n) => {
  const importing = q.method === "POST" && /^\/api\/admin\/sessions\/[^/]+\/prepare\/?$/i.test(q.path);
  return (importing ? parseHtmlImport : parseJson)(q, r, n);
});
app.use((q, r, n) => {
  r.set("X-Content-Type-Options", "nosniff");
  if (
    q.method === "POST" &&
    q.headers.origin &&
    !allowedOrigins.has(q.headers.origin)
  )
    return r.status(403).json({ error: "Origine refusée" });
  n();
});
const admin = installAdmin(app, db, { allowedOrigins });
const teamForRequest = q => one(
  "SELECT teams.* FROM teams JOIN sessions ON sessions.id=teams.session WHERE teams.id=? AND token=? AND teams.archived=0 AND sessions.archived=0 AND sessions.published=1",
  q.params.id, (q.headers.authorization || "").replace("Bearer ", ""),
);
const fail = (r, n, e) => r.status(n).json({ error: e }),
  auth = (q, r, n) => {
    r.set("Cache-Control", "no-store");
    q.team = teamForRequest(q);
    q.team ? n() : fail(r, 403, "Accès refusé");
  };
function shareFor(s) {
  const base = network.auto;
  if (base && s.share_base !== base)
    run("UPDATE sessions SET share_base=? WHERE id=?", base, s.id);
  return {
    base,
    url: base ? base + (s.code ? "/" + s.code : "/session/" + s.id) : null,
    code: s.code,
    configured: network.configured,
    warning: network.warning,
  };
}

const starter = readFileSync(
    new URL("./starter.html", import.meta.url),
    "utf8",
  ),
  workshopStarters = Object.freeze({
    "rstyle": { name: "Djinn R Style", html: readFileSync(new URL("./games/djinn-r-style.html", import.meta.url), "utf8") },
    "mercenaires": { name: "Le DjinnIA et les mercenaires du désert", html: readFileSync(new URL("./games/djinn-mercenaires.html", import.meta.url), "utf8") },
  }),
  defaultWorkshopStarter = workshopStarters.rstyle,
  total = () => one("SELECT COALESCE((SELECT SUM(cost) FROM jobs),0)+COALESCE((SELECT SUM(cost) FROM removed_usage),0) AS n").n;
const usageColumns = "SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cached_tokens) AS cached, SUM(elapsed_ms) AS elapsed";
const jobProvider = "COALESCE(json_extract(provider_config,'$.mode'),'historique')";
const jobModel = "COALESCE(json_extract(provider_config,'$.model'),'')";
const callsRecorded = "COALESCE(provider_called,CASE WHEN input_tokens IS NOT NULL OR output_tokens IS NOT NULL THEN 1 END)";
function workshopMetrics(workshop) {
  const grouped = new Map();
  const rows = all(`SELECT id,wish_id AS root,kind,
    json_extract(provider_config,'$.mode') AS provider, NULLIF(${jobModel},'') AS model,
    json_extract(provider_config,'$.inputRate') AS inputRate,
    json_extract(provider_config,'$.outputRate') AS outputRate,
    json_extract(provider_config,'$.cachedRate') AS cachedRate,
    input_tokens AS input,output_tokens AS output,cached_tokens AS cached,
    elapsed_ms AS elapsed,${callsRecorded} AS calls,reserved_cost AS reservedCost,
    CASE WHEN input_tokens IS NOT NULL AND output_tokens IS NOT NULL THEN cost
      WHEN json_extract(provider_config,'$.mode') IN ('mock','local') THEN 0 END AS estimatedCost
    FROM jobs WHERE workshop=? AND kind IN ('create','final','repair') ORDER BY rowid`, workshop);
  for (const { id, root, ...attempt } of rows) {
    const key = attempt.kind === "repair" ? root : id;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(attempt);
  }
  return (job) => {
    const attempts = grouped.get(job);
    if (!attempts) return null;
    const called = attempts.filter((attempt) => attempt.calls !== 0);
    const sum = (items, key) => items.length && items.every((item) => Number.isFinite(item[key]))
      ? items.reduce((total, item) => total + item[key], 0) : null;
    return {
      attempts,
      input: sum(called, "input"), output: sum(called, "output"), cached: sum(called, "cached"),
      reservedCost: sum(attempts, "reservedCost"), calls: sum(attempts, "calls"), elapsed: sum(attempts, "elapsed"),
      estimatedCost: sum(called.length ? called : attempts, "estimatedCost"),
    };
  };
}
const selectedPreparation = (session) => one(`
  SELECT p.html,p.name,p.revision,COALESCE(r.previewed,0) AS previewed
  FROM preparations p LEFT JOIN preparation_revisions r ON r.revision=p.revision AND r.session=p.session
  WHERE p.session=?`, session);
function choosePreparation(session, { html, name, revision, previewed = 0 }) {
  run("INSERT OR REPLACE INTO preparations(session,html,name,revision) VALUES(?,?,?,?)", session, html, name, revision);
  return { html, name, revision, previewed };
}
function savePreparation(session, html, name, job = null) {
  const revision = id();
  db.exec("SAVEPOINT save_preparation");
  try {
    run("INSERT INTO preparation_revisions(revision,session,html,name,job) VALUES(?,?,?,?,?)", revision, session, html, name, job);
    const game = choosePreparation(session, { html, name, revision });
    db.exec("RELEASE save_preparation");
    return game;
  } catch (error) {
    db.exec("ROLLBACK TO save_preparation; RELEASE save_preparation");
    throw error;
  }
}
app.get("/api/config", (q, r) => {
  let gameOrigin = process.env.GAME_ORIGIN || "http://localhost:3001";
  try {
    const requested = new URL(q.headers.origin || q.headers.referer || "")
      .origin;
    const ref = new URL(requested);
    const game = new URL(gameOrigin);
    if (
      allowedOrigins.has(requested) &&
      privateIPv4(ref.hostname) &&
      ["localhost", "127.0.0.1"].includes(game.hostname)
    ) {
      game.hostname = ref.hostname;
      gameOrigin = game.origin;
    }
  } catch {}
  r.json({ gameOrigin, mock: currentConfig().mode === "mock" });
});
app.post("/api/sessions", admin, (q, r) => {
  const wishLimit = q.body.wishLimit ?? 10;
  if (!validLimit(wishLimit))
    return fail(r, 400, "Le nombre de vœux doit être un entier entre 1 et 30");
  const sid = id();
  db.exec("BEGIN IMMEDIATE");
  try {
    run(
      "INSERT INTO sessions(id,name,html,wish_limit) VALUES(?,?,?,?)",
      sid,
      String(q.body.name || "Atelier Casablanca").slice(0, 100),
      defaultWorkshopStarter.html,
      wishLimit,
    );
    const code = addLinkCode(db, "workshop", sid);
    savePreparation(sid, defaultWorkshopStarter.html, defaultWorkshopStarter.name);
    db.exec("COMMIT");
    r.json({ id: sid, code });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});
app.get("/api/admin", admin, (q, r) => {
  const config = currentConfig();
  const usage = all(`SELECT provider,model,SUM(cost) AS cost,SUM(calls) AS calls,SUM(repairs) AS repairs,${usageColumns} FROM (
    SELECT ${jobProvider} AS provider,${jobModel} AS model,cost,${callsRecorded} AS calls,kind='repair' AS repairs,
      input_tokens,output_tokens,cached_tokens,elapsed_ms FROM jobs
    UNION ALL SELECT provider,model,cost,calls,repairs,input_tokens,output_tokens,cached_tokens,elapsed_ms FROM removed_usage
  ) GROUP BY provider,model ORDER BY provider,model`);
  r.json({
    sessions: all(
      "SELECT id,name,published,archived,wish_limit AS wishLimit,(SELECT COUNT(*) FROM teams WHERE teams.session=sessions.id AND teams.archived=0) AS teamCount FROM sessions",
    ).map(session => ({ ...session, code: codeFor("workshop", session.id) })),
    cost: total(),
    workshopCosts: one(`SELECT
      COALESCE(SUM(jobs.cost) FILTER(WHERE sessions.archived=0),0) AS active,
      COALESCE(SUM(jobs.cost) FILTER(WHERE sessions.archived=1),0) AS archived,
      COALESCE((SELECT SUM(cost) FROM removed_usage),0) AS removed,
      COALESCE(SUM(jobs.cost) FILTER(WHERE sessions.id IS NULL),0) AS unassigned
      FROM jobs LEFT JOIN teams ON teams.id=jobs.team
      LEFT JOIN sessions ON sessions.id=COALESCE(jobs.workshop,teams.session)`),
    legacyCost: usage.filter((row) => row.provider === "historique").reduce((sum, row) => sum + (row.cost ?? 0), 0),
    modelUsage: usage.filter((row) => ["real", "local"].includes(row.provider)),
    limit: budgetLimit,
    defaultApiModel: config.mode === "real" ? config.model : null,
    activeModel: config.model || null,
    ai: { mode: config.mode, issues: configIssues(config), providerUnavailable: config.mode === "real" && providerUnavailable },
    teams: all(`SELECT teams.id,teams.name,sessions.name AS workshop,
      COUNT(*) FILTER(WHERE jobs.kind='user') AS generations,COUNT(*) FILTER(WHERE jobs.kind='repair') AS repairs,
      COUNT(jobs.id) AS calls,COALESCE(SUM(jobs.cost),0) AS cost
      FROM teams JOIN sessions ON sessions.id=teams.session LEFT JOIN jobs ON jobs.team=teams.id
      WHERE teams.archived=0 AND sessions.archived=0 GROUP BY teams.id ORDER BY sessions.name,teams.name`),
  });
});
async function providerStatus(config) {
  const issues = configIssues(config);
  let error = issues.length ? "Vérifiez " + issues.join(", ") : null;
  if (config.mode === "local" && issues.length === 1 && !config.model)
    error = "Choisissez un modèle Ollama installé, puis cliquez sur Appliquer.";
  if (!error && config.mode === "local") {
    try { await localContext(config, editOutputTokens + 1024); }
    catch (cause) { error = cause instanceof OllamaError ? cause.message : ollamaUnavailable; }
  }
  if (!error && config.mode === "real" && providerUnavailable)
    error = "Le dernier appel API a échoué.";
  return { mode: config.mode, model: config.model || null, available: !error, error };
}
async function localAdmission(config, r) {
  if (configIssues(config).length) {
    fail(r, 503, "La configuration Ollama doit être vérifiée par l’animateur.");
    return null;
  }
  try {
    const context = await localContext(config, 1);
    const current = currentConfig();
    if (current.mode === "local" && current.model === config.model) return { ...config, context };
    fail(r, 409, "Le fournisseur Génis a changé. Réessayez.");
  } catch (error) {
    fail(r, 503, error instanceof OllamaError ? error.message : ollamaUnavailable);
  }
  return null;
}
async function settingsResponse({ mode, local_model, api_model }) {
  const active = await providerStatus(generationConfig(mode, local_model, api_model));
  return { ...active, localModel: local_model, teamBudgetCents: teamBudgetCents(),
    api: mode === "real" ? active : await providerStatus(generationConfig("real", null, api_model)) };
}
app.get("/api/admin/settings", admin, async (q, r) => r.json(await settingsResponse(savedSettings())));
app.post("/api/admin/settings/team-budget", admin, (q, r) => {
  const cents = q.body?.teamBudgetCents;
  if (!Number.isSafeInteger(cents) || cents < 1)
    return fail(r, 400, "Saisissez un montant positif avec deux décimales au maximum.");
  run(`INSERT INTO generation_setting(id,mode,team_budget_cents) VALUES(1,'mock',?)
    ON CONFLICT(id) DO UPDATE SET team_budget_cents=excluded.team_budget_cents`, cents);
  r.json({ teamBudgetCents: cents });
});
app.get("/api/admin/settings/models", admin, async (q, r) => r.json(await listLocalModels()));
async function sendApiModels(r, defaultModel) {
  try {
    r.json({ models: await listWorkshopApiModels(), defaultModel });
  } catch {
    return fail(r, 503, "Impossible de lister les modèles OpenAI. Vérifiez la clé et les droits du projet.");
  }
}
app.get("/api/admin/settings/openai-models", admin, (q, r) =>
  sendApiModels(r, generationConfig("real", null, savedSettings().api_model).model),
);
async function apiModelProblem(model, config) {
  if (!config) return [400, "Modèle OpenAI non autorisé ou sans tarif configuré"];
  const issues = configIssues(config);
  if (issues.length) return [503, "Configuration Génis : " + issues.join(", ")];
  try {
    if (!(await listWorkshopApiModels()).includes(model))
      return [422, "Ce modèle OpenAI est indisponible pour ce projet"];
  } catch {
    return [503, "Impossible de vérifier la disponibilité du modèle OpenAI."];
  }
}
app.post("/api/admin/settings", admin, async (q, r) => {
  const mode = q.body?.mode;
  if (!["mock", "local", "real"].includes(mode)) return fail(r, 400, "Génis invalide");
  const model = mode === "local" && typeof q.body.model === "string" ? q.body.model : null;
  if (mode === "local" && (!model?.trim() || model.length > 512))
    return fail(r, 400, "Choisissez un modèle Ollama installé.");
  if (mode === "local") {
    const active = await providerStatus(generationConfig(mode, model));
    if (!active.available) return fail(r, 422, active.error);
  }
  const apiModel = mode === "real" ? q.body.model : undefined;
  if (apiModel !== undefined) {
    const problem = await apiModelProblem(apiModel, workshopApiConfig(apiModel));
    if (problem) return fail(r, ...problem);
  }
  run(`INSERT INTO generation_setting(id,mode,local_model,api_model) VALUES(1,?,?,?)
    ON CONFLICT(id) DO UPDATE SET mode=excluded.mode,
      local_model=COALESCE(excluded.local_model,generation_setting.local_model),
      api_model=COALESCE(excluded.api_model,generation_setting.api_model)`, mode, model, apiModel ?? null);
  r.json(await settingsResponse(savedSettings()));
});
app.get("/api/admin/sessions/:id", admin, (q, r) => {
  const session = one(
    "SELECT id,name,published,published_revision AS publishedRevision,archived,share_base,wish_limit AS wishLimit FROM sessions WHERE id=?",
    q.params.id,
  );
  if (!session) return fail(r, 404, "Session inconnue");
  session.code = codeFor("workshop", session.id);
  let game = selectedPreparation(session.id);
  if (!game) {
    const old = one("SELECT html FROM sessions WHERE id=?", session.id);
    game = savePreparation(session.id, old.html, "Jeu existant");
    if (session.published && !session.publishedRevision) {
      run("UPDATE sessions SET published_revision=? WHERE id=?", game.revision, session.id);
      session.publishedRevision = game.revision;
    }
  }
  const metrics = workshopMetrics(session.id);
  const revisions = all(`SELECT r.revision,r.name,r.job,j.wish,j.operation,json_extract(j.provider_config,'$.model') AS model
    FROM preparation_revisions r LEFT JOIN jobs j ON j.id=r.job
    WHERE r.session=? ORDER BY r.rowid DESC`, session.id)
    .map(({ job, ...revision }) => ({ ...revision, metrics: metrics(job) }));
  const creation = one(
      `SELECT j.id,j.status,j.error,j.wish,j.operation,json_extract(j.provider_config,'$.model') AS model,
        COALESCE(j.cost,0)+COALESCE((SELECT SUM(cost) FROM jobs WHERE kind='repair' AND wish_id=j.id),0) AS cost,
        CASE WHEN j.elapsed_ms IS NOT NULL THEN j.elapsed_ms+
          COALESCE((SELECT SUM(elapsed_ms) FROM jobs WHERE kind='repair' AND wish_id=j.id),0) END AS elapsed
       FROM jobs j WHERE j.workshop=? AND j.kind='create' ORDER BY j.rowid DESC LIMIT 1`,
      session.id,
  );
  r.json({
    ...session,
    share: shareFor(session),
    game,
    revisions,
    creation: creation ? { ...creation, metrics: metrics(creation.id) } : null,
    creationCost: one("SELECT COALESCE(SUM(cost),0) AS cost FROM jobs WHERE workshop=?", session.id).cost,
    teams: all(
      `SELECT id,name,current,archived,(SELECT COUNT(*) FROM jobs WHERE jobs.team=teams.id AND jobs.kind='user') AS wishesUsed,
       (SELECT COUNT(*) FROM versions AS v WHERE v.team=teams.id AND v.rowid<=(SELECT rowid FROM versions WHERE id=teams.current)) AS versionNumber,
       (SELECT substr(wish,1,100) FROM versions WHERE id=teams.current) AS versionLabel
       FROM teams WHERE session=?`,
      session.id,
    ).map(teamLinks),
  });
});
const validLimit = (value) =>
  Number.isInteger(value) && value >= 1 && value <= 30;
const activeWorkshop = (q, r, n) =>
  one("SELECT id FROM sessions WHERE id=? AND archived=0", q.params.id)
    ? n()
    : fail(r, 404, "Atelier indisponible");
app.post("/api/admin/sessions/:id/quota", admin, (q, r) => {
  if (!one("SELECT id FROM sessions WHERE id=? AND archived=0", q.params.id))
    return fail(r, 404, "Atelier indisponible");
  if (!validLimit(q.body.wishLimit))
    return fail(r, 400, "Le nombre de vœux doit être un entier entre 1 et 30");
  run(
    "UPDATE sessions SET wish_limit=? WHERE id=?",
    q.body.wishLimit,
    q.params.id,
  );
  r.json({ ok: true });
});
function cancelJobs(owner) {
  run(
    "UPDATE jobs SET cost=CASE WHEN status='queued' THEN 0 ELSE cost END,status='cancelled' WHERE (team=? OR workshop=?) AND status IN ('queued','building','testing','repairing')",
    owner, owner,
  );
  run(
    "UPDATE candidates SET status='failed' WHERE status='repairing' AND id IN (SELECT repairs.candidate FROM repairs JOIN jobs ON jobs.id=repairs.job WHERE (jobs.team=? OR jobs.workshop=?) AND jobs.status='cancelled')",
    owner, owner,
  );
}
app.post("/api/admin/sessions/:id/:management", admin, (q, r, n) => {
  if (!["archive", "restore"].includes(q.params.management)) return n();
  const s = one("SELECT * FROM sessions WHERE id=?", q.params.id);
  if (!s) return fail(r, 404, "Atelier inconnu");
  if (q.params.management === "archive" && q.body.confirmed !== true)
    return fail(r, 400, "Confirmez l’archivage de l’atelier");
  db.exec("BEGIN");
  try {
    run(
      "UPDATE sessions SET archived=? WHERE id=?",
      q.params.management === "archive" ? 1 : 0,
      s.id,
    );
    if (q.params.management === "archive") {
      cancelJobs(s.id);
      for (const t of all("SELECT id FROM teams WHERE session=?", s.id))
        cancelJobs(t.id);
    }
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
    return fail(r, 500, "Archivage impossible");
  }
  r.json({ ok: true });
});
app.post("/api/admin/sessions/:id/purge", admin, (q, r) => {
  const workshop = q.params.id;
  if (q.body?.confirmed !== true) return fail(r, 400, "Confirmez la suppression définitive");
  const teams = "SELECT id FROM teams WHERE session=?";
  const jobs = `SELECT id FROM jobs WHERE workshop=? OR team IN (${teams})`;
  const candidates = `SELECT id FROM candidates WHERE job IN (${jobs}) OR team IN (${teams})`;
  db.exec("BEGIN IMMEDIATE");
  try {
    const session = one("SELECT archived FROM sessions WHERE id=?", workshop);
    const active = runningWorkshop === workshop || one(
      `SELECT id FROM jobs WHERE id IN (${jobs}) AND status IN ('queued','running','building','testing','repairing')`,
      workshop, workshop,
    );
    if (!session?.archived || active) {
      db.exec("ROLLBACK");
      return fail(r, 409, active ? "Attendez la fin du traitement en cours" : "Archivez cet atelier avant de le supprimer");
    }
    const saved = run(`INSERT INTO removed_usage
      SELECT ?, ${jobProvider}, strftime('%Y-%m-%dT%H:%M:%fZ','now'), SUM(${callsRecorded}),
      COUNT(*) FILTER(WHERE kind IN ('user','create','final','correction')), COUNT(*) FILTER(WHERE kind='repair'),
      SUM(input_tokens), SUM(output_tokens), SUM(cached_tokens), SUM(elapsed_ms), SUM(cost), ${jobModel}
      FROM jobs WHERE id IN (${jobs}) GROUP BY 2,12`, workshop, workshop, workshop);
    if (!saved.changes)
      run("INSERT INTO removed_usage(workshop,provider,deleted_at) VALUES(?,'historique',strftime('%Y-%m-%dT%H:%M:%fZ','now'))", workshop);
    run(`DELETE FROM repairs WHERE job IN (${jobs}) OR candidate IN (${candidates})`, workshop, workshop, workshop, workshop, workshop);
    run(`DELETE FROM candidates WHERE id IN (${candidates})`, workshop, workshop, workshop);
    run(`DELETE FROM jobs WHERE id IN (${jobs})`, workshop, workshop);
    run(`DELETE FROM versions WHERE team IN (${teams})`, workshop);
    run("DELETE FROM final_revisions WHERE workshop=?", workshop);
    run("DELETE FROM finals WHERE workshop=?", workshop);
    for (const sql of ["DELETE FROM teams WHERE session=?", "DELETE FROM preparation_revisions WHERE session=?", "DELETE FROM preparations WHERE session=?", "DELETE FROM sessions WHERE id=?"])
      run(sql, workshop);
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
    return fail(r, 500, "Suppression impossible, atelier conservé");
  }
  r.json({ ok: true });
});
app.post("/api/admin/sessions/:id/teams/:team/:management", admin, (q, r) => {
  const s = one("SELECT * FROM sessions WHERE id=?", q.params.id),
    t = one(
      "SELECT * FROM teams WHERE id=? AND session=?",
      q.params.team,
      q.params.id,
    );
  if (!s || !t) return fail(r, 404, "Équipe inconnue");
  if (!["archive", "restore"].includes(q.params.management))
    return fail(r, 404, "Action inconnue");
  if (q.params.management === "archive" && q.body.confirmed !== true)
    return fail(r, 400, "Confirmez l’archivage de l’équipe");
  if (
    q.params.management === "restore" &&
    (s.archived ||
      (t.archived &&
        one(
          "SELECT COUNT(*) AS n FROM teams WHERE session=? AND archived=0",
          s.id,
        ).n >= 20))
  )
    return fail(
      r,
      409,
      "Restaurez l’atelier et libérez une place (20 équipes maximum)",
    );
  db.exec("BEGIN");
  try {
    run(
      "UPDATE teams SET archived=? WHERE id=?",
      q.params.management === "archive" ? 1 : 0,
      t.id,
    );
    if (q.params.management === "archive") cancelJobs(t.id);
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
    return fail(r, 500, "Archivage impossible");
  }
  r.json({ ok: true });
});
app.post(
  "/api/admin/sessions/:id/prepare",
  admin,
  activeWorkshop,
  async (q, r) => {
    if (activeJob(q.params.id)) return fail(r, 409, "Une création est en cours");
    const base = one("SELECT revision FROM preparations WHERE session=?", q.params.id)?.revision;
    const selectedStarter = q.body.source === "demo" ? defaultWorkshopStarter
      : Object.hasOwn(workshopStarters, q.body.source) ? workshopStarters[q.body.source] : null;
    const html = selectedStarter ? selectedStarter.html : q.body.html;
    try {
      if (typeof html === "string" && Buffer.byteLength(html) > maxImportHtmlBytes)
        return fail(r, 413, "Le fichier HTML dépasse la limite de 150 000 octets.");
      validateHtml(html);
      if (!selectedStarter) {
        let failure;
        if (!(await testStartup(html, details => { failure = details; })))
          return fail(r, 400, validationMessage("docker_validation", failure.validatorReason));
      }
    } catch {
      return fail(r, 400, "Document HTML invalide");
    }
    if (!one("SELECT id FROM sessions WHERE id=? AND archived=0", q.params.id))
      return fail(r, 404, "Atelier indisponible");
    if (activeJob(q.params.id) ||
        base !== one("SELECT revision FROM preparations WHERE session=?", q.params.id)?.revision)
      return fail(r, 409, "Le jeu sélectionné a changé");
    const name = selectedStarter?.name ?? String(q.body.name || "Jeu importé").slice(0, 100);
    r.json(savePreparation(q.params.id, html, name));
  },
);
app.post("/api/admin/sessions/:id/restore-revision", admin, activeWorkshop, (q, r) => {
  const workshop = q.params.id;
  if (activeJob(workshop)) return fail(r, 409, "Une génération est en cours");
  const revision = typeof q.body?.revision === "string" ? q.body.revision : "";
  const game = one("SELECT html,name,revision,previewed FROM preparation_revisions WHERE session=? AND revision=?", workshop, revision);
  if (!game) return fail(r, 404, "Révision inconnue");
  r.json(choosePreparation(workshop, game));
});
app.post(
  "/api/admin/sessions/:id/preview",
  admin,
  activeWorkshop,
  async (q, r) => {
    const game = selectedPreparation(q.params.id);
    if (!game || game.revision !== q.body.revision)
      return fail(r, 409, "Le jeu sélectionné a changé");
    try {
      validateHtml(game.html);
      if (!(await testStartup(game.html)))
        return fail(
          r,
          400,
          "La prévisualisation n’a pas passé le test de démarrage",
        );
    } catch {
      return fail(r, 400, "Jeu invalide");
    }
    const selected = one(
      "SELECT p.revision FROM preparations p JOIN sessions s ON s.id=p.session WHERE p.session=? AND s.archived=0",
      q.params.id,
    );
    if (selected?.revision !== game.revision)
      return fail(r, 409, "Le jeu sélectionné a changé");
    run("UPDATE preparation_revisions SET previewed=1 WHERE session=? AND revision=?", q.params.id, game.revision);
    r.json({ ok: true });
  },
);
app.post("/api/sessions/:id/publish", admin, activeWorkshop, (q, r) => {
  if (activeJob(q.params.id)) return fail(r, 409, "Une création est en cours");
  const game = selectedPreparation(q.params.id);
  if (!game || !game.previewed || game.revision !== q.body.revision)
    return fail(r, 409, "Prévisualisez le jeu sélectionné avant publication");
  run(
    "UPDATE sessions SET html=?,published=1,published_revision=? WHERE id=?",
    game.html,
    game.revision,
    q.params.id,
  );
  r.json({ ok: true });
});
app.get("/api/sessions/:id", (q, r) => {
  const s = one(
    "SELECT id,name,published,share_base FROM sessions WHERE id=? AND published=1 AND archived=0",
    workshopId(q.params.id),
  );
  if (!s) return fail(r, 404, "Session inconnue");
  s.code = codeFor("workshop", s.id);
  const share = shareFor(s);
  r.json({
    ...s,
    shareBase: share.base,
    shareURL: share.url,
    final: publishedFinal(s.id, "v.title") ?? null,
    teams: all(
      "SELECT id,name,current FROM teams WHERE session=? AND archived=0",
      s.id,
    ).map(teamLinks),
  });
});
app.post("/api/sessions/:id/teams", (q, r) => {
  const s = one(
    "SELECT * FROM sessions WHERE id=? AND published=1 AND archived=0",
    workshopId(q.params.id),
  );
  if (!s) return fail(r, 404, "Jeu non publié");
  if (
    all("SELECT id FROM teams WHERE session=? AND archived=0", s.id).length >=
    20
  )
    return fail(r, 409, "20 équipes maximum");
  const name = typeof q.body.name === "string" ? q.body.name.trim() : "";
  if (!name) return fail(r, 400, "Nom de l’équipe requis");
  const tid = id(),
    vid = id(),
    token = secret();
  const html = currentConfig().mode === "mock" ? renderMock(s.html, 1) : s.html;
  db.exec("BEGIN IMMEDIATE");
  try {
    run("INSERT INTO teams(id,session,name,token,current) VALUES(?,?,?,?,?)", tid, s.id, name.slice(0, 60), token, vid);
    run("INSERT INTO versions VALUES(?,?,?,?)", vid, tid, html, "Jeu initial");
    addLinkCode(db, "team", tid);
    addLinkCode(db, "game", vid);
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
    return fail(r, 500, "Création de l’équipe impossible. Réessayez.");
  }
  r.set("Cache-Control", "no-store").json({ id: tid, token });
});
app.post("/api/sessions/:id/join", (q, r) => {
  const teamId = q.body?.teamId;
  if (typeof teamId !== "string" || !teamId.trim())
    return fail(r, 400, "Équipe requise");
  const t = one(
    "SELECT teams.id,teams.token FROM teams JOIN sessions ON sessions.id=teams.session WHERE teams.id=? AND teams.session=? AND teams.archived=0 AND sessions.published=1 AND sessions.archived=0",
    teamId,
    workshopId(q.params.id),
  );
  t
    ? r.set("Cache-Control", "no-store").json(t)
    : fail(r, 404, "Équipe indisponible dans cet atelier");
});
app.get("/api/teams/:id", auth, (q, r) => {
  const { id, session, name, current, archived } = q.team;
  r.json({
    id,
    session,
    name,
    current,
    code: codeFor("team", id),
    gameCode: codeFor("game", current),
    archived,
    quota: quota(q.team.id),
    versions: all(
      "SELECT id,wish FROM versions WHERE team=? ORDER BY rowid",
      q.team.id,
    ),
    jobs: all(
      "SELECT id,status,error,kind,wish_id FROM jobs WHERE team=? AND kind!='correction' ORDER BY rowid",
      q.team.id,
    ),
    candidates: all(
      "SELECT id,job,base,status,repair_used FROM candidates WHERE team=? AND status IN ('pending','failed','activated') ORDER BY rowid",
      q.team.id,
    ),
  });
});
app.post("/api/teams/:id/restore", auth, (q, r) => {
  if (activeJob(q.team.id))
    return fail(r, 409, "Génération en cours");
  if (
    !one(
      "SELECT id FROM versions WHERE id=? AND team=?",
      q.body.version,
      q.team.id,
    )
  )
    return fail(r, 404, "Version inconnue");
  run("UPDATE teams SET current=? WHERE id=?", q.body.version, q.team.id);
  r.json({ ok: true });
});
const quota = (team) => {
  const used = one(
    "SELECT COUNT(*) AS n FROM jobs WHERE team=? AND kind='user'",
    team,
  ).n;
  const limit = one(
    "SELECT sessions.wish_limit AS n FROM teams JOIN sessions ON sessions.id=teams.session WHERE teams.id=?",
    team,
  ).n;
  return { used, limit, remaining: Math.max(0, limit - used) };
};
const activeJob = (owner) =>
  one(
    "SELECT id FROM jobs WHERE (team=? OR workshop=?) AND status IN ('queued','running','building','testing','repairing')",
    owner, owner,
  );
function promptMode(kind, operation) {
  if (kind === "repair") return "REPAIR";
  if (operation === "correct") return "CORRECT";
  return kind === "create" && operation !== "improve" ? "CREATE" : "MODIFY";
}
const incremental = ({ kind, operation }) => kind === "user" || operation === "improve" || operation === "correct";
const revisionSource = (team, workshop, revision) => workshop
  ? one("SELECT html FROM preparation_revisions WHERE session=? AND revision=?", workshop, revision)?.html
  : one("SELECT html FROM versions WHERE id=? AND team=?", revision, team)?.html;
function budgetReserve(prompt, config, maxTokens) {
  if (config.mode !== "real") return 0;
  // Keep the conservative billing reserve independent of admission to the model's context.
  const input = Buffer.byteLength(prompt.input) + Math.max(minPromptAllowance, Buffer.byteLength(prompt.instructions) + 512);
  return (input * config.inputRate + maxTokens * config.outputRate) / 1e6;
}
const contextHelp = "Le jeu source et la consigne dépassent le contexte du modèle. Essayez un vœu ciblé sur une mécanique ou demandez à l’animateur de choisir un modèle avec davantage de contexte.";
function enqueue(team, wish, html, { repair, wishId, base, workshop = null, operation = null, config = currentConfig(), finalInput = null, finalPrompt } = {}) {
  const kind = finalInput ? "final" : repair ? "repair" : workshop ? "create" : "user";
  if (kind === "user" && quota(team).remaining === 0)
    return { status: 429, error: "Tous vos vœux ont été utilisés" };
  const issues = configIssues(config);
  if (issues.length)
    return { status: 503, error: workshop ? "Configuration Génis : " + issues.join(", ") : aiUnavailable };
  const parentWish = repair && one(
      "SELECT wish,kind,operation FROM jobs WHERE id=? AND team IS ? AND workshop IS ? AND kind IN ('user','create')",
      wishId,
      team,
      workshop,
    );
  if (repair && (!parentWish || one("SELECT id FROM jobs WHERE wish_id=? AND kind='repair'", wishId)))
    return { status: 409, error: "Réparation déjà tentée" };
  if (html && Buffer.byteLength(html) > maxHtmlBytes)
    return { status: 413, error: "Le jeu source dépasse " + maxHtmlBytes + " octets. Sélectionnez une version plus légère." };
  if (html && containsServerSecret(html))
    return { status: 422, error: "Le jeu source contient une donnée privée. Sélectionnez une autre version." };
  const edit = html && incremental(parentWish ?? { kind, operation });
  const mode = promptMode(kind, operation);
  const steps = kind === "repair" ? [""] : wishSteps(wish);
  const reference = repair && edit ? revisionSource(team, workshop, base) : undefined;
  const prepared = config.mode !== "mock" && edit
    ? prepareEdit(mode, html, wish, parentWish?.wish, steps[0], config.context, 1, steps.length,
      reference && !containsServerSecret(reference) ? reference : undefined) : null;
  const prompt = finalPrompt ?? prepared?.prompt ?? composePrompt(mode, wish, html, parentWish?.wish);
  const maxTokens = finalInput && !finalInput.baseHtml ? finalOutputTokens : edit ? editOutputTokens : maxOutputTokens;
  const required = requiredContext(prompt, maxTokens);
  const canVerify = config.mode === "real" && maxTokens < config.context && required <= config.context * 1.25;
  if (config.mode !== "mock" && (((config.mode !== "local" && required > config.context) && !canVerify) || (prepared && !prepared.blocks.length)))
    return { status: 400, error: finalInput?.baseHtml
      ? `Le jeu de base, les jeux d’équipe et la consigne dépassent le contexte configuré (${required} tokens estimés pour ${config.context} disponibles). Sélectionnez moins d’équipes ou changez de modèle.`
      : contextHelp };
  const reserve = budgetReserve(prompt, config, maxTokens);
  if (team && !withinTeamBudget(team, reserve))
    return { status: 409, error: teamWishesUnavailable };
  if (
    config.mode === "real" &&
    (!Number.isFinite(reserve) || total() + reserve > budgetLimit * 0.95)
  )
    return {
      status: 402,
      error: "Budget global insuffisant : contactez l’animateur",
    };
  const jid = id();
  run(
    "INSERT INTO jobs(id,team,wish,status,cost,error,kind,wish_id,base,workshop,provider_config,provider_called,operation,reserved_cost,final_input) VALUES(?,?,?,?,?,?,?,?,?,?,?,0,?,?,?)",
    jid,
    team,
    wish,
    "queued",
    reserve,
    null,
    kind,
    wishId || jid,
    base,
    workshop,
    JSON.stringify(config),
    operation,
    reserve,
    finalInput ? JSON.stringify(finalInput) : null,
  );
  if (repair) run("INSERT INTO repairs VALUES(?,?)", jid, repair);
  return { id: jid };
}
app.get("/api/admin/sessions/:id/openai-models", admin, activeWorkshop, async (q, r) => {
  const config = currentConfig();
  if (config.mode !== "real") return fail(r, 409, "Activez Génis API pour choisir un modèle");
  return sendApiModels(r, config.model);
});
app.post("/api/admin/sessions/:id/create-game", admin, activeWorkshop, async (q, r) => {
  const wish = typeof q.body?.wish === "string" ? q.body.wish : "";
  if (!wish.trim() || wish.length > 20000)
    return fail(r, 400, "Description requise, 20 000 caractères maximum");
  if (containsServerSecret(wish))
    return fail(r, 400, "Description refusée");
  const operation = q.body.operation === undefined ? "create" : q.body.operation;
  if (!["create", "improve", "correct"].includes(operation))
    return fail(r, 400, "Action de génération inconnue");
  const workshop = q.params.id;
  let config = currentConfig();
  if (config.mode === "real") {
    const model = q.body.model === undefined ? config.model : q.body.model;
    config = workshopApiConfig(model);
    const problem = await apiModelProblem(model, config);
    if (problem) return fail(r, ...problem);
    if (currentConfig().mode !== "real") return fail(r, 409, "Le fournisseur Génis a changé");
  } else if (q.body.model !== undefined) {
    return fail(r, 400, "Le choix du modèle est réservé au mode API");
  } else if (config.mode === "local") {
    config = await localAdmission(config, r);
    if (!config) return;
  }
  if (!one("SELECT id FROM sessions WHERE id=? AND archived=0", workshop))
    return fail(r, 404, "Atelier indisponible");
  if (activeJob(workshop)) return fail(r, 409, "Une génération est déjà en cours");
  const game = one("SELECT revision,html FROM preparations WHERE session=?", workshop);
  if ((operation !== "create" || q.body.revision !== undefined) && (!game || q.body.revision !== game.revision))
    return fail(r, 409, "Le jeu sélectionné a changé");
  const source = operation === "create" ? undefined : game.html;
  const result = enqueue(null, wish, source, { workshop, base: game?.revision ?? null, operation, config });
  return result.error ? fail(r, result.status, result.error) : r.status(202).json({ ...result, model: config.model });
});
function publishedFinal(workshop, columns = "v.title,v.html") {
  return one(`SELECT ${columns} FROM finals f JOIN sessions s ON s.id=f.workshop
    JOIN final_revisions v ON v.id=f.published WHERE f.workshop=? AND s.published=1 AND s.archived=0`, workshop);
}
function finalPrivate(workshop, values) {
  const identifiers = [process.env.ADMIN_SECRET, process.env.OPENAI_API_KEY, workshop,
    ...all("SELECT id,token FROM teams").flatMap(({ id, token }) => [id, token])].filter(Boolean);
  return values.some(value => identifiers.some(secret => value.includes(secret)) ||
    /\/(?:api\/(?:admin|teams|sessions|games|config)\b|admin\/sessions\/)/i.test(value));
}
const finalRoute = "/api/admin/sessions/:id/grand-final";
const finalDraft = (workshop) => one(`SELECT f.draft,v.previewed,f.published FROM finals f
  JOIN final_revisions v ON v.id=f.draft AND v.workshop=f.workshop WHERE f.workshop=?`, workshop);
function composeFinal(wish, input, sources, previous) {
  return input.baseHtml
    ? composePrompt("ASSEMBLE", wish, {
        base: input.baseHtml,
        sources: sources.map(({ name, summary, html }) => ({ name, summary, html })),
        ...(input.requireFusion && { requireFusion: true }),
        previous,
      })
    : composePrompt("FINAL", wish, input);
}
app.get(finalRoute, admin, activeWorkshop, (q, r) => {
  const workshop = q.params.id;
  const state = finalDraft(workshop);
  const metrics = workshopMetrics(workshop);
  const revisions = all(`SELECT v.id,v.title,j.id AS job,j.wish,j.final_input AS input,
    CASE WHEN json_type(v.narrative,'$.html')='text' THEN 'merged' ELSE 'sequence' END AS result FROM final_revisions v
    JOIN jobs j ON j.id=v.job WHERE v.workshop=? ORDER BY v.rowid DESC`, workshop)
    .map(({ input, job, ...revision }) => ({ ...revision, levels: JSON.parse(input).levels, metrics: metrics(job) }));
  const job = one("SELECT id,status,error FROM jobs WHERE workshop=? AND kind='final' ORDER BY rowid DESC LIMIT 1", workshop);
  const pastFailures = all(`SELECT id,error FROM jobs WHERE workshop=? AND kind='final' AND status IN ('error','cancelled')
    AND id<>? ORDER BY rowid DESC`, workshop, job?.id ?? "")
    .map(entry => ({ ...entry, metrics: metrics(entry.id) }));
  r.json({ state: state ?? null, revisions, job: job ? { ...job, metrics: metrics(job.id) } : null, pastFailures });
});
app.post(finalRoute, admin, activeWorkshop, async (q, r) => {
  const workshop = q.params.id;
  const { levels, revision, model, mode } = q.body;
  const wish = typeof q.body.wish === "string" ? q.body.wish : "";
  if (wish.length > 3000 || (revision !== undefined && !wish.trim()))
    return fail(r, 400, "Saisissez une consigne de 3 000 caractères maximum.");
  if (mode !== undefined && !["merged", "sequence"].includes(mode))
    return fail(r, 400, "Choisissez une fusion unifiée ou une succession de jeux.");
  let config = currentConfig();
  if (config.mode === "real") {
    const chosen = model ?? config.model;
    config = workshopApiConfig(chosen);
    const problem = await apiModelProblem(chosen, config);
    if (problem) return fail(r, ...problem);
    if (currentConfig().mode !== "real") return fail(r, 409, "Le fournisseur Génis a changé");
  } else if (model !== undefined) return fail(r, 400, "Le choix du modèle est réservé au mode API");
  else if (config.mode === "local") {
    config = await localAdmission(config, r);
    if (!config) return;
  }
  const session = one("SELECT html FROM sessions WHERE id=? AND archived=0", workshop);
  if (!session)
    return fail(r, 404, "Atelier indisponible");
  if (activeJob(workshop)) return fail(r, 409, "Une génération est déjà en cours dans cet atelier.");
  let previous, previousInput;
  let selection;
  if (revision !== undefined) {
    if (typeof revision !== "string" || finalDraft(workshop)?.draft !== revision)
      return fail(r, 409, "Le brouillon sélectionné a changé.");
    const original = one(`SELECT v.narrative,j.final_input FROM final_revisions v JOIN jobs j ON j.id=v.job
      WHERE v.id=? AND v.workshop=?`, revision, workshop);
    if (!original) return fail(r, 404, "Assemblage introuvable");
    previous = JSON.parse(original.narrative);
    previousInput = JSON.parse(original.final_input);
    selection = previousInput.levels;
    if (config.mode === "mock" && previous.html)
      return fail(r, 422, "Pour réviser ce jeu intégré, choisissez un fournisseur Local ou API dans Génis.");
  } else {
    if (!Array.isArray(levels) || levels.length < 1 || levels.length > maxFinalTeams ||
        !levels.every(item => typeof item?.team === "string" && typeof item.version === "string") ||
        new Set(levels.map(item => item.team)).size !== levels.length)
      return fail(r, 400, "Sélectionnez des équipes distinctes, de 1 à " + maxFinalTeams + ".");
    selection = levels;
  }
  const frozen = [];
  const sources = [];
  for (const { team, version } of selection) {
    const game = one(`SELECT t.name,t.current,v.html,v.wish,
      (SELECT COUNT(*) FROM versions n WHERE n.team=t.id AND n.rowid<=v.rowid) AS number
      FROM teams t JOIN versions v ON v.team=t.id WHERE t.session=? AND t.archived=0 AND t.id=? AND v.id=?`,
    workshop, team, version);
    if (!game || (!previous && game.current !== version))
      return fail(r, 409, "Une équipe ou sa version a changé. Actualisez la sélection avant de relancer.");
    if (typeof game.html !== "string")
      return fail(r, 422, game.name + " ne fournit pas de document HTML.");
    if (Buffer.byteLength(game.html) > maxHtmlBytes)
      return fail(r, 413, game.name + " dépasse la limite de " + maxHtmlBytes + " octets par jeu source.");
    try { validateHtml(game.html); }
    catch { return fail(r, 422, game.name + " ne fournit pas un document HTML autonome valide."); }
    frozen.push({ team, version, name: game.name, number: game.number, summary: game.wish || "Jeu de l’équipe" });
    sources.push({ ...frozen.at(-1), html: game.html });
  }
  const assemblyMode = mode ?? previousInput?.mode;
  if (assemblyMode && previous && assemblyMode !== (previous.html ? "merged" : "sequence"))
    return fail(r, 409, "Pour changer de mode, lancez un nouvel assemblage.");
  const requireFusion = assemblyMode === "merged" || (!assemblyMode && (q.body.requireFusion === true || previousInput?.requireFusion === true));
  if (requireFusion && config.mode === "mock")
    return fail(r, 422, "Choisissez un fournisseur Local ou API pour la fusion unifiée.");
  const sendSources = config.mode !== "mock" && assemblyMode !== "sequence";
  const baseHtml = sendSources ? previousInput?.baseHtml ?? session.html : undefined;
  if (sendSources) {
    if (typeof baseHtml !== "string" || Buffer.byteLength(baseHtml) > maxHtmlBytes)
      return fail(r, 422, "Le jeu de base est indisponible ou dépasse " + maxHtmlBytes + " octets.");
    try { validateHtml(baseHtml); }
    catch { return fail(r, 422, "Le jeu de base ne fournit pas un document HTML autonome valide."); }
  }
  if (finalPrivate(workshop, [wish, baseHtml ?? "", previous?.html ?? "", ...sources.flatMap(({ name, summary, html }) => [name, summary, html]), JSON.stringify(previous ?? {})]))
    return fail(r, 422, "Retirez les identifiants privés et les liens internes de la consigne et des jeux sources.");
  const finalInput = { levels: frozen, baseHtml, previous: baseHtml ? undefined : previous, mode: assemblyMode, ...(requireFusion && { requireFusion }) };
  const finalPrompt = composeFinal(wish, finalInput, sources, previous);
  const job = enqueue(null, wish, undefined, { workshop, base: revision ?? null, config, finalInput, finalPrompt });
  return job.error ? fail(r, job.status, job.error) : r.status(202).json(job);
});
app.get(finalRoute + "/preview", admin, activeWorkshop, (q, r) => {
  const draft = one("SELECT id,html FROM final_revisions WHERE workshop=? AND id=?", q.params.id, finalDraft(q.params.id)?.draft ?? null);
  return draft ? r.json(draft) : fail(r, 404, "Aucun brouillon à prévisualiser");
});
app.post(finalRoute + "/:action", admin, activeWorkshop, (q, r) => {
  const workshop = q.params.id;
  const { revision } = q.body;
  if (typeof revision !== "string") return fail(r, 400, "Révision requise");
  const state = finalDraft(workshop);
  if (activeJob(workshop)) return fail(r, 409, "Attendez la fin de la génération.");
  switch (q.params.action) {
    case "restore":
      if (!one("SELECT 1 FROM final_revisions WHERE workshop=? AND id=?", workshop, revision))
        return fail(r, 404, "Assemblage introuvable");
      run("UPDATE finals SET draft=? WHERE workshop=?", revision, workshop);
      break;
    case "preview":
    case "publish":
      if (state?.draft !== revision) return fail(r, 409, "Le brouillon sélectionné a changé.");
      if (q.params.action === "publish") {
        if (!state.previewed) return fail(r, 409, "Prévisualisez ce brouillon avant de le publier.");
        if (!one("SELECT 1 FROM sessions WHERE id=? AND published=1", workshop))
          return fail(r, 409, "Publiez d’abord l’atelier.");
        run("UPDATE finals SET published=draft WHERE workshop=?", workshop);
      } else run("UPDATE final_revisions SET previewed=1 WHERE workshop=? AND id=?", workshop, revision);
      break;
    default: return fail(r, 404, "Action inconnue");
  }
  r.json({ ok: true });
});
app.post("/api/teams/:id/wish", auth, async (q, r) => {
  const wish = q.body?.wish;
  if (!validWish(wish))
    return fail(r, 400, "Saisissez un vœu de 2 000 caractères maximum, avec des caractères Unicode valides.");
  if (containsServerSecret(wish))
    return fail(r, 400, "Vœu refusé");
  if (activeJob(q.team.id)) return fail(r, 409, "Une génération est déjà en cours");
  let config = currentConfig();
  if (config.mode === "local" && quota(q.team.id).remaining > 0) {
    config = await localAdmission(config, r);
    if (!config) return;
    q.team = teamForRequest(q);
    if (!q.team) return fail(r, 403, "Accès refusé");
    if (activeJob(q.team.id)) return fail(r, 409, "Une génération est déjà en cours");
  }
  const source = one("SELECT html FROM versions WHERE id=? AND team=?", q.team.current, q.team.id);
  if (!source) return fail(r, 409, "Le jeu courant est indisponible.");
  const result = enqueue(
    q.team.id,
    wish,
    source.html,
    { base: q.team.current, config },
  );
  result.error
    ? fail(r, result.status, result.error)
    : r.status(202).json(result);
});
app.post("/api/teams/:id/correct", auth, (q, r) =>
  fail(r, 410, "Utilisez un vœu pour modifier votre jeu."),
);
app.post("/api/teams/:id/candidates/:candidate/:action", auth, (q, r) =>
  fail(r, 410, "Les versions sont activées automatiquement après validation"),
);
app.post("/api/teams/:id/jobs/:job/cancel", auth, (q, r) => {
  const j = one(
    "SELECT * FROM jobs WHERE id=? AND team=?",
    q.params.job,
    q.team.id,
  );
  if (!j) return fail(r, 404, "Vœu inconnu");
  const wishId = j.wish_id || j.id;
  run(
    "UPDATE jobs SET cost=CASE WHEN status='queued' THEN 0 ELSE cost END,status='cancelled' WHERE wish_id=? AND team=? AND status IN ('queued','building','testing','repairing')",
    wishId,
    q.team.id,
  );
  if (runningWish?.id === wishId) runningWish.controller.abort();
  r.json({ ok: true });
});
const cancelled = (j) =>
  one("SELECT status FROM jobs WHERE id=?", j.id).status === "cancelled";
function logJob(j, event, details) {
  console.info(JSON.stringify({ time: new Date().toISOString(), event, job: j.id, kind: j.kind, ...details }));
}
function failWish(j, message) {
  if (cancelled(j)) return;
  if (j.kind === "repair") {
    logJob(j, "generation_repair_failed", { parentJob: j.wish_id });
    message = "La réparation automatique a échoué. " + message;
  }
  run("UPDATE jobs SET status='error',error=? WHERE id=?", message, j.id);
  if (j.kind === "repair")
    run(
      "UPDATE jobs SET status='error',error=? WHERE id=? AND status!='cancelled'",
      message,
      j.wish_id,
    );
}
function validationMessage(code, reason) {
  if (code === "output_contract") return "Le modèle doit renvoyer un seul document HTML, sans texte ni Markdown autour.";
  if (code === "invalid_html") return "Le modèle a renvoyé un document HTML invalide.";
  if (code === "html_size") return "Le jeu généré dépasse la limite de " + maxHtmlBytes + " octets.";
  if (code === "invalid_edit") return "La modification proposée est inapplicable ou introduit une erreur de syntaxe. Précisez la mécanique à modifier et réessayez.";
  if (code === "unfinished_edit") return "Le modèle n’a pas terminé les modifications nécessaires. Décrivez une règle à la fois ou demandez à l’animateur de changer de modèle.";
  return {
    script_syntax: "Le jeu contient une erreur de syntaxe JavaScript.",
    script_runtime: "Une erreur JavaScript empêche le bon démarrage du jeu.",
    empty_game: "Le jeu ne présente aucun contenu visible au démarrage.",
    blocked_resource: "Le jeu tente de charger une ressource interdite. Il doit fonctionner hors ligne.",
    page_load: "Le jeu n’a pas fini de se charger pendant le test Docker.",
    timeout: "Le validateur Docker a dépassé son délai. Réessayez ou contactez l’animateur.",
  }[reason] ?? "Le validateur Docker est indisponible. Contactez l’animateur.";
}
function failedAttempt(j, html, cid, code, details = {}) {
  logJob(j, "generation_validation_failed", { code, ...details });
  const message = validationMessage(code, details.validatorReason);
  if (j.kind !== "repair" && html && cid && !["spawn_error", "runner_error", "timeout"].includes(details.validatorReason)) {
    const next = enqueue(
      j.team,
      "Répare ce défaut. " + message,
      html,
      { repair: cid, wishId: j.id, base: j.base, workshop: j.workshop, config: JSON.parse(j.provider_config) },
    );
    if (!next.error) {
      run("UPDATE jobs SET status='repairing',error=NULL WHERE id=?", j.id);
      run("UPDATE candidates SET repair_used=1 WHERE id=?", cid);
      return;
    }
    failWish(
      j,
      message + " La réparation n’a pas pu être lancée. " + next.error + " Votre jeu précédent est conservé.",
    );
    return;
  }
  failWish(
    j,
    message + " Votre jeu précédent est conservé.",
  );
}

async function generateForJob(j, root, config, source, fullPrompt, fullOutput, started, reference) {
  const edit = source && incremental(root);
  const mode = promptMode(j.kind, j.operation);
  const steps = edit && j.kind !== "repair" ? wishSteps(j.wish) : [""];
  const limit = edit && j.kind !== "repair" ? maxEditSteps : 1;
  let maxTokens = edit ? editOutputTokens : fullOutput;
  const originalWish = j.kind === "repair" ? root.wish : undefined;
  let html = source, followup = "", applied = 0;
  let cost = 0, inputs = 0, outputs = 0, caches = 0, allUsage = true, allCaches = true;
  let available = config.context;
  let retries = 0, retryFeedback = "";
  for (let i = 0; i < limit;) {
    let response, context, required, countedInput;
    const step = [steps[i], followup].filter(Boolean).join("\n");
    try {
      if (i === 0 && retries === 0 && config.mode === "local") available = await localContext(config, 1);
      if (cancelled(j)) return;
      const prepared = edit && prepareEdit(mode, html, j.wish, originalWish, step, available, i + 1, steps.length, reference, retryFeedback, maxTokens);
      const prompt = prepared?.prompt ?? fullPrompt;
      required = requiredContext(prompt, maxTokens);
      if (config.mode === "real" && required >= available * 0.75 && (!prepared || prepared.blocks.length)) {
        countedInput = await countApiInput(prompt, config);
        if (countedInput !== null) required = countedInput + maxTokens;
      }
      if (cancelled(j)) return;
      if ((config.mode !== "local" && required > available) || (prepared && !prepared.blocks.length)) {
        run("UPDATE jobs SET cost=? WHERE id=?", cost, j.id);
        logJob(j, "generation_context_refused", { required, available, step: i + 1, maxTokens, countedInput });
        failWish(j, contextHelp + " Votre jeu précédent est conservé.");
        return;
      }
      // Local Ollama is the authority on context fit. Do not reject an estimated overflow here;
      // generateLocal uses truncate:false and shift:false, so Ollama must explicitly accept or reject it.
      if (config.mode === "local" && required > available)
        logJob(j, "generation_context_overcommit", { required, available, step: i + 1, maxTokens });
      const reserve = budgetReserve(prompt, config, maxTokens);
      if (i === 0 && retries === 0 && config.mode === "real" && j.team && !withinTeamBudget(j.team, j.cost ?? 0, j.id)) {
        run("UPDATE jobs SET cost=0 WHERE id=?", j.id);
        failWish(j, teamWishesUnavailable);
        return;
      }
      if ((i > 0 || retries > 0) && config.mode === "real") {
        if ((j.team && !withinTeamBudget(j.team, cost + reserve, j.id)) || total() + reserve > budgetLimit * 0.95) {
          failWish(j, "Budget insuffisant pour terminer les modifications. Votre jeu précédent est conservé.");
          return;
        }
        run("UPDATE jobs SET cost=?,reserved_cost=COALESCE(reserved_cost,0)+? WHERE id=?", cost + reserve, reserve, j.id);
      }
      run("UPDATE jobs SET provider_called=COALESCE(provider_called,0)+1 WHERE id=?", j.id);
      if (j.team && config.mode === "local") runningWish = { id: root.id, controller: new AbortController() };
      try {
        const signal = runningWish?.controller.signal;
        if (config.mode === "local") {
          context = Math.min(available, 2 ** Math.ceil(Math.log2(required)));
          response = await generateLocal(config, prompt, context, maxTokens, signal);
        } else {
          response = await generateGame(prompt, config, maxTokens);
          providerUnavailable = false;
        }
      } finally {
        runningWish = undefined;
      }
      const { input_tokens, output_tokens } = response.usage || {};
      const reportedCache = response.usage?.input_tokens_details?.cached_tokens;
      const cached = Number.isSafeInteger(reportedCache) && reportedCache >= 0 && reportedCache <= input_tokens ? reportedCache : null;
      const measured = [input_tokens, output_tokens].every(n => Number.isSafeInteger(n) && n >= 0);
      allUsage &&= measured;
      allCaches &&= cached !== null;
      if (measured) {
        inputs += input_tokens;
        outputs += output_tokens;
        caches += cached ?? 0;
      }
      if (config.mode === "real") {
        const discount = config.cachedRate === undefined ? 0 : (cached ?? 0) * (config.inputRate - config.cachedRate);
        cost += measured ? (input_tokens * config.inputRate - discount + output_tokens * config.outputRate) / 1e6 : reserve;
      }
      run("UPDATE jobs SET cost=?,input_tokens=?,output_tokens=?,cached_tokens=? WHERE id=?",
        cost, allUsage ? inputs : null, allUsage ? outputs : null, allCaches ? caches : null, j.id);
      if (config.mode === "local" || edit) logJob(j, config.mode === "local" ? "ollama_generation_result" : "api_edit_result", {
        model: config.model, context, reason: response.reason, status: response.status, promptVersion,
        elapsedMs: Date.now() - started, totalMs: response.totalMs, loadMs: response.loadMs,
        step: i + 1, required, maxTokens, contextMargin: countedInput ? 0 : contextMargin,
        countedInput, inputTokens: input_tokens, outputTokens: output_tokens,
        outputBytes: Buffer.byteLength(response.output_text), sourceBytes: source ? Buffer.byteLength(source) : 0,
        omittedBlocks: prepared?.omitted, visibleBlocks: prepared?.blocks?.length,
      });
      if (cancelled(j)) return;
      if (response.status !== "completed") {
        const truncated = response.reason === "length" || response.incomplete_details?.reason === "max_output_tokens";
        if (edit && truncated && retries === 0 && maxTokens < maxOutputTokens) {
          retries++;
          maxTokens = Math.min(maxOutputTokens, maxTokens * 1.5);
          retryFeedback = "The previous response was cut off by its output-token limit. Return the complete JSON patch now, with every string and brace closed. Keep the original request and make only the requested changes.";
          logJob(j, "generation_output_retry", { step: i + 1, maxTokens });
          await setImmediate();
          continue;
        }
        const message = response.reason === "length" || response.incomplete_details?.reason === "max_output_tokens"
          ? "La réponse IA est incomplète : la limite de sortie a été atteinte."
          : "La réponse IA est incomplète.";
        failWish(j, message + " Votre jeu précédent est conservé.");
        return;
      }
      if (!edit) return response.output_text;
      try {
        if (containsServerSecret(response.output_text)) throw Error("Secret detected");
        const result = applyEdits(html, prepared.blocks, response.output_text);
        validateHtml(result.html);
        if (!hasHtmlDocumentBoundary(result.html)) throw Error("Invalid document boundary");
        if (!result.applied && !prepared.omitted) throw Error("No changes");
        // Final candidates go through the detailed syntax check and targeted repair in work().
        if (result.next || i + 1 < steps.length) verifyScriptSyntax(result.html);
        ({ html, next: followup } = result);
        applied += result.applied;
      } catch (error) {
        const reason = error.message === "invalid_edit" ? error.cause
          : error instanceof SyntaxError ? "syntax" : "document";
        if ((error.message === "invalid_edit" || error instanceof SyntaxError) && retries === 0) {
          retries++;
          retryFeedback = `The previous JSON patch was rejected (${reason}). The source shown below is unchanged. Recheck the line numbers and anchors, then return a corrected, complete JSON patch for the original request. Ensure the resulting JavaScript has balanced syntax.`;
          logJob(j, "generation_patch_retry", { step: i + 1, reason });
          await setImmediate();
          continue;
        }
        failedAttempt(j, null, null, "invalid_edit", {
          step: i + 1, reason,
        });
        return;
      }
      if (!followup && i + 1 >= steps.length && applied && html !== source) {
        logJob(j, "game_edits_applied", { steps: i + 1, htmlBytes: Buffer.byteLength(html), edits: applied });
        return html;
      }
      // Allow cancellation before another provider request starts. Intermediate HTML lives only in this job.
      await setImmediate();
      i++;
      retries = 0;
      retryFeedback = "";
      maxTokens = edit ? editOutputTokens : fullOutput;
    } catch (cause) {
      if (cancelled(j)) return;
      if (config.mode === "real") providerUnavailable = true;
      const localError = cause instanceof OllamaError ? cause : null;
      const apiError = config.mode === "real" ? openAiFailure(cause) : null;
      logJob(j, "generation_provider_failed", {
        provider: config.mode, model: config.model, context, required, elapsedMs: Date.now() - started, step: i + 1,
        code: localError?.code ?? "provider_error", stage: localError?.stage ?? "generation",
        ...localError?.details, ...apiError?.details,
      });
      const code = localError?.code ?? apiError?.details.apiCode;
      const error = code === "context" || code === "context_length_exceeded" ? contextHelp
        : localError?.code === "memory" ? localError.message + " Choisissez un modèle local plus léger dans Génis."
        : localError?.message ?? (j.kind === "final" ? apiError?.message : null) ?? aiUnavailable;
      failWish(j, error + " Votre jeu précédent est conservé.");
      return;
    }
  }
  failedAttempt(j, null, null, "unfinished_edit");
}

async function work() {
  if (runningWorkshop) return;
  const j = one(
    "SELECT * FROM jobs WHERE status='queued' ORDER BY rowid LIMIT 1",
  );
  if (!j) return;
  const config = JSON.parse(j.provider_config);
  if (j.team && !withinTeamBudget(j.team, j.cost ?? 0, j.id)) {
    run("UPDATE jobs SET cost=0 WHERE id=?", j.id);
    failWish(j, teamWishesUnavailable);
    return;
  }
  if (configIssues(config).length) {
    run("UPDATE jobs SET cost=0 WHERE id=?", j.id);
    failWish(j, aiUnavailable);
    return;
  }
  const owner = j.workshop
    ? one("SELECT id FROM sessions WHERE id=? AND archived=0", j.workshop)
    : one("SELECT teams.id,teams.current,teams.session FROM teams JOIN sessions ON sessions.id=teams.session WHERE teams.id=? AND teams.archived=0 AND sessions.archived=0", j.team);
  if (!owner) {
    cancelJobs(j.workshop || j.team);
    return;
  }
  runningWorkshop = j.workshop || owner.session;
  run("UPDATE jobs SET status='building' WHERE id=?", j.id);
  let html;
  const started = Date.now();
  try {
    const finalInput = j.kind === "final" ? JSON.parse(j.final_input) : null;
    const maxTokens = finalInput && !finalInput.baseHtml ? finalOutputTokens : maxOutputTokens;
    const sources = finalInput?.levels.map(level => ({
      ...level, html: one("SELECT html FROM versions WHERE id=? AND team=?", level.version, level.team)?.html,
    }));
    const previous = finalInput?.baseHtml && j.base
      ? one("SELECT narrative FROM final_revisions WHERE id=? AND workshop=?", j.base, j.workshop) : null;
    if (finalInput && (sources.some(level => !level.html || Buffer.byteLength(level.html) > maxHtmlBytes) ||
        (finalInput.baseHtml && j.base && !previous))) {
      run("UPDATE jobs SET cost=0 WHERE id=?", j.id);
      logJob(j, "grand_final_failed", { stage: "source" });
      failWish(j, "Un jeu source est devenu indisponible. Le Grand final précédent est conservé.");
      return;
    }
    if (!j.workshop) j.base ||= owner.current;
    const root = one("SELECT * FROM jobs WHERE id=?", j.wish_id || j.id);
    const repair = one(
      "SELECT candidates.* FROM repairs JOIN candidates ON candidates.id=repairs.candidate WHERE repairs.job=?",
      j.id,
    );
    const baseHtml = incremental(root) ? revisionSource(j.team, j.workshop, j.base) : undefined;
    const source = repair?.html ?? baseHtml;
    if (incremental(root) && !source) {
      run("UPDATE jobs SET cost=0 WHERE id=?", j.id);
      failWish(j, "Le jeu source est indisponible.");
      return;
    }
    if (config.mode === "mock") {
      if (j.workshop && !finalInput) html = renderMock(source ?? defaultWorkshopStarter.html, 2, root.wish);
      else if (!j.workshop) {
        const initial = one("SELECT html FROM versions WHERE team=? ORDER BY rowid LIMIT 1", j.team);
        html = renderMock(
          initial.html,
          one("SELECT COUNT(*) AS n FROM versions WHERE team=?", j.team).n + 1,
          root.wish,
        );
      }
    } else {
      if (source && (Buffer.byteLength(source) > maxHtmlBytes || containsServerSecret(source))) {
        run("UPDATE jobs SET cost=0 WHERE id=?", j.id);
        throw Error("Unsafe source");
      }
      const prompt = finalInput ? composeFinal(j.wish, finalInput, sources, previous ? JSON.parse(previous.narrative) : undefined)
        : !incremental(root) ? composePrompt(promptMode(j.kind, j.operation), j.wish, source, repair ? root.wish : undefined) : null;
      const reference = repair && baseHtml && !containsServerSecret(baseHtml) ? baseHtml : undefined;
      html = await generateForJob(j, root, config, source, prompt, maxTokens, started, reference);
      if (html === undefined) return;
    }
    if (cancelled(j)) return;
    if (finalInput) {
      let result = config.mode === "mock" ? mockNarrative({ ...finalInput, wish: j.wish }) : undefined;
      if (config.mode !== "mock") try {
        const parsed = JSON.parse(html);
        if (finalInput.mode === "sequence" && parsed?.status && parsed.status !== "sequence")
          throw Error("Unexpected assembly mode");
        result = finalInput.baseHtml && parsed?.status !== "sequence"
          ? readFusion(parsed) : readNarrative(html, sources.length);
        if (finalInput.requireFusion && !result.html && !result.reason)
          result = { reason: "Une fusion unifiée est requise pour cette aventure." };
      } catch {}
      const failure = !result ? ["narrative", "La réponse IA est mal formée. Relancez avec une consigne plus simple."]
        : finalPrivate(j.workshop, [JSON.stringify(result), result.html ?? "", result.reason ?? "", ...sources.flatMap(({ name, html }) => [name, html])])
          ? ["security", "La narration ou un jeu source contient une donnée privée ou un lien interne. Corrigez les entrées avant de relancer."]
        : result.reason ? ["incompatible", "Assemblage impossible selon la consigne. " + result.reason]
        : null;
      if (failure) {
        const [stage, message] = failure;
        logJob(j, "grand_final_failed", { stage });
        failWish(j, message + " Le Grand final précédent est conservé.");
        return;
      }
      let document;
      try {
        if (result.html !== undefined) {
          validateHtml(result.html);
          if (!hasHtmlDocumentBoundary(result.html) || /<(?:iframe|frame)[\s>]/i.test(result.html) ||
              [finalInput.baseHtml, ...sources.map(source => source.html)].some(source => source?.trim() === result.html.trim()))
            throw Error("Le fournisseur n’a pas livré un nouveau jeu autonome unique.");
          document = mergedDocument(result, sources.map(source => source.name));
        } else document = assemble(result, sources);
      }
      catch (error) {
        logJob(j, "grand_final_failed", { stage: "assembly" });
        const message = error instanceof RangeError ? error.message : "Le fichier hors ligne n’a pas pu être assemblé. Vérifiez que la réponse contient un seul jeu HTML autonome.";
        failWish(j, message + " Le Grand final précédent est conservé.");
        return;
      }
      run("UPDATE jobs SET status='testing' WHERE id=?", j.id);
      let validatorReason;
      const onValidationFailure = details => {
        validatorReason = details.validatorReason;
        logJob(j, "grand_final_failed", { stage: "validator", ...details });
      };
      if (!(await testStartup(result.html ?? document, onValidationFailure))) {
        failWish(j, validationMessage("docker_validation", validatorReason) + " Le Grand final précédent est conservé.");
        return;
      }
      if (cancelled(j)) return;
      const revision = id();
      db.exec("BEGIN");
      try {
        run("INSERT INTO final_revisions(id,workshop,title,html,narrative,job) VALUES(?,?,?,?,?,?)", revision, j.workshop, result.title, document, JSON.stringify(result), j.id);
        run(`INSERT INTO finals(workshop,draft) VALUES(?,?)
          ON CONFLICT(workshop) DO UPDATE SET draft=excluded.draft`, j.workshop, revision);
        run("UPDATE jobs SET status='done',error=NULL WHERE id=?", j.id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return;
    }
    if (typeof html !== "string" || !html || containsServerSecret(html)) {
      failedAttempt(j, null, null, "invalid_html");
      return;
    }
    if (Buffer.byteLength(html) > maxHtmlBytes) {
      failedAttempt(j, null, null, "html_size", { htmlBytes: Buffer.byteLength(html) });
      return;
    }
    const cid = id();
    run(
      "INSERT INTO candidates VALUES(?,?,?,?,?,?,?)",
      cid,
      j.team,
      j.id,
      j.base,
      html,
      "testing",
      j.kind === "repair" ? 1 : 0,
    );
    let validationError;
    let validatorDetails;
    try {
      validateHtml(html);
      if (config.mode !== "mock" && !hasHtmlDocumentBoundary(html)) validationError = "output_contract";
    } catch {
      validationError = "invalid_html";
    }
    if (!validationError && config.mode !== "mock" && incremental(root)) {
      const issue = scriptSyntaxIssue(html);
      if (issue) {
        const { script, line, column, kind } = issue;
        validationError = "script_syntax";
        validatorDetails = { validatorReason: "script_syntax", script, line, column, parserReason: kind };
      }
    }
    if (!validationError) {
      run("UPDATE jobs SET status='testing' WHERE id=?", j.id);
      if (!(await testStartup(html, (details) => { validatorDetails = details; })))
        validationError = "docker_validation";
    }
    if (cancelled(j)) {
      run("UPDATE candidates SET status='cancelled' WHERE id=?", cid);
      return;
    }
    if (validationError) {
      run("UPDATE candidates SET status='failed' WHERE id=?", cid);
      failedAttempt(j, html, cid, validationError, {
        htmlBytes: Buffer.byteLength(html), elapsedMs: Date.now() - started, ...validatorDetails,
      });
      return;
    }
    const current = j.workshop
      ? one("SELECT preparations.revision AS current FROM sessions LEFT JOIN preparations ON preparations.session=sessions.id WHERE sessions.id=? AND sessions.archived=0", j.workshop)
      : one("SELECT teams.current FROM teams JOIN sessions ON sessions.id=teams.session WHERE teams.id=? AND teams.archived=0 AND sessions.archived=0", j.team);
    if (!current || current.current !== j.base) {
      run("UPDATE candidates SET status='obsolete' WHERE id=?", cid);
      failWish(
        j,
        "La source du jeu a changé. Votre version courante est conservée.",
      );
      return;
    }
    db.exec("BEGIN");
    try {
      if (j.workshop) {
        const name = root.operation === "improve" ? "Jeu amélioré avec DjinnIA"
          : root.operation === "correct" ? "Jeu corrigé avec DjinnIA" : "Jeu créé avec DjinnIA";
        savePreparation(j.workshop, html, name, root.id);
      }
      else {
        const revision = id();
        run("INSERT INTO versions VALUES(?,?,?,?)", revision, j.team, html, root.wish);
        addLinkCode(db, "game", revision);
        run("UPDATE teams SET current=? WHERE id=?", revision, j.team);
      }
      run("UPDATE candidates SET status='activated' WHERE id=?", cid);
      run(
        "UPDATE jobs SET status='done',error=NULL WHERE id=? OR id=?",
        j.id,
        root.id,
      );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  } catch {
    logJob(j, "generation_failed", { code: "internal_error", elapsedMs: Date.now() - started });
    failWish(
      j,
      "La demande n’a pas pu être réalisée. Votre jeu précédent est conservé.",
    );
  } finally {
    runningWorkshop = null;
    run("UPDATE jobs SET elapsed_ms=? WHERE id=?", Date.now() - started, j.id);
  }
}
setInterval(work, 250);
app.get("/api/games/:id/display", (q, r) => {
  const v = one(
    "SELECT versions.html, sessions.id AS sessionId, teams.id AS teamId FROM versions JOIN teams ON teams.id=versions.team JOIN sessions ON sessions.id=teams.session WHERE versions.id=? AND teams.archived=0 AND sessions.archived=0 AND sessions.published=1",
    publicId("game", q.params.id),
  );
  v
    ? r.json({
        mock: mockInfo(v.html), sessionId: v.sessionId, teamId: v.teamId,
        workshopCode: codeFor("workshop", v.sessionId), teamCode: codeFor("team", v.teamId),
      })
    : fail(r, 404, "Jeu indisponible");
});
const sandboxPolicy = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";
games.get("/grand-final/:id", (q, r) => {
  const game = publishedFinal(workshopId(q.params.id));
  if (!game) return r.sendStatus(404);
  r.set({ "Content-Security-Policy": sandboxPolicy, "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" }).type("html").send(game.html);
});
games.get("/game/:id", (q, r) => {
  const v = one(
    "SELECT versions.html FROM versions JOIN teams ON teams.id=versions.team JOIN sessions ON sessions.id=teams.session WHERE versions.id=? AND teams.archived=0 AND sessions.archived=0 AND sessions.published=1",
    publicId("game", q.params.id),
  );
  if (!v) return r.sendStatus(404);
  if (containsServerSecret(v.html))
    return r.sendStatus(422);
  r.set({
    "Content-Security-Policy":
      sandboxPolicy,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  })
    .type("html")
    .send(withGamePrelude(v.html, escapeBridge));
});
app.use((error, q, r, n) => error.type === "entity.too.large"
  ? fail(r, 413, "Le contenu de la requête est trop volumineux.")
  : fail(r, 400, "Requête invalide"));
const page = (q, r) =>
  r.sendFile(new URL("../dist/index.html", import.meta.url).pathname);
app.get("/", (q, r, n) => {
  if (q.query.session)
    return r.redirect(
      "/session/" + encodeURIComponent(String(q.query.session)),
    );
  if (q.query.game)
    return r.redirect("/play/" + encodeURIComponent(String(q.query.game)));
  n();
});
app.get("/admin/login", page);
app.get(["/admin", "/admin/{*path}"], admin, page);
app.get(["/session/:id/grand-final/telecharger", "/:id/f/telecharger"], (q, r) => {
  const game = publishedFinal(workshopId(q.params.id));
  if (!game) return r.status(404).send("Grand final indisponible");
  r.set({ "Content-Security-Policy": sandboxPolicy, "Cache-Control": "no-store" })
    .attachment(finalFilename(game.title)).type("html").send(game.html);
});
app.get(["/session/:id/grand-final", "/:id/f"], (q, r) =>
  publishedFinal(workshopId(q.params.id), "v.title") ? page(q, r) : r.status(404).send("Grand final indisponible"),
);
const workshopPage = (q, r) =>
  one(
    "SELECT id FROM sessions WHERE id=? AND published=1 AND archived=0",
    workshopId(q.params.id),
  )
    ? page(q, r)
    : r.status(404).send("Atelier indisponible");
app.get(["/session/:id", "/session/:id/galerie", "/:id/g"], workshopPage);
app.get(["/session/:id/equipe/:team", "/:id/e/:team"], (q, r) =>
  one(
    "SELECT teams.id FROM teams JOIN sessions ON sessions.id=teams.session WHERE teams.id=? AND sessions.id=? AND teams.archived=0 AND sessions.archived=0 AND sessions.published=1",
    publicId("team", q.params.team),
    workshopId(q.params.id),
  )
    ? page(q, r)
    : r.status(404).send("Équipe indisponible"),
);
app.get("/play/:id", (q, r) =>
  one(
    "SELECT versions.id FROM versions JOIN teams ON teams.id=versions.team JOIN sessions ON sessions.id=teams.session WHERE versions.id=? AND teams.archived=0 AND sessions.archived=0 AND sessions.published=1",
    publicId("game", q.params.id),
  )
    ? page(q, r)
    : r.status(404).send("Création indisponible"),
);
app.use(express.static("dist"));
app.get("/:id", (q, r, next) => isLinkCode(q.params.id) ? workshopPage(q, r) : next());
app.get("/{*path}", (q, r) =>
  r.sendFile(new URL("../dist/index.html", import.meta.url).pathname),
);
app.listen(Number(process.env.PORT || 3000), "0.0.0.0");
games.listen(Number(process.env.GAME_PORT || 3001), "0.0.0.0");
