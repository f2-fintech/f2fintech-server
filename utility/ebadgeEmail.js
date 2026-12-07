const nodemailer = require("nodemailer");
require("../config");
const {
  getEBadgeOrderConfirmationEmailOptions,
  getOtpEmailOptions,
} = require("../email/templates/emailTemplates");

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

/**
 * Send application-status verification OTP using the shared Nodemailer transporter.
 */
async function sendOtpVerificationEmail({ toEmail, otp, name }) {
  const transporter = getEBadgeTransporter();
  if (!transporter) {
    console.warn("[OTP Email] GMAIL_USER or GMAIL_PASS is not configured in .env. Skipping email.");
    return null;
  }
  if (!toEmail) {
    console.warn("[OTP Email] Missing recipient email. Skipping email.");
    return null;
  }

  const mailOptions = getOtpEmailOptions(toEmail, otp, name, {
    subject: "Your F2 Fintech Verification OTP",
    introText: "Use this One-Time Password to verify your email and view your F2 Fintech loan application status.",
  });
  const info = await transporter.sendMail(mailOptions);
  console.log("[OTP Email] Verification OTP sent:", info.messageId, "to", toEmail);
  return info;
}

module.exports = {
  getEBadgeTransporter,
  sendEBadgeOrderConfirmationEmail,
  sendOtpVerificationEmail,
};

