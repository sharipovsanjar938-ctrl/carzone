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
  const oldConsoleError = console.error;
  const logs = [];
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
  console.error = (...args) => logs.push(args);
  t.after(() => {
    if (oldSecret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
    else process.env.TELEGRAM_WEBHOOK_SECRET = oldSecret;
    console.error = oldConsoleError;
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
  assert.deepEqual(logs, [[
    JSON.stringify({ endpoint: "/api/telegram/webhook", method: "POST", code: "HTTP_503" })
  ]]);
});

test("auth endpoints report missing PostgreSQL configuration without exposing credentials", async t => {
  const oldDatabaseUrl = process.env.DATABASE_URL;
  const oldConsoleError = console.error;
  const logs = [];
  delete process.env.DATABASE_URL;
  console.error = (...args) => logs.push(args);
  t.after(() => {
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
    console.error = oldConsoleError;
  });

  const config = getConfig();
  const req = {
    method: "POST",
    url: "/api/auth/start",
    headers: {
      origin: config.appOrigin,
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.10",
      cookie: "session-cookie-secret"
    },
    socket: { remoteAddress: "127.0.0.1" },
    body: { phone: "+998901234567", token: "request-token-secret" }
  };
  const res = responseStub();

  await handleApiRequest(req, res);

  assert.equal(res.statusCode, 503);
  assert.match(res.body, /Ma'lumotlar bazasi sozlanmagan/i);
  assert.doesNotMatch(res.body, /postgres(?:ql)?:\/\//i);
  assert.deepEqual(logs, [[
    JSON.stringify({ endpoint: "/api/auth/start", method: "POST", code: "DATABASE_URL_MISSING" })
  ]]);
  assert.doesNotMatch(JSON.stringify(logs), /998901234567|session-cookie-secret|request-token-secret|postgres(?:ql)?:\/\//i);
});

test("API diagnostic logs only allowlisted endpoint, method, and config error code", async t => {
  const oldOrigin = process.env.APP_ORIGIN;
  const oldConsoleError = console.error;
  const logs = [];
  process.env.APP_ORIGIN = "invalid-origin-secret";
  console.error = (...args) => logs.push(args);
  t.after(() => {
    if (oldOrigin === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = oldOrigin;
    console.error = oldConsoleError;
  });

  const req = {
    method: "GET",
    url: "/api/auth/me?token=query-token-secret",
    headers: {},
    socket: { remoteAddress: "127.0.0.1" }
  };
  const res = responseStub();

  await handleApiRequest(req, res);

  assert.equal(res.statusCode, 500);
  assert.match(res.body, /Serverda xatolik yuz berdi/i);
  assert.deepEqual(logs, [[
    JSON.stringify({ endpoint: "/api/auth/me", method: "GET", code: "APP_ORIGIN_INVALID" })
  ]]);
  assert.doesNotMatch(JSON.stringify(logs), /invalid-origin-secret|query-token-secret|to'g'ri URL/i);
});

test("SQLite BLOB OTP hashes are copied as identical PostgreSQL bytea bytes", () => {
  const hashBytes = Buffer.from([0, 1, 127, 128, 255]);
  const copied = toBytea({ otp_hash: hashBytes, otp_storage_type: "blob" });

  assert.deepEqual(copied, hashBytes);
  assert.notEqual(copied, hashBytes);
});
