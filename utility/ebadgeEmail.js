const nodemailer = require("nodemailer");
require("../config");
const { getEBadgeOrderConfirmationEmailOptions } = require("../email/templates/emailTemplates");

let cachedTransporter = null;

function getEBadgeTransporter() {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_PASS) {
    return null;
  }
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: "smtpout.secureserver.net",
      port: 465,
      secure: true,
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_PASS,
      },
      debug: true,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }
  return cachedTransporter;
}

/**
 * Send order confirmation email to customer after verified PayU payment success.
 * @param {Object} order - EBadgeOrderModel row or plain object
 * @param {Object} paymentMeta - PayU callback metadata (orderId, paymentId, txnid, amount, quantity)
 * @returns {Promise<Object|null>}
 */
async function sendEBadgeOrderConfirmationEmail(order, paymentMeta = {}) {
  const transporter = getEBadgeTransporter();
  if (!transporter) {
    console.warn("[eBadge Email] GMAIL_USER or GMAIL_PASS is not configured in .env. Skipping email.");
    return null;
  }
  if (!order?.email) {
    console.warn("[eBadge Email] Missing customer email on order. Skipping email.");
    return null;
  }

  const mailOptions = getEBadgeOrderConfirmationEmailOptions(order, paymentMeta);
  const info = await transporter.sendMail(mailOptions);
  console.log("[eBadge Email] Confirmation sent:", info.messageId, "to", order.email);
  return info;
}

module.exports = {
  getEBadgeTransporter,
  sendEBadgeOrderConfirmationEmail,
};

