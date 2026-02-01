import { pool } from "../db.js";
import { paymentQueue } from "../queue.js";
import crypto from "crypto";

function randomId(prefix) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 16; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return `${prefix}_${s}`;
}

export async function createPaymentAsync(req, res) {
  try {
    const merchant = req.merchant; // from auth middleware
    const { order_id, method, vpa, card } = req.body;

    if (!order_id || !method) {
      return res.status(400).json({
        error: { code: "BAD_REQUEST_ERROR", description: "order_id and method are required" },
      });
    }

    // 1) Idempotency handling
    const idemKey = req.headers["idempotency-key"];
    if (idemKey) {
      const existing = await pool.query(
        `SELECT * FROM idempotency_keys WHERE key=$1 AND merchant_id=$2 AND expires_at > NOW()`,
        [idemKey, merchant.id]
      );

      if (existing.rows.length > 0) {
        return res.status(201).json(existing.rows[0].response);
      }
    }

    // 2) Order must exist + belong to merchant
    const orderRes = await pool.query(`SELECT * FROM orders WHERE id=$1`, [order_id]);
    const order = orderRes.rows[0];

    if (!order || order.merchant_id !== merchant.id) {
      return res.status(404).json({
        error: { code: "NOT_FOUND_ERROR", description: "Order not found" },
      });
    }

    // 3) Validate method
    if (method !== "upi" && method !== "card") {
      return res.status(400).json({
        error: { code: "BAD_REQUEST_ERROR", description: "Invalid payment method" },
      });
    }

    let paymentId = randomId("pay");

    // 4) Insert payment as pending (Deliverable 2)
    const insertRes = await pool.query(
      `INSERT INTO payments
      (id, order_id, merchant_id, amount, currency, method, status, vpa, created_at, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,NOW(),NOW())
      RETURNING *`,
      [paymentId, order.id, merchant.id, order.amount, order.currency || "INR", method, vpa || null]
    );

    const payment = insertRes.rows[0];

    const responseBody = {
      id: payment.id,
      order_id: payment.order_id,
      amount: payment.amount,
      currency: payment.currency,
      method: payment.method,
      vpa: payment.vpa,
      status: payment.status,
      created_at: payment.created_at,
    };

    // 5) Store idempotency response
    if (idemKey) {
      await pool.query(
        `INSERT INTO idempotency_keys (key, merchant_id, response, expires_at)
         VALUES ($1,$2,$3, NOW() + INTERVAL '24 hours')`,
        [idemKey, merchant.id, responseBody]
      );
    }

    // 6) Enqueue async processing
    await paymentQueue.add({ paymentId: payment.id });

    return res.status(201).json(responseBody);
  } catch (err) {
    console.error("createPaymentAsync error:", err);
    return res.status(500).json({
      error: { code: "BAD_REQUEST_ERROR", description: "Something went wrong" },
    });
  }
}
