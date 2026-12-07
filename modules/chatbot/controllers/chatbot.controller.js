/**
 * Chatbot Public & Authenticated Customer Controller
 * Handles sessions, Gemini conversations, deterministic tools (EMI/compare/recommend),
 * conversational loan applications, document uploads, OTP verification, and support escalation.
 * Copyright © 2024-2026, F2FINTECH. ALL RIGHTS RESERVED.
 */

const crypto = require("crypto");
const ChatbotSearchLeadModel = require("../../../model/chatbot_search_lead");
const {
  ChatbotSession,
  ChatbotMessage,
  ChatbotAnalyticsEvent,
  syncChatbotModels,
} = require("../../../model/chatbot");
const { hashToken } = require("../utils/piiCrypto");
const { resolveActorContext } = require("../utils/rbacPolicy");
const { processChatTurn, processChatTurnStream } = require("../services/gemini.service");
const { calculateRepaymentDetails, compareTenureScenarios } = require("../services/repayment.service");
const { compareLoanProducts } = require("../services/comparison.service");
const { recommendLoans } = require("../services/recommendation.service");
const { getFormConfiguration } = require("../services/knowledge.service");
const {
  getOrCreateDraft,
  evaluateDraftProgress,
  updateApplicationDraft,
  uploadDraftDocument,
  buildReviewSummary,
  submitApplicationDraft,
} = require("../services/applicationOrchestrator.service");
const {
  sendVerificationOtp,
  verifyChatOtp,
  resolveAuthorizedCustomerId,
  getCustomerApplicationStatus,
  uploadCustomerApplicationDocument,
  escalateSupportIssue,
} = require("../services/support.service");

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getCompanyId(req) {
  return Number(req.headers.companyid || req.headers.CompanyId || req.body?.companyId || 101);
}

async function resolveSession(req, sessionIdFromReq = null) {
  await syncChatbotModels();
  const companyId = getCompanyId(req);
  const sid = sessionIdFromReq || req.body?.sessionId || req.query?.sessionId;
  const guestToken = req.headers["x-chatbot-session-token"] || req.body?.guestToken;

  if (sid) {
    const existing = await ChatbotSession.findByPk(sid);
    if (existing) {
      // If user is authenticated via JWT/Session, enforce session ownership if bound to another customer
      if (existing.customer_id && req.user?.id && Number(existing.customer_id) !== Number(req.user.id)) {
        return null;
      }
      if (!existing.customer_id && req.user?.id) {
        await existing.update({ customer_id: req.user.id });
      }
      return existing;
    }
  }

  // Keep client UUID seamless across backend restarts without touching MySQL
  const newSessionId = sid && UUID_V4_REGEX.test(String(sid).trim()) ? String(sid).trim() : crypto.randomUUID();
  const rawGuestToken = guestToken || crypto.randomBytes(24).toString("hex");
  const session = await ChatbotSession.create({
    id: newSessionId,
    company_id: companyId,
    customer_id: req.user?.id || null,
    guest_token_hash: hashToken(rawGuestToken),
    language: "en",
    context_json: {},
    status: "active",
  });

  ChatbotAnalyticsEvent.create({
    company_id: companyId,
    session_id: session.id,
    event_type: "session_started",
  }).catch(() => {});

  session._issuedGuestToken = rawGuestToken;
  return session;
}

exports.initOrResumeSession = async (req, res) => {
  try {
    const companyId = getCompanyId(req);
    const session = await resolveSession(req);
    if (!session) {
      return res.status(403).json({
        success: false,
        error: "Session belongs to another customer account.",
      });
    }

    const messages = await ChatbotMessage.findAll({
      where: { session_id: session.id },
      order: [["id", "ASC"]],
      limit: 50,
    });

    const authCustomerId = await resolveAuthorizedCustomerId(req, session);
    let draftProgress = null;
    try {
      const draft = await getOrCreateDraft({
        sessionId: session.id,
        customerId: authCustomerId,
        companyId,
      });
      if (draft && draft.loan_type) {
        draftProgress = await evaluateDraftProgress(draft, companyId);
      }
    } catch {
      draftProgress = null;
    }

    const formMeta = await getFormConfiguration(null, companyId);

    return res.status(200).json({
      success: true,
      sessionId: session.id,
      guestToken: session._issuedGuestToken || undefined,
      language: session.language,
      isAuthenticated: Boolean(authCustomerId),
      messages: messages.map((m) => ({
        id: m.id,
        from: m.sender === "user" ? "user" : "bot",
        text: m.message_text,
        uiPayloads: m.structured_payload_json || [],
        language: m.language,
        feedbackRating: m.feedback_rating,
        createdAt: m.created_at,
      })),
      activeDraft: draftProgress
        ? {
            draftId: draftProgress.draftId,
            loanType: draftProgress.loanType,
            currentStep: draftProgress.currentStep,
            isReadyForReview: draftProgress.isReadyForReview,
            documentChecklist: draftProgress.documentChecklist,
            reviewSummary: draftProgress.isReadyForReview ? buildReviewSummary(draftProgress) : null,
          }
        : null,
      loanCategories: formMeta.configs.map((c) => ({
        loanType: c.loan_type,
        loanCategory: c.loan_category,
        displayName: c.display_name,
      })),
    });
  } catch (err) {
    console.error("[Chatbot.initSession] Error:", err);
    return res.status(500).json({ success: false, error: "Failed to initialize chatbot session." });
  }
};

