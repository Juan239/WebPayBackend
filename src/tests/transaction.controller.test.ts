import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { Request, Response } from "express";
import {
  createTransactionController,
  getResultFromTransactionController,
} from "../controllers/transaction.controller";
import { transactionStore } from "../services/transaction-store.service";
import * as transactionService from "../services/transaction.service";
import type { StoredTransaction, WebpayCommitResponse } from "../types/transaction.types";

const createMockResponse = () => {
  let statusCode = 200;
  let body: unknown = undefined;

  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
  };
};

describe("transaction.controller", () => {
  const memoryStore = new Map<string, StoredTransaction>();
  let lastBuyOrder = "";
  let lastSessionId = "";
  let commitCalls = 0;
  let spies: Array<{ mockRestore(): void }> = [];

  beforeEach(() => {
    memoryStore.clear();
    commitCalls = 0;

    spies = [
      spyOn(transactionService, "createTransaction").mockImplementation(
        async (buyOrder, sessionId) => {
          lastBuyOrder = buyOrder;
          lastSessionId = sessionId;
          return {
            token: "token-abc",
            url: "https://webpay3gint.transbank.cl/webpayserver/initTransaction",
          };
        },
      ),
      spyOn(transactionService, "confirmTransaction").mockImplementation(
        async (): Promise<WebpayCommitResponse> => {
          commitCalls += 1;
          return {
            amount: 25000,
            status: "AUTHORIZED",
            buy_order: lastBuyOrder,
            session_id: lastSessionId,
            response_code: 0,
            authorization_code: "998877",
          };
        },
      ),
      spyOn(transactionStore, "savePendingTransaction").mockImplementation(async (input) => {
        const now = new Date().toISOString();
        const record: StoredTransaction = {
          ...input,
          state: "PENDING",
          createdAt: now,
          updatedAt: now,
        };
        memoryStore.set(input.token, record);
        return record;
      }),
      spyOn(transactionStore, "getTransactionByToken").mockImplementation(
        async (token) => memoryStore.get(token) ?? null,
      ),
      spyOn(transactionStore, "saveTransactionResult").mockImplementation(
        async (token, result) => {
          const existing = memoryStore.get(token);
          const now = new Date().toISOString();
          const updated: StoredTransaction = {
            token,
            buyOrder: existing?.buyOrder ?? result.buy_order,
            sessionId: existing?.sessionId ?? result.session_id,
            amount: existing?.amount ?? result.amount,
            state:
              result.status === "AUTHORIZED" && result.response_code === 0
                ? "AUTHORIZED"
                : "REJECTED",
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
            result,
          };
          memoryStore.set(token, updated);
          return updated;
        },
      ),
    ];
  });

  afterEach(() => {
    for (const spy of spies) {
      spy.mockRestore();
    }
  });

  test("rechaza montos inválidos con 400", async () => {
    const { res, getStatus, getBody } = createMockResponse();

    await createTransactionController({ body: { amount: -100 } } as Request, res, () => {});

    expect(getStatus()).toBe(400);
    expect(getBody()).toEqual({
      error: "El monto debe ser un número entero mayor a 0",
    });
  });

  test("crea transacción, guarda en Redis y confirma con idempotencia", async () => {
    const createRes = createMockResponse();
    await createTransactionController(
      { body: { amount: 25000 } } as Request,
      createRes.res,
      () => {},
    );

    expect(createRes.getStatus()).toBe(200);
    expect(createRes.getBody()).toEqual({
      token: "token-abc",
      url: "https://webpay3gint.transbank.cl/webpayserver/initTransaction",
    });

    const confirmRes1 = createMockResponse();
    await getResultFromTransactionController(
      { query: { token_ws: "token-abc" } } as unknown as Request,
      confirmRes1.res,
      () => {},
    );

    expect(confirmRes1.getStatus()).toBe(200);
    expect(commitCalls).toBe(1);

    const confirmRes2 = createMockResponse();
    await getResultFromTransactionController(
      { query: { token_ws: "token-abc" } } as unknown as Request,
      confirmRes2.res,
      () => {},
    );

    expect(confirmRes2.getStatus()).toBe(200);
    expect(commitCalls).toBe(1);
    expect(confirmRes2.getBody()).toEqual(confirmRes1.getBody());
  });

  test("rechaza confirmación sin token_ws con 400", async () => {
    const { res, getStatus } = createMockResponse();

    await getResultFromTransactionController(
      { query: {} } as unknown as Request,
      res,
      () => {},
    );

    expect(getStatus()).toBe(400);
  });
});
