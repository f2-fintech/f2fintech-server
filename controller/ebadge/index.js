const crypto = require("crypto");
const { Op } = require("sequelize");
const {
  EBadgeOrderModel,
  EBadgeApplicationModel,
  ensureEBadgeOrderTrackingColumns,
} = require("../../model/ebadge");
const { sendEBadgeOrderConfirmationEmail } = require("../../utility/ebadgeEmail");

const DEFAULT_SPEEDPOST_TRACKING_URL =
  "https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx";

const ALLOWED_ORDER_STATUSES = new Set([
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "PACKING",
  "SHIPPED",
  "DISPATCHED",
  "DELIVERED",
  "CANCELLED",
]);

function normalizeTrackingStage(orderStatus) {
  const normalized = String(orderStatus || "").toUpperCase();
  if (normalized === "CANCELLED") return -1;
  if (normalized === "DELIVERED") return 3;
  if (normalized === "DISPATCHED" || normalized === "SHIPPED") return 2;
  if (normalized === "PACKING" || normalized === "PROCESSING") return 1;
  return 0;
}

function sanitizeTrackedOrder(order) {
  const raw = typeof order.toJSON === "function" ? order.toJSON() : order;
  return {
    order_id: raw.order_id,
    firstname: raw.firstname,
    lastname: raw.lastname || "",
    tier_id: raw.tier_id,
    quantity: raw.quantity,
    total_amount: raw.total_amount,
    city: raw.city || "",
    state: raw.state || "",
    pincode: raw.pincode || "",
    payment_status: raw.payment_status,
    order_status: raw.order_status,
    tracking_stage: normalizeTrackingStage(raw.order_status),
    tracking_number: raw.tracking_number || "",
    shipment_location: raw.shipment_location || "",
    expected_delivery_date: raw.expected_delivery_date || "",
    tracking_url: raw.tracking_url || DEFAULT_SPEEDPOST_TRACKING_URL,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  };
}

const PAYU_KEY = process.env.PAYU_KEY;
const PAYU_SALT = process.env.PAYU_SALT;
const PAYU_ACTION_URL =
  process.env.PAYU_ENV === "test"
    ? "https://test.payu.in/_payment"
    : "https://secure.payu.in/_payment";

function computePayuHash(
  key,
  txnid,
  amount,
  productinfo,
  firstname,
  email,
  udf1 = "",
  udf2 = "",
  udf3 = "",
  udf4 = "",
  udf5 = "",
  salt
) {
  const str =
    `${key}|${txnid}|${amount}|${productinfo}|${firstname}|${email}` +
    `|${udf1}|${udf2}|${udf3}|${udf4}|${udf5}||||||${salt}`;
  return crypto.createHash("sha512").update(str).digest("hex");
}

const DELIVERY_CHARGE = 100;

function resolveTierPricing(tierId, requestedQty) {
  const qtyNum = Math.max(1, parseInt(requestedQty, 10) || 1);
  if (tierId === "duo" || qtyNum === 2) {
    return {
      tier_id: "duo",
      quantity: 2,
      unit_price: 2500,
      total_amount: 5000 + DELIVERY_CHARGE,
    };
  }
  if (tierId === "bulk" || qtyNum >= 3) {
    const bulkQty = Math.max(3, qtyNum);
    return {
      tier_id: "bulk",
      quantity: bulkQty,
      unit_price: 2200,
      total_amount: bulkQty * 2200 + DELIVERY_CHARGE,
    };
  }
  return {
    tier_id: "single",
    quantity: 1,
    unit_price: 2650,
    total_amount: 2650 + DELIVERY_CHARGE,
  };
}

/**
 * POST /api/v1/ebadge/orders
 * Save an eBadge purchase order into `ebadge_orders`.
 */
