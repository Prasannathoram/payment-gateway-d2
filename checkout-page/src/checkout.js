class PaymentGateway {
  constructor(options) {
    this.options = options || {};
    this.modalId = "payment-gateway-modal";

    if (!this.options.key || !this.options.orderId) {
      throw new Error("key and orderId are required");
    }
  }

  open() {
    if (document.getElementById(this.modalId)) return;

    const modal = document.createElement("div");
    modal.id = this.modalId;
    modal.setAttribute("data-test-id", "payment-modal");

    modal.innerHTML = `
      <div class="modal-overlay" style="
        position:fixed;top:0;left:0;width:100%;height:100%;
        background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;
        z-index:9999;
      ">
        <div class="modal-content" style="width:90%;max-width:420px;height:520px;background:#fff;position:relative;border-radius:12px;overflow:hidden;">
          <iframe
            data-test-id="payment-iframe"
            src="http://localhost:3001/pages/Checkout.html?order_id=${this.options.orderId}&embedded=true"
            style="width:100%;height:100%;border:0;"
          ></iframe>

          <button data-test-id="close-modal-button" style="
            position:absolute;top:8px;right:10px;
            background:#000;color:#fff;border:none;border-radius:20px;
            width:30px;height:30px;cursor:pointer;
          ">×</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('[data-test-id="close-modal-button"]').onclick = () => {
      this.close();
    };

    this.listener = (event) => {
      if (!event.data || !event.data.type) return;

      if (event.data.type === "payment_success") {
        if (this.options.onSuccess) this.options.onSuccess(event.data.data);
        this.close();
      } else if (event.data.type === "payment_failed") {
        if (this.options.onFailure) this.options.onFailure(event.data.data);
      } else if (event.data.type === "close_modal") {
        this.close();
      }
    };

    window.addEventListener("message", this.listener);
  }

  close() {
    const modal = document.getElementById(this.modalId);
    if (modal) modal.remove();

    if (this.listener) {
      window.removeEventListener("message", this.listener);
      this.listener = null;
    }

    if (this.options.onClose) this.options.onClose();
  }
}

window.PaymentGateway = PaymentGateway;
