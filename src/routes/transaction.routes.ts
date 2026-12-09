import { Router } from "express";
import { createTransactionController, getResultFromTransactionController } from "../controllers/transaction.controller";
import { createTransactionLimiter, confirmTransactionLimiter } from "../middlewares/rate-limit.middleware";

const app = Router();

app.post("/transactions", createTransactionLimiter, createTransactionController);
app.post("/pago", confirmTransactionLimiter, getResultFromTransactionController);

export default app;