exports.createOrder = async (req, res) => {
  try {
    const {
      order_id,
      firstname,
      lastname = "",
      email,
      phone,
      tier_id = "single",
      quantity = 1,
      address_line1 = "",
      address_line2 = "",
      city = "",
      state = "",
      pincode = "",
      payu_txnid,
      custom_message = "",
      custom_image_url = "",
    } = req.body;

    if (!firstname || !email || !phone) {
      return res.status(400).json({
        status: "Error",
        message: "First name, email, and phone are required.",
      });
    }

    const pricing = resolveTierPricing(tier_id, quantity);
    const finalOrderId =
      order_id ||
      `EBDG-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;
    const finalTxnid = payu_txnid || `EBDG${Date.now()}${Math.floor(100 + Math.random() * 900)}`;

    const record = await EBadgeOrderModel.create({
      order_id: finalOrderId,
      firstname: String(firstname).trim(),
      lastname: String(lastname || "").trim(),
      email: String(email).trim(),
      phone: String(phone).trim(),
      tier_id: pricing.tier_id,
      quantity: pricing.quantity,
      unit_price: pricing.unit_price,
      total_amount: pricing.total_amount,
      address_line1,
      address_line2,
      city,
      state,
      pincode,
      payment_gateway: "PayU",
      payu_txnid: finalTxnid,
      payment_status: "PENDING",
      order_status: "PENDING",
      custom_message,
      custom_image_url,
    });

    return res.status(201).json({ status: "Success", data: record });
  } catch (err) {
    console.error("[eBadge createOrder Error]:", err);
    return res.status(500).json({
      status: "Error",
      message: "Failed to create eBadge order",
      error: err.message,
    });
  }
};

/**
 * POST /api/v1/ebadge/payment/initiate
 * Creates/updates the eBadge order, generates the real PayU SHA-512 hash
 * using PAYU_KEY & PAYU_SALT from .env, and returns the live PayU form payload.
 */
exports.initiatePayuPayment = async (req, res) => {
  try {
    if (!PAYU_KEY || !PAYU_SALT) {
      return res.status(500).json({
        status: "Error",
        message: "PayU credentials (PAYU_KEY / PAYU_SALT) are not configured on the server.",
      });
    }

    const {
      order_id,
      firstname,
      lastname = "",
      email,
      phone,
      tier_id = "single",
      quantity = 1,
      address_line1 = "",
      address_line2 = "",
      city = "",
      state = "",
      pincode = "",
      custom_message = "",
      custom_image_url = "",
      frontend_origin,
    } = req.body;

    if (!firstname || !email || !phone) {
      return res.status(400).json({
        status: "Error",
        message: "First name, email, and phone are required.",
      });
    }

    const cleanFirstName = String(firstname).trim();
    const cleanEmail = String(email).trim();
    const cleanPhone = String(phone).replace(/\D/g, "").slice(-10) || String(phone).trim();
    const pricing = resolveTierPricing(tier_id, quantity);
    const cleanAmount = Number(pricing.total_amount).toFixed(2);
    const productinfo = `F2-fintech eBadge x${pricing.quantity}`;

    const finalOrderId =
      order_id ||
      `EBDG-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;
    const txnid = `EBDG_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

    const existing = order_id
      ? await EBadgeOrderModel.findOne({ where: { order_id: finalOrderId } })
      : null;

    if (existing) {
      await existing.update({
        payu_txnid: txnid,
        tier_id: pricing.tier_id,
        quantity: pricing.quantity,
        unit_price: pricing.unit_price,
        total_amount: pricing.total_amount,
        updated_at: new Date(),
      });
    } else {
      await EBadgeOrderModel.create({
        order_id: finalOrderId,
        firstname: cleanFirstName,
        lastname: String(lastname || "").trim(),
        email: cleanEmail,
        phone: cleanPhone,
        tier_id: pricing.tier_id,
        quantity: pricing.quantity,
        unit_price: pricing.unit_price,
        total_amount: pricing.total_amount,
        address_line1,
        address_line2,
        city,
        state,
        pincode,
        payment_gateway: "PayU",
        payu_txnid: txnid,
        payment_status: "PENDING",
        order_status: "PENDING",
        custom_message,
        custom_image_url,
      });
    }

    const udf1 = finalOrderId;
    const udf2 = frontend_origin || req.headers.origin || "";
    const udf3 = String(pricing.quantity);
    const udf4 = "";
    const udf5 = "";

    const hash = computePayuHash(
      PAYU_KEY,
      txnid,
      cleanAmount,
      productinfo,
      cleanFirstName,
      cleanEmail,
      udf1,
      udf2,
      udf3,
      udf4,
      udf5,
      PAYU_SALT
    );

    const protocol = req.headers["x-forwarded-proto"] || req.protocol || "http";
    const host = req.headers["x-forwarded-host"] || req.get("host");
    const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(String(host || ""));
    const configuredBackend = String(process.env.BACKEND_URL || "").trim().replace(/\/+$/, "");
    const isTunnelOrLocalConfigured = /localhost|127\.0\.0\.1|ngrok|loca\.lt|trycloudflare/i.test(
      configuredBackend
    );
    const backendBase =
      isLocalHost && !isTunnelOrLocalConfigured
        ? `${protocol}://${host}/api/v1`
        : configuredBackend || `${protocol}://${host}/api/v1`;
    const surl = `${backendBase}/ebadge/payment/response`;
    const furl = `${backendBase}/ebadge/payment/response`;

    return res.status(200).json({
      status: "Success",
      data: {
        order_id: finalOrderId,
        key: PAYU_KEY,
        txnid,
        amount: cleanAmount,
        productinfo,
        firstname: cleanFirstName,
        email: cleanEmail,
        phone: cleanPhone,
        surl,
        furl,
        hash,
        udf1,
        udf2,
        udf3,
        udf4,
        udf5,
        actionUrl: PAYU_ACTION_URL,
      },
    });
  } catch (err) {
    console.error("[eBadge initiatePayuPayment Error]:", err);
    return res.status(500).json({
      status: "Error",
      message: "Failed to initiate PayU payment",
      error: err.message,
    });
  }
};

