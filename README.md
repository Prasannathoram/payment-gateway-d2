# Payment Gateway D2 – Async Processing + Webhooks + Refunds + SDK Ready

This project is a **Dockerized payment gateway simulation** similar to Stripe/Razorpay.

It supports:

✅ Merchant authentication (API Key + Secret)
✅ Order creation
✅ **Async payment processing** using **Redis + Bull Queue + Worker**
✅ Webhooks with **HMAC-SHA256 signature verification** + **retry scheduling**
✅ Refund API (**full + partial refunds**) processed asynchronously
✅ Idempotency-Key support for safe retries
✅ Webhook logs listing + manual retry endpoint
✅ Hosted checkout page (static) + Dashboard UI (static)

---

## 📦 Tech Stack

* Backend API: **Node.js + Express**
* Database: **PostgreSQL 15**
* Queue: **Redis**
* Job Processing: **Bull**
* Worker Service: **Node.js**
* Dashboard UI: Static HTML (served by **Nginx**)
* Checkout UI: Static HTML (served by **Nginx**)
* Containerization: **Docker + Docker Compose**

---

## 📁 Project Structure

```text
payment-gateway-d2/
├── docker-compose.yml
├── .env.example
├── README.md
├── backend/
│   ├── Dockerfile
│   ├── Dockerfile.worker
│   ├── package.json
│   └── src/
│       ├── app.js
│       ├── worker.js
│       ├── queue.js
│       ├── db.js
│       ├── seed.js
│       ├── migrate.sql
│       ├── migrate_d2.sql
│       ├── routes/
│       │   ├── health.js
│       │   ├── orders.js
│       │   ├── payments.js
│       │   ├── refunds.js
│       │   ├── webhooks.js
│       │   ├── test.js
│       │   └── jobsStatus.js
│       └── utils/
│           ├── auth.js
│           ├── ids.js
│           └── webhookSignature.js
├── frontend/
│   ├── Dockerfile
│   └── src/pages/
│       ├── Login.html
│       ├── Dashboard.html
│       ├── Transactions.html
│       ├── Webhooks.html
│       └── Docs.html
├── checkout-page/
│   ├── Dockerfile
│   └── src/pages/
│       └── Checkout.html
└── test-merchant/
    ├── package.json
    └── webhook-receiver.js
```

---

# 🚀 Quick Start (Run Everything)

## 1️⃣ Prerequisites

Make sure you have:

* Docker Desktop installed & running
* Git Bash / Terminal

---

## 2️⃣ Start All Services

From project root:

```bash
docker-compose up -d --build
```

---

## 3️⃣ Verify Containers

```bash
docker ps
```

You should see:

* `pg_gateway`
* `redis_gateway`
* `gateway_api`
* `gateway_worker`
* `gateway_dashboard`
* `gateway_checkout`

---

# 🩺 Backend API Verification

## ✅ Health Check

```bash
curl http://localhost:8000/health
```

Expected response:

```json
{
  "status": "healthy",
  "database": "connected",
  "timestamp": "..."
}
```

---

## ✅ Test Merchant (Auto Seeded)

```bash
curl http://localhost:8000/api/v1/test/merchant
```

