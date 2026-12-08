"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { handleApiRequest, handleTelegramWebhook } = require("../lib/api");
const { getConfig } = require("../lib/config");
const { toBytea } = require("../scripts/migrate-sqlite-to-neon");

function responseStub() {
  return {
    headers: {},
    statusCode: 0,
    body: "",
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    writeHead(statusCode, headers = {}) {
      this.statusCode = statusCode;
      for (const [name, value] of Object.entries(headers)) {
        this.headers[name.toLowerCase()] = value;
      }
    },
    end(body = "") {
      this.body = body.toString();
    }
  };
}

test("auth endpoints reject a foreign origin before touching PostgreSQL", async () => {
  const config = getConfig();
  const req = {
    method: "POST",
    url: "/api/auth/start",
    headers: {
      origin: "https://not-carzone.example",
      "content-type": "application/json"
    },
    socket: { remoteAddress: "127.0.0.1" },
    body: { phone: "+998901234567" }
  };
  const res = responseStub();

  await handleApiRequest(req, res);

  assert.equal(res.statusCode, 403);
  assert.match(res.body, /Xavfsizlik tekshiruvi/);
  assert.equal(config.appOrigin.startsWith("http"), true);
});

test("Telegram webhook rejects requests when no webhook secret is configured", async t => {
  const oldSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
  t.after(() => {
    if (oldSecret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
    else process.env.TELEGRAM_WEBHOOK_SECRET = oldSecret;
  });

  const req = {
    method: "POST",
    url: "/api/telegram/webhook",
    headers: {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": "unconfigured"
    },
    body: { update_id: 1 }
  };
  const res = responseStub();

  await handleTelegramWebhook(req, res);

  assert.equal(res.statusCode, 503);
  assert.match(res.body, /webhook so'rovini bajarib bo'lmadi/i);
});

test("auth endpoints report missing PostgreSQL configuration without exposing credentials", async t => {
  const oldDatabaseUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  t.after(() => {
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
  });

  const config = getConfig();
  const req = {
    method: "POST",
    url: "/api/auth/start",
    headers: {
      origin: config.appOrigin,
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.10"
    },
    socket: { remoteAddress: "127.0.0.1" },
    body: { phone: "+998901234567" }
  };
  const res = responseStub();

  await handleApiRequest(req, res);

  assert.equal(res.statusCode, 503);
  assert.match(res.body, /Ma'lumotlar bazasi sozlanmagan/i);
  assert.doesNotMatch(res.body, /postgres(?:ql)?:\/\//i);
});

test("SQLite BLOB OTP hashes are copied as identical PostgreSQL bytea bytes", () => {
  const hashBytes = Buffer.from([0, 1, 127, 128, 255]);
  const copied = toBytea({ otp_hash: hashBytes, otp_storage_type: "blob" });

  assert.deepEqual(copied, hashBytes);
  assert.notEqual(copied, hashBytes);
});
