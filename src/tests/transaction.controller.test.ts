import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { Request, Response } from "express";
import { createTransactionController, getResultFromTransactionController } from "../controllers/transaction.controller";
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
  const VALID_TOKEN = "a".repeat(64);
  const UNKNOWN_TOKEN = "b".repeat(64);
  const memoryStore = new Map<string, StoredTransaction>();
  const activeLocks = new Set<string>();
  let lastBuyOrder = "";
  let lastSessionId = "";
  let commitCalls = 0;
  let spies: Array<{ mockRestore(): void }> = [];

  beforeEach(() => {
    memoryStore.clear();
    activeLocks.clear();
    commitCalls = 0;

    spies = [
      spyOn(transactionService, "createTransaction").mockImplementation(
        async (buyOrder, sessionId) => {
          lastBuyOrder = buyOrder;
          lastSessionId = sessionId;
          return {
            token: VALID_TOKEN,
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
      spyOn(transactionStore, "acquireConfirmLock").mockImplementation(async (token) => {
        if (activeLocks.has(token)) return false;
        activeLocks.add(token);
        return true;
      }),
      spyOn(transactionStore, "releaseConfirmLock").mockImplementation(async (token) => {
        activeLocks.delete(token);
      }),
    ];
  });

  afterEach(() => {
    for (const spy of spies) {
      spy.mockRestore();
    }
  });

  test("rechaza montos inválidos con 400", async () => {
    const { res, getStatus, getBody } = createMockResponse();

    await createTransactionController({ body: { amount: -100 } } as Request, res);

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
    );

    expect(createRes.getStatus()).toBe(200);
    expect(createRes.getBody()).toEqual({
      token: VALID_TOKEN,
      url: "https://webpay3gint.transbank.cl/webpayserver/initTransaction",
    });

    const confirmRes1 = createMockResponse();
    await getResultFromTransactionController(
      { body: { token_ws: VALID_TOKEN } } as unknown as Request,
      confirmRes1.res,
    );

    expect(confirmRes1.getStatus()).toBe(200);
    expect(commitCalls).toBe(1);
    expect((confirmRes1.getBody() as Record<string, unknown>).session_id).toBeUndefined();

    const confirmRes2 = createMockResponse();
    await getResultFromTransactionController(
      { body: { token_ws: VALID_TOKEN } } as unknown as Request,
      confirmRes2.res,
    );

    expect(confirmRes2.getStatus()).toBe(200);
    expect(commitCalls).toBe(1);
    expect(confirmRes2.getBody()).toEqual(confirmRes1.getBody());
  });

  test("rechaza confirmación sin token_ws con 400", async () => {
    const { res, getStatus } = createMockResponse();

    await getResultFromTransactionController(
      { body: {} } as unknown as Request,
      res,
    );

    expect(getStatus()).toBe(400);
  });

  test("rechaza token_ws con formato inválido o path traversal con 400 sin llamar a Transbank", async () => {
    const { res, getStatus, getBody } = createMockResponse();

    await getResultFromTransactionController(
      { body: { token_ws: "../capture" } } as unknown as Request,
      res,
    );

    expect(getStatus()).toBe(400);
    expect(getBody()).toEqual({
      error: "El parámetro token_ws tiene un formato inválido",
    });
    expect(commitCalls).toBe(0);
  });

  test("rechaza token_ws inexistente en Redis con 404 sin llamar a Transbank", async () => {
    const { res, getStatus, getBody } = createMockResponse();

    await getResultFromTransactionController(
      { body: { token_ws: UNKNOWN_TOKEN } } as unknown as Request,
      res,
    );

    expect(getStatus()).toBe(404);
    expect(getBody()).toEqual({
      error: "Transacción no encontrada o expirada",
    });
    expect(commitCalls).toBe(0);
  });

  test("rechaza confirmación con 409 cuando session_id no coincide con la orden original", async () => {
    const createRes = createMockResponse();
    await createTransactionController(
      { body: { amount: 25000 } } as Request,
      createRes.res,
    );

    spies.push(
      spyOn(transactionService, "confirmTransaction").mockResolvedValueOnce({
        amount: 25000,
        status: "AUTHORIZED",
        buy_order: lastBuyOrder,
        session_id: "session-distinta",
        response_code: 0,
        authorization_code: "998877",
      }),
    );

    const { res, getStatus, getBody } = createMockResponse();
    await getResultFromTransactionController(
      { body: { token_ws: VALID_TOKEN } } as unknown as Request,
      res,
    );

    expect(getStatus()).toBe(409);
    expect(getBody()).toEqual({
      error: "Los datos confirmados por Webpay no coinciden con la orden original",
    });
    expect(memoryStore.get(VALID_TOKEN)?.result).toBeUndefined();
  });

  test("rechaza confirmación concurrente con 409 cuando ya existe un lock activo", async () => {
    const createRes = createMockResponse();
    await createTransactionController(
      { body: { amount: 25000 } } as Request,
      createRes.res,
    );

    activeLocks.add(VALID_TOKEN);

    const { res, getStatus, getBody } = createMockResponse();
    await getResultFromTransactionController(
      { body: { token_ws: VALID_TOKEN } } as unknown as Request,
      res,
    );

    expect(getStatus()).toBe(409);
    expect(getBody()).toEqual({
      error: "La transacción ya está siendo confirmada. Intenta nuevamente en unos segundos.",
    });
    expect(commitCalls).toBe(0);
  });

  test("no expone detalles internos cuando falla la creación de transacción", async () => {
    const consoleSpy = spyOn(console, "error").mockImplementation(() => {});
    spies.push(consoleSpy);
    spies.push(
      spyOn(transactionService, "createTransaction").mockRejectedValueOnce(
        new Error("Transbank 500: internal secret detail"),
      ),
    );

    const { res, getStatus, getBody } = createMockResponse();

    await createTransactionController({ body: { amount: 25000 } } as Request, res);

    expect(getStatus()).toBe(500);
    expect(getBody()).toEqual({
      error: "No se pudo iniciar la transacción. Intenta nuevamente.",
    });
    expect(consoleSpy).toHaveBeenCalled();
  });

  test("no expone detalles internos cuando falla la confirmación de transacción", async () => {
    const createRes = createMockResponse();
    await createTransactionController(
      { body: { amount: 25000 } } as Request,
      createRes.res,
    );

    const consoleSpy = spyOn(console, "error").mockImplementation(() => {});
    spies.push(consoleSpy);
    spies.push(
      spyOn(transactionService, "confirmTransaction").mockRejectedValueOnce(
        new Error("Redis ECONNREFUSED 127.0.0.1:6379"),
      ),
    );

    const { res, getStatus, getBody } = createMockResponse();

    await getResultFromTransactionController(
      { body: { token_ws: VALID_TOKEN } } as unknown as Request,
      res,
    );

    expect(getStatus()).toBe(500);
    expect(getBody()).toEqual({
      error: "No se pudo confirmar la transacción. Intenta nuevamente.",
    });
    expect(consoleSpy).toHaveBeenCalled();
    expect(activeLocks.has(VALID_TOKEN)).toBe(false);
  });
});
