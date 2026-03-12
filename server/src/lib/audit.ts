import { getDb } from "../db/database";
import { createId, nowIso } from "./utils";

export const logActivity = (params: {
  actorUserId?: string | null;
  entityType: string;
  entityId?: string | null;
  action: string;
  message: string;
}) => {
  const db = getDb();
  db.prepare(
    `INSERT INTO activity_log (id, actor_user_id, entity_type, entity_id, action, message, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(createId("act"), params.actorUserId ?? null, params.entityType, params.entityId ?? null, params.action, params.message, nowIso());
};
