import { RedisClient } from "bun";

let client: RedisClient | null = null;

export const getRedisClient = (): RedisClient => {
  if (client) return client;

  const url = process.env.REDIS_URL || process.env.redis_URL;
  if (!url) {
    throw new Error("Falta REDIS_URL (o redis_URL) en .env");
  }

  client = new RedisClient(url);

  client.onconnect = () => {
    console.log("Redis conectado");
  };

  client.onclose = (error) => {
    console.error("Conexión a Redis cerrada:", error.message);
  };

  return client;
};

export const connectRedis = async (): Promise<void> => {
  await getRedisClient().ping();
};
