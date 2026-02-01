import express from "express";
import { seed } from "./seed.js";
import { auth } from "./utils/auth.js";
import health from "./routes/health.js";
import { create, get } from "./routes/orders.js";
import { createPaymentAsync } from "./routes/payments_d2.js";
import { testMerchant } from "./routes/test.js";

import { createRefund, getRefund } from "./routes/refunds.js";
import { listWebhooks, retryWebhook } from "./routes/webhooks.js";
import { jobsStatus } from "./routes/testJobs.js";

const app = express();
app.use(express.json());

await seed();

app.get("/health", health);
app.get("/api/v1/test/merchant", testMerchant);

app.post("/api/v1/orders", auth, create);
app.get("/api/v1/orders/:id", auth, get);

app.post("/api/v1/payments", auth, createPaymentAsync);

// refunds
app.post("/api/v1/payments/:payment_id/refunds", auth, createRefund);
app.get("/api/v1/refunds/:refund_id", auth, getRefund);

// webhooks logs
app.get("/api/v1/webhooks", auth, listWebhooks);
app.post("/api/v1/webhooks/:webhook_id/retry", auth, retryWebhook);

// test jobs status (no auth)
app.get("/api/v1/test/jobs/status", jobsStatus);

app.listen(8000, () => console.log("API running on 8000"));
