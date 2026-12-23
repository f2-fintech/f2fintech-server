
const config = require('../../config');

const getWelcomeEmailOptions = (customer, pw) => {
  return {
    from: config.SENDER_EMAIL,
    to: customer.email,
    subject: "Welcome to F2 Fintech!",
    html: `
        <div style="background-color: #f9f9f9; padding: 20px;">
          <div style="max-width: 600px; margin: auto; background-color: #ffffff; border: 1px solid #e0e0e0; border-radius: 10px; padding: 20px; box-shadow: 0 4px 8px rgba(0,0,0,0.1);">
            <div style="text-align: center; margin-bottom: 20px;">
              <img src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRvsW7BlfVZmbNX3uaGdcdmdVd_zsaapbNpww&s" alt="F2 Fintech Logo" style="max-width: 100px;" />
            </div>
            <p style="font-size: 18px; color: #2c3ce3;">Hello <b>${customer.name}!</b></p>
            <p style="font-size: 16px; color: #555;">We're glad to have you on board at F2 Fintech.</p>
            <p style="font-size: 16px; color: #555;">We have created your account with us.</p>
            <span style="font-size: 16px; color: #555;">Here are the login credentials: <br />Contact Number : ${customer.contact}<br /> </span>
            <span style="font-size: 16px; color: #555;">Password       : ${pw} </span><br />
            <p style="font-size: 16px; color: #555;">Click the button below to go to login page</p>
            <p style="margin: 20px 0;">
            <a href="https://f2fintech-web.netlify.app/login" 
               style="
            display: inline-block;
            padding: 5px;
            font-family: Arial, sans-serif;
            font-size: 16px;
            font-weight: bold;
            text-decoration: none;
            color: #ffffff;
            background-color: #2c3ce3;
            border-radius: 8px;
            border: none;
            transition: background-color 0.3s ease;
            ">
              Go To Login Page
            </a>
            </p>
            <p style="font-size: 16px; color: #555;">Click the button below to reset your password</p>
            <p style="margin: 20px 0;">
              <a href="https://f2fintech-web.netlify.app/reset-password" 
                 style="
            display: inline-block;
            padding: 5px;
            font-family: Arial, sans-serif;
            font-size: 16px;
            font-weight: bold;
            text-decoration: none;
            color: #ffffff;
            background-color: #2c3ce3;
            border-radius: 8px;
            border: none;
            transition: background-color 0.3s ease;">
                Go To Reset Password Page
              </a>
            </p>
            <br />
            <br />
            <p style="font-size: 16px; color: #555;">Thanks and Regards,<br />F2 Fintech</p>
          </div>
        </div>
      `,
  };
};

const getResetPasswordEmailOptions = (payload) => {
  return {
    from: config.SENDER_EMAIL,
    to: payload.email,
    subject: "Set Your Password for F2 Fintech",
    html: `
        <div style="background-color: #f9f9f9; padding: 20px;">
          <div style="max-width: 600px; margin: auto; background-color: #ffffff; border: 1px solid #e0e0e0; border-radius: 10px; padding: 20px; box-shadow: 0 4px 8px rgba(0,0,0,0.1);">
            <div style="text-align: center; margin-bottom: 20px;">
              <img src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRvsW7BlfVZmbNX3uaGdcdmdVd_zsaapbNpww&s" alt="F2 Fintech Logo" style="max-width: 100px;" />
            </div>
            <p style="font-size: 18px; color: #2c3ce3;">Hello <b>${payload.name}!</b></p>
            <p style="font-size: 16px; color: #555;">We have created your account with us.</p>
            <p style="font-size: 16px; color: #555;">Please set your password by clicking the button below:</p>
            <p style="text-align: center; margin: 20px 0;">
              <a href="https://web.f2fintech.in/reset-password" 
                 style="color: #ffffff; background-color: #2c3ce3; padding: 12px 25px; text-decoration: none; border-radius: 25px; display: inline-block;">
                Reset Your Password
              </a>
            </p>
            <br />
            <p style="font-size: 16px; color: #555;">Thanks and Regards,<br />F2 Fintech</p>
          </div>
        </div>
      `,
  };
};

