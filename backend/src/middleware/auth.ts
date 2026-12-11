import type { NextFunction, Request, Response } from "express";
import { Role } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { hashToken, SESSION_COOKIE } from "../lib/security.js";

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: string; role: Role; email: string; studentId: string | null; mustChangePassword: boolean };
      sessionId?: string;
      requestId?: string;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== "string" || token.length < 40) return res.status(401).json({ error: "Sign in to continue." });
    const session = await prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { student: { select: { id: true } } } } }
    });
    if (!session || session.expiresAt <= new Date() || !session.user.isActive) {
      if (session) await prisma.session.deleteMany({ where: { id: session.id } });
      res.clearCookie(SESSION_COOKIE, cookieOptions());
      return res.status(401).json({ error: "Your session has expired. Sign in again." });
    }
    req.auth = {
      userId: session.user.id,
      role: session.user.role,
      email: session.user.email,
      studentId: session.user.student?.id ?? null,
      mustChangePassword: session.user.mustChangePassword
    };
    req.sessionId = session.id;
    return next();
  } catch (error) {
    return next(error);
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) return res.status(401).json({ error: "Sign in to continue." });
    if (!roles.includes(req.auth.role)) return res.status(403).json({ error: "You do not have permission to do that." });
    if (req.auth.mustChangePassword && req.path !== "/auth/change-password" && req.path !== "/auth/me" && req.path !== "/auth/logout") {
      return res.status(403).json({ error: "Change your temporary password before continuing.", code: "PASSWORD_CHANGE_REQUIRED" });
    }
    return next();
  };
}

export function cookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/api" };
}
