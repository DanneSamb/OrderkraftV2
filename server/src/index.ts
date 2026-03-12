import { createApp } from "./app";
import { config } from "./config";
import { ensureDefaultAdminUser, seedDemoData } from "./db/seed";

const start = async () => {
  await ensureDefaultAdminUser();
  if ((process.env.SEED_ON_START ?? "true") === "true") {
    await seedDemoData();
  }

  const app = createApp();
  app.listen(config.port, () => {
    console.log(`Orderkraft API listening on http://localhost:${config.port}`);
  });
};

start().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
