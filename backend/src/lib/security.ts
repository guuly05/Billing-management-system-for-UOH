import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "uoh_session";
export const newSessionToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const newReceiptNumber = () => `UOH-${new Date().getUTCFullYear()}-${randomBytes(5).toString("hex").toUpperCase()}`;
