export const IS_PROD = process.env.NODE_ENV === "production" || process.env.ENVIRONMENT === "true";
export const REDIRECT_URL: string = process.env.REDIRECT_URL || "http://localhost:5173/pago";
export const WEBPAY_TOKEN_REGEX = /^[0-9a-f]{64}$/i;
