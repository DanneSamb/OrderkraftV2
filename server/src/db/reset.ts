import fs from "node:fs";
import path from "node:path";
import { config } from "../config";
import { closeDb } from "./database";
import { runMigrations } from "./migrate";
import { seedDemoData } from "./seed";

const removePathIfExists = (targetPath: string) => {
  if (fs.existsSync(targetPath)) {
    fs.rmSync(targetPath, { recursive: true, force: true });
  }
};

const reset = async () => {
  closeDb();
  removePathIfExists(config.databasePath);
  removePathIfExists(config.uploadDir);
  fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
  fs.mkdirSync(config.uploadDir, { recursive: true });
  runMigrations();
  await seedDemoData();
};

if (require.main === module) {
  reset()
    .then(() => {
      console.log("Database reset complete.");
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
