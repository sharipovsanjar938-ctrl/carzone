"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { getConfig } = require("../lib/config");

async function main() {
  const envFile = path.join(__dirname, "..", ".env");
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const config = getConfig();
  if (!config.webhookSecret || config.webhookSecret.length < 32 ||
      !/^[A-Za-z0-9_-]+$/.test(config.webhookSecret)) {
    throw new Error("TELEGRAM_WEBHOOK_SECRET kamida 32 ta xavfsiz belgi bilan sozlanishi kerak.");
  }
  const origin = new URL(config.appOrigin);
  if (origin.protocol !== "https:" || ["localhost", "127.0.0.1"].includes(origin.hostname)) {
    throw new Error("Webhook faqat production HTTPS APP_ORIGIN bilan sozlanadi.");
  }

  const response = await fetch(`https://api.telegram.org/bot${config.botToken}/getMe`, {
    method: "POST",
    signal: AbortSignal.timeout(15000)
  });
  const identity = await response.json();
  if (!response.ok || !identity.ok ||
      identity.result.username.toLowerCase() !== config.botUsername.toLowerCase()) {
    throw new Error("Telegram bot identifikatsiyasini tasdiqlab bo'lmadi.");
  }

  const webhookUrl = `${origin.origin}/api/telegram/webhook`;
  const resultResponse = await fetch(`https://api.telegram.org/bot${config.botToken}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: config.webhookSecret,
      allowed_updates: ["message"],
      drop_pending_updates: false
    }),
    signal: AbortSignal.timeout(15000)
  });
  const result = await resultResponse.json();
  if (!resultResponse.ok || !result.ok) {
    throw new Error("Telegram webhook sozlanmadi; bot polling jarayoni to'xtatilganini tekshiring.");
  }
  console.log("TELEGRAM_WEBHOOK_STATUS: configured");
}

main().catch(error => {
  console.error("TELEGRAM_WEBHOOK_STATUS: failed");
  const safeCode = error && typeof error.code === "string" && /^[A-Z0-9_]+$/.test(error.code)
    ? error.code
    : "CHECK_CONFIGURATION_OR_CONNECTIVITY";
  console.error("ERROR_CODE:", safeCode);
  process.exitCode = 1;
});
