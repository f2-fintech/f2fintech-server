const Sequelize = require("sequelize");
const sequelize = require("../../sequelize");

const EBadgeOrderModel = sequelize.define(
  "ebadge_orders",
  {
    id: {
      type: Sequelize.BIGINT,
      primaryKey: true,
      autoIncrement: true,
    },
    order_id: {
      type: Sequelize.STRING(50),
      allowNull: false,
      unique: true,
    },
    firstname: {
      type: Sequelize.STRING(100),
      allowNull: false,
    },
    lastname: {
      type: Sequelize.STRING(100),
      allowNull: true,
    },
    email: {
      type: Sequelize.STRING(255),
      allowNull: false,
    },
    phone: {
      type: Sequelize.STRING(20),
      allowNull: false,
    },
    tier_id: {
      type: Sequelize.STRING(30),
      defaultValue: "single",
    },
    quantity: {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    unit_price: {
      type: Sequelize.DECIMAL(10, 2),
      allowNull: false,
    },
    total_amount: {
      type: Sequelize.DECIMAL(10, 2),
      allowNull: false,
    },
    address_line1: {
      type: Sequelize.STRING(255),
      allowNull: true,
    },
    address_line2: {
      type: Sequelize.STRING(255),
      allowNull: true,
    },
    city: {
      type: Sequelize.STRING(100),
      allowNull: true,
    },
    state: {
      type: Sequelize.STRING(100),
      allowNull: true,
    },
    pincode: {
      type: Sequelize.STRING(10),
      allowNull: true,
    },
    payment_gateway: {
      type: Sequelize.STRING(50),
      defaultValue: "PayU",
    },
    payu_txnid: {
      type: Sequelize.STRING(100),
      allowNull: true,
      unique: true,
    },
    payment_id: {
      type: Sequelize.STRING(100),
      allowNull: true,
    },
    payment_status: {
      type: Sequelize.ENUM("PENDING", "SUCCESS", "FAILED", "REFUNDED"),
      defaultValue: "PENDING",
    },
    payment_response: {
      type: Sequelize.JSON,
      allowNull: true,
    },
    order_status: {
      type: Sequelize.ENUM(
        "PENDING",
        "CONFIRMED",
        "PROCESSING",
        "PACKING",
        "SHIPPED",
        "DISPATCHED",
        "DELIVERED",
        "CANCELLED"
      ),
      defaultValue: "PENDING",
    },
    tracking_number: {
      type: Sequelize.STRING(100),
      allowNull: true,
    },
    shipment_location: {
      type: Sequelize.STRING(255),
      allowNull: true,
    },
    expected_delivery_date: {
      type: Sequelize.STRING(30),
      allowNull: true,
    },
    tracking_url: {
      type: Sequelize.STRING(500),
      allowNull: true,
    },
    custom_message: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    custom_image_url: {
      type: Sequelize.STRING(500),
      allowNull: true,
    },
    admin_notes: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    created_at: {
      type: Sequelize.DATE,
      defaultValue: Sequelize.NOW,
    },
    updated_at: {
      type: Sequelize.DATE,
      defaultValue: Sequelize.NOW,
    },
  },
  {
    tableName: "ebadge_orders",
    timestamps: false,
  }
);

const EBadgeApplicationModel = sequelize.define(
  "ebadge_applications",
  {
    id: {
      type: Sequelize.BIGINT,
      primaryKey: true,
      autoIncrement: true,
    },
    application_id: {
      type: Sequelize.STRING(50),
      allowNull: false,
      unique: true,
    },
    name: {
      type: Sequelize.STRING(200),
      allowNull: false,
    },
    email: {
      type: Sequelize.STRING(255),
      allowNull: false,
    },
    phone: {
      type: Sequelize.STRING(20),
      allowNull: false,
    },
    organization: {
      type: Sequelize.STRING(200),
      allowNull: true,
    },
    quantity_required: {
      type: Sequelize.INTEGER,
      defaultValue: 1,
    },
    use_case: {
      type: Sequelize.STRING(100),
      allowNull: true,
    },
    custom_branding_notes: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    message: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    status: {
      type: Sequelize.ENUM("NEW", "CONTACTED", "QUOTED", "CONVERTED", "CLOSED"),
      defaultValue: "NEW",
    },
    admin_notes: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    created_at: {
      type: Sequelize.DATE,
      defaultValue: Sequelize.NOW,
    },
    updated_at: {
      type: Sequelize.DATE,
      defaultValue: Sequelize.NOW,
    },
  },
  {
    tableName: "ebadge_applications",
    timestamps: false,
  }
);

let trackingSchemaReadyPromise = null;

/**
 * Idempotently upgrades existing ebadge_orders tables with tracking columns
 * and Packing/Dispatched enum values so live and local DBs work seamlessly.
 */
async function ensureEBadgeOrderTrackingColumns() {
  if (!trackingSchemaReadyPromise) {
    trackingSchemaReadyPromise = (async () => {
      await EBadgeOrderModel.sync();
      const [cols] = await sequelize.query(
        `SELECT COLUMN_NAME, COLUMN_TYPE
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ebadge_orders'`
      );

      const existing = new Map(cols.map((c) => [c.COLUMN_NAME, c.COLUMN_TYPE || ""]));

      if (!existing.has("tracking_number")) {
        await sequelize.query(
          "ALTER TABLE ebadge_orders ADD COLUMN tracking_number VARCHAR(100) NULL AFTER order_status"
        );
      }
      if (!existing.has("shipment_location")) {
        await sequelize.query(
          "ALTER TABLE ebadge_orders ADD COLUMN shipment_location VARCHAR(255) NULL AFTER tracking_number"
        );
      }
      if (!existing.has("expected_delivery_date")) {
        await sequelize.query(
          "ALTER TABLE ebadge_orders ADD COLUMN expected_delivery_date VARCHAR(30) NULL AFTER shipment_location"
        );
      }
      if (!existing.has("tracking_url")) {
        await sequelize.query(
          "ALTER TABLE ebadge_orders ADD COLUMN tracking_url VARCHAR(500) NULL AFTER expected_delivery_date"
        );
      }

      const statusColType = String(existing.get("order_status") || "").toUpperCase();
      if (!statusColType.includes("'PACKING'") || !statusColType.includes("'DISPATCHED'")) {
        await sequelize.query(
          `ALTER TABLE ebadge_orders
           MODIFY COLUMN order_status ENUM('PENDING','CONFIRMED','PROCESSING','PACKING','SHIPPED','DISPATCHED','DELIVERED','CANCELLED') DEFAULT 'PENDING'`
        );
      }
    })().catch((err) => {
      trackingSchemaReadyPromise = null;
      throw err;
    });
  }
  return trackingSchemaReadyPromise;
}

// Ensure dedicated tables & tracking columns exist on startup
Promise.all([
  ensureEBadgeOrderTrackingColumns(),
  EBadgeApplicationModel.sync(),
]).catch((err) => {
  console.warn("[eBadge] Table sync warning:", err.message);
});

module.exports = {
  EBadgeOrderModel,
  EBadgeApplicationModel,
  ensureEBadgeOrderTrackingColumns,
};

