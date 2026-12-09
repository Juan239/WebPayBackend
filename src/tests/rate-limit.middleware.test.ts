import { describe, expect, spyOn, test } from "bun:test";
import type { NextFunction, Request, Response } from "express";
import { createRateLimiter, type RateLimitRedisClient } from "../middlewares/rate-limit.middleware";

const createMockResponse = () => {
  let statusCode = 200;
  let body: unknown = undefined;
  const headers = new Map<string, string>();

  const res = {
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return res;
    },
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
    getHeader: (name: string) => headers.get(name.toLowerCase()),
  };
};

const createMockRateLimitRedis = () => {
  const store = new Map<string, { count: number; ttl: number }>();

  const client: RateLimitRedisClient = {
    async incr(key) {
      const current = store.get(key);
      const nextCount = (current?.count ?? 0) + 1;
      store.set(key, { count: nextCount, ttl: current?.ttl ?? -1 });
      return nextCount;
    },
    async expire(key, seconds) {
      const current = store.get(key);
      if (!current) return 0;
      current.ttl = seconds;
      return 1;
    },
    async ttl(key) {
      return store.get(key)?.ttl ?? -2;
    },
  };

  return { client, store };
};

describe("rate-limit.middleware (Redis)", () => {
  test("permite solicitudes dentro del límite y responde 429 con Retry-After al excederlo", async () => {
    const { client, store } = createMockRateLimitRedis();
    const limiter = createRateLimiter({
      prefix: "tx-create",
      windowSeconds: 60,
      max: 2,
      redisClient: client,
    });

    const req = { ip: "127.0.0.1" } as Request;
    let nextCalls = 0;
    const next: NextFunction = () => {
      nextCalls += 1;
    };

    const res1 = createMockResponse();
    await limiter(req, res1.res, next);
    expect(nextCalls).toBe(1);
    expect(store.get("rl:tx-create:127.0.0.1")).toEqual({ count: 1, ttl: 60 });

    const res2 = createMockResponse();
    await limiter(req, res2.res, next);
    expect(nextCalls).toBe(2);

    const res3 = createMockResponse();
    await limiter(req, res3.res, next);
    expect(nextCalls).toBe(2);
    expect(res3.getStatus()).toBe(429);
    expect(res3.getHeader("retry-after")).toBe("60");
  });

  test("aísla contadores entre prefijos distintos para la misma IP", async () => {
    const { client } = createMockRateLimitRedis();
    const limiterA = createRateLimiter({
      prefix: "tx-create",
      windowSeconds: 60,
      max: 1,
      redisClient: client,
    });
    const limiterB = createRateLimiter({
      prefix: "tx-confirm",
      windowSeconds: 60,
      max: 1,
      redisClient: client,
    });

    const req = { ip: "10.0.0.1" } as Request;
    let nextCalls = 0;
    const next: NextFunction = () => {
      nextCalls += 1;
    };

    await limiterA(req, createMockResponse().res, next);
    await limiterB(req, createMockResponse().res, next);

    expect(nextCalls).toBe(2);
  });

  test("auto-repara el TTL si la clave en Redis no tiene expiración (-1)", async () => {
    const { client, store } = createMockRateLimitRedis();
    store.set("rl:tx-create:127.0.0.1", { count: 2, ttl: -1 });

    const limiter = createRateLimiter({
      prefix: "tx-create",
      windowSeconds: 45,
      max: 2,
      redisClient: client,
    });

    const req = { ip: "127.0.0.1" } as Request;
    const res = createMockResponse();
    let nextCalls = 0;

    await limiter(req, res.res, () => {
      nextCalls += 1;
    });

    expect(nextCalls).toBe(0);
    expect(res.getStatus()).toBe(429);
    expect(res.getHeader("retry-after")).toBe("45");
    expect(store.get("rl:tx-create:127.0.0.1")?.ttl).toBe(45);
  });

  test("opera en modo fail-closed respondiendo 503 sin llamar a next() si Redis falla", async () => {
    const consoleSpy = spyOn(console, "error").mockImplementation(() => {});
    const brokenRedis: RateLimitRedisClient = {
      async incr() {
        throw new Error("Redis ECONNREFUSED");
      },
      async expire() {
        return 0;
      },
      async ttl() {
        return -2;
      },
    };

    const limiter = createRateLimiter({
      prefix: "tx-create",
      windowSeconds: 60,
      max: 1,
      redisClient: brokenRedis,
    });

    const res = createMockResponse();
    let nextCalls = 0;
    await limiter({ ip: "127.0.0.1" } as Request, res.res, () => {
      nextCalls += 1;
    });

    expect(nextCalls).toBe(0);
    expect(res.getStatus()).toBe(503);
    expect(res.getBody()).toEqual({
      error: "Servicio temporalmente no disponible. Intenta nuevamente más tarde.",
    });
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
