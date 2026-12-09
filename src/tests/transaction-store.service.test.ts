import { describe, expect, test } from "bun:test";
import {
  COMPLETED_TTL_SECONDS,
  CONFIRM_LOCK_TTL_SECONDS,
  PENDING_TTL_SECONDS,
  createTransactionStore,
  isAuthorizedCommit,
  type RedisStoreClient,
} from "../services/transaction-store.service";
import type { WebpayCommitResponse } from "../types/transaction.types";

const createMockRedis = () => {
  const data = new Map<string, { value: string; ttl: number }>();

  const client: RedisStoreClient = {
    async get(key) {
      return data.get(key)?.value ?? null;
    },
    async set(key: string, value: string, ...options: Array<string | number>) {
      const hasNx = options.includes("NX");
      if (hasNx && data.has(key)) {
        return null;
      }

      const exIndex = options.indexOf("EX");
      const ttl = exIndex >= 0 ? Number(options[exIndex + 1]) : 0;
      data.set(key, { value, ttl });
      return "OK";
    },
    async del(key: string) {
      return data.delete(key) ? 1 : 0;
    },
  };

  return { client, data };
};

describe("transaction-store.service", () => {
  test("guarda una transacción pendiente con TTL de 30 minutos e índice por buyOrder", async () => {
    const { client, data } = createMockRedis();
    const store = createTransactionStore(client);

    const saved = await store.savePendingTransaction({
      token: "tok-123",
      buyOrder: "order-001",
      sessionId: "sess-001",
      amount: 15000,
    });

    expect(saved.state).toBe("PENDING");
    expect(saved.amount).toBe(15000);
    expect(data.get("tx:tok-123")?.ttl).toBe(PENDING_TTL_SECONDS);
    expect(data.get("order:order-001")?.ttl).toBe(PENDING_TTL_SECONDS);
    expect(await store.getTokenByBuyOrder("order-001")).toBe("tok-123");

    const loaded = await store.getTransactionByToken("tok-123");
    expect(loaded).toEqual(saved);
  });

  test("marca como AUTHORIZED solo cuando status es AUTHORIZED y response_code es 0", async () => {
    const { client, data } = createMockRedis();
    const store = createTransactionStore(client);

    await store.savePendingTransaction({
      token: "tok-ok",
      buyOrder: "order-ok",
      sessionId: "sess-ok",
      amount: 10000,
    });

    const commitResult: WebpayCommitResponse = {
      amount: 10000,
      status: "AUTHORIZED",
      buy_order: "order-ok",
      session_id: "sess-ok",
      response_code: 0,
      authorization_code: "1213",
    };

    const updated = await store.saveTransactionResult("tok-ok", commitResult);

    expect(updated.state).toBe("AUTHORIZED");
    expect(updated.result).toEqual(commitResult);
    expect(data.get("tx:tok-ok")?.ttl).toBe(COMPLETED_TTL_SECONDS);
  });

  test("marca como REJECTED si response_code es distinto de 0", async () => {
    const { client } = createMockRedis();
    const store = createTransactionStore(client);

    const rejectedResult: WebpayCommitResponse = {
      amount: 10000,
      status: "FAILED",
      buy_order: "order-fail",
      session_id: "sess-fail",
      response_code: -1,
    };

    expect(isAuthorizedCommit(rejectedResult)).toBe(false);

    const updated = await store.saveTransactionResult("tok-fail", rejectedResult);
    expect(updated.state).toBe("REJECTED");
  });

  test("marca una transacción existente como CANCELLED", async () => {
    const { client } = createMockRedis();
    const store = createTransactionStore(client);

    await store.savePendingTransaction({
      token: "tok-cancel",
      buyOrder: "order-cancel",
      sessionId: "sess-cancel",
      amount: 5000,
    });

    const cancelled = await store.markTransactionCancelled("tok-cancel");
    expect(cancelled?.state).toBe("CANCELLED");
  });

  test("adquiere y libera lock exclusivo de confirmación con NX y TTL", async () => {
    const { client, data } = createMockRedis();
    const store = createTransactionStore(client);

    expect(await store.acquireConfirmLock("tok-lock")).toBe(true);
    expect(data.get("lock:tx:tok-lock")?.ttl).toBe(CONFIRM_LOCK_TTL_SECONDS);
    expect(await store.acquireConfirmLock("tok-lock")).toBe(false);

    await store.releaseConfirmLock("tok-lock");
    expect(await store.acquireConfirmLock("tok-lock")).toBe(true);
  });
});
