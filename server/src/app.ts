import fs from "node:fs";
import path from "node:path";
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import { config } from "./config";
import { attachSessionUser } from "./lib/auth";
import { ApiError } from "./lib/errors";
import { authRouter } from "./routes/auth";
import { bookingsRouter } from "./routes/bookings";
import { customersRouter } from "./routes/customers";
import { dashboardRouter } from "./routes/dashboard";
import { employeesRouter } from "./routes/employees";
import { invoicesRouter } from "./routes/invoices";
import { settingsRouter } from "./routes/settings";

export const createApp = () => {
  const app = express();
  const shouldServeWeb = fs.existsSync(config.webDistDir);

  app.use(
    cors({
      origin: config.clientUrl,
      credentials: true
    })
  );
  app.use(express.json({ limit: "8mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use(attachSessionUser);
  app.use("/uploads", express.static(config.uploadDir));

  app.get("/api/health", (_request, response) => {
    response.json({ ok: true });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/customers", customersRouter);
  app.use("/api/bookings", bookingsRouter);
  app.use("/api/invoices", invoicesRouter);
  app.use("/api/settings", settingsRouter);
  app.use("/api/employees", employeesRouter);

  if (shouldServeWeb) {
    app.use(express.static(config.webDistDir));
    app.get(/^(?!\/api|\/uploads).*/, (_request, response) => {
      response.sendFile(path.join(config.webDistDir, "index.html"));
    });
  }

  app.use((request, _response, next) => {
    next(new ApiError(404, `Route not found: ${request.method} ${request.path}`));
  });

  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (error instanceof ApiError) {
      response.status(error.statusCode).json({ error: error.message, details: error.details ?? null });
      return;
    }

    if (error && typeof error === "object" && "issues" in error) {
      response.status(400).json({ error: "Validation failed.", details: (error as { issues: unknown }).issues });
      return;
    }

    console.error(error);
    response.status(500).json({ error: "Internal server error." });
  });

  return app;
};
