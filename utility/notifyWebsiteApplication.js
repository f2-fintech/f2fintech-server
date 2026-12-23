const config = require("../config");
const sendEmail = require("./email");

const F2_COMPANY_ID = 101;

async function notifyWebsiteApplication({ companyId, applicationId, applicationNo }) {
  if (Number(companyId) !== F2_COMPANY_ID) return;

  // Only send application references. Customer details stay behind admin login.
  const reference = /^\d+$/.test(String(applicationNo)) ? String(applicationNo) : null;
  try {
    const info = await sendEmail({
      from: config.SENDER_EMAIL,
      to: ["f2fintech@gmail.com", "wecare@f2fintech.com", "harpreet@f2fintech.com"],
      subject: `New F2 Fintech website application #${reference || applicationId}`,
      text: [
        "A new loan application was created on the F2 Fintech website.",
        "",
        `Application ID: ${applicationId}`,
        ...(reference ? [
          `Application number: ${reference}`,
          "",
          `View in F2 Fintech Admin: https://admin-f2fintech.netlify.app/home?search=${reference}`,
        ] : ["Open F2 Fintech Admin to review the application."]),
      ].join("\n"),
    });

    if (info?.rejected?.length) {
      console.warn("[websiteApplication] Some email recipients were rejected", applicationId, info.rejected.length);
    }
  } catch (error) {
    console.error("[websiteApplication] Email notification failed", applicationId, error.code || error.message);
  }
}

module.exports = notifyWebsiteApplication;
