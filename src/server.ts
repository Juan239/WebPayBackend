import cors from "cors";
import express from "express";
import helmet from "helmet";
import { connectRedis } from "./database/redis";
import { errorMiddleware } from "./middlewares/error.middleware";
import transactionRoutes from "./routes/transaction.routes";

const SERVER_PORT = Number(process.env.PORT) || 4090;
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";

const app = express();

app.use(helmet());
app.use(cors({ origin: FRONTEND_URL }));
app.use(express.json());

app.use("/api", transactionRoutes);

app.use(errorMiddleware);

const startServer = async () => {
  await connectRedis();
  app.listen(SERVER_PORT, () => {
    console.log(`Servidor ejecutandose en el puerto ${SERVER_PORT}`);
  });
};

startServer()