const getOtpEmailOptions = (email, otp, name, options = {}) => {
  const senderAddress = process.env.GMAIL_USER || config.SENDER_EMAIL;
  const recipientName = String(name || "Customer").trim() || "Customer";
  const subject = options.subject || "Your OTP for F2 Fintech Password Reset";
  const introText = options.introText || "You have requested to reset your password.";

  return {
    from: `"F2 Fintech" <${senderAddress}>`,
    to: email,
    subject,
    html: `
        <div style="background-color: #f9f9f9; padding: 20px;">
          <div style="max-width: 600px; margin: auto; background-color: #ffffff; border: 1px solid #e0e0e0; border-radius: 10px; padding: 20px; box-shadow: 0 4px 8px rgba(0,0,0,0.1);">
            <div style="text-align: center; margin-bottom: 20px;">
              <img src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRvsW7BlfVZmbNX3uaGdcdmdVd_zsaapbNpww&s" alt="F2 Fintech Logo" style="max-width: 100px;" />
            </div>
            <p style="font-size: 18px; color: #2c3ce3;">Hello <b>${escapeHtml(recipientName)}!</b></p>
            <p style="font-size: 16px; color: #555;">${escapeHtml(introText)}</p>
            <p style="font-size: 16px; color: #555;">Here is your One-Time Password (OTP):</p>
            <p style="text-align: center; margin: 20px 0;">
              <span style="font-size: 24px; font-weight: bold; color: #2c3ce3; letter-spacing: 5px; padding: 10px 20px; background-color: #f0f0f0; border-radius: 5px;">${escapeHtml(otp)}</span>
            </p>
            <p style="font-size: 14px; color: #999;">This OTP is valid for 10 minutes.</p>
            <br />
            <p style="font-size: 16px; color: #555;">Thanks and Regards,<br />F2 Fintech</p>
          </div>
        </div>
      `,
  };
};

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const TIER_LABELS = {
  single: "Single Pack (1 Piece)",
  duo: "Duo Saver Pack (2 Pieces)",
  bulk: "Bulk Pack (3+ Pieces)",
};

