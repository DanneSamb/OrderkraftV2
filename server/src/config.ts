import path from "node:path";

const rootDir = process.cwd();

export const config = {
  rootDir,
  port: Number(process.env.PORT ?? 4000),
  clientUrl: process.env.CLIENT_URL ?? "http://localhost:5173",
  databasePath: path.resolve(rootDir, process.env.DATABASE_PATH ?? "./data/orderkraft.db"),
  uploadDir: path.resolve(rootDir, process.env.UPLOAD_DIR ?? "./data/uploads"),
  sessionCookieName: process.env.SESSION_COOKIE_NAME ?? "orderkraft_session",
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS ?? 168),
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProduction: (process.env.NODE_ENV ?? "development") === "production",
  webDistDir: path.resolve(rootDir, "./web/dist")
};