async function prepareChatMessageContext(req, res) {
  const companyId = getCompanyId(req);
  const { message, sessionId, language } = req.body || {};

  if (!message || typeof message !== "string" || !message.trim()) {
    res.status(400).json({ success: false, error: "Please provide a valid message." });
    return null;
  }
  if (message.trim().length > 2000) {
    res.status(400).json({ success: false, error: "Message exceeds 2000 character limit." });
    return null;
  }

  const session = await resolveSession(req, sessionId);
  if (!session) {
    res.status(403).json({ success: false, error: "Unauthorized session access." });
    return null;
  }

  const authCustomerId = await resolveAuthorizedCustomerId(req, session);
  const actorContext = resolveActorContext(req, session);

  return {
    companyId,
    message,
    language,
    session,
    authCustomerId,
    actorContext,
  };
}

exports.sendMessage = async (req, res) => {
  try {
    const ctx = await prepareChatMessageContext(req, res);
    if (!ctx) return;

    const turnResult = await processChatTurn({
      session: ctx.session,
      rawMessage: ctx.message,
      authorizedCustomerId: ctx.authCustomerId,
      actorContext: ctx.actorContext,
      companyId: ctx.companyId,
      preferredLanguage: ctx.language,
    });

    return res.status(200).json({
      success: true,
      sessionId: ctx.session.id,
      guestToken: ctx.session._issuedGuestToken || undefined,
      ...turnResult,
    });
  } catch (err) {
    console.error("[Chatbot.sendMessage] Error:", err);
    return res.status(500).json({
      success: false,
      error: "Unable to process your message right now. Please try again.",
    });
  }
};

exports.sendMessageStream = async (req, res) => {
  let heartbeatTimer = null;
  const abortController = new AbortController();
  let clientClosed = false;

  try {
    const ctx = await prepareChatMessageContext(req, res);
    if (!ctx) return;

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    const handleDisconnect = () => {
      if (!res.writableEnded) {
        clientClosed = true;
        abortController.abort(new Error("CLIENT_DISCONNECTED"));
      }
    };
    res.on("close", handleDisconnect);
    req.on("aborted", handleDisconnect);

    const writeSseEvent = (eventName, payload) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      if (typeof res.flush === "function") {
        res.flush();
      }
    };

    heartbeatTimer = setInterval(() => {
      if (!clientClosed && !res.writableEnded) {
        res.write(": keepalive\n\n");
      }
    }, 15000);
    if (typeof heartbeatTimer.unref === "function") {
      heartbeatTimer.unref();
    }

    writeSseEvent("meta", {
      sessionId: ctx.session.id,
      guestToken: ctx.session._issuedGuestToken || undefined,
      language: "en",
    });

    const turnResult = await processChatTurnStream(
      {
        session: ctx.session,
        rawMessage: ctx.message,
        authorizedCustomerId: ctx.authCustomerId,
        actorContext: ctx.actorContext,
        companyId: ctx.companyId,
        preferredLanguage: ctx.language,
      },
      {
        onStatus: (statusPayload) => writeSseEvent("status", statusPayload),
        onToken: (delta) => writeSseEvent("token", { delta }),
        onResetText: () => writeSseEvent("reset", {}),
        abortSignal: abortController.signal,
      }
    );

    writeSseEvent("done", {
      success: true,
      sessionId: ctx.session.id,
      guestToken: ctx.session._issuedGuestToken || undefined,
      ...turnResult,
    });
  } catch (err) {
    if (!clientClosed && !abortController.signal.aborted) {
      console.error("[Chatbot.sendMessageStream] Error:", err);
      if (!res.headersSent) {
        return res.status(500).json({
          success: false,
          error: "Unable to process your message right now. Please try again.",
        });
      }
      if (!res.writableEnded) {
        res.write(
          `event: error\ndata: ${JSON.stringify({
            success: false,
            error: "Unable to process your message right now. Please try again.",
          })}\n\n`
        );
      }
    }
  } finally {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
    }
    if (res.headersSent && !res.writableEnded) {
      res.end();
    }
  }
};

