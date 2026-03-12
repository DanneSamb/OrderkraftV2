import fs from "node:fs";
import path from "node:path";
import { getDb } from "./database";
import { nowIso } from "../lib/utils";

const migrationsDir = path.resolve(process.cwd(), "server/migrations");

export const runMigrations = () => {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<string>(
    db.prepare("SELECT id FROM migrations").all().map((row) => String((row as { id: string }).id))
  );

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  const insertMigration = db.prepare("INSERT INTO migrations (id, applied_at) VALUES (?, ?)");

  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const transaction = db.transaction(() => {
      db.exec(sql);
      insertMigration.run(file, nowIso());
    });
    transaction();
  }
};

if (require.main === module) {
  runMigrations();
  console.log("Migrations applied successfully.");
}
