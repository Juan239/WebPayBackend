import type { NextFunction, Request, Response } from "express";

export const errorMiddleware = (err: unknown, _req: Request, res: Response, _next: NextFunction,) => {
  console.error("Error en servidor:", err);

  if (err instanceof SyntaxError && "status" in err && err.status === 400) {
    return res.status(400).json({ error: "Solicitud inválida" });
  }

  return res.status(500).json({ error: "Error interno del servidor" });
};