Expected:

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "email": "test@example.com",
  "api_key": "key_test_abc123",
  "seeded": true
}
```

---

# 🔐 Test Credentials

Use these headers for all protected APIs:

* API Key: `key_test_abc123`
* API Secret: `secret_test_xyz789`

---

# 🧾 Orders API

## ✅ Create Order

```bash
curl -X POST http://localhost:8000/api/v1/orders \
-H "X-Api-Key: key_test_abc123" \
-H "X-Api-Secret: secret_test_xyz789" \
-H "Content-Type: application/json" \
-d '{"amount":50000,"receipt":"demo_order"}'
```

Example response:

```json
{
  "id": "order_xxxxx",
  "status": "created"
}
```

📌 Save the `order_id` for payment creation.

---

# 💳 Payments API (Async)

## ✅ Create Payment (UPI)

```bash
curl -X POST http://localhost:8000/api/v1/payments \
-H "X-Api-Key: key_test_abc123" \
-H "X-Api-Secret: secret_test_xyz789" \
-H "Content-Type: application/json" \
-d '{
  "order_id":"ORDER_ID_HERE",
  "method":"upi",
  "vpa":"user@paytm"
}'
```

Expected response:

```json
{
  "id": "pay_xxxxx",
  "status": "pending"
}
```

📌 Payment will update asynchronously to `success` or `failed` by the worker.

---

## ✅ Idempotency-Key Test

Run same request twice with same key:

### First call

```bash
curl -X POST http://localhost:8000/api/v1/payments \
-H "X-Api-Key: key_test_abc123" \
-H "X-Api-Secret: secret_test_xyz789" \
-H "Idempotency-Key: idem_test_123" \
-H "Content-Type: application/json" \
-d '{
  "order_id":"ORDER_ID_HERE",
  "method":"upi",
  "vpa":"user@paytm"
}'
```

### Second call (same key)

Run again with same `Idempotency-Key`.

✅ It should return the **same payment ID**.

---

# ⚙️ Job Queue Status (Evaluation Endpoint)

```bash
curl http://localhost:8000/api/v1/test/jobs/status
```

Example response:

```json
{
  "pending": 0,
  "processing": 0,
  "completed": 5,
  "failed": 0,
  "worker_status": "running"
}
```

---

# 🌐 Webhooks (HMAC + Logs + Retry)

## 1️⃣ Start Test Merchant Webhook Receiver (Optional but Recommended)

In a new terminal:

```bash
cd test-merchant
node webhook-receiver.js
```

It runs at:

```
http://localhost:4000/webhook
```

---

## 2️⃣ Configure Merchant Webhook URL (Database)

If webhook_url is not present, add it once:

```bash
docker exec -it pg_gateway psql -U gateway_user -d payment_gateway -c "ALTER TABLE merchants ADD COLUMN IF NOT EXISTS webhook_url TEXT;"
```

Set webhook URL for test merchant:

```bash
docker exec -it pg_gateway psql -U gateway_user -d payment_gateway -c "UPDATE merchants SET webhook_url='http://host.docker.internal:4000/webhook' WHERE email='test@example.com';"
```

Verify:

```bash
docker exec -it pg_gateway psql -U gateway_user -d payment_gateway -c "SELECT email, webhook_url, webhook_secret FROM merchants WHERE email='test@example.com';"
```

---

## 3️⃣ Webhook Logs API

```bash
curl -X GET "http://localhost:8000/api/v1/webhooks?limit=10&offset=0" \
-H "X-Api-Key: key_test_abc123" \
-H "X-Api-Secret: secret_test_xyz789"
```

---

## 4️⃣ Retry Webhook

First get a webhook id:

```bash
docker exec -it pg_gateway psql -U gateway_user -d payment_gateway -c "SELECT id,event,status,attempts FROM webhook_logs ORDER BY created_at DESC LIMIT 5;"
```

Retry:

```bash
curl -X POST http://localhost:8000/api/v1/webhooks/WEBHOOK_ID_HERE/retry \
-H "X-Api-Key: key_test_abc123" \
-H "X-Api-Secret: secret_test_xyz789"
```

Expected:

```json
{
  "id": "....",
  "status": "pending",
  "message": "Webhook retry scheduled"
}
```

---

# 💸 Refunds API (Async)

## ✅ Create Refund

```bash
curl -X POST http://localhost:8000/api/v1/payments/PAYMENT_ID_HERE/refunds \
-H "X-Api-Key: key_test_abc123" \
-H "X-Api-Secret: secret_test_xyz789" \
-H "Content-Type: application/json" \
-d '{"amount":50000,"reason":"Customer requested refund"}'
```

Expected response:

```json
{
  "id": "rfnd_xxxxx",
  "status": "pending"
}
```

Worker updates it to `processed` asynchronously.

---

## ✅ Get Refund

```bash
curl -X GET http://localhost:8000/api/v1/refunds/REFUND_ID_HERE \
-H "X-Api-Key: key_test_abc123" \
-H "X-Api-Secret: secret_test_xyz789"
```

---

# 🖥️ Dashboard UI (Static)

Open in browser:

* Login:
  [http://localhost:3000/pages/Login.html](http://localhost:3000/pages/Login.html)

* Dashboard:
  [http://localhost:3000/pages/Dashboard.html](http://localhost:3000/pages/Dashboard.html)

* Transactions:
  [http://localhost:3000/pages/Transactions.html](http://localhost:3000/pages/Transactions.html)

* Webhooks Config Page:
  [http://localhost:3000/pages/Webhooks.html](http://localhost:3000/pages/Webhooks.html)

* API Docs Page:
  [http://localhost:3000/pages/Docs.html](http://localhost:3000/pages/Docs.html)

📌 These pages are static and used for evaluation UI checks.

---

# 🛒 Hosted Checkout UI (Static)

Open:

[http://localhost:3001/pages/Checkout.html](http://localhost:3001/pages/Checkout.html)

---

# 🧯 Common Issues & Fixes

## ❌ Container name conflict

```bash
docker rm -f pg_gateway redis_gateway gateway_api gateway_worker gateway_dashboard gateway_checkout
```

Then restart:

```bash
docker-compose up -d --build
```

---

## ❌ Worker not running

Check logs:

```bash
docker logs gateway_worker --tail 50
```

---

## ❌ Webhook not delivering

* Ensure test merchant receiver is running on port 4000
* Ensure `webhook_url` is set in merchants table

---


# 🏁 Stop Services

```bash
docker-compose down
```

