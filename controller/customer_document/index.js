/**
 * Copyright © 2024, F2FINTECH. ALL RIGHTS RESERVED.
 *
 * This software is the confidential information of F2FINTECH., and is licensed as
 * restricted rights software. The use, reproduction, or disclosure of this software is subject to
 * restrictions set forth in your license agreement with F2 FINTECH.
 */

const { Op } = require("sequelize");
const CustomerDocumentModel = require("../../model/customer_document");
const CustomerApplicationModel = require("../../model/customer_application");
const Utility = require("../../utility");

const VALID_DOCUMENT_TYPES = new Set(
  CustomerDocumentModel.rawAttributes?.type?.values || []
);

function resolveDocumentTypeAndName(rawType, rawName, fallbackType = "certificate") {
  const cleanName = typeof rawName === "string" ? rawName.trim() : "";
  const cleanType = typeof rawType === "string" ? rawType.trim().toLowerCase() : "";

  if (VALID_DOCUMENT_TYPES.has(cleanType)) {
    return {
      type: cleanType,
      document_name: cleanName || cleanType,
    };
  }

  const nameAsEnum = cleanName.toLowerCase();
  if (VALID_DOCUMENT_TYPES.has(nameAsEnum)) {
    return {
      type: nameAsEnum,
      document_name: cleanName,
    };
  }

  return {
    type: VALID_DOCUMENT_TYPES.has(fallbackType) ? fallbackType : "certificate",
    document_name: cleanName || (typeof rawType === "string" ? rawType.trim() : "") || null,
  };
}

