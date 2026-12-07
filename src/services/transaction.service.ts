import {
  IntegrationApiKeys,
  IntegrationCommerceCodes,
  WebpayPlus,
} from "transbank-sdk";
import { isProd } from "../constants/environment";
import type {
  WebpayCommitResponse,
  WebpayCreateResponse,
} from "../types/transaction.types";

const createWebpayTransactionClient = () => {
  const commerceCode = process.env.TBK_API_KEY_ID || process.env.Tbk_Api_Key_Id;
  const apiKey = process.env.TBK_API_KEY_SECRET || process.env.Tbk_Api_Key_Secret;

  if (isProd) {
    if (!commerceCode || !apiKey) {
      throw new Error(
        "Faltan TBK_API_KEY_ID y TBK_API_KEY_SECRET para el entorno de producción",
      );
    }
    return WebpayPlus.Transaction.buildForProduction(commerceCode, apiKey);
  }

  return WebpayPlus.Transaction.buildForIntegration(
    commerceCode || IntegrationCommerceCodes.WEBPAY_PLUS,
    apiKey || IntegrationApiKeys.WEBPAY,
  );
};

const transaction = createWebpayTransactionClient();

export const createTransaction = async (
  buyOrder: string,
  sessionID: string,
  amount: number,
  returnUrl: string,
): Promise<WebpayCreateResponse> => {
  const response = await transaction.create(buyOrder, sessionID, amount, returnUrl);
  return response as WebpayCreateResponse;
};

export const confirmTransaction = async (
  token: string,
): Promise<WebpayCommitResponse> => {
  const response = await transaction.commit(token);
  return response as WebpayCommitResponse;
};
