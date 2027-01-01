import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, readMigrations } from "../scripts/migrate.mjs";

describe("deploy migration runner", () => {
  const db = new PGlite();
  const quiet = () => {};
  let files: Awaited<ReturnType<typeof readMigrations>>;
  beforeAll(async () => {
    files = await readMigrations();
    await db.exec("CREATE ROLE nashmi_runtime; CREATE SCHEMA nashmi_deploy; CREATE TABLE nashmi_deploy.migrations(name text PRIMARY KEY, checksum text NOT NULL)");
    for (const f of files.slice(0, 13)) {
      await db.exec(f.sql);
      await db.query("INSERT INTO nashmi_deploy.migrations VALUES ($1,$2)", [f.name, f.checksum]);
    }
    await db.exec("GRANT DELETE ON bookings, booking_events, email_events, cancellation_quotes TO nashmi_runtime");
  }, 60000);
  afterAll(() => db.close());
  it("applies pending migration, removes excessive permissions, then skips it on retry", async () => {
    expect(await applyMigrations(db, files, quiet)).toBe(files.length - 13);
    expect(await applyMigrations(db, files, quiet)).toBe(0);
    const { rows } = await db.query<{ name: string }>("SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND has_table_privilege('nashmi_runtime',c.oid,'DELETE') ORDER BY 1");
    expect(rows.map(r => r.name)).toEqual(["customer_auth_sessions","customer_signup_challenges","otp_challenges","provider_webhook_events","rate_limits"]);
  });
  it("rejects changed historical checksums and outdated revisions", async () => {
    await expect(applyMigrations(db, files.map((f, i) => i ? f : {...f, checksum: "changed"}), quiet)).rejects.toThrow("MIGRATION_HISTORY_MISMATCH");
    await expect(applyMigrations(db, files.slice(0,13), quiet)).rejects.toThrow("MIGRATION_HISTORY_MISMATCH");
  });
  it("rolls back both SQL and ledger when a later SQL statement fails", async () => {
    const next = [{name:"0015_test.sql", checksum:"test", sql:"CREATE TABLE public.test_pending_migration(id int)"},{name:"0016_test.sql",checksum:"test",sql:"SELECT nonexistent FROM nonexistent_table"}];
    await expect(applyMigrations(db, [...files,...next], quiet)).rejects.toThrow();
    const {rows} = await db.query<{exists: boolean}>("SELECT to_regclass('public.test_pending_migration') IS NOT NULL AS exists");
    expect(rows[0].exists).toBe(false);
    expect((await db.query("SELECT name FROM nashmi_deploy.migrations")).rows).toHaveLength(files.length);
  });
});