const getEBadgeOrderConfirmationEmailOptions = (order, paymentMeta = {}) => {
  const senderAddress = process.env.GMAIL_USER || config.SENDER_EMAIL;
  const fullName = [order?.firstname, order?.lastname].filter(Boolean).join(" ").trim() || "Customer";
  const orderId = order?.order_id || paymentMeta.orderId || "N/A";
  const paymentRef = paymentMeta.paymentId || order?.payment_id || paymentMeta.txnid || order?.payu_txnid || "PayU";
  const quantity = Number(order?.quantity || paymentMeta.quantity || 1);
  const totalAmount = Number(order?.total_amount ?? paymentMeta.amount ?? 0);
  const formattedTotal = Number.isFinite(totalAmount) && totalAmount > 0
    ? `₹${totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "Paid";
  const tierLabel = TIER_LABELS[order?.tier_id] || "F2-fintech eBadge";
  const addressParts = [
    order?.address_line1,
    order?.address_line2,
    order?.city,
    order?.state,
    order?.pincode,
  ]
    .map((part) => String(part || "").trim())
    .filter(Boolean);
  const shippingAddress = addressParts.length > 0 ? addressParts.join(", ") : "Provided at checkout";
  const baseFrontendUrl = String(process.env.FRONTEND_URL || "https://f2fintech.com").replace(/\/+$/, "");
  const trackOrderUrl = `${baseFrontendUrl}/ebadge/track?order_id=${encodeURIComponent(orderId)}`;

  return {
    from: `"F2 Fintech" <${senderAddress}>`,
    to: order.email,
    subject: `Order Confirmed (${orderId}) — Your F2-fintech eBadge Purchase`,
    text: [
      `Hello ${fullName},`,
      "",
      "Thank you for purchasing the F2-fintech eBadge! Your payment via PayU has been successfully completed and your order is confirmed.",
      "",
      `Order ID: ${orderId}`,
      `Payment Reference: ${paymentRef}`,
      `Pack: ${tierLabel}`,
      `Quantity: ${quantity} ${quantity === 1 ? "piece" : "pieces"}`,
      `Total Paid: ${formattedTotal}`,
      `Delivery Address: ${shippingAddress}`,
      `Track Your Order: ${trackOrderUrl}`,
      "",
      "Your order will be dispatched within 24-48 hours with tracked Pan-India delivery.",
      "Need help? Reply to this email or contact info@f2fintech.com / +91 81300 60135.",
      "",
      "Thanks and Regards,",
      "F2 Fintech Team",
    ].join("\n"),
    html: `
      <div style="background-color: #f4f7ff; padding: 24px; font-family: Arial, sans-serif;">
        <div style="max-width: 600px; margin: auto; background-color: #ffffff; border: 1px solid #dbeafe; border-radius: 14px; overflow: hidden; box-shadow: 0 6px 20px rgba(15,23,42,0.06);">
          <div style="background: linear-gradient(135deg, #1e3a8a 0%, #2962ff 100%); padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 22px; font-weight: 800;">Order Confirmed!</h1>
            <p style="margin: 6px 0 0; font-size: 14px; opacity: 0.92;">Thank you for choosing the F2-fintech eBadge</p>
          </div>
          <div style="padding: 24px; color: #0f172a;">
            <p style="font-size: 16px; margin: 0 0 12px;">Hello <strong>${escapeHtml(fullName)}</strong>,</p>
            <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 20px;">
              Your payment via <strong>PayU</strong> has been successfully completed and your <strong>F2-fintech eBadge</strong> order has been placed.
            </p>
            <div style="background-color: #f8faff; border: 1px solid #dbeafe; border-radius: 10px; padding: 16px; margin-bottom: 20px;">
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                  <td style="padding: 6px 0; color: #64748b;">Order ID</td>
                  <td style="padding: 6px 0; text-align: right; font-weight: 700; color: #1e3a8a;">${escapeHtml(orderId)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b;">PayU Transaction ID</td>
                  <td style="padding: 6px 0; text-align: right; font-weight: 600;">${escapeHtml(paymentRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b;">Product &amp; Pack</td>
                  <td style="padding: 6px 0; text-align: right; font-weight: 600;">${escapeHtml(tierLabel)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b;">Quantity</td>
                  <td style="padding: 6px 0; text-align: right; font-weight: 600;">${escapeHtml(quantity)} ${quantity === 1 ? "piece" : "pieces"}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b;">Total Paid</td>
                  <td style="padding: 6px 0; text-align: right; font-weight: 800; color: #059669;">${escapeHtml(formattedTotal)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; vertical-align: top;">Delivery Address</td>
                  <td style="padding: 6px 0; text-align: right; color: #334155;">${escapeHtml(shippingAddress)}</td>
                </tr>
              </table>
            </div>
            <p style="font-size: 13px; line-height: 1.6; color: #475569; margin: 0 0 16px;">
              <strong>What&apos;s Next:</strong> Your order will be dispatched within <strong>24–48 hours</strong> with tracked Pan-India delivery. Inside the box you&apos;ll receive your 50g F2-fintech eBadge, Magnetic Pin &amp; Loop Mount, USB Charging Cable, and QR App Pairing Guide.
            </p>
            <div style="text-align: center; margin: 20px 0;">
              <a href="${escapeHtml(trackOrderUrl)}" style="display: inline-block; background: #2962ff; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 11px 22px; border-radius: 999px;">
                Track Your Order Status
              </a>
            </div>
            <p style="font-size: 13px; color: #64748b; margin: 0;">
              Need assistance? Reach us at <a href="mailto:info@f2fintech.com" style="color: #2962ff; text-decoration: none;">info@f2fintech.com</a> or call +91 81300 60135.
            </p>
            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
            <p style="font-size: 13px; color: #475569; margin: 0;">Thanks and Regards,<br /><strong>F2 Fintech Team</strong></p>
          </div>
        </div>
      </div>
    `,
  };
};

const APPLICATION_NOTIFICATION_TO = "f2fintech@gmail.com";
const APPLICATION_NOTIFICATION_CC = [
  "wecare@gmail.com",
  "support@f2fintech.com",
];

const getApplicationSubmittedEmailOptions = (
  customer,
  applications = [],
  sourceLabel = "Website"
) => {
  const senderAddress = config.SENDER_EMAIL;
  const apps = Array.isArray(applications) ? applications : [];
  const source = String(sourceLabel || "Website").trim() || "Website";

  const appNos = apps
    .map((a) => a?.application_no)
    .filter((n) => n !== null && n !== undefined && String(n).trim() !== "");
  const appNoDisplay = appNos.length > 0 ? appNos.join(", ") : "N/A";
  const subjectRef =
    appNos.length > 0
      ? `#${appNos.join(", #")}`
      : `Customer #${customer?.id || "N/A"}`;

  const loanTypes = [
    ...new Set(
      apps.map((a) => String(a?.loan_type || "").trim()).filter(Boolean)
    ),
  ];
  const loanTypeDisplay = loanTypes.length > 0 ? loanTypes.join(", ") : "N/A";

  const providers = [
    ...new Set(
      apps.map((a) => String(a?.provider || "").trim()).filter(Boolean)
    ),
  ];
  const providerDisplay = providers.length > 0 ? providers.join(", ") : "N/A";

  const amounts = apps
    .map((a) => Number(a?.amount))
    .filter((n) => Number.isFinite(n) && n > 0);
  const amountDisplay =
    amounts.length > 0
      ? amounts
          .map((n) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`)
          .join(", ")
      : "N/A";

  const primaryDate = apps[0]?.application_date
    ? new Date(apps[0].application_date)
    : new Date();
  const submittedAt = Number.isNaN(primaryDate.getTime())
    ? new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
    : primaryDate.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  const customerName = String(customer?.name || "N/A").trim() || "N/A";
  const phone = String(customer?.contact || "N/A").trim() || "N/A";
  const email = String(customer?.email || "N/A").trim() || "N/A";

  return {
    from: `"F2 Fintech" <${senderAddress}>`,
    to: APPLICATION_NOTIFICATION_TO,
    cc: APPLICATION_NOTIFICATION_CC.join(", "),
    subject: `New Loan Application Submitted — ${subjectRef}`,
    text: [
      "A new loan application has been submitted.",
      "",
      `Application Number(s): ${appNoDisplay}`,
      `Source: ${source}`,
      `Customer Name: ${customerName}`,
      `Phone: ${phone}`,
      `Email: ${email}`,
      `Loan Type: ${loanTypeDisplay}`,
      `Loan Amount: ${amountDisplay}`,
      `Provider(s): ${providerDisplay}`,
      `Submitted At: ${submittedAt} IST`,
    ].join("\n"),
    html: `
      <div style="background-color: #f4f7ff; padding: 24px; font-family: Arial, sans-serif;">
        <div style="max-width: 600px; margin: auto; background-color: #ffffff; border: 1px solid #dbeafe; border-radius: 12px; overflow: hidden;">
          <div style="background: linear-gradient(135deg, #1e3a8a 0%, #3244e6 100%); padding: 20px 24px; color: #ffffff;">
            <h2 style="margin: 0; font-size: 20px; font-weight: 700;">New Loan Application Submitted</h2>
            <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.9;">Source: ${escapeHtml(source)}</p>
          </div>
          <div style="padding: 24px; color: #0f172a;">
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
              <tr>
                <td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #f1f5f9;">Application Number(s)</td>
                <td style="padding: 8px 0; text-align: right; font-weight: 700; color: #1e3a8a; border-bottom: 1px solid #f1f5f9;">${escapeHtml(appNoDisplay)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #f1f5f9;">Source</td>
                <td style="padding: 8px 0; text-align: right; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${escapeHtml(source)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #f1f5f9;">Customer Name</td>
                <td style="padding: 8px 0; text-align: right; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${escapeHtml(customerName)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #f1f5f9;">Phone</td>
                <td style="padding: 8px 0; text-align: right; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${escapeHtml(phone)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #f1f5f9;">Email</td>
                <td style="padding: 8px 0; text-align: right; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${escapeHtml(email)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #f1f5f9;">Loan Type</td>
                <td style="padding: 8px 0; text-align: right; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${escapeHtml(loanTypeDisplay)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #f1f5f9;">Loan Amount</td>
                <td style="padding: 8px 0; text-align: right; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${escapeHtml(amountDisplay)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #f1f5f9;">Provider(s)</td>
                <td style="padding: 8px 0; text-align: right; font-weight: 600; border-bottom: 1px solid #f1f5f9;">${escapeHtml(providerDisplay)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #64748b;">Submitted At</td>
                <td style="padding: 8px 0; text-align: right; font-weight: 600;">${escapeHtml(submittedAt)} IST</td>
              </tr>
            </table>
          </div>
        </div>
      </div>
    `,
  };
};

module.exports = {
  getWelcomeEmailOptions,
  getResetPasswordEmailOptions,
  getOtpEmailOptions,
  getEBadgeOrderConfirmationEmailOptions,
  getApplicationSubmittedEmailOptions,
};
