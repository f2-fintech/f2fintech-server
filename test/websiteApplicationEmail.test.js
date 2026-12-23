const { test, mock, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const nodemailer = require("nodemailer");
const config = require("../config");
const Application = require("../model/customer_application");

// Load the real mail helper with an in-memory transport. Never connect to SMTP.
config.SMTP_PASS = "test-only";
config.SENDER_EMAIL = "sender@example.test";
const sendMail = mock.fn((options, callback) => callback(null, { messageId: "test" }));
mock.method(nodemailer, "createTransport", () => ({ sendMail }));
const { createApplication } = require("../controller/customer_application");

beforeEach(() => sendMail.mock.resetCalls());

function submit(body = {}) {
  const req = {
    body: { application_no: 12345678, source: "website", ...body },
    headers: { companyid: "101" },
    app: { get: () => null },
  };
  return createApplication(req, {
    status: (code) => ({ send: (data) => ({ code, ...data }) }),
  });
}

test("one website application sends one message addressed to the three inboxes", async (t) => {
  t.mock.method(Application, "create", async (data) => ({ ...data, id: 42 }));
  const result = await submit({ email: "private@example.test", to: "override@example.test" });
  assert.equal(result.code, 200);
  assert.equal(result.data.applicationId, 42);
  assert.equal(sendMail.mock.callCount(), 1);
  const [email] = sendMail.mock.calls[0].arguments;
  assert.deepEqual(email.to, ["f2fintech@gmail.com", "wecare@f2fintech.com", "harpreet@f2fintech.com"]);
  assert.match(email.subject, /12345678/);
  assert.match(email.text, /Application ID: 42/);
  assert.match(email.text, /home\?search=12345678/);
  assert.doesNotMatch(email.text, /private@example/);
});

test("other sources, tenants and failed inserts do not notify", async (t) => {
  t.mock.method(Application, "create", async (data) => ({ ...data, id: 42 }));
  await submit({ source: "mobile" });
  await submit({ source: undefined });
  await submit({ company_id: 102 });
  t.mock.method(console, "error", () => {});
  Application.create.mock.mockImplementation(async () => { throw new Error("insert failed"); });
  assert.equal((await submit()).code, 500);
  assert.equal(sendMail.mock.callCount(), 0);
});

test("SMTP rejection does not fail a saved application", async (t) => {
  t.mock.method(Application, "create", async (data) => ({ ...data, id: 42 }));
  t.mock.method(console, "error", () => {});
  sendMail.mock.mockImplementationOnce((options, callback) => callback(new Error("offline")));
  assert.equal((await submit()).code, 200);
  assert.equal(sendMail.mock.callCount(), 1);
});

test("web chatbot notifies per application only after the transaction commits", async (t) => {
  const db = require("../sequelize");
  const chat = require("../model/chatbot");
  const info = require("../model/customer_info");
  const tracking = require("../model/loan_tracking");
  const noop = async () => {};
  const draft = {
    form_data_encrypted: {
      name: "Test User", loan_type: "personal loan", amount: 100000,
      tenure: 12, providers: ["Bank A", "Bank B"],
    },
    update: noop,
  };
  t.mock.method(chat, "syncChatbotModels", noop);
  t.mock.method(chat.ChatbotApplicationDraft, "findOne", async () => draft);
  t.mock.method(chat.LoanFormConfig, "findOne", async () => ({
    mandatory_fields_json: [], category_fields_json: [], mandatory_documents_json: [],
  }));
  t.mock.method(chat.ChatbotAnalyticsEvent, "create", noop);
  t.mock.method(chat.ChatbotAuditLog, "create", noop);
  t.mock.method(chat.ChatbotSession, "update", noop);
  t.mock.method(info, "findOne", async () => ({ update: noop }));
  t.mock.method(tracking, "create", noop);
  let id = 0;
  t.mock.method(Application, "create", async () => ({ id: ++id }));
  const commit = t.mock.fn(async () => assert.equal(sendMail.mock.callCount(), 0));
  t.mock.method(db, "transaction", async () => ({ commit, rollback: noop }));
  const { submitApplicationDraft } = require("../modules/chatbot/services/applicationOrchestrator.service");
  const input = { sessionId: "test", customerId: 1, companyId: 101, confirmSubmission: true };
  t.mock.method(console, "error", () => {});
  commit.mock.mockImplementationOnce(async () => { throw new Error("commit failed"); });
  await assert.rejects(submitApplicationDraft(input), /commit failed/);
  assert.equal(sendMail.mock.callCount(), 0);
  const result = await submitApplicationDraft(input);
  assert.equal(result.success, true);
  assert.equal(sendMail.mock.callCount(), 2);
  draft.status = "submitted";
  draft.submitted_application_ids_json = result.applications;
  assert.equal((await submitApplicationDraft(input)).alreadySubmitted, true);
  assert.equal(sendMail.mock.callCount(), 2);
});