/**
 * POST /api/v1/ebadge/payment/response
 * PayU surl/furl callback — verifies reverse SHA-512 hash, updates `ebadge_orders`,
 * and redirects back to `/ebadge?payment_status=...`.
 */
exports.handlePayuResponse = async (req, res) => {
  const defaultFrontend = process.env.FRONTEND_URL || "http://localhost:5173";
  try {
    const {
      status = "",
      txnid = "",
      mihpayid = "",
      amount = "",
      productinfo = "",
      firstname = "",
      email = "",
      hash = "",
      udf1 = "",
      udf2 = "",
      udf3 = "",
      udf4 = "",
      udf5 = "",
    } = req.body || {};

    const redirectBase = udf2 && udf2.startsWith("http") ? udf2 : defaultFrontend;
    const isSuccess =
      status.toLowerCase() === "success" || status.toLowerCase() === "captured";

    let hashMatched = true;
    if (hash && PAYU_KEY && PAYU_SALT) {
      const cleanAmount = amount ? parseFloat(amount).toFixed(2) : "";
      const reverseStr =
        `${PAYU_SALT}|${status}||||||${udf5}|${udf4}|${udf3}|${udf2}|${udf1}` +
        `|${email}|${firstname}|${productinfo}|${cleanAmount}|${txnid}|${PAYU_KEY}`;
      const calcHash = crypto.createHash("sha512").update(reverseStr).digest("hex");
      hashMatched = hash.toLowerCase() === calcHash.toLowerCase();
    }

    let orderRecord = null;
    if (txnid) {
      orderRecord = await EBadgeOrderModel.findOne({ where: { payu_txnid: txnid } });
    }
    if (!orderRecord && udf1) {
      orderRecord = await EBadgeOrderModel.findOne({ where: { order_id: udf1 } });
    }

    const wasAlreadyPaid = orderRecord?.payment_status === "SUCCESS";
    const paymentSuccess = Boolean(isSuccess && hashMatched);

    if (txnid || orderRecord) {
      const paymentStatus = paymentSuccess ? "SUCCESS" : "FAILED";
      const orderStatus = paymentSuccess ? "CONFIRMED" : "PENDING";
      const whereClause = txnid
        ? { payu_txnid: txnid }
        : { order_id: orderRecord.order_id };

      await EBadgeOrderModel.update(
        {
          payment_id: mihpayid || txnid,
          payment_status: paymentStatus,
          order_status: orderStatus,
          payment_response: req.body,
          updated_at: new Date(),
        },
        { where: whereClause }
      );
    }

    if (paymentSuccess && !wasAlreadyPaid) {
      const orderData = orderRecord
        ? orderRecord.get({ plain: true })
        : {
            order_id: udf1 || "",
            firstname: firstname || "Customer",
            email,
            quantity: parseInt(udf3, 10) || 1,
            total_amount: amount ? parseFloat(amount) : 0,
            payu_txnid: txnid,
          };

      if (orderData?.email) {
        try {
          await sendEBadgeOrderConfirmationEmail(orderData, {
            orderId: orderData.order_id || udf1,
            paymentId: mihpayid || txnid,
            txnid,
            amount,
            quantity: orderData.quantity || parseInt(udf3, 10) || 1,
          });
        } catch (emailErr) {
          console.error("[eBadge PayU Confirmation Email Error]:", emailErr);
        }
      }
    }

    const finalState = paymentSuccess ? "success" : "failed";
    return res.redirect(
      `${redirectBase}/ebadge?payment_status=${finalState}&order_id=${encodeURIComponent(udf1 || "")}&txnid=${encodeURIComponent(mihpayid || txnid || "")}`
    );
  } catch (err) {
    console.error("[eBadge handlePayuResponse Error]:", err);
    return res.redirect(`${defaultFrontend}/ebadge?payment_status=failed`);
  }
};

