/**
 * Copyright © 2024, F2FINTECH. ALL RIGHTS RESERVED.
 */

const CustomerModel = require("../model/customer");
const CustomerApplicationModel = require("../model/customer_application");
const sendEmail = require("./email");
const { getApplicationSubmittedEmailOptions } = require("../email/templates/emailTemplates");

const BATCH_WINDOW_MS = 60 * 60 * 1000; // 1 hour window for multi-provider submissions

const selectLatestApplicationBatch = (applications = []) => {
  if (!Array.isArray(applications) || applications.length === 0) return [];
  const newestDate = applications[0]?.application_date
    ? new Date(applications[0].application_date).getTime()
    : NaN;

  if (!Number.isFinite(newestDate)) {
    return [applications[0]];
  }

  return applications.filter((app) => {
    const appTime = app?.application_date
      ? new Date(app.application_date).getTime()
      : NaN;
    return Number.isFinite(appTime) && newestDate - appTime <= BATCH_WINDOW_MS;
  });
};

/**
 * Send a single combined CC notification email for a submitted loan application.
 * Always fire-and-forget safe: catches and logs errors without throwing.
 */
const notifyApplicationSubmitted = async ({
  customerId,
  companyId,
  application = null,
  source = "Website",
}) => {
  if (!customerId) return;

  try {
    const customer = await CustomerModel.findByPk(customerId, {
      attributes: ["id", "name", "email", "contact"],
    });

    if (!customer) {
      console.warn(
        `[ApplicationNotification] Customer ${customerId} not found. Skipping email.`
      );
      return;
    }

    let latestApps = [];
    if (application) {
      latestApps = [application];
    } else {
      const whereClause = { customer_id: customerId };
      if (companyId) {
        whereClause.company_id = companyId;
      }

      const recentApps = await CustomerApplicationModel.findAll({
        where: whereClause,
        attributes: [
          "application_no",
          "provider",
          "loan_type",
          "amount",
          "application_date",
        ],
        order: [["application_date", "DESC"]],
        limit: 20,
      });

      latestApps = selectLatestApplicationBatch(recentApps);
    }

    if (latestApps.length === 0) {
      console.warn(
        `[ApplicationNotification] No applications found for customer ${customerId}. Skipping email.`
      );
      return;
    }

    const mailOptions = getApplicationSubmittedEmailOptions(
      customer,
      latestApps,
      source
    );
    await sendEmail(mailOptions);
  } catch (err) {
    console.error(
      "[ApplicationNotification] Failed to send submission email:",
      err.message || err
    );
  }
};

module.exports = {
  notifyApplicationSubmitted,
  selectLatestApplicationBatch,
};
