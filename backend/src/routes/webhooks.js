import { pool } from "../db.js";
import { webhookQueue } from "../queue.js";

export async function listWebhooks(req, res) {
  try {
    const merchant = req.merchant;

    const limit = parseInt(req.query.limit || "10");
    const offset = parseInt(req.query.offset || "0");

    const dataRes = await pool.query(
      `SELECT id, event, status, attempts, created_at, last_attempt_at, response_code
       FROM webhook_logs
       WHERE merchant_id=$1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [merchant.id, limit, offset]
    );

    const totalRes = await pool.query(
      `SELECT COUNT(*)::int as total FROM webhook_logs WHERE merchant_id=$1`,
      [merchant.id]
    );

    return res.status(200).json({
      data: dataRes.rows,
      total: totalRes.rows[0].total,
      limit,
      offset,
    });
  } catch (err) {
    console.error("listWebhooks error:", err);
    return res.status(500).json({
      error: { code: "BAD_REQUEST_ERROR", description: "Something went wrong" },
    });
  }
}

export async function retryWebhook(req, res) {
  try {
    const merchant = req.merchant;
    const webhookId = req.params.webhook_id;

    const existing = await pool.query(`SELECT * FROM webhook_logs WHERE id=$1`, [webhookId]);
    const log = existing.rows[0];

    if (!log || log.merchant_id !== merchant.id) {
      return res.status(404).json({
        error: { code: "NOT_FOUND_ERROR", description: "Webhook log not found" },
      });
    }

    await pool.query(
      `UPDATE webhook_logs
       SET status='pending', attempts=0, next_retry_at=NULL
       WHERE id=$1`,
      [webhookId]
    );

    await webhookQueue.add({ webhookLogId: webhookId });

    return res.status(200).json({
      id: webhookId,
      status: "pending",
      message: "Webhook retry scheduled",
    });
  } catch (err) {
    console.error("retryWebhook error:", err);
    return res.status(500).json({
      error: { code: "BAD_REQUEST_ERROR", description: "Something went wrong" },
    });
  }
}
