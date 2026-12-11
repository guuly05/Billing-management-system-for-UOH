import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";

export const notFound: RequestHandler = (_req, res) => res.status(404).json({ error: "Route not found." });

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof ZodError) {
    return res.status(400).json({ error: "Check the submitted fields.", fieldErrors: error.flatten().fieldErrors });
  }
  if (error?.type === "entity.too.large") return res.status(413).json({ error: "Request body is too large." });
  if (error?.code === "P2002") return res.status(409).json({ error: "That record or request key already exists." });
  if (error?.code === "P2025") return res.status(404).json({ error: "Record not found." });
  if (Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 500) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  console.error(JSON.stringify({ level: "error", requestId: req.requestId, name: error instanceof Error ? error.name : "UnknownError", code: error?.code ?? "UNHANDLED" }));
  return res.status(500).json({ error: "The server could not complete the request.", requestId: req.requestId });
};
