import type { NextFunction, Request, Response } from "express";
import { getRedisClient } from "../database/redis";

const ONE_MINUTE_SECONDS = 60;
const DEFAULT_MESSAGE = "Demasiadas solicitudes. Intenta nuevamente más tarde.";

export interface RateLimitRedisClient {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  ttl(key: string): Promise<number>;
}

export interface RateLimitOptions {
  prefix: string;
  windowSeconds: number;
  max: number;
  message?: string;
  redisClient?: RateLimitRedisClient;
}

export const createRateLimiter = ({
  prefix,
  windowSeconds,
  max,
  message = DEFAULT_MESSAGE,
  redisClient,
}: RateLimitOptions) => {
  const getClient = (): RateLimitRedisClient => redisClient ?? getRedisClient();

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getClient();
      const clientKey = req.ip || req.socket?.remoteAddress || "unknown";
      const key = `rl:${prefix}:${clientKey}`;

      const count = await client.incr(key);
      if (count === 1) {
        await client.expire(key, windowSeconds);
      }

      if (count > max) {
        let remaining = await client.ttl(key);
        if (remaining < 0) {
          await client.expire(key, windowSeconds);
          remaining = windowSeconds;
        }
        res.setHeader("Retry-After", String(Math.max(1, remaining)));
        return res.status(429).json({ error: message });
      }

      return next();
    } catch (error) {
      console.error("Error en rate limiter (Redis):", error);
      return res.status(503).json({
        error: "Servicio temporalmente no disponible. Intenta nuevamente más tarde.",
      });
    }
  };
};

export const createTransactionLimiter = createRateLimiter({
  prefix: "tx-create",
  windowSeconds: ONE_MINUTE_SECONDS,
  max: 30,
});

export const confirmTransactionLimiter = createRateLimiter({
  prefix: "tx-confirm",
  windowSeconds: ONE_MINUTE_SECONDS,
  max: 60,
});
