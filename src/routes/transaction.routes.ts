import { Router } from "express";
import { createTransactionController, getResultFromTransactionController } from "../controllers/transaction.controller";

const app = Router();

app.post("/transactions", createTransactionController);
app.get("/pago", getResultFromTransactionController)

export default app;
