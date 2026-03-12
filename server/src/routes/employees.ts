import { Router } from "express";
import { z } from "zod";
import { allPermissions } from "../../../shared/constants";
import { getDb } from "../db/database";
import { requirePermissions } from "../lib/access";
import { requireAuth, requireRole, type RequestWithUser } from "../lib/auth";
import { logActivity } from "../lib/audit";
import { ApiError } from "../lib/errors";
import { sanitizePermissions } from "../lib/permissions";
import { listEmployees } from "../lib/records";
import { hashPassword } from "../lib/security";
import { createId, nowIso } from "../lib/utils";

const employeeSchema = z.object({
  username: z.string().trim().min(3).max(40),
  password: z.string().min(8).max(100).optional(),
  role: z.enum(["ADMIN", "EMPLOYEE"]),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().or(z.literal("")).optional(),
  phone: z.string().trim().max(40).optional(),
  title: z.string().trim().max(80).optional(),
  isActive: z.boolean().default(true),
  permissions: z.array(z.enum(allPermissions)).default([])
});

const canAssignPermissions = (currentPermissions: string[], nextPermissions: string[]) =>
  nextPermissions.every((permission) => currentPermissions.includes(permission));

const countAdmins = () => {
  const db = getDb();
  const result = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'ADMIN' AND is_active = 1").get() as { count: number };
  return result.count;
};

export const employeesRouter = Router();

employeesRouter.use(requireAuth, requireRole("ADMIN"));

employeesRouter.get("/", requirePermissions("EMPLOYEES_VIEW"), (_request, response) => {
  response.json(listEmployees());
});

employeesRouter.post("/", requireRole("ADMIN"), requirePermissions("EMPLOYEES_MANAGE"), async (request, response, next) => {
  try {
    const payload = employeeSchema.parse(request.body);
    if (!payload.password) {
      throw new ApiError(400, "Lösenord krävs när en ny användare skapas.");
    }

    const currentUser = (request as RequestWithUser).currentUser!;
    if (!canAssignPermissions(currentUser.permissions, payload.permissions)) {
      throw new ApiError(403, "Du kan inte ge bort behörigheter som du själv saknar.");
    }

    const db = getDb();
    const existing = db.prepare("SELECT id FROM users WHERE lower(username) = lower(?)").get(payload.username) as { id: string } | undefined;
    if (existing) {
      throw new ApiError(409, "Användarnamnet används redan.");
    }

    const now = nowIso();
    const userId = createId("usr");
    const passwordHash = await hashPassword(payload.password);
    db.prepare(
      `INSERT INTO users (id, username, password_hash, role, full_name, email, phone, title, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      payload.username,
      passwordHash,
      payload.role,
      payload.fullName,
      payload.email || null,
      payload.phone || null,
      payload.title || null,
      payload.isActive ? 1 : 0,
      now,
      now
    );

    const permissionInsert = db.prepare("INSERT INTO user_permissions (user_id, permission) VALUES (?, ?)");
    const permissionTransaction = db.transaction((permissions: string[]) => {
      for (const permission of permissions) {
        permissionInsert.run(userId, permission);
      }
    });
    permissionTransaction(payload.permissions);

    logActivity({
      actorUserId: currentUser.id,
      entityType: "user",
      entityId: userId,
      action: "created",
      message: `${payload.fullName} skapades som ${payload.role.toLowerCase()}`
    });

    response.status(201).json(listEmployees().find((employee) => employee.id === userId));
  } catch (error) {
    next(error);
  }
});

employeesRouter.put("/:id", requireRole("ADMIN"), requirePermissions("EMPLOYEES_MANAGE"), async (request, response, next) => {
  try {
    const payload = employeeSchema.parse(request.body);
    const currentUser = (request as RequestWithUser).currentUser!;
    const userId = String(request.params.id);

    if (!canAssignPermissions(currentUser.permissions, payload.permissions)) {
      throw new ApiError(403, "Du kan inte ge bort behörigheter som du själv saknar.");
    }

    const db = getDb();
    const existing = db.prepare("SELECT id, role, is_active FROM users WHERE id = ?").get(userId) as { id: string; role: string; is_active: number } | undefined;
    if (!existing) {
      throw new ApiError(404, "Användaren hittades inte.");
    }

    if (currentUser.id === userId && payload.isActive === false) {
      throw new ApiError(400, "Du kan inte avaktivera ditt eget konto.");
    }

    if (existing.role === "ADMIN" && (payload.role !== "ADMIN" || payload.isActive === false) && countAdmins() <= 1) {
      throw new ApiError(400, "Minst en aktiv admin måste finnas kvar.");
    }

    const duplicate = db.prepare("SELECT id FROM users WHERE lower(username) = lower(?) AND id <> ?").get(payload.username, userId) as { id: string } | undefined;
    if (duplicate) {
      throw new ApiError(409, "Användarnamnet används redan.");
    }

    const now = nowIso();
    db.prepare(
      `UPDATE users
       SET username = ?, role = ?, full_name = ?, email = ?, phone = ?, title = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      payload.username,
      payload.role,
      payload.fullName,
      payload.email || null,
      payload.phone || null,
      payload.title || null,
      payload.isActive ? 1 : 0,
      now,
      userId
    );

    if (payload.password) {
      const passwordHash = await hashPassword(payload.password);
      db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(passwordHash, now, userId);
    }

    db.prepare("DELETE FROM user_permissions WHERE user_id = ?").run(userId);
    const permissionInsert = db.prepare("INSERT INTO user_permissions (user_id, permission) VALUES (?, ?)");
    const permissions = sanitizePermissions(payload.permissions);
    const permissionTransaction = db.transaction((items: string[]) => {
      for (const permission of items) {
        permissionInsert.run(userId, permission);
      }
    });
    permissionTransaction(permissions);

    logActivity({
      actorUserId: currentUser.id,
      entityType: "user",
      entityId: userId,
      action: "updated",
      message: `${payload.fullName} uppdaterades`
    });

    response.json(listEmployees().find((employee) => employee.id === userId));
  } catch (error) {
    next(error);
  }
});

employeesRouter.delete("/:id", requireRole("ADMIN"), requirePermissions("EMPLOYEES_MANAGE"), (request, response, next) => {
  try {
    const currentUser = (request as RequestWithUser).currentUser!;
    const userId = String(request.params.id);
    if (currentUser.id === userId) {
      throw new ApiError(400, "Du kan inte radera ditt eget konto.");
    }

    const db = getDb();
    const existing = db.prepare("SELECT id, role, full_name FROM users WHERE id = ?").get(userId) as { id: string; role: string; full_name: string } | undefined;
    if (!existing) {
      throw new ApiError(404, "Användaren hittades inte.");
    }

    if (existing.role === "ADMIN" && countAdmins() <= 1) {
      throw new ApiError(400, "Minst en aktiv admin måste finnas kvar.");
    }

    db.prepare("DELETE FROM users WHERE id = ?").run(userId);
    logActivity({
      actorUserId: currentUser.id,
      entityType: "user",
      entityId: userId,
      action: "deleted",
      message: `${existing.full_name} raderades`
    });

    response.status(204).send();
  } catch (error) {
    next(error);
  }
});