exports.submitFeedback = async (req, res) => {
  try {
    await syncChatbotModels();
    const companyId = getCompanyId(req);
    const { sessionId, messageId, rating, comment } = req.body || {};

    if (![1, -1].includes(Number(rating))) {
      return res.status(400).json({ success: false, error: "Rating must be 1 or -1." });
    }

    if (messageId) {
      await ChatbotMessage.update(
        {
          feedback_rating: Number(rating),
          feedback_comment: comment ? String(comment).slice(0, 500) : null,
        },
        { where: { id: messageId } }
      );
    }

    await ChatbotAnalyticsEvent.create({
      company_id: companyId,
      session_id: sessionId || null,
      event_type: "feedback_submitted",
      rating: Number(rating),
    });

    return res.status(200).json({ success: true, message: "Thank you for your feedback!" });
  } catch (err) {
    console.error("[Chatbot.submitFeedback] Error:", err);
    return res.status(500).json({ success: false, error: "Failed to record feedback." });
  }
};

exports.getFormConfig = async (req, res) => {
  try {
    await syncChatbotModels();
    const companyId = getCompanyId(req);
    const { loanType } = req.params;
    const data = await getFormConfiguration(loanType === "all" ? null : loanType, companyId);

    if (loanType && loanType !== "all" && data.configs.length === 0) {
      return res.status(404).json({ success: false, error: `No approved form configuration for "${loanType}".` });
    }

    return res.status(200).json({
      success: true,
      configs: data.configs,
      providers: data.providers,
    });
  } catch (err) {
    console.error("[Chatbot.getFormConfig] Error:", err);
    return res.status(500).json({ success: false, error: "Failed to load form configuration." });
  }
};