/**
 * POST /api/v1/ebadge/applications
 */
exports.createApplication = async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      organization = "",
      quantity_required = 1,
      use_case = "personal",
      custom_branding_notes = "",
      message = "",
    } = req.body;

    if (!name || !email || !phone) {
      return res.status(400).json({
        status: "Error",
        message: "Name, email, and phone are required.",
      });
    }

    const appId = `EAPP-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;
    const record = await EBadgeApplicationModel.create({
      application_id: appId,
      name: String(name).trim(),
      email: String(email).trim(),
      phone: String(phone).trim(),
      organization,
      quantity_required: parseInt(quantity_required, 10) || 1,
      use_case,
      custom_branding_notes,
      message,
      status: "NEW",
    });

    return res.status(201).json({ status: "Success", data: record });
  } catch (err) {
    console.error("[eBadge createApplication Error]:", err);
    return res.status(500).json({
      status: "Error",
      message: "Failed to submit eBadge application",
      error: err.message,
    });
  }
};

/**
 * GET /api/v1/ebadge/admin/orders
 */
exports.getAdminOrders = async (_req, res) => {
  try {
    await ensureEBadgeOrderTrackingColumns();
    const orders = await EBadgeOrderModel.findAll({
      order: [["created_at", "DESC"]],
    });
    return res.status(200).json({ status: "Success", data: orders });
  } catch (err) {
    console.error("[eBadge getAdminOrders Error]:", err);
    return res.status(500).json({
      status: "Error",
      message: "Failed to fetch eBadge orders",
      error: err.message,
    });
  }
};

/**
 * GET /api/v1/ebadge/admin/applications
 */
exports.getAdminApplications = async (_req, res) => {
  try {
    const apps = await EBadgeApplicationModel.findAll({
      order: [["created_at", "DESC"]],
    });
    return res.status(200).json({ status: "Success", data: apps });
  } catch (err) {
    console.error("[eBadge getAdminApplications Error]:", err);
    return res.status(500).json({
      status: "Error",
      message: "Failed to fetch eBadge applications",
      error: err.message,
    });
  }
};

/**
 * PATCH /api/v1/ebadge/admin/orders/:orderId/status
 */
exports.updateOrderStatus = async (req, res) => {
  try {
    await ensureEBadgeOrderTrackingColumns();
    const { orderId } = req.params;
    const {
      order_status,
      admin_notes,
      tracking_number,
      shipment_location,
      expected_delivery_date,
      tracking_url,
    } = req.body;

    const updatePayload = { updated_at: new Date() };

    if (order_status !== undefined && order_status !== "") {
      const normalizedStatus = String(order_status).trim().toUpperCase();
      if (!ALLOWED_ORDER_STATUSES.has(normalizedStatus)) {
        return res.status(400).json({
          status: "Error",
          message: `Invalid order_status '${order_status}'`,
        });
      }
      updatePayload.order_status = normalizedStatus;
    }

    if (admin_notes !== undefined) {
      updatePayload.admin_notes = admin_notes;
    }
    if (tracking_number !== undefined) {
      const val = String(tracking_number || "").trim();
      updatePayload.tracking_number = val || null;
    }
    if (shipment_location !== undefined) {
      const val = String(shipment_location || "").trim();
      updatePayload.shipment_location = val || null;
    }
    if (expected_delivery_date !== undefined) {
      const val = String(expected_delivery_date || "").trim();
      updatePayload.expected_delivery_date = val || null;
    }
    if (tracking_url !== undefined) {
      const val = String(tracking_url || "").trim();
      updatePayload.tracking_url = val || null;
    }

    await EBadgeOrderModel.update(updatePayload, {
      where: { order_id: orderId },
    });

    const updatedOrder = await EBadgeOrderModel.findOne({
      where: { order_id: orderId },
    });

    if (!updatedOrder) {
      return res.status(404).json({
        status: "Error",
        message: `Order '${orderId}' not found`,
      });
    }

    return res.status(200).json({
      status: "Success",
      message: "Order updated",
      data: updatedOrder,
    });
  } catch (err) {
    console.error("[eBadge updateOrderStatus Error]:", err);
    return res.status(500).json({
      status: "Error",
      message: "Failed to update order status",
      error: err.message,
    });
  }
};

/**
 * GET /api/v1/ebadge/orders/track?order_id=... (or ?q=...)
 */
exports.trackOrder = async (req, res) => {
  try {
    await ensureEBadgeOrderTrackingColumns();
    const rawQuery = String(
      req.query.order_id || req.query.q || req.query.query || ""
    ).trim();

    if (!rawQuery) {
      return res.status(400).json({
        status: "Error",
        message:
          "Please enter an Order ID, Speed Post tracking number, email, or phone number.",
      });
    }

    const digitsOnly = rawQuery.replace(/\D/g, "");
    const phoneCandidates = [rawQuery];
    if (digitsOnly.length >= 10) {
      phoneCandidates.push(digitsOnly);
      phoneCandidates.push(digitsOnly.slice(-10));
    }

    const orders = await EBadgeOrderModel.findAll({
      where: {
        [Op.or]: [
          { order_id: rawQuery },
          { tracking_number: rawQuery },
          { email: rawQuery },
          { phone: { [Op.in]: Array.from(new Set(phoneCandidates)) } },
        ],
      },
      order: [["created_at", "DESC"]],
      limit: 5,
    });

    if (!orders || orders.length === 0) {
      return res.status(404).json({
        status: "Error",
        message: "No eBadge order found for that reference.",
      });
    }

    const sanitizedOrders = orders.map(sanitizeTrackedOrder);
    return res.status(200).json({
      status: "Success",
      data: sanitizedOrders[0],
      orders: sanitizedOrders,
    });
  } catch (err) {
    console.error("[eBadge trackOrder Error]:", err);
    return res.status(500).json({
      status: "Error",
      message: "Failed to look up order tracking details",
      error: err.message,
    });
  }
};

/**
 * PATCH /api/v1/ebadge/admin/applications/:applicationId/status
 */
exports.updateApplicationStatus = async (req, res) => {
  try {
    const { applicationId } = req.params;
    const { status, admin_notes } = req.body;
    const updatePayload = { updated_at: new Date() };
    if (status) updatePayload.status = status;
    if (admin_notes !== undefined) updatePayload.admin_notes = admin_notes;

    await EBadgeApplicationModel.update(updatePayload, {
      where: { application_id: applicationId },
    });
    return res.status(200).json({ status: "Success", message: "Application updated" });
  } catch (err) {
    console.error("[eBadge updateApplicationStatus Error]:", err);
    return res.status(500).json({
      status: "Error",
      message: "Failed to update application status",
      error: err.message,
    });
  }
};

/**
 * GET /api/v1/ebadge/admin/stats
 */
exports.getDashboardStats = async (_req, res) => {
  try {
    const [orders, applications] = await Promise.all([
      EBadgeOrderModel.findAll(),
      EBadgeApplicationModel.findAll(),
    ]);

    const totalOrders = orders.length;
    const totalRevenue = orders
      .filter((o) => o.payment_status === "SUCCESS")
      .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const pendingOrders = orders.filter((o) =>
      ["PENDING", "PROCESSING", "CONFIRMED", "PACKING"].includes(
        String(o.order_status || "").toUpperCase()
      )
    ).length;
    const completedOrders = orders.filter((o) => o.order_status === "DELIVERED").length;

    return res.status(200).json({
      status: "Success",
      data: {
        totalOrders,
        totalRevenue,
        pendingOrders,
        completedOrders,
        totalApplications: applications.length,
      },
    });
  } catch (err) {
    console.error("[eBadge getDashboardStats Error]:", err);
    return res.status(500).json({
      status: "Error",
      message: "Failed to fetch dashboard stats",
      error: err.message,
    });
  }
};

