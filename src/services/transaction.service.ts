import { IntegrationApiKeys, IntegrationCommerceCodes, WebpayPlus} from "transbank-sdk";
import { IS_PROD } from "../constants/";
import type { WebpayCommitResponse, WebpayCreateResponse } from "../types/transaction.types";

const createWebpayTransactionClient = () => {
  const commerceCode = process.env.TBK_API_KEY_ID;
  const apiKey = process.env.TBK_API_KEY_SECRET;

  if (IS_PROD) {
    if (!commerceCode || !apiKey) {
      throw new Error(
        "Faltan TBK_API_KEY_ID y TBK_API_KEY_SECRET para el entorno de producción",
      );
    }
    return WebpayPlus.Transaction.buildForProduction(commerceCode, apiKey);
  }

  return WebpayPlus.Transaction.buildForIntegration(
    IntegrationCommerceCodes.WEBPAY_PLUS,
    IntegrationApiKeys.WEBPAY,
  );
};

const transaction = createWebpayTransactionClient();

export const createTransaction = async (buyOrder: string, sessionID: string, amount: number, returnUrl: string): Promise<WebpayCreateResponse> => {
  const response = await transaction.create(buyOrder, sessionID, amount, returnUrl);
  return response as WebpayCreateResponse;
};

export const confirmTransaction = async (token: string,): Promise<WebpayCommitResponse> => {
  const response = await transaction.commit(token);
  return response as WebpayCommitResponse;
};
