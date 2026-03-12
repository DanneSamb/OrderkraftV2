import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { getDb } from "../db/database";
import { clearSessionCookie, createSession, destroySession, getUserById, requireAuth, setSessionCookie, type RequestWithUser } from "../lib/auth";
import { ApiError } from "../lib/errors";
import { verifyPassword } from "../lib/security";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Användarnamn krävs."),
  password: z.string().min(1, "Lösenord krävs.")
});

export const authRouter = Router();

authRouter.post("/login", async (request, response, next) => {
  try {
    const { username, password } = loginSchema.parse(request.body);
    const db = getDb();
    const user = db
      .prepare(
        `SELECT id, password_hash, is_active
         FROM users
         WHERE lower(username) = lower(?)`
      )
      .get(username) as { id: string; password_hash: string; is_active: number } | undefined;

    if (!user || user.is_active !== 1) {
      throw new ApiError(401, "Felaktiga inloggningsuppgifter.");
    }

    const passwordValid = await verifyPassword(password, user.password_hash);
    if (!passwordValid) {
      throw new ApiError(401, "Felaktiga inloggningsuppgifter.");
    }

    const token = createSession(user.id);
    setSessionCookie(response, token);
    response.json({ user: getUserById(user.id) });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/logout", (request, response) => {
  const token = request.cookies?.[config.sessionCookieName] as string | undefined;
  if (token) {
    destroySession(token);
  }
  clearSessionCookie(response);
  response.status(204).send();
});

authRouter.get("/session", requireAuth, (request, response) => {
  response.json({ user: (request as RequestWithUser).currentUser });
});


