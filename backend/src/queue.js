import Queue from "bull";

export const paymentQueue = new Queue("payment-queue", process.env.REDIS_URL);
export const webhookQueue = new Queue("webhook-queue", process.env.REDIS_URL);
export const refundQueue = new Queue("refund-queue", process.env.REDIS_URL);
