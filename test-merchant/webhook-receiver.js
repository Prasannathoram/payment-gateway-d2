const express = require("express");
const crypto = require("crypto");

const app = express();
app.use(express.json());

const SECRET = "whsec_test_abc123";

app.post("/webhook", (req, res) => {
  const signature = req.headers["x-webhook-signature"];
  const bodyStr = JSON.stringify(req.body);

  const expected = crypto
    .createHmac("sha256", SECRET)
    .update(bodyStr)
    .digest("hex");

  if (signature !== expected) {
    console.log("❌ Invalid signature");
    console.log("Got:", signature);
    console.log("Exp:", expected);
    return res.status(401).send("Invalid signature");
  }

  console.log("✅ Webhook Verified:", req.body.event);
  console.log(req.body);

  return res.status(200).send("OK");
});

app.listen(4000, () => {
  console.log("🚀 Webhook receiver running at http://localhost:4000/webhook");
});