const CustomerDocumentController = {
  //create document inside database
  createDocument: (req, res) => {
    const payload = { ...(req.body || {}) };
    const companyId = req.headers.companyid || req.headers.company_id || payload.company_id || payload.companyId;
    if (companyId) {
      payload.company_id = String(companyId);
    } else {
      console.warn('No companyId found in headers or body for createDocument');
    }

    const rawAppId = payload.customer_application_id ?? payload.applicationId ?? payload.application_id;
    if (rawAppId !== undefined && rawAppId !== null && rawAppId !== '' && Number.isFinite(Number(rawAppId))) {
      payload.customer_application_id = Number(rawAppId);
    }

    if (payload.customer_id !== undefined && payload.customer_id !== null && Number.isFinite(Number(payload.customer_id))) {
      payload.customer_id = Number(payload.customer_id);
    }

    const resolved = resolveDocumentTypeAndName(
      payload.type,
      payload.document_name ?? payload.name
    );
    payload.type = resolved.type;
    if (resolved.document_name) {
      payload.document_name = resolved.document_name.slice(0, 255);
    }
    delete payload.name;

    return new Promise((resolve) => {
      CustomerDocumentModel.create(payload)
        .then((created) => {
          resolve(res.status(200).send(Utility.formatResponse(200, created || "success")));
        })
        .catch((err) => {
          console.error('Failed to create customer_document in DB:', err?.message || err);
          resolve(res.status(409).send(Utility.formatResponse(409, err?.message || err)));
        });
    });
  },

  // update document name (rename) and/or replace document_url
  updateDocument: async (req, res) => {
    try {
      const body = req.body || {};
      const docId = Number(req.params?.id ?? body.id ?? body.documentId);
      if (!Number.isFinite(docId) || docId <= 0) {
        return res.status(400).send(Utility.formatResponse(400, "Valid document id is required"));
      }

      const existing = await CustomerDocumentModel.findByPk(docId);
      if (!existing) {
        return res.status(404).send(Utility.formatResponse(404, "Document not found"));
      }

      const updates = {};
      const rawName = body.document_name ?? body.name;
      const rawType = body.type;

      if (rawName !== undefined || rawType !== undefined) {
        const cleanName = typeof rawName === "string" ? rawName.trim() : "";
        const resolved = resolveDocumentTypeAndName(
          rawType,
          cleanName || (typeof rawType === "string" ? rawType.trim() : ""),
          existing.type && VALID_DOCUMENT_TYPES.has(String(existing.type).toLowerCase())
            ? String(existing.type).toLowerCase()
            : "certificate"
        );
        if (!resolved.document_name && !cleanName) {
          return res.status(400).send(Utility.formatResponse(400, "Document name cannot be empty"));
        }
        updates.type = resolved.type;
        updates.document_name = (cleanName || resolved.document_name || existing.type || "").slice(0, 255);
      }

      if (typeof body.document_url === "string" && body.document_url.trim()) {
        updates.document_url = body.document_url.trim();
      }

      if (body.pdf_password !== undefined) {
        updates.pdf_password = body.pdf_password || null;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).send(Utility.formatResponse(400, "No valid fields provided to update"));
      }

      await existing.update(updates);
      return res.status(200).send(Utility.formatResponse(200, existing));
    } catch (err) {
      console.error("Failed to update customer_document:", err?.message || err);
      return res.status(500).send(Utility.formatResponse(500, err?.message || "Internal server error"));
    }
  },

  // get customer documents from db (optionally scoped to a specific applicationId)
  getDocuments: async (req, res) => {
    const body = req.body || {};
    const query = req.query || {};
    const limit = parseInt(query.limit ?? body.limit ?? 100, 10) || 100;
    const offset = parseInt(query.offset ?? body.offset ?? 0, 10) || 0;
    const { id } = req.params;
    const rawAppId = query.applicationId ?? query.customer_application_id ?? body.applicationId ?? body.customer_application_id;

    const where = {
      customer_id: id,
    };
    if (rawAppId !== undefined && rawAppId !== null && rawAppId !== '' && Number.isFinite(Number(rawAppId))) {
      const appIdNum = Number(rawAppId);
      const targetApp = await CustomerApplicationModel.findByPk(appIdNum, {
        attributes: ["id", "scoped_docs"],
      });
      if (targetApp && Number(targetApp.scoped_docs) === 0) {
        where[Op.or] = [
          { customer_application_id: appIdNum },
          { customer_application_id: null },
        ];
      } else {
        where.customer_application_id = appIdNum;
      }
    }

    return new Promise((resolve, reject) => {
      CustomerDocumentModel.findAll({
        attributes: ["id", "document_url", "type", "document_name", "customer_application_id", "pdf_password"],
        where,
        limit,
        offset,
        order: [["id", "DESC"]],
      })
        .then((docs) => {
          if (docs.length > 0) {
            res.status(200).send(Utility.formatResponse(200, docs));
          } else {
            res.status(404).send(Utility.formatResponse(404, "No Data Found"));
          }
        })
        .catch((err) => {
          reject(
            res.status(500).send(Utility.formatResponse(500, err.message))
          );
        });
    });
  },

  // Clone documents belonging to one application to a newly created cloned application
  cloneApplicationDocuments: async (req, res) => {
    try {
      const body = req.body || {};
      const sourceAppId = Number(body.sourceApplicationId ?? body.source_application_id);
      const targetAppId = Number(body.targetApplicationId ?? body.target_application_id);
      const fallbackCompanyId = req.headers.companyid || req.headers.company_id || body.company_id || body.companyId;

      if (!Number.isFinite(sourceAppId) || sourceAppId <= 0 || !Number.isFinite(targetAppId) || targetAppId <= 0) {
        return res.status(400).send(Utility.formatResponse(400, "Valid sourceApplicationId and targetApplicationId are required"));
      }

      if (sourceAppId === targetAppId) {
        return res.status(200).send(Utility.formatResponse(200, { clonedCount: 0 }));
      }

      const sourceDocs = await CustomerDocumentModel.findAll({
        where: { customer_application_id: sourceAppId },
      });

      if (!sourceDocs || sourceDocs.length === 0) {
        return res.status(200).send(Utility.formatResponse(200, { clonedCount: 0 }));
      }

      const rowsToCreate = sourceDocs.map((doc) => ({
        customer_id: doc.customer_id,
        customer_application_id: targetAppId,
        document_url: doc.document_url,
        type: doc.type,
        document_name: doc.document_name || null,
        pdf_password: doc.pdf_password || null,
        company_id: String(doc.company_id || fallbackCompanyId || ''),
      }));

      await CustomerDocumentModel.bulkCreate(rowsToCreate);
      return res.status(200).send(Utility.formatResponse(200, { clonedCount: rowsToCreate.length }));
    } catch (err) {
      console.error('Failed to clone application documents:', err?.message || err);
      return res.status(500).send(Utility.formatResponse(500, err?.message || "Internal server error"));
    }
  },

  // upload the document to s3 bucket
  uploadDocumentToS3: async (req, res) => {
    try {
      const { document } = req.files || {};
      const { folder } = req.body || {};

      // If no document submitted, exit
      if (!document || !folder) {
        return res
          .status(400)
          .send(Utility.formatResponse(400, "No file uploaded or missing folder"));
      }

      Utility.uploadToS3(folder, document, res);
    } catch (err) {
      console.log("uploadDocumentToS3 err:", err);
      res.status(500).send(Utility.formatResponse(500, err?.message || err));
    }
  },

  // Get profile image from database.
  getCustomerProfileImage: (req, res) => {
    const { id } = req.params;

    return new Promise((resolve, reject) => {
      CustomerDocumentModel.findOne({
        attributes: ["document_url"],
        where: {
          customer_id: id,
          type: "profile",
        },
      })
        .then((profile) => {
          if (profile) {
            resolve(res.status(200).send(Utility.formatResponse(200, profile)));
          } else {
            resolve(
              res.status(404).send(Utility.formatResponse(404, `No Data Found`))
            );
          }
        })
        .catch((err) => {
          reject(
            res.status(500).send(Utility.formatResponse(500, err.message))
          );
        });
    });
  },
};

module.exports = CustomerDocumentController;
