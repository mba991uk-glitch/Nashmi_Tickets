import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { Client, neonConfig } from "@neondatabase/serverless";

export const ledger = "nashmi_deploy.migrations";
export async function readMigrations(dir = new URL("../migrations/", import.meta.url)) {
  const names = (await readdir(dir)).filter(n => n.endsWith(".sql")).sort();
  if (!names.length || names.some((n, i) => !/^\d{4}_[a-z0-9_]+\.sql$/.test(n) || Number(n.slice(0, 4)) !== i + 1))
    throw new Error("INVALID_MIGRATION_SEQUENCE");
  return Promise.all(names.map(async name => {
    const sql = await readFile(new URL(name, dir), "utf8");
    return { name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
  }));
}

// A single transaction serializes deployments and commits SQL and ledger together.
// The owner-only ledger must be initialized explicitly on the existing database.
export async function applyMigrations(db, migrations, log = console.log) {
  await db.query("BEGIN");
  try {
    await db.query("SET LOCAL lock_timeout = '30s'");
    await db.query("SET LOCAL statement_timeout = '120s'");
    await db.query("SET LOCAL search_path = public, pg_catalog");
    await db.query("SELECT pg_advisory_xact_lock(174641903, 130014)");
    const { rows } = await db.query("SELECT name, checksum FROM " + ledger + " ORDER BY name");
    if (rows.length === 0 || rows.length > migrations.length ||
        rows.some((row, i) => row.name !== migrations[i].name || row.checksum !== migrations[i].checksum)) {
      throw new Error("MIGRATION_HISTORY_MISMATCH");
    }
    const pending = migrations.slice(rows.length);
    for (const migration of pending) {
      // No values or user input are interpolated into the SQL; files are reviewed Git content.
      await db.exec(migration.sql);
      await db.query("INSERT INTO " + ledger + " (name, checksum) VALUES ($1, $2)", [migration.name, migration.checksum]);
    }
    await db.query("COMMIT");
    for (const migration of pending) log("Migration applied: " + migration.name);
    log("Database migrations verified: " + migrations.length + " total, " + pending.length + " applied");
    return pending.length;
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

async function main() {
  const connectionString = process.env.MIGRATION_DATABASE_URL;
  if (!connectionString) throw new Error("MIGRATION_DATABASE_URL_REQUIRED");
  const connection = new URL(connectionString);
  if (connection.hostname.includes("-pooler.") || connection.username === "nashmi_runtime")
    throw new Error("DIRECT_MIGRATION_OWNER_REQUIRED");
  if (!globalThis.WebSocket) throw new Error("NODE_22_OR_NEWER_REQUIRED");
  neonConfig.webSocketConstructor = globalThis.WebSocket;
  const client = new Client({ connectionString, connectionTimeoutMillis: 15000 });
  try {
    await client.connect();
    await applyMigrations({
      query: (sql, params) => client.query(sql, params),
      exec: sql => client.query(sql)
    }, await readMigrations());
  } finally { await client.end().catch(() => {}); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    // Never log a driver error, SQL, connection URL or secret.
    console.error("Database migration failed; deployment blocked.", /^[A-Z0-9_]+$/.test(error?.message ?? "") ? error.message : /^[A-Z0-9]{5}$/.test(error?.code ?? "") ? error.code : "CHECK_DATABASE_AND_MIGRATIONS");
    process.exitCode = 1;
  });
}
