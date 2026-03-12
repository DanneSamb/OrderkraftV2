import { addHours, isAfter } from "date-fns";
import type { NextFunction, Request, Response } from "express";
import { config } from "../config";
import { getDb } from "../db/database";
import { ApiError } from "./errors";
import { createSessionToken, hashToken, nowIso } from "./utils";
import type { Permission, SessionUser, UserRole } from "../../../shared/contracts";

export type RequestWithUser = Request & {
  currentUser?: SessionUser;
};

type UserRow = {
  id: string;
  username: string;
  role: UserRole;
  full_name: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  is_active: number;
};

const mapSessionUser = (user: UserRow): SessionUser => {
  const db = getDb();
  const permissions = db
    .prepare("SELECT permission FROM user_permissions WHERE user_id = ? ORDER BY permission ASC")
    .all(user.id)
    .map((row) => String((row as { permission: string }).permission)) as Permission[];

  return {
    id: user.id,
    username: user.username,
    role: user.role,
    fullName: user.full_name,
    email: user.email,
    phone: user.phone,
    title: user.title,
    permissions
  };
};

export const getUserById = (userId: string) => {
  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, username, role, full_name, email, phone, title, is_active
       FROM users
       WHERE id = ?`
    )
    .get(userId) as UserRow | undefined;

  if (!user || user.is_active !== 1) {
    return null;
  }

  return mapSessionUser(user);
};

export const createSession = (userId: string) => {
  const db = getDb();
  const token = createSessionToken();
  const timestamp = nowIso();
  const expiresAt = addHours(new Date(), config.sessionTtlHours).toISOString();

  db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, expires_at, created_at, last_accessed_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(token, hashToken(token), userId, expiresAt, timestamp, timestamp);

  return token;
};

export const destroySession = (token: string) => {
  const db = getDb();
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
};

export const setSessionCookie = (response: Response, token: string) => {
  response.cookie(config.sessionCookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProduction,
    maxAge: config.sessionTtlHours * 60 * 60 * 1000
  });
};

export const clearSessionCookie = (response: Response) => {
  response.clearCookie(config.sessionCookieName, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProduction
  });
};

const getUserFromRequest = (request: Request) => {
  const token = request.cookies?.[config.sessionCookieName] as string | undefined;
  if (!token) {
    return null;
  }

  const db = getDb();
  const session = db
    .prepare(
      `SELECT token_hash, user_id, expires_at
       FROM sessions
       WHERE token_hash = ?`
    )
    .get(hashToken(token)) as { token_hash: string; user_id: string; expires_at: string } | undefined;

  if (!session) {
    return null;
  }

  if (isAfter(new Date(), new Date(session.expires_at))) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(session.token_hash);
    return null;
  }

  db.prepare("UPDATE sessions SET last_accessed_at = ? WHERE token_hash = ?").run(nowIso(), session.token_hash);
  return getUserById(session.user_id);
};

export const attachSessionUser = (request: Request, _response: Response, next: NextFunction) => {
  const typedRequest = request as RequestWithUser;
  typedRequest.currentUser = getUserFromRequest(request) ?? undefined;
  next();
};

export const requireAuth = (request: Request, _response: Response, next: NextFunction) => {
  const typedRequest = request as RequestWithUser;
  if (!typedRequest.currentUser) {
    next(new ApiError(401, "Authentication required."));
    return;
  }
  next();
};

export const requireRole = (role: UserRole) => (request: Request, _response: Response, next: NextFunction) => {
  const typedRequest = request as RequestWithUser;
  if (!typedRequest.currentUser || typedRequest.currentUser.role !== role) {
    next(new ApiError(403, "Forbidden."));
    return;
  }
  next();
};

