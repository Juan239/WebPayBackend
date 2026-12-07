import type { NextFunction, Request, Response } from "express";
import { redirectUrl } from "../constants/redirect";
import { transactionStore } from "../services/transaction-store.service";
import { confirmTransaction, createTransaction } from "../services/transaction.service";
import { generateRandomBuyOrder, generateRandomSessionID } from "../utils/random";

export const createTransactionController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const amount = Number(req.body?.amount);

    if (!Number.isInteger(amount) || amount <= 0) {
      return res.status(400).json({
        error: "El monto debe ser un número entero mayor a 0",
      });
    }

    const sessionID = generateRandomSessionID();
    const buyOrder = generateRandomBuyOrder();

    const { token, url } = await createTransaction(
      buyOrder,
      sessionID,
      amount,
      redirectUrl,
    );

    await transactionStore.savePendingTransaction({
      token,
      buyOrder,
      sessionId: sessionID,
      amount,
    });

    return res.status(200).json({ token, url });
  } catch (error) {
    return next(error);
  }
};

export const getResultFromTransactionController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const token =
      typeof req.query.token_ws === "string" ? req.query.token_ws.trim() : "";

    if (!token) {
      return res.status(400).json({
        error: "Falta el parámetro token_ws",
      });
    }

    const stored = await transactionStore.getTransactionByToken(token);
    if (stored?.result) {
      return res.status(200).json(stored.result);
    }

    const result = await confirmTransaction(token);

    if (
      stored &&
      (result.amount !== stored.amount || result.buy_order !== stored.buyOrder)
    ) {
      return res.status(409).json({
        error: "Los datos confirmados por Webpay no coinciden con la orden original",
      });
    }

    await transactionStore.saveTransactionResult(token, result);

    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};
