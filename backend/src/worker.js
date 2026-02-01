import axios from "axios";
import crypto from "crypto";
import { paymentQueue, webhookQueue, refundQueue } from "./queue.js";
import { pool } from "./db.js";

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function getPaymentDelay() {
  if (process.env.TEST_MODE === "true") {
    return parseInt(process.env.TEST_PROCESSING_DELAY || "1000");
  }
  const min = 5000;
  const max = 10000;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shouldPaymentSucceed(method) {
  if (process.env.TEST_MODE === "true") {
    return process.env.TEST_PAYMENT_SUCCESS !== "false";
  }
  const rate = method === "upi" ? 0.9 : 0.95;
  return Math.random() < rate;
}

function getWebhookRetryDelayMs(attemptNumber) {
  const isTest = process.env.WEBHOOK_RETRY_INTERVALS_TEST === "true";

  const prod = [0, 60, 300, 1800, 7200]; // seconds
  const test = [0, 5, 10, 15, 20]; // seconds

  const seconds = (isTest ? test : prod)[attemptNumber - 1] ?? 0;
  return seconds * 1000;
}

function signPayload(payloadString, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(payloadString)
    .digest("hex");
}

async function getPaymentById(paymentId) {
  const result = await pool.query(`SELECT * FROM payments WHERE id=$1`, [
    paymentId,
  ]);
  return result.rows[0] || null;
}

async function getMerchantById(merchantId) {
  const result = await pool.query(`SELECT * FROM merchants WHERE id=$1`, [
    merchantId,
  ]);
  return result.rows[0] || null;
}

async function getWebhookLogById(webhookLogId) {
  const result = await pool.query(`SELECT * FROM webhook_logs WHERE id=$1`, [
    webhookLogId,
  ]);
  return result.rows[0] || null;
}

async function createWebhookLog(merchantId, event, payloadObj) {
  const payload = {
    event,
    timestamp: Math.floor(Date.now() / 1000),
    data: payloadObj,
  };

  const result = await pool.query(
    `INSERT INTO webhook_logs (merchant_id, event, payload)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [merchantId, event, payload]
  );

  return result.rows[0].id;
}

/* ===========================
   PAYMENT WORKER
=========================== */
paymentQueue.process(async (job) => {
  const { paymentId } = job.data;

  const payment = await getPaymentById(paymentId);
  if (!payment) return;

  await sleep(getPaymentDelay());

  const ok = shouldPaymentSucceed(payment.method);

  if (ok) {
    await pool.query(
      `UPDATE payments
       SET status='success', updated_at=NOW()
       WHERE id=$1`,
      [paymentId]
    );

    const updated = await getPaymentById(paymentId);

    const logId = await createWebhookLog(payment.merchant_id, "payment.success", {
      payment: {
        id: updated.id,
        order_id: updated.order_id,
        amount: updated.amount,
        currency: updated.currency,
        method: updated.method,
        vpa: updated.vpa,
        card_network: updated.card_network,
        card_last4: updated.card_last4,
        status: "success",
        created_at: updated.created_at,
      },
    });

    await webhookQueue.add({ webhookLogId: logId });
  } else {
    await pool.query(
      `UPDATE payments
       SET status='failed',
           error_code='PAYMENT_FAILED',
           error_description='Payment processing failed',
           updated_at=NOW()
       WHERE id=$1`,
      [paymentId]
    );

    const updated = await getPaymentById(paymentId);

    const logId = await createWebhookLog(payment.merchant_id, "payment.failed", {
      payment: {
        id: updated.id,
        order_id: updated.order_id,
        amount: updated.amount,
        currency: updated.currency,
        method: updated.method,
        vpa: updated.vpa,
        card_network: updated.card_network,
        card_last4: updated.card_last4,
        status: "failed",
        created_at: updated.created_at,
      },
    });

    await webhookQueue.add({ webhookLogId: logId });
  }
});

/* ===========================
   WEBHOOK WORKER
=========================== */
webhookQueue.process(async (job) => {
  const { webhookLogId } = job.data;

  const log = await getWebhookLogById(webhookLogId);
  if (!log) return;

  const merchant = await getMerchantById(log.merchant_id);
  if (!merchant) return;

  // if webhook url not configured, mark failed and stop
  if (!merchant.webhook_url) {
    await pool.query(
      `UPDATE webhook_logs
       SET status='failed',
           response_code=0,
           response_body='Merchant webhook_url not configured',
           last_attempt_at=NOW()
       WHERE id=$1`,
      [webhookLogId]
    );
    return;
  }

  const attempts = (log.attempts || 0) + 1;

  const payloadString = JSON.stringify(log.payload);
  const signature = signPayload(payloadString, merchant.webhook_secret || "");

  try {
    const res = await axios.post(merchant.webhook_url, log.payload, {
      timeout: 5000,
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Signature": signature,
      },
    });

    await pool.query(
      `UPDATE webhook_logs
       SET status='success',
           attempts=$2,
           last_attempt_at=NOW(),
           response_code=$3,
           response_body=$4
       WHERE id=$1`,
      [webhookLogId, attempts, res.status, JSON.stringify(res.data)]
    );
  } catch (err) {
    const statusCode = err.response?.status || 500;
    const body = err.response?.data
      ? JSON.stringify(err.response.data)
      : err.message;

    if (attempts >= 5) {
      await pool.query(
        `UPDATE webhook_logs
         SET status='failed',
             attempts=$2,
             last_attempt_at=NOW(),
             response_code=$3,
             response_body=$4
         WHERE id=$1`,
        [webhookLogId, attempts, statusCode, body]
      );
      return;
    }

    const delayMs = getWebhookRetryDelayMs(attempts + 1);
    const nextRetryAt = new Date(Date.now() + delayMs);

    await pool.query(
      `UPDATE webhook_logs
       SET status='pending',
           attempts=$2,
           last_attempt_at=NOW(),
           next_retry_at=$3,
           response_code=$4,
           response_body=$5
       WHERE id=$1`,
      [webhookLogId, attempts, nextRetryAt, statusCode, body]
    );

    await webhookQueue.add({ webhookLogId }, { delay: delayMs });
  }
});

/* ===========================
   REFUND WORKER
=========================== */
refundQueue.process(async (job) => {
  const { refundId } = job.data;

  const result = await pool.query(`SELECT * FROM refunds WHERE id=$1`, [
    refundId,
  ]);
  const refund = result.rows[0] || null;
  if (!refund) return;

  await sleep(3000);

  await pool.query(
    `UPDATE refunds
     SET status='processed',
         processed_at=NOW()
     WHERE id=$1`,
    [refundId]
  );

  const updatedResult = await pool.query(`SELECT * FROM refunds WHERE id=$1`, [
    refundId,
  ]);
  const updatedRefund = updatedResult.rows[0];

  const logId = await createWebhookLog(
    updatedRefund.merchant_id,
    "refund.processed",
    {
      refund: {
        id: updatedRefund.id,
        payment_id: updatedRefund.payment_id,
        amount: updatedRefund.amount,
        reason: updatedRefund.reason,
        status: updatedRefund.status,
        created_at: updatedRefund.created_at,
        processed_at: updatedRefund.processed_at,
      },
    }
  );

  await webhookQueue.add({ webhookLogId: logId });
});

console.log("✅ Worker started: paymentQueue + webhookQueue + refundQueue");
