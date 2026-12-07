import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { connectRedis } from "./database/redis";
import transactionRoutes from "./routes/transaction.routes";

const SERVER_PORT = Number(process.env.PORT) || 4090;
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";

const app = express();

app.use(helmet());
app.use(cors({ origin: FRONTEND_URL }));
app.use(express.json());

app.use("/api", transactionRoutes);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Error en servidor:", err);
  const message =
    err instanceof Error ? err.message : "Error interno del servidor";
  return res.status(500).json({ error: message });
});

const startServer = async () => {
  await connectRedis();
  app.listen(SERVER_PORT, () => {
    console.log(`Servidor ejecutandose en el puerto ${SERVER_PORT}`);
  });
};

startServer().catch((error) => {
  console.error("No se pudo iniciar el servidor:", error);
  process.exit(1);
});
