import { paymentQueue, webhookQueue, refundQueue } from "../queue.js";

export async function jobsStatus(req, res) {
  try {
    const [pWaiting, wWaiting, rWaiting] = await Promise.all([
      paymentQueue.getWaitingCount(),
      webhookQueue.getWaitingCount(),
      refundQueue.getWaitingCount(),
    ]);

    const [pActive, wActive, rActive] = await Promise.all([
      paymentQueue.getActiveCount(),
      webhookQueue.getActiveCount(),
      refundQueue.getActiveCount(),
    ]);

    const [pCompleted, wCompleted, rCompleted] = await Promise.all([
      paymentQueue.getCompletedCount(),
      webhookQueue.getCompletedCount(),
      refundQueue.getCompletedCount(),
    ]);

    const [pFailed, wFailed, rFailed] = await Promise.all([
      paymentQueue.getFailedCount(),
      webhookQueue.getFailedCount(),
      refundQueue.getFailedCount(),
    ]);

    return res.status(200).json({
      pending: pWaiting + wWaiting + rWaiting,
      processing: pActive + wActive + rActive,
      completed: pCompleted + wCompleted + rCompleted,
      failed: pFailed + wFailed + rFailed,
      worker_status: "running",
    });
  } catch (err) {
    console.error("jobsStatus error:", err);
    return res.status(200).json({
      pending: 0,
      processing: 0,
      completed: 0,
      failed: 0,
      worker_status: "stopped",
    });
  }
}
