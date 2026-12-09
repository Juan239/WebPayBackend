import type { Request, Response } from "express";
import { REDIRECT_URL, WEBPAY_TOKEN_REGEX } from "../constants/";
import { transactionStore } from "../services/transaction-store.service";
import { confirmTransaction, createTransaction } from "../services/transaction.service";
import type { WebpayCommitResponse } from "../types/transaction.types";
import { generateRandomBuyOrder, generateRandomSessionID } from "../utils/random";

const toPublicTransactionResult = (result: WebpayCommitResponse) => ({
  status: result.status,
  amount: result.amount,
  response_code: result.response_code,
  buy_order: result.buy_order,
  transaction_date: result.transaction_date,
  authorization_code: result.authorization_code,
  payment_type_code: result.payment_type_code,
  installments_number: result.installments_number,
  card_detail: result.card_detail,
});

export const createTransactionController = async (req: Request, res: Response) => {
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
      REDIRECT_URL,
    );

    await transactionStore.savePendingTransaction({
      token,
      buyOrder,
      sessionId: sessionID,
      amount,
    });

    return res.status(200).json({ token, url });
  } catch (error) {
    console.error("Error al crear la transacción:", error);
    return res.status(500).json({
      error: "No se pudo iniciar la transacción. Intenta nuevamente.",
    });
  }
};

export const getResultFromTransactionController = async (req: Request, res: Response) => {
  try {
    const token = typeof req.body?.token_ws === "string" ? req.body.token_ws.trim() : "";

    if (!token) {
      return res.status(400).json({
        error: "Falta el parámetro token_ws",
      });
    }

    if (!WEBPAY_TOKEN_REGEX.test(token)) {
      return res.status(400).json({
        error: "El parámetro token_ws tiene un formato inválido",
      });
    }

    const stored = await transactionStore.getTransactionByToken(token);
    if (!stored) {
      return res.status(404).json({
        error: "Transacción no encontrada o expirada",
      });
    }

    if (stored.result) {
      return res.status(200).json(toPublicTransactionResult(stored.result));
    }

    const lockAcquired = await transactionStore.acquireConfirmLock(token);
    if (!lockAcquired) {
      return res.status(409).json({
        error: "La transacción ya está siendo confirmada. Intenta nuevamente en unos segundos.",
      });
    }

    try {
      const latest = await transactionStore.getTransactionByToken(token);
      if (latest?.result) {
        return res.status(200).json(toPublicTransactionResult(latest.result));
      }

      const result = await confirmTransaction(token);

      if (
        result.amount !== stored.amount ||
        result.buy_order !== stored.buyOrder ||
        result.session_id !== stored.sessionId
      ) {
        return res.status(409).json({
          error: "Los datos confirmados por Webpay no coinciden con la orden original",
        });
      }

      await transactionStore.saveTransactionResult(token, result);

      return res.status(200).json(toPublicTransactionResult(result));
    } finally {
      await transactionStore.releaseConfirmLock(token);
    }
  } catch (error) {
    console.error("Error al confirmar la transacción:", error);
    return res.status(500).json({
      error: "No se pudo confirmar la transacción. Intenta nuevamente.",
    });
  }
};