exports.calculateRepayment = async (req, res) => {
  try {
    await syncChatbotModels();
    const companyId = getCompanyId(req);
    const {
      principal,
      annualRatePercent,
      tenureMonths,
      extraMonthlyPayment,
      extraEmiPerYear,
      lumpSumPrepayment,
      lumpSumAtMonth,
      monthlyIncome,
      existingEmi,
      compareTenures,
      sessionId,
    } = req.body || {};

    const result = calculateRepaymentDetails({
      principal,
      annualRatePercent,
      tenureMonths,
      extraMonthlyPayment,
      extraEmiPerYear,
      lumpSumPrepayment,
      lumpSumAtMonth,
      monthlyIncome,
      existingEmi,
    });

    const tenureComparison = compareTenures
      ? compareTenureScenarios({
          principal,
          annualRatePercent,
          tenuresMonths: Array.isArray(compareTenures) ? compareTenures : undefined,
        })
      : null;

    ChatbotAnalyticsEvent.create({
      company_id: companyId,
      session_id: sessionId || null,
      event_type: "emi_calculated",
    }).catch(() => {});

    return res.status(200).json({
      success: true,
      ...result,
      tenureComparison,
    });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
};

exports.compareLoans = async (req, res) => {
  try {
    await syncChatbotModels();
    const companyId = getCompanyId(req);
    const { loanCategory, providerNames, loanAmount, tenureMonths, limit, sessionId } = req.body || {};

    const result = await compareLoanProducts({
      loanCategory,
      providerNames,
      loanAmount,
      tenureMonths,
      limit,
      companyId,
    });

    if (result.found) {
      ChatbotAnalyticsEvent.create({
        company_id: companyId,
        session_id: sessionId || null,
        event_type: "comparison_run",
        loan_category: result.loanCategory,
        provider_names_json: result.items.map((i) => i.providerName),
      }).catch(() => {});
    }

    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error("[Chatbot.compareLoans] Error:", err);
    return res.status(500).json({ success: false, error: "Failed to run loan comparison." });
  }
};

exports.recommendLoansEndpoint = async (req, res) => {
  try {
    await syncChatbotModels();
    const companyId = getCompanyId(req);
    const { sessionId, ...profile } = req.body || {};

    const result = await recommendLoans(profile, companyId);

    ChatbotAnalyticsEvent.create({
      company_id: companyId,
      session_id: sessionId || null,
      event_type: "recommendation_run",
      loan_category: result.inferredCategory,
    }).catch(() => {});

    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error("[Chatbot.recommendLoans] Error:", err);
    return res.status(500).json({ success: false, error: "Failed to generate recommendations." });
  }
};

exports.updateApplicationDraftEndpoint = async (req, res) => {
  try {
    const companyId = getCompanyId(req);
    const { sessionId, fields } = req.body || {};
    const session = await resolveSession(req, sessionId);
    if (!session) {
      return res.status(403).json({ success: false, error: "Unauthorized session access." });
    }
    const authCustomerId = await resolveAuthorizedCustomerId(req, session);

    const result = await updateApplicationDraft({
      sessionId: session.id,
      customerId: authCustomerId,
      fields: fields || {},
      companyId,
    });

    if (!result.success) {
      return res.status(400).json({ success: false, ...result });
    }

    return res.status(200).json({
      success: true,
      sessionId: session.id,
      duplicateWarning: result.duplicateWarning,
      progress: {
        draftId: result.progress.draftId,
        loanType: result.progress.loanType,
        loanCategory: result.progress.loanCategory,
        currentStep: result.progress.currentStep,
        isReadyForReview: result.progress.isReadyForReview,
        missingPersonal: result.progress.missingPersonal,
        missingFinancial: result.progress.missingFinancial,
        missingLoanReq: result.progress.missingLoanReq,
        missingDocuments: result.progress.missingDocuments,
        documentChecklist: result.progress.documentChecklist,
        reviewSummary: result.progress.isReadyForReview ? buildReviewSummary(result.progress) : null,
      },
    });
  } catch (err) {
    console.error("[Chatbot.updateDraft] Error:", err);
    return res.status(400).json({ success: false, error: err.message });
  }
};

exports.uploadApplicationDocumentEndpoint = async (req, res) => {
  try {
    const companyId = getCompanyId(req);
    const { sessionId, docType } = req.body || {};
    const file = req.files?.document;

    const session = await resolveSession(req, sessionId);
    if (!session) {
      return res.status(403).json({ success: false, error: "Unauthorized session access." });
    }
    const authCustomerId = await resolveAuthorizedCustomerId(req, session);

    const result = await uploadDraftDocument({
      sessionId: session.id,
      customerId: authCustomerId,
      file,
      docType,
      companyId,
    });

    if (!result.success) {
      return res.status(400).json({ success: false, ...result });
    }

    return res.status(200).json({
      success: true,
      sessionId: session.id,
      document: result.document,
      progress: {
        draftId: result.progress.draftId,
        loanType: result.progress.loanType,
        currentStep: result.progress.currentStep,
        isReadyForReview: result.progress.isReadyForReview,
        documentChecklist: result.progress.documentChecklist,
        missingDocuments: result.progress.missingDocuments,
        reviewSummary: result.progress.isReadyForReview ? buildReviewSummary(result.progress) : null,
      },
    });
  } catch (err) {
    console.error("[Chatbot.uploadDoc] Error:", err);
    return res.status(500).json({ success: false, error: "Document upload failed. Please try again." });
  }
};

exports.getReviewSummaryEndpoint = async (req, res) => {
  try {
    const companyId = getCompanyId(req);
    const session = await resolveSession(req, req.query.sessionId);
    if (!session) {
      return res.status(403).json({ success: false, error: "Unauthorized session access." });
    }
    const authCustomerId = await resolveAuthorizedCustomerId(req, session);
    const draft = await getOrCreateDraft({
      sessionId: session.id,
      customerId: authCustomerId,
      companyId,
    });
    const progress = await evaluateDraftProgress(draft, companyId);
    return res.status(200).json({
      success: true,
      review: buildReviewSummary(progress),
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

exports.submitApplicationEndpoint = async (req, res) => {
  try {
    const companyId = getCompanyId(req);
    const { sessionId, confirmSubmission, idempotencyKey } = req.body || {};

    const session = await resolveSession(req, sessionId);
    if (!session) {
      return res.status(403).json({ success: false, error: "Unauthorized session access." });
    }
    const authCustomerId = await resolveAuthorizedCustomerId(req, session);

    const io = req.app.get("io");
    const result = await submitApplicationDraft({
      sessionId: session.id,
      customerId: authCustomerId,
      confirmSubmission: Boolean(confirmSubmission),
      idempotencyKey,
      companyId,
      io,
      ipAddress: req.ip || req.headers["x-forwarded-for"] || null,
    });

    if (!result.success) {
      const code = result.isDuplicate ? 409 : 400;
      return res.status(code).json({ success: false, ...result });
    }

    return res.status(200).json({
      success: true,
      sessionId: session.id,
      ...result,
    });
  } catch (err) {
    console.error("[Chatbot.submitApplication] Error:", err);
    return res.status(500).json({
      success: false,
      error: "Failed to submit application. Please verify details or try again.",
    });
  }
};

exports.sendOtpEndpoint = async (req, res) => {
  try {
    const companyId = getCompanyId(req);
    const { identifier, sessionId } = req.body || {};
    const session = await resolveSession(req, sessionId);
    if (!session) {
      return res.status(403).json({ success: false, error: "Unauthorized session access." });
    }
    const result = await sendVerificationOtp({
      identifier,
      sessionId: session.id,
      companyId,
    });
    if (!result.success) {
      return res.status(result.notFound ? 404 : 400).json(result);
    }
    return res.status(200).json({ sessionId: session.id, ...result });
  } catch (err) {
    return res.status(500).json({ success: false, error: "Failed to send OTP." });
  }
};

exports.verifyOtpEndpoint = async (req, res) => {
  try {
    const { identifier, otp, sessionId } = req.body || {};
    const session = await resolveSession(req, sessionId);
    if (!session) {
      return res.status(403).json({ success: false, error: "Unauthorized session access." });
    }
    const result = await verifyChatOtp({
      identifier,
      otp,
      sessionId: session.id,
    });
    if (!result.success) {
      return res.status(400).json(result);
    }
    return res.status(200).json({ sessionId: session.id, ...result });
  } catch (err) {
    return res.status(500).json({ success: false, error: "Failed to verify OTP." });
  }
};

exports.getApplicationStatusEndpoint = async (req, res) => {
  try {
    const companyId = getCompanyId(req);
    const session = req.query.sessionId ? await ChatbotSession.findByPk(req.query.sessionId) : null;
    const authCustomerId = await resolveAuthorizedCustomerId(req, session);

    const status = await getCustomerApplicationStatus({
      customerId: authCustomerId,
      verifiedContact: session?.verified_contact || null,
      verifiedEmail: session?.verified_email || null,
      applicationNo: req.query.applicationNo || null,
      companyId,
      language: "en",
    });

    if (!status.authorized) {
      return res.status(401).json({ success: false, ...status });
    }

    return res.status(200).json({ success: true, ...status });
  } catch (err) {
    return res.status(500).json({ success: false, error: "Failed to fetch application status." });
  }
};

exports.updateApplicationDetailsEndpoint = async (_req, res) => {
  return res.status(403).json({
    success: false,
    error: "Submitted application details cannot be modified. You may only upload missing mandatory documents.",
  });
};

exports.uploadMissingApplicationDocumentEndpoint = async (req, res) => {
  try {
    const companyId = getCompanyId(req);
    const { sessionId, applicationId, docType, language } = req.body || {};
    const file = req.files?.document;
    const session = await resolveSession(req, sessionId);
    const authCustomerId = await resolveAuthorizedCustomerId(req, session);

    if (!authCustomerId) {
      return res.status(401).json({
        success: false,
        error: "Identity verification required before uploading application documents.",
      });
    }

    const result = await uploadCustomerApplicationDocument({
      customerId: authCustomerId,
      verifiedContact: session?.verified_contact || null,
      verifiedEmail: session?.verified_email || null,
      applicationId: applicationId || null,
      docType,
      file,
      companyId,
      language: "en",
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.status(200).json({
      success: true,
      sessionId: session?.id || sessionId || null,
      ...result,
    });
  } catch (err) {
    console.error("[Chatbot.uploadMissingDoc] Error:", err);
    return res.status(500).json({
      success: false,
      error: "Failed to upload missing document. Please try again.",
    });
  }
};

exports.escalateSupportEndpoint = async (req, res) => {
  try {
    const companyId = getCompanyId(req);
    const { sessionId, title, description, contactInfo } = req.body || {};
    const session = sessionId ? await ChatbotSession.findByPk(sessionId) : null;
    const authCustomerId = await resolveAuthorizedCustomerId(req, session);

    const result = await escalateSupportIssue({
      customerId: authCustomerId,
      sessionId,
      title,
      description,
      contactInfo,
      companyId,
    });
    return res.status(201).json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
};

function normalizeLeadPhoneDigits(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  return digits;
}

exports.upsertChatbotSearchLead = async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || "").trim();
    const phoneDigits = normalizeLeadPhoneDigits(body.phone);
    const categoryRaw = String(body.category || "loans").trim().toLowerCase();
    const category = categoryRaw === "cards" ? "cards" : "loans";

    if (name.length < 2 || name.length > 150) {
      return res.status(400).json({
        success: false,
        error: "Please enter a valid full name (at least 2 characters).",
      });
    }
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      return res.status(400).json({
        success: false,
        error: "Please enter a valid 10-digit mobile number.",
      });
    }

    const sessionId = body.sessionId ? String(body.sessionId).slice(0, 100) : null;
    const selectedOption = body.selectedOption ? String(body.selectedOption).trim().slice(0, 255) : null;
    const searchQuery = body.searchQuery ? String(body.searchQuery).trim().slice(0, 2000) : null;
    const pageUrl = body.pageUrl ? String(body.pageUrl).trim().slice(0, 255) : null;
    const rawIp =
      String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
      req.ip ||
      req.connection?.remoteAddress ||
      null;
    const ipAddress = rawIp ? rawIp.slice(0, 64) : null;

    const eventEntry =
      body.eventLabel || selectedOption || searchQuery
        ? {
            label: String(body.eventLabel || selectedOption || searchQuery).slice(0, 255),
            option: selectedOption,
            at: new Date().toISOString(),
          }
        : null;

    const incomingDetails =
      body.searchDetails && typeof body.searchDetails === "object" && !Array.isArray(body.searchDetails)
        ? body.searchDetails
        : {};

    const numericLeadId = body.leadId ? Number(body.leadId) : null;
    if (Number.isInteger(numericLeadId) && numericLeadId > 0) {
      const existing = await ChatbotSearchLeadModel.findByPk(numericLeadId);
      if (existing && existing.phone === phoneDigits && existing.category === category) {
        const prevDetails =
          existing.search_details && typeof existing.search_details === "object"
            ? existing.search_details
            : {};
        const prevEvents = Array.isArray(prevDetails.events) ? prevDetails.events : [];
        const nextEvents = eventEntry ? [...prevEvents.slice(-29), eventEntry] : prevEvents;

        await existing.update({
          name,
          session_id: sessionId || existing.session_id,
          selected_option: selectedOption || existing.selected_option,
          search_query: searchQuery || existing.search_query,
          search_details: {
            ...prevDetails,
            ...incomingDetails,
            events: nextEvents,
          },
          page_url: pageUrl || existing.page_url,
          ip_address: ipAddress || existing.ip_address,
          updated_at: new Date(),
        });

        return res.status(200).json({
          success: true,
          leadId: existing.id,
          lead: existing,
        });
      }
    }

    const created = await ChatbotSearchLeadModel.create({
      session_id: sessionId,
      name,
      phone: phoneDigits,
      category,
      selected_option: selectedOption,
      search_query: searchQuery,
      search_details: {
        ...incomingDetails,
        events: eventEntry ? [eventEntry] : [],
      },
      page_url: pageUrl,
      ip_address: ipAddress,
      created_at: new Date(),
      updated_at: new Date(),
    });

    return res.status(201).json({
      success: true,
      leadId: created.id,
      lead: created,
    });
  } catch (err) {
    console.error("[ChatbotSearchLead] Save failed:", err.message);
    return res.status(500).json({
      success: false,
      error: "Unable to save search lead right now.",
    });
  }
};

exports.listChatbotSearchLeads = async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query?.limit) || 100, 1), 500);
    const category = req.query?.category ? String(req.query.category).trim().toLowerCase() : null;
    const where = category ? { category } : {};
    const leads = await ChatbotSearchLeadModel.findAll({
      where,
      order: [["updated_at", "DESC"], ["id", "DESC"]],
      limit,
    });
    return res.json({ success: true, leads });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message || "Failed to load chatbot search leads.",
    });
  }
};

