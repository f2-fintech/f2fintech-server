const LeadsInfoModel = require("../../model/leads_info/leads_info");
const Utility = require("../../utility");

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function normalizePhoneDigits(rawPhone) {
    const digits = String(rawPhone || "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) {
        return digits.slice(2);
    }
    return digits;
}

function pickAllowedLeadFields(rawBody = {}) {
    const cleaned = {};
    const attrs = LeadsInfoModel.rawAttributes || {};
    for (const key of Object.keys(rawBody || {})) {
        if (key === "id" || key === "created_at" || key === "updated_at") continue;
        if (Object.prototype.hasOwnProperty.call(attrs, key)) {
            const val = rawBody[key];
            cleaned[key] = typeof val === "string" ? val.trim() : val;
        }
    }
    if (!cleaned.phone && rawBody?.contact) {
        cleaned.phone = String(rawBody.contact).trim();
    }
    return cleaned;
}

function validateAndNormalizeLeadPayload(rawBody = {}) {
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        return { error: "Invalid request payload." };
    }

    const payload = pickAllowedLeadFields(rawBody);
    const isWebBot =
        String(payload.source || "").toLowerCase() === "web-bot" ||
        Boolean(String(payload.query || "").trim());

    if (isWebBot) {
        const name = String(payload.name || "").trim();
        if (name.length < 2 || name.length > 120) {
            return { error: "Please enter a valid full name (at least 2 characters)." };
        }

        const phoneDigits = normalizePhoneDigits(payload.phone);
        if (phoneDigits.length < 10 || phoneDigits.length > 15) {
            return { error: "Please enter a valid mobile number (10–15 digits)." };
        }

        const email = String(payload.email || "").trim().toLowerCase();
        if (!EMAIL_REGEX.test(email) || email.length > 160) {
            return { error: "Please enter a valid email address." };
        }

        const supportField = String(payload.product || "").trim();
        if (!supportField) {
            return { error: "Please select the support category." };
        }

        const loanCategory = String(payload.loan_category || "").trim();
        if (/^loans?$/i.test(supportField) && !loanCategory) {
            return { error: "Please select the loan type for your support query." };
        }

        const queryText = String(payload.query || "").trim();
        if (queryText.length < 5 || queryText.length > 2000) {
            return { error: "Please enter your query (5–2000 characters)." };
        }

        return {
            payload: {
                ...payload,
                name,
                phone: phoneDigits,
                email,
                product: supportField.slice(0, 100),
                loan_category: loanCategory ? loanCategory.slice(0, 120) : null,
                persona: payload.persona || "customer_support",
                query: queryText,
                source: "web-bot",
            },
        };
    }

    if (Object.keys(payload).length === 0) {
        return { error: "Lead information payload cannot be empty." };
    }

    if (payload.name !== undefined && String(payload.name).trim().length < 2) {
        return { error: "Please enter a valid name." };
    }

    if (payload.email) {
        const email = String(payload.email).trim().toLowerCase();
        if (!EMAIL_REGEX.test(email)) {
            return { error: "Please enter a valid email address." };
        }
        payload.email = email;
    }

    if (payload.phone) {
        const digits = normalizePhoneDigits(payload.phone);
        if (digits.length > 0 && digits.length <= 15) {
            payload.phone = digits;
        }
    }

    if (!payload.source) {
        payload.source = payload.provider === "bankkaro" ? "bankkaro" : "eligibility-checker";
    }

    return { payload };
}

const LeadsInfoController = {
    createLeadsInfo: async (req, res) => {
        try {
            if (typeof LeadsInfoModel.ensureLeadsInfoColumns === "function") {
                await LeadsInfoModel.ensureLeadsInfoColumns();
            }

            const { payload, error } = validateAndNormalizeLeadPayload(req.body);
            if (error) {
                return res.status(400).send(Utility.formatResponse(400, error));
            }

            const now = new Date();
            const result = await LeadsInfoModel.create({
                ...payload,
                created_at: now,
                updated_at: now,
            });
            return res.status(200).send(
                Utility.formatResponse(200, {
                    message: "Lead info created successfully",
                    data: result
                })
            );

        } catch (err) {
            console.error("Error creating lead info:", err);
            return res.status(500).send(
                Utility.formatResponse(500, err.message || "Internal server error")
            );
        }
    },

    updateLeadsInfo: async (req, res) => {
        try {
            if (typeof LeadsInfoModel.ensureLeadsInfoColumns === "function") {
                await LeadsInfoModel.ensureLeadsInfoColumns();
            }

            const { id } = req.params;
            const updateData = pickAllowedLeadFields(req.body);

            // Check if lead exists
            const lead = await LeadsInfoModel.findByPk(id);

            if (!lead) {
                return res.status(404).send(
                    Utility.formatResponse(404, "Lead not found")
                );
            }

            // Update the lead with allowed data
            await lead.update({
                ...updateData,
                updated_at: new Date(),
            });

            // Fetch the updated lead
            const updatedLead = await LeadsInfoModel.findByPk(id);

            return res.status(200).send(
                Utility.formatResponse(200, {
                    message: "Lead info updated successfully",
                    data: updatedLead
                })
            );

        } catch (err) {
            console.error("Error updating lead info:", err);
            return res.status(500).send(
                Utility.formatResponse(500, err.message || "Internal server error")
            );
        }
    },

    // Optional: Get all leads info
    getAllLeadsInfo: async (req, res) => {
        try {
            if (typeof LeadsInfoModel.ensureLeadsInfoColumns === "function") {
                await LeadsInfoModel.ensureLeadsInfoColumns();
            }
            const leads = await LeadsInfoModel.findAll();
            return res.status(200).send(
                Utility.formatResponse(200, leads)
            );
        } catch (err) {
            return res.status(500).send(
                Utility.formatResponse(500, err.message)
            );
        }
    },
};

module.exports = LeadsInfoController;