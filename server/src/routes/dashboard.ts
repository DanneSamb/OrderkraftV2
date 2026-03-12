import { Router } from "express";
import { getDashboard } from "../lib/records";
import { requireAuth, type RequestWithUser } from "../lib/auth";
import { requirePermissions } from "../lib/access";

export const dashboardRouter = Router();

dashboardRouter.get("/", requireAuth, requirePermissions("DASHBOARD_VIEW"), (request, response) => {
  const user = (request as RequestWithUser).currentUser!;
  response.json(getDashboard(user.id));
});
