import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { DemoDatabase } from "./types";

// SQLite and PostgreSQL store the same transactional demo document.
// The PostgreSQL adapter uses the same lock/commit protocol across server instances.
type Sqlite = import("node:sqlite").DatabaseSync;
let localDb: Sqlite | undefined;
let pool: import("pg").Pool | undefined;
let pgReady: Promise<unknown> | undefined;
const empty = (): DemoDatabase => ({ schemaVersion: 1, users: [], templates: [], sessions: [], requests: [], audit: [], failures: {}, commands: [] });

export async function transaction<T>(command: (state: DemoDatabase) => T): Promise<T> {
  if (process.env.DATABASE_URL) {
    if (!pool) {
      const { Pool } = await import("pg");
      pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30_000 });
      pool.on("error", () => console.error("Backend demo PostgreSQL idle connection failed"));
    }
    pgReady ??= pool.query("CREATE TABLE IF NOT EXISTS ohriise_demo_document (id integer PRIMARY KEY CHECK(id = 1), body jsonb NOT NULL)").catch((error: unknown) => { pgReady = undefined; throw error; });
    await pgReady;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("INSERT INTO ohriise_demo_document(id, body) VALUES(1, $1::jsonb) ON CONFLICT DO NOTHING", [JSON.stringify(empty())]);
      const result = await client.query("SELECT body FROM ohriise_demo_document WHERE id = 1 FOR UPDATE");
      const state: DemoDatabase = result.rows[0].body;
      const previous = JSON.stringify(state);
      const value = command(state);
      const next = JSON.stringify(state);
      if (previous !== next) await client.query("UPDATE ohriise_demo_document SET body = $1::jsonb WHERE id = 1", [next]);
      await client.query("COMMIT");
      return value;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
  if (process.env.VERCEL || process.env.DEMO_REQUIRE_POSTGRES === "1") throw new Error("STORAGE_NOT_CONFIGURED");
  if (!localDb) {
    // Runtime-only local data: do not trace arbitrary mounted paths into a serverless bundle.
    const path = resolve(/* turbopackIgnore: true */ process.env.DEMO_SQLITE_PATH ?? ".demo/backend.sqlite");
    mkdirSync(dirname(path), { recursive: true });
    const { DatabaseSync } = await import("node:sqlite");
    if (!localDb) {
      localDb = new DatabaseSync(path);
      localDb.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS demo_document (id INTEGER PRIMARY KEY CHECK(id = 1), body TEXT NOT NULL)");
      localDb.prepare("INSERT OR IGNORE INTO demo_document(id, body) VALUES(1, ?)").run(JSON.stringify(empty()));
    }
  }
  localDb.exec("BEGIN IMMEDIATE");
  try {
    const row = localDb.prepare("SELECT body FROM demo_document WHERE id = 1").get() as { body: string };
    const state: DemoDatabase = JSON.parse(row.body);
    const result = command(state);
    const next = JSON.stringify(state);
    if (row.body !== next) localDb.prepare("UPDATE demo_document SET body = ? WHERE id = 1").run(next);
    localDb.exec("COMMIT");
    return result;
  } catch (error) { localDb.exec("ROLLBACK"); throw error; }
}

export async function closeRepository() { localDb?.close(); localDb = undefined; await pool?.end(); pool = undefined; pgReady = undefined; }
