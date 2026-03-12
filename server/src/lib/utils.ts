import crypto from "node:crypto";

export const nowIso = () => new Date().toISOString();

export const createId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;

export const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export const createSessionToken = () => crypto.randomBytes(32).toString("hex");

export const toNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const boolToInt = (value: boolean) => (value ? 1 : 0);
export const intToBool = (value: unknown) => Number(value) === 1;

export const slugNumber = (prefix: string, value: number, width = 4) => `${prefix}${String(value).padStart(width, "0")}`;
