"use strict";

const fs = require("node:fs");
const path = require("node:path");

const envPath = path.join(__dirname, "..", ".env");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

function configError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function getConfig() {
  const config = {
    appOrigin: (process.env.APP_ORIGIN || "http://localhost:3000").replace(/\/$/, ""),
    botToken: process.env.TELEGRAM_BOT_TOKEN || "",
    botUsername: (process.env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, ""),
    databaseUrl: process.env.DATABASE_URL || "",
    nodeEnv: process.env.NODE_ENV || "development",
    otpSecret: process.env.OTP_SECRET || "",
    port: Number(process.env.PORT || 3000),
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || "",
    vercelUrl: process.env.VERCEL_URL || ""
  };

  if (!/^\d+:[A-Za-z0-9_-]+$/.test(config.botToken)) {
    throw configError("TELEGRAM_BOT_TOKEN_INVALID", "TELEGRAM_BOT_TOKEN sozlanmagan yoki noto'g'ri formatda.");
  }
  if (config.botUsername.toLowerCase() !== "carzoneloginbot") {
    throw configError("TELEGRAM_BOT_USERNAME_INVALID", "TELEGRAM_BOT_USERNAME CarZoneLoginBot bo'lishi kerak.");
  }
  if (!/^[A-Fa-f0-9]{64}$/.test(config.otpSecret)) {
    throw configError("OTP_SECRET_INVALID", "OTP_SECRET 64 ta hex belgidan iborat bo'lishi kerak.");
  }
  if (config.webhookSecret &&
      (config.webhookSecret.length < 32 || config.webhookSecret.length > 256 ||
       !/^[A-Za-z0-9_-]+$/.test(config.webhookSecret))) {
    throw configError("TELEGRAM_WEBHOOK_SECRET_INVALID", "TELEGRAM_WEBHOOK_SECRET 32-256 ta xavfsiz belgidan iborat bo'lishi kerak.");
  }

  let origin;
  try {
    origin = new URL(config.appOrigin);
  } catch {
    throw configError("APP_ORIGIN_INVALID", "APP_ORIGIN to'g'ri URL bo'lishi kerak.");
  }
  if (!["http:", "https:"].includes(origin.protocol) || origin.origin !== config.appOrigin) {
    throw configError("APP_ORIGIN_INVALID", "APP_ORIGIN faqat sayt origin'i bo'lishi kerak.");
  }
  if (config.nodeEnv === "production" && origin.protocol !== "https:") {
    throw configError("APP_ORIGIN_HTTPS_REQUIRED", "Production muhitida APP_ORIGIN HTTPS bo'lishi kerak.");
  }
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw configError("PORT_INVALID", "PORT 1 dan 65535 gacha bo'lishi kerak.");
  }

  return config;
}

module.exports = { getConfig };
