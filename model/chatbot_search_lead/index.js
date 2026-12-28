/**
 * Chatbot Search & Lead Tracking Model (`chatbot_search_leads`)
 * Stores user name, mobile number, selected category (`loans` / `cards`),
 * and search selections/queries inside the chatbot.
 * Copyright © 2024-2026, F2FINTECH. ALL RIGHTS RESERVED.
 */

const Sequelize = require("sequelize");
const sequelize = require("../../sequelize");

const ChatbotSearchLeadModel = sequelize.define(
  "chatbot_search_leads",
  {
    id: {
      type: Sequelize.BIGINT,
      primaryKey: true,
      autoIncrement: true,
    },
    session_id: {
      type: Sequelize.STRING(100),
      allowNull: true,
    },
    name: {
      type: Sequelize.STRING(150),
      allowNull: false,
    },
    phone: {
      type: Sequelize.STRING(20),
      allowNull: false,
    },
    category: {
      type: Sequelize.STRING(40),
      allowNull: false,
      defaultValue: "loans",
    },
    selected_option: {
      type: Sequelize.STRING(255),
      allowNull: true,
    },
    search_query: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    search_details: {
      type: Sequelize.JSON,
      allowNull: true,
    },
    page_url: {
      type: Sequelize.STRING(255),
      allowNull: true,
    },
    ip_address: {
      type: Sequelize.STRING(64),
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
    tableName: "chatbot_search_leads",
    timestamps: false,
    indexes: [
      { fields: ["phone"] },
      { fields: ["category"] },
      { fields: ["session_id"] },
      { fields: ["created_at"] },
    ],
  }
);

ChatbotSearchLeadModel.sync().catch((err) => {
  console.warn("[ChatbotSearchLead] Table sync warning:", err.message);
});

module.exports = ChatbotSearchLeadModel;

