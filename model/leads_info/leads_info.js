const Sequelize = require("sequelize");
const sequelize = require("../../sequelize");
// const LeadsModel = require("./leads");

const LeadsInfoModel = sequelize.define(
  "leads_info",
  {
    name: {
      type: Sequelize.STRING,
      allowNull: true,
    },
    phone: {
      type: Sequelize.STRING(15),
      allowNull: true,
    },
    email: {
      type: Sequelize.STRING,
      allowNull: true,
    },
    persona: {
      type: Sequelize.STRING, // Or ENUM if types are defined
      allowNull: true,
    },
    degree: {
      type: Sequelize.STRING,
    },
    experience_years: {
      type: Sequelize.INTEGER,
    },
    employment_type: {
      type: Sequelize.STRING, // Or ENUM
    },
    cibil_band: {
      type: Sequelize.STRING,
    },
    declared_income: {
      type: Sequelize.INTEGER,
    },
    existing_emi: {
      type: Sequelize.INTEGER,
    },
    product: {
      type: Sequelize.STRING, // Or ENUM
    },
    requested_limit: {
      type: Sequelize.INTEGER,
    },
    tenure_months: {
      type: Sequelize.INTEGER,
    },
    city: {
      type: Sequelize.STRING,
    },
    pincode: {
      type: Sequelize.STRING(10),
    },
    foreign_degree: {
      type: Sequelize.BOOLEAN,
      defaultValue: false,
    },
    college_on_list: {
      type: Sequelize.BOOLEAN,
      defaultValue: false,
    },

    // KYC Details
    aadhaar_number: {
      type: Sequelize.STRING(20),
    },
    pan_number: {
      type: Sequelize.STRING(10),
    },
    dob: {
      type: Sequelize.DATEONLY,
    },
    address: {
      type: Sequelize.TEXT,
    },

    // Banking + Income Details
    verified_income: {
      type: Sequelize.INTEGER,
    },
    professional_income: {
      type: Sequelize.INTEGER,
    },
    abb: {
      type: Sequelize.INTEGER,
    },
    amc: {
      type: Sequelize.INTEGER,
    },
    banking_vintage_months: {
      type: Sequelize.INTEGER,
    },
    bounces_6m: {
      type: Sequelize.INTEGER,
    },
    live_usl: {
      type: Sequelize.INTEGER,
    },
    verified_emi: {
      type: Sequelize.INTEGER,
    },
    emi_count: {
      type: Sequelize.INTEGER,
    },
    od_cc_present: {
      type: Sequelize.BOOLEAN,
      defaultValue: false,
    },

    // Legacy / Other Potential Fields (Kept if needed for DB consistency, but aligned types if possible)
    loan_category: {
      type: Sequelize.STRING,
    },
    age: {
      type: Sequelize.STRING,
    },
    loan_history: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    company_registration_type: {
      type: Sequelize.STRING,
    },
    gst_number: {
      type: Sequelize.STRING,
    },
    udhyam_number: {
      type: Sequelize.STRING,
    },
    itr: {
      type: Sequelize.STRING,
    },
    turnover: {
      type: Sequelize.STRING,
    },
    profit: {
      type: Sequelize.STRING,
    },
    incorporation_date: {
      type: Sequelize.STRING,
    },
    property_type: {
      type: Sequelize.STRING,
    },
    ownership_type: {
      type: Sequelize.STRING,
    },
    property_location: {
      type: Sequelize.STRING,
    },
    estimated_value: {
      type: Sequelize.STRING,
    },
    doctor_type: {
      type: Sequelize.STRING,
    },
    license_number: {
      type: Sequelize.STRING,
    },
    existing_obligations: {
      type: Sequelize.STRING,
    },
    requested_emi: {
      type: Sequelize.STRING,
    },
    amount: {
      type: Sequelize.STRING(50),
    },
    income: {
      type: Sequelize.STRING(50),
    },
    pan: {
      type: Sequelize.STRING(50),
    },
    cibil: {
      type: Sequelize.TEXT,
    },
    provider: {
      type: Sequelize.STRING,
    },
    query: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    source: {
      type: Sequelize.STRING(100),
      allowNull: true,
    },
    created_at: {
      type: Sequelize.DATE,
      defaultValue: Sequelize.NOW
    },
    updated_at: {
      type: Sequelize.DATE,
      defaultValue: Sequelize.NOW
    },
  },
  {
    freezeTableName: true,
    timestamps: false,
  }
);

let ensureColumnsPromise = null;

/**
 * Idempotently ensure `query`, `source`, `product`, and `persona` columns on `leads_info`
 * support web-bot & multi-source tracking and position `source`/`query` near primary lead fields.
 */
async function ensureLeadsInfoColumns() {
  if (ensureColumnsPromise) return ensureColumnsPromise;

  ensureColumnsPromise = (async () => {
    const [existingCols] = await sequelize.query(
      `SELECT COLUMN_NAME, COLUMN_TYPE, ORDINAL_POSITION
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'leads_info'
         AND COLUMN_NAME IN ('query', 'source', 'product', 'persona')`
    );

    const colMap = new Map(
      (existingCols || []).map((row) => [
        String(row.COLUMN_NAME || "").toLowerCase(),
        row,
      ])
    );

    if (!colMap.has("source")) {
      await sequelize.query(`ALTER TABLE leads_info ADD COLUMN source VARCHAR(100) NULL AFTER phone`);
    } else if (Number(colMap.get("source")?.ORDINAL_POSITION || 99) > 10) {
      await sequelize.query(`ALTER TABLE leads_info MODIFY COLUMN source VARCHAR(100) NULL AFTER phone`);
    }

    if (!colMap.has("query")) {
      await sequelize.query(`ALTER TABLE leads_info ADD COLUMN query TEXT NULL AFTER loan_category`);
    } else if (Number(colMap.get("query")?.ORDINAL_POSITION || 99) > 12) {
      await sequelize.query(`ALTER TABLE leads_info MODIFY COLUMN query TEXT NULL AFTER loan_category`);
    }

    const productType = String(colMap.get("product")?.COLUMN_TYPE || "").toLowerCase();
    if (productType.startsWith("enum(")) {
      await sequelize.query(`ALTER TABLE leads_info MODIFY COLUMN product VARCHAR(100) NULL`);
    }

    const personaType = String(colMap.get("persona")?.COLUMN_TYPE || "").toLowerCase();
    if (personaType.startsWith("enum(")) {
      await sequelize.query(`ALTER TABLE leads_info MODIFY COLUMN persona VARCHAR(100) NULL`);
    }

    await sequelize.query(
      `UPDATE leads_info
       SET source = CASE
         WHEN provider = 'bankkaro' THEN 'bankkaro'
         WHEN query IS NOT NULL AND query <> '' THEN 'web-bot'
         ELSE 'eligibility-checker'
       END
       WHERE source IS NULL OR source = ''`
    );

    await sequelize.query(
      `UPDATE leads_info
       SET product = 'Loans',
           persona = CASE WHEN persona IS NULL OR persona = '' THEN 'customer_support' ELSE persona END
       WHERE source = 'web-bot'
         AND (product IS NULL OR product = '')
         AND loan_category IS NOT NULL
         AND loan_category <> ''`
    );
  })().catch((err) => {
    ensureColumnsPromise = null;
    throw err;
  });

  return ensureColumnsPromise;
}

ensureLeadsInfoColumns().catch((err) => {
  console.warn("[LeadsInfoModel] Schema column check skipped:", err.message);
});

LeadsInfoModel.ensureLeadsInfoColumns = ensureLeadsInfoColumns;

module.exports = LeadsInfoModel;
