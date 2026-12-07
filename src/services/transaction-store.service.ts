import { getRedisClient } from "../database/redis";
import type {
  PendingTransactionInput,
  StoredTransaction,
  TransactionState,
  WebpayCommitResponse,
} from "../types/transaction.types";

export const PENDING_TTL_SECONDS = 30 * 60; // 30 minutos
export const COMPLETED_TTL_SECONDS = 24 * 60 * 60; // 24 horas

export interface RedisStoreClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ex: "EX", seconds: number): Promise<unknown>;
}

const txKey = (token: string) => `tx:${token}`;
const orderKey = (buyOrder: string) => `order:${buyOrder}`;

export const isAuthorizedCommit = (result: WebpayCommitResponse): boolean =>
  result.status === "AUTHORIZED" && result.response_code === 0;

export const createTransactionStore = (providedClient?: RedisStoreClient) => {
  const getClient = (): RedisStoreClient => providedClient ?? getRedisClient();

  return {
    async savePendingTransaction(input: PendingTransactionInput): Promise<StoredTransaction> {
      const client = getClient();
      const now = new Date().toISOString();
      const record: StoredTransaction = {
        token: input.token,
        buyOrder: input.buyOrder,
        sessionId: input.sessionId,
        amount: input.amount,
        state: "PENDING",
        createdAt: now,
        updatedAt: now,
      };

      await client.set(txKey(input.token), JSON.stringify(record), "EX", PENDING_TTL_SECONDS);
      await client.set(orderKey(input.buyOrder), input.token, "EX", PENDING_TTL_SECONDS);

      return record;
    },

    async getTransactionByToken(token: string): Promise<StoredTransaction | null> {
      const raw = await getClient().get(txKey(token));
      if (!raw) return null;

      try {
        return JSON.parse(raw) as StoredTransaction;
      } catch {
        return null;
      }
    },

    async getTokenByBuyOrder(buyOrder: string): Promise<string | null> {
      return getClient().get(orderKey(buyOrder));
    },

    async saveTransactionResult(
      token: string,
      result: WebpayCommitResponse,
    ): Promise<StoredTransaction> {
      const client = getClient();
      const existing = await this.getTransactionByToken(token);
      const now = new Date().toISOString();
      const state: TransactionState = isAuthorizedCommit(result) ? "AUTHORIZED" : "REJECTED";

      const updated: StoredTransaction = {
        token,
        buyOrder: existing?.buyOrder ?? result.buy_order,
        sessionId: existing?.sessionId ?? result.session_id,
        amount: existing?.amount ?? result.amount,
        state,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        result,
      };

      await client.set(txKey(token), JSON.stringify(updated), "EX", COMPLETED_TTL_SECONDS);
      await client.set(orderKey(updated.buyOrder), token, "EX", COMPLETED_TTL_SECONDS);

      return updated;
    },

    async markTransactionCancelled(token: string): Promise<StoredTransaction | null> {
      const client = getClient();
      const existing = await this.getTransactionByToken(token);
      if (!existing) return null;

      const updated: StoredTransaction = {
        ...existing,
        state: "CANCELLED",
        updatedAt: new Date().toISOString(),
      };

      await client.set(txKey(token), JSON.stringify(updated), "EX", COMPLETED_TTL_SECONDS);
      await client.set(orderKey(updated.buyOrder), token, "EX", COMPLETED_TTL_SECONDS);

      return updated;
    },
  };
};

export const transactionStore = createTransactionStore();
