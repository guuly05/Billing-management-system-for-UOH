import type { NextFunction, Request, Response } from "express";
import { allowedOrigins } from "../config.js";

const unsafeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function enforceBrowserOrigin(req: Request, res: Response, next: NextFunction) {
  if (!unsafeMethods.has(req.method)) return next();
  const origin = req.get("origin");
  if (!origin || !allowedOrigins.has(origin)) return res.status(403).json({ error: "This request origin is not allowed." });
  return next();
}
