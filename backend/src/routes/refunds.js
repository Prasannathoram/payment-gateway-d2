import { pool } from "../db.js";
import { refundQueue } from "../queue.js";

function genRefundId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 16; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return `rfnd_${s}`;
}

export async function createRefund(req, res) {
  try {
    const merchant = req.merchant;
    const paymentId = req.params.payment_id;
    const { amount, reason } = req.body;

    if (!amount || typeof amount !== "number") {
      return res.status(400).json({
        error: { code: "BAD_REQUEST_ERROR", description: "amount is required" },
      });
    }

    const payRes = await pool.query(`SELECT * FROM payments WHERE id=$1`, [paymentId]);
    const payment = payRes.rows[0];

    if (!payment || payment.merchant_id !== merchant.id) {
      return res.status(404).json({
        error: { code: "NOT_FOUND_ERROR", description: "Payment not found" },
      });
    }

    if (payment.status !== "success") {
      return res.status(400).json({
        error: { code: "BAD_REQUEST_ERROR", description: "Payment not in refundable state" },
      });
    }

    const refundedRes = await pool.query(
      `SELECT COALESCE(SUM(amount),0) as total
       FROM refunds
       WHERE payment_id=$1 AND (status='pending' OR status='processed')`,
      [paymentId]
    );

    const totalRefunded = parseInt(refundedRes.rows[0].total || "0");
    const available = payment.amount - totalRefunded;

    if (amount > available) {
      return res.status(400).json({
        error: { code: "BAD_REQUEST_ERROR", description: "Refund amount exceeds available amount" },
      });
    }

    let refundId = genRefundId();

    const insert = await pool.query(
      `INSERT INTO refunds (id, payment_id, merchant_id, amount, reason, status, created_at)
       VALUES ($1,$2,$3,$4,$5,'pending',NOW())
       RETURNING *`,
      [refundId, paymentId, merchant.id, amount, reason || null]
    );

    const refund = insert.rows[0];

    await refundQueue.add({ refundId: refund.id });

    return res.status(201).json({
      id: refund.id,
      payment_id: refund.payment_id,
      amount: refund.amount,
      reason: refund.reason,
      status: refund.status,
      created_at: refund.created_at,
    });
  } catch (err) {
    console.error("createRefund error:", err);
    return res.status(500).json({
      error: { code: "BAD_REQUEST_ERROR", description: "Something went wrong" },
    });
  }
}

export async function getRefund(req, res) {
  try {
    const merchant = req.merchant;
    const refundId = req.params.refund_id;

    const result = await pool.query(`SELECT * FROM refunds WHERE id=$1`, [refundId]);
    const refund = result.rows[0];

    if (!refund || refund.merchant_id !== merchant.id) {
      return res.status(404).json({
        error: { code: "NOT_FOUND_ERROR", description: "Refund not found" },
      });
    }

    return res.status(200).json({
      id: refund.id,
      payment_id: refund.payment_id,
      amount: refund.amount,
      reason: refund.reason,
      status: refund.status,
      created_at: refund.created_at,
      processed_at: refund.processed_at,
    });
  } catch (err) {
    console.error("getRefund error:", err);
    return res.status(500).json({
      error: { code: "BAD_REQUEST_ERROR", description: "Something went wrong" },
    });
  }
}
