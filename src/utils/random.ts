import { randomUUIDv7 } from "bun";

export const generateRandomBuyOrder = (): string => {
  return randomUUIDv7().slice(0, 26);
};

export const generateRandomSessionID = (): string => {
  return randomUUIDv7();
};



