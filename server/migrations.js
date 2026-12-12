import { addLinkCode } from "./linkCodes.js";

export function migrate(db, legacyLocalModel) {
  db.exec("BEGIN");
  try {
    db.exec(
      "CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY)",
    );
    for (const [table, column, type] of [
      ["sessions", "archived", "INTEGER NOT NULL DEFAULT 0"],
      ["teams", "archived", "INTEGER NOT NULL DEFAULT 0"],
      ["sessions", "share_base", "TEXT"],
      [
        "sessions",
        "wish_limit",
        "INTEGER NOT NULL DEFAULT 10 CHECK(wish_limit BETWEEN 1 AND 30)",
      ],
      ["jobs", "kind", "TEXT NOT NULL DEFAULT 'user'"],
      ["jobs", "wish_id", "TEXT"],
      ["jobs", "base", "TEXT"],
      ["jobs", "workshop", "TEXT"],
      ["jobs", "input_tokens", "INTEGER"],
      ["jobs", "output_tokens", "INTEGER"],
      ["jobs", "cached_tokens", "INTEGER"],
      ["jobs", "elapsed_ms", "INTEGER"],
      ["jobs", "provider_config", "TEXT"],
      ["jobs", "provider_called", "INTEGER"],
      ["jobs", "operation", "TEXT"],
      ["jobs", "reserved_cost", "REAL"],
    ]) {
      if (
        !db
          .prepare(`PRAGMA table_info(${table})`)
          .all()
          .some((c) => c.name === column)
      )
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
    db.exec("INSERT OR IGNORE INTO schema_migrations VALUES(1)");
    if (
      !db.prepare("SELECT version FROM schema_migrations WHERE version=2").get()
    ) {
      if (
        db.prepare("SELECT name FROM sqlite_master WHERE name='repairs'").get()
      ) {
        db.exec(
          "UPDATE jobs SET kind='repair' WHERE id IN (SELECT job FROM repairs)",
        );
        db.exec(
          "UPDATE jobs SET wish_id=(SELECT candidates.job FROM repairs JOIN candidates ON candidates.id=repairs.candidate WHERE repairs.job=jobs.id) WHERE kind='repair'",
        );
        // Old technical candidates remain retained, but cannot await a removed student decision.
        db.exec(
          "UPDATE jobs SET status='legacy' WHERE status='ready'; UPDATE candidates SET status='legacy_'||status WHERE status IN ('pending','failed','repairing')",
        );
      }
      db.exec(
        "UPDATE jobs SET wish_id=id WHERE kind='user';INSERT INTO schema_migrations VALUES(2)",
      );
    }
    db.exec("CREATE TABLE IF NOT EXISTS generation_setting(id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL)");
    if (!db.prepare("SELECT version FROM schema_migrations WHERE version=3").get()) {
      db.exec("ALTER TABLE generation_setting ADD COLUMN local_model TEXT");
      if (legacyLocalModel)
        db.prepare("UPDATE generation_setting SET local_model=? WHERE id=1").run(legacyLocalModel);
      db.exec("INSERT INTO schema_migrations VALUES(3)");
    }
    if (!db.prepare("SELECT version FROM schema_migrations WHERE version=4").get()) {
      const previous = db.prepare("SELECT name FROM sqlite_master WHERE name='removed_usage'").get();
      if (previous) db.exec("ALTER TABLE removed_usage RENAME TO removed_usage_v3");
      db.exec(`
        CREATE TABLE removed_usage(
          workshop TEXT NOT NULL, provider TEXT NOT NULL, deleted_at TEXT NOT NULL,
          calls INTEGER, generations INTEGER, repairs INTEGER, input_tokens INTEGER,
          output_tokens INTEGER, cached_tokens INTEGER, elapsed_ms INTEGER, cost REAL,
          model TEXT NOT NULL DEFAULT '', PRIMARY KEY(workshop, provider, model)
        );
      `);
      if (previous) {
        db.exec(`
          INSERT INTO removed_usage(workshop,provider,deleted_at,calls,generations,repairs,input_tokens,output_tokens,cached_tokens,elapsed_ms,cost)
          SELECT workshop,provider,deleted_at,calls,generations,repairs,input_tokens,output_tokens,cached_tokens,elapsed_ms,cost FROM removed_usage_v3;
          DROP TABLE removed_usage_v3;
        `);
      }
      db.exec("INSERT INTO schema_migrations VALUES(4)");
    }
    if (!db.prepare("SELECT version FROM schema_migrations WHERE version=5").get()) {
      db.exec(`
        CREATE TABLE preparation_revisions(
          revision TEXT PRIMARY KEY, session TEXT NOT NULL, html TEXT NOT NULL,
          name TEXT NOT NULL, job TEXT
        );
        CREATE INDEX preparation_revisions_session ON preparation_revisions(session);
      `);
      if (db.prepare("SELECT name FROM sqlite_master WHERE name='preparations'").get()) {
        db.exec(`
          INSERT INTO preparations(session,html,name,revision,previewed)
          SELECT s.id,s.html,'Jeu existant',lower(hex(randomblob(16))),0
          FROM sessions s WHERE NOT EXISTS(SELECT 1 FROM preparations p WHERE p.session=s.id);
          INSERT INTO preparation_revisions(revision,session,html,name)
          SELECT lower(hex(randomblob(16))),sessions.id,sessions.html,'Dernière publication avant historique'
          FROM sessions JOIN preparations ON preparations.session=sessions.id
          WHERE sessions.published=1 AND sessions.html<>preparations.html;
          INSERT INTO preparation_revisions(revision,session,html,name,job)
          SELECT p.revision,p.session,p.html,p.name,(
            SELECT coalesce(j.wish_id,j.id) FROM jobs j JOIN candidates c ON c.job=j.id
            WHERE j.workshop=p.session AND c.status='activated' AND c.html=p.html ORDER BY j.rowid DESC LIMIT 1
          ) FROM preparations p;
        `);
      }
      db.exec("INSERT INTO schema_migrations VALUES(5)");
    }
    db.exec("INSERT OR IGNORE INTO schema_migrations VALUES(6)");
    if (!db.prepare("SELECT version FROM schema_migrations WHERE version=7").get())
      db.exec("ALTER TABLE generation_setting ADD COLUMN api_model TEXT; INSERT INTO schema_migrations VALUES(7)");
    if (!db.prepare("SELECT version FROM schema_migrations WHERE version=8").get())
      db.exec(`
        ALTER TABLE jobs ADD COLUMN final_input TEXT;
        CREATE TABLE finals(workshop TEXT PRIMARY KEY, draft TEXT, previewed INTEGER NOT NULL, published TEXT);
        CREATE TABLE final_revisions(id TEXT PRIMARY KEY, workshop TEXT NOT NULL, title TEXT NOT NULL, html TEXT NOT NULL, narrative TEXT NOT NULL, job TEXT NOT NULL);
        CREATE INDEX final_revisions_workshop ON final_revisions(workshop);
        INSERT INTO schema_migrations VALUES(8);
      `);
    if (!db.prepare("SELECT version FROM schema_migrations WHERE version=9").get()) {
      db.exec(`
        ALTER TABLE preparation_revisions ADD COLUMN previewed INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE sessions ADD COLUMN published_revision TEXT;
        ALTER TABLE final_revisions ADD COLUMN previewed INTEGER NOT NULL DEFAULT 0;
        UPDATE final_revisions SET previewed=1 WHERE id IN (
          SELECT draft FROM finals WHERE previewed=1 UNION SELECT published FROM finals
        );
        ALTER TABLE finals DROP COLUMN previewed;
      `);
      if (db.prepare("SELECT name FROM sqlite_master WHERE name='preparations'").get()) {
        db.exec(`
          UPDATE preparation_revisions SET previewed=1 WHERE revision IN (
            SELECT revision FROM preparations WHERE previewed=1
          );
          UPDATE sessions SET published_revision=(
            SELECT CASE WHEN COUNT(*)=1 THEN MAX(revision) END FROM preparation_revisions r
            WHERE r.session=sessions.id AND r.html=sessions.html
          ) WHERE published=1;
          ALTER TABLE preparations DROP COLUMN previewed;
        `);
      }
      db.exec(`
        CREATE UNIQUE INDEX team_correction ON jobs(team) WHERE kind='correction';
        INSERT INTO schema_migrations VALUES(9);
      `);
    }
    if (!db.prepare("SELECT version FROM schema_migrations WHERE version=10").get())
      db.exec(`
        ALTER TABLE generation_setting ADD COLUMN team_budget_cents INTEGER NOT NULL DEFAULT 100 CHECK(team_budget_cents>0);
        UPDATE jobs SET status='cancelled',cost=0 WHERE kind='correction' AND status='queued';
        DROP INDEX team_correction;
        INSERT INTO schema_migrations VALUES(10);
      `);
    if (!db.prepare("SELECT version FROM schema_migrations WHERE version=11").get()) {
      db.exec(`
        CREATE TABLE public_links(
          code TEXT PRIMARY KEY CHECK(length(code)=4),
          kind TEXT NOT NULL CHECK(kind IN ('workshop','team','game')),
          resource TEXT NOT NULL,
          UNIQUE(kind, resource)
        );
      `);
      for (const [table, kind] of [["sessions","workshop"], ["teams","team"], ["versions","game"]]) {
        if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) continue;
        for (const { id } of db.prepare("SELECT DISTINCT id FROM " + table).iterate()) addLinkCode(db, kind, id);
      }
      db.exec("INSERT INTO schema_migrations VALUES(11)");
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
