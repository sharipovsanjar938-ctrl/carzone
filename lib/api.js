"use strict";

const crypto = require("node:crypto");
const { getConfig } = require("./config");
const { getPool } = require("./database");

const FLOW_LIFETIME_MS = 10 * 60 * 1000;
const OTP_LIFETIME_MS = 3 * 60 * 1000;
const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 4096;
const API_ENDPOINTS = new Set([
  "/api/auth/start",
  "/api/auth/verify",
  "/api/auth/status",
  "/api/auth/me",
  "/api/auth/logout",
  "/api/telegram/webhook"
]);
const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const SAFE_ERROR_CODES = new Set([
  "TELEGRAM_BOT_TOKEN_INVALID",
  "TELEGRAM_BOT_USERNAME_INVALID",
  "OTP_SECRET_INVALID",
  "TELEGRAM_WEBHOOK_SECRET_INVALID",
  "APP_ORIGIN_INVALID",
  "APP_ORIGIN_HTTPS_REQUIRED",
  "PORT_INVALID",
  "DATABASE_URL_MISSING",
  "DATABASE_URL_INVALID",
  "DATABASE_URL_TLS_REQUIRED",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "EAI_AGAIN"
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function hash(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function otpHash(flowId, code) {
  return crypto.createHmac("sha256", getConfig().otpSecret).update(`${flowId}:${code}`).digest();
}

function randomToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function secureEqual(left, right) {
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function now() {
  return Date.now();
}

function safeErrorCode(error) {
  if (error instanceof HttpError && Number.isInteger(error.status) && error.status >= 500) {
    return `HTTP_${error.status}`;
  }
  const code = error && typeof error.code === "string" ? error.code : "";
  if (SAFE_ERROR_CODES.has(code) || /^[0-9A-Z]{5}$/.test(code)) return code;
  return "UNCLASSIFIED";
}

function logApiError(req, error) {
  let endpoint = "/unknown";
  try {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (API_ENDPOINTS.has(pathname)) endpoint = pathname;
  } catch {}

  const method = HTTP_METHODS.has(req.method) ? req.method : "UNKNOWN";
  console.error(JSON.stringify({
    endpoint,
    method,
    code: safeErrorCode(error)
  }));
}

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://images.unsplash.com; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
}

function sendJson(res, status, value, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers
  });
  res.end(JSON.stringify(value));
}

function setSessionCookie(res, token) {
  const production = getConfig().nodeEnv === "production";
  const name = production ? "__Host-carzone_session" : "carzone_session";
  const secure = production ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${name}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_LIFETIME_MS / 1000}${secure}`);
}

function clearSessionCookie(res) {
  const production = getConfig().nodeEnv === "production";
  const name = production ? "__Host-carzone_session" : "carzone_session";
  const secure = production ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${name}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);
}

function readCookie(req, name) {
  const cookies = (req.headers.cookie || "").split(";");
  for (const entry of cookies) {
    const separator = entry.indexOf("=");
    if (separator >= 0 && entry.slice(0, separator).trim() === name) {
      return entry.slice(separator + 1).trim();
    }
  }
  return "";
}

function requireSameOrigin(req) {
  const origin = req.headers.origin;
  const config = getConfig();
  const allowedOrigins = new Set([config.appOrigin]);
  if (config.vercelUrl) allowedOrigins.add(`https://${config.vercelUrl}`);
  if (origin && !allowedOrigins.has(origin)) {
    throw new HttpError(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz. Sahifani yangilang.");
  }
  if (!origin && req.method !== "GET") {
    throw new HttpError(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz. Sahifani yangilang.");
  }
}

function validateJsonObject(value) {
  if (!value || Array.isArray(value) || typeof value !== "object") {
    throw new HttpError(400, "So'rov ma'lumotlari noto'g'ri.");
  }
  return value;
}

async function readJson(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) {
    throw new HttpError(415, "So'rov JSON formatida bo'lishi kerak.");
  }

  if (req.body !== undefined) {
    const body = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : req.body;
    if (typeof body === "string") {
      if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
        throw new HttpError(413, "So'rov hajmi juda katta.");
      }
      try {
        return validateJsonObject(JSON.parse(body || "{}"));
      } catch {
        throw new HttpError(400, "So'rov ma'lumotlari noto'g'ri.");
      }
    }
    if (Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_BODY_BYTES) {
      throw new HttpError(413, "So'rov hajmi juda katta.");
    }
    return validateJsonObject(body);
  }

  let raw = "";
  for await (const chunk of req) {
    raw += chunk.toString("utf8");
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      throw new HttpError(413, "So'rov hajmi juda katta.");
    }
  }
  try {
    return validateJsonObject(JSON.parse(raw || "{}"));
  } catch {
    throw new HttpError(400, "So'rov ma'lumotlari noto'g'ri.");
  }
}

function normalizePhone(input) {
  if (typeof input !== "string") throw new HttpError(400, "Telefon raqamini kiriting.");
  const digits = input.trim().replace(/[\s()-]/g, "").replace(/^\+/, "");
  if (!/^[1-9]\d{7,14}$/.test(digits)) {
    throw new HttpError(400, "Telefon raqamini xalqaro formatda kiriting, masalan +998901234567.");
  }
  return `+${digits}`;
}

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : "unknown";
}

async function applyRateLimit(key, limit, windowMs, message) {
  const keyHash = crypto.createHmac("sha256", getConfig().otpSecret).update(key).digest("hex");
  const currentTime = now();
  const result = await getPool().query(`
    INSERT INTO rate_limits (key_hash, window_started_at, count)
    VALUES ($1, $2, 1)
    ON CONFLICT (key_hash) DO UPDATE SET
      window_started_at = CASE
        WHEN $2::BIGINT - rate_limits.window_started_at >= $3::BIGINT THEN $2
        ELSE rate_limits.window_started_at
      END,
      count = CASE
        WHEN $2::BIGINT - rate_limits.window_started_at >= $3::BIGINT THEN 1
        WHEN rate_limits.count >= $4 THEN $4 + 1
        ELSE rate_limits.count + 1
      END
    RETURNING count
  `, [keyHash, currentTime, windowMs, limit]);
  if (Number(result.rows[0].count) > limit) throw new HttpError(429, message);
}

async function cleanupExpired() {
  const currentTime = now();
  await getPool().query("DELETE FROM sessions WHERE expires_at <= $1", [currentTime]);
  await getPool().query("DELETE FROM auth_flows WHERE expires_at <= $1", [currentTime]);
  await getPool().query("DELETE FROM rate_limits WHERE window_started_at < $1", [currentTime - 24 * 60 * 60 * 1000]);
  await getPool().query("DELETE FROM telegram_updates WHERE received_at < $1", [currentTime - 7 * 24 * 60 * 60 * 1000]);
}

async function requireFlow(pollToken) {
  if (typeof pollToken !== "string" || pollToken.length < 32 || pollToken.length > 100) {
    throw new HttpError(400, "Kirish jarayoni topilmadi. Qaytadan boshlang.");
  }
  const result = await getPool().query("SELECT * FROM auth_flows WHERE poll_hash = $1", [hash(pollToken)]);
  const flow = result.rows[0];
  if (!flow) throw new HttpError(404, "Kirish jarayoni topilmadi. Qaytadan boshlang.");
  if (Number(flow.expires_at) <= now()) throw new HttpError(410, "Kirish havolasi muddati tugadi. Qaytadan boshlang.");
  return flow;
}

async function telegramRequest(method, payload) {
  const token = getConfig().botToken;
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Telegram Bot API javobi noto'g'ri.");
  }
  if (!response.ok || !result.ok) throw new Error("Telegram Bot API so'rovi bajarilmadi.");
  return result.result;
}

async function sendTelegramMessage(chatId, text) {
  return telegramRequest("sendMessage", { chat_id: chatId, text });
}

async function processTelegramUpdate(update) {
  if (!update || !Number.isSafeInteger(update.update_id)) {
    throw new HttpError(400, "Telegram update formati noto'g'ri.");
  }

  const client = await getPool().connect();
  let reply;
  let replyChatId;
  try {
    await client.query("BEGIN");
    const inserted = await client.query(`
      INSERT INTO telegram_updates (update_id, received_at)
      VALUES ($1, $2)
      ON CONFLICT (update_id) DO NOTHING
      RETURNING update_id
    `, [update.update_id, now()]);
    if (inserted.rowCount === 0) {
      await client.query("COMMIT");
      return;
    }

    const message = update.message;
    if (!message || typeof message.text !== "string" || !message.chat) {
      await client.query("COMMIT");
      return;
    }
    const command = message.text.trim().match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]+))?/);
    if (!command) {
      await client.query("COMMIT");
      return;
    }

    const chatId = String(message.chat.id);
    replyChatId = chatId;
    if (message.chat.type !== "private") {
      reply = "CARZONE tasdiqlash uchun bot bilan shaxsiy chatni oching.";
    } else if (!command[1]) {
      reply = "Saytdagi «Telegram orqali kirish» tugmasini bosing, so'ng shu yerga qaytib Start tugmasini bosing.";
    } else {
      const flowResult = await client.query(
        "SELECT * FROM auth_flows WHERE start_hash = $1 FOR UPDATE",
        [hash(command[1])]
      );
      const flow = flowResult.rows[0];
      if (!flow || Number(flow.expires_at) <= now() || flow.status !== "waiting" || Number(flow.link_used)) {
        reply = "Bu kirish havolasi yaroqsiz yoki muddati tugagan. Saytda yangi havola yarating.";
      } else {
        const byPhone = await client.query("SELECT telegram_chat_id FROM users WHERE phone = $1", [flow.phone]);
        const byChat = await client.query("SELECT phone FROM users WHERE telegram_chat_id = $1", [chatId]);
        if ((byPhone.rowCount && byPhone.rows[0].telegram_chat_id !== chatId) ||
            (byChat.rowCount && byChat.rows[0].phone !== flow.phone)) {
          reply = "Bu telefon yoki Telegram hisob boshqa CARZONE hisobiga ulangan. Yordam uchun sayt ma'muriyatiga murojaat qiling.";
          await client.query(
            "UPDATE auth_flows SET status = 'failed', failure_message = $1 WHERE id = $2",
            [reply, flow.id]
          );
        } else {
          const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
          const otpExpiresAt = now() + OTP_LIFETIME_MS;
          const changed = await client.query(`
            UPDATE auth_flows
            SET telegram_chat_id = $1, status = 'code_sent', link_used = 1,
                otp_hash = $2, otp_expires_at = $3, attempts = 0
            WHERE id = $4 AND status = 'waiting' AND link_used = 0 AND expires_at > $5
          `, [chatId, otpHash(flow.id, code), otpExpiresAt, flow.id, now()]);
          if (changed.rowCount !== 1) {
            reply = "Kirish havolasi ishlatildi yoki muddati tugadi. Saytda yangisini yarating.";
          } else {
            reply = `CARZONE tasdiqlash kodingiz: ${code}\nKod 3 daqiqa amal qiladi. Uni hech kimga bermang.`;
          }
        }
      }
    }

    if (reply) await sendTelegramMessage(replyChatId, reply);
    await client.query("COMMIT");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

async function getSession(req) {
  const production = getConfig().nodeEnv === "production";
  const cookieName = production ? "__Host-carzone_session" : "carzone_session";
  const token = readCookie(req, cookieName);
  if (!token || token.length > 100) return null;
  const result = await getPool().query(`
    SELECT sessions.token_hash, users.id, users.phone
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = $1 AND sessions.expires_at > $2
  `, [hash(token), now()]);
  return result.rows[0] || null;
}

async function handleStart(req, res, body) {
  const phone = normalizePhone(body.phone);
  await cleanupExpired();
  await applyRateLimit(
    `start-ip:${clientIp(req)}`,
    10,
    15 * 60 * 1000,
    "Juda ko'p urinish bo'ldi. 15 daqiqadan so'ng qayta urinib ko'ring."
  );
  await applyRateLimit(
    `start-phone:${phone}`,
    4,
    60 * 60 * 1000,
    "Bu raqam uchun kod so'rash limiti tugadi. Bir soatdan so'ng qayta urinib ko'ring."
  );

  const startToken = randomToken();
  const pollToken = randomToken();
  const createdAt = now();
  await getPool().query(`
    INSERT INTO auth_flows (
      start_hash, poll_hash, phone, status, resend_window_started_at, created_at, expires_at
    ) VALUES ($1, $2, $3, 'waiting', $4, $5, $6)
  `, [hash(startToken), hash(pollToken), phone, createdAt, createdAt, createdAt + FLOW_LIFETIME_MS]);
  const username = getConfig().botUsername;
  sendJson(res, 201, {
    botUrl: `https://t.me/${username}?start=${encodeURIComponent(startToken)}`,
    pollToken
  });
}

async function handleVerify(req, res, body) {
  const flow = await requireFlow(body.token);
  if (typeof body.code !== "string" || !/^\d{6}$/.test(body.code)) {
    throw new HttpError(400, "6 xonali kodni to'g'ri kiriting.");
  }
  await applyRateLimit(
    `verify-ip:${clientIp(req)}`,
    20,
    15 * 60 * 1000,
    "Juda ko'p kod tekshirildi. Keyinroq qayta urinib ko'ring."
  );

  const pool = getPool();
  const client = await pool.connect();
  const sessionToken = randomToken();
  const currentTime = now();
  let outcome;
  try {
    await client.query("BEGIN");
    const currentResult = await client.query("SELECT * FROM auth_flows WHERE id = $1 FOR UPDATE", [flow.id]);
    const currentFlow = currentResult.rows[0];
    if (!currentFlow || currentFlow.status !== "code_sent" || !currentFlow.otp_hash) {
      outcome = currentFlow && currentFlow.status === "waiting"
        ? { status: 425, message: "Avval Telegram botda Start tugmasini bosing va kod kelishini kuting." }
        : { status: 409, message: "Tasdiqlash kodi ishlatilgan yoki mavjud emas. Yangi login boshlang." };
    } else if (Number(currentFlow.otp_expires_at) <= currentTime) {
      await client.query("UPDATE auth_flows SET otp_hash = NULL, status = 'expired' WHERE id = $1", [flow.id]);
      outcome = { status: 410, message: "Tasdiqlash kodi muddati tugadi. Yangi kod so'rang." };
    } else if (Number(currentFlow.attempts) >= 5) {
      await client.query("UPDATE auth_flows SET otp_hash = NULL, status = 'locked' WHERE id = $1", [flow.id]);
      outcome = { status: 429, message: "Urinishlar limiti tugadi. Yangi kirish havolasini yarating." };
    } else if (!secureEqual(otpHash(currentFlow.id, body.code), Buffer.from(currentFlow.otp_hash))) {
      const attempts = Number(currentFlow.attempts) + 1;
      const locked = attempts >= 5;
      await client.query(
        "UPDATE auth_flows SET attempts = $1, status = $2, otp_hash = $3 WHERE id = $4 AND status = 'code_sent'",
        [attempts, locked ? "locked" : "code_sent", locked ? null : currentFlow.otp_hash, flow.id]
      );
      outcome = {
        status: locked ? 429 : 400,
        message: locked
          ? "Urinishlar limiti tugadi. Yangi kirish havolasini yarating."
          : `Kod noto'g'ri. Qolgan urinishlar: ${5 - attempts}.`
      };
    } else {
      const lockKeys = [`chat:${currentFlow.telegram_chat_id}`, `phone:${currentFlow.phone}`].sort();
      for (const lockKey of lockKeys) {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0::bigint))", [lockKey]);
      }
      const existingByPhone = await client.query(
        "SELECT id, telegram_chat_id FROM users WHERE phone = $1 FOR UPDATE",
        [currentFlow.phone]
      );
      const existingByChat = await client.query(
        "SELECT id, phone FROM users WHERE telegram_chat_id = $1 FOR UPDATE",
        [currentFlow.telegram_chat_id]
      );
      if ((existingByPhone.rowCount && existingByPhone.rows[0].telegram_chat_id !== currentFlow.telegram_chat_id) ||
          (existingByChat.rowCount && existingByChat.rows[0].phone !== currentFlow.phone)) {
        await client.query("UPDATE auth_flows SET status = 'failed', otp_hash = NULL WHERE id = $1", [flow.id]);
        outcome = { status: 409, message: "Bu telefon yoki Telegram hisob boshqa CARZONE hisobiga ulangan." };
      } else {
        const claimed = await client.query(`
          UPDATE auth_flows SET status = 'verified', otp_hash = NULL
          WHERE id = $1 AND status = 'code_sent' AND otp_hash = $2 AND otp_expires_at > $3
        `, [flow.id, currentFlow.otp_hash, currentTime]);
        if (claimed.rowCount !== 1) {
          outcome = { status: 409, message: "Tasdiqlash kodi ishlatilgan. Yangi kod so'rang." };
        } else {
          let userId;
          if (existingByPhone.rowCount) {
            userId = existingByPhone.rows[0].id;
          } else {
            const inserted = await client.query(`
              INSERT INTO users (phone, telegram_chat_id, created_at)
              VALUES ($1, $2, $3)
              RETURNING id
            `, [currentFlow.phone, currentFlow.telegram_chat_id, currentTime]);
            userId = inserted.rows[0].id;
          }
          await client.query(
            "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $4)",
            [hash(sessionToken), userId, currentTime + SESSION_LIFETIME_MS, currentTime]
          );
          outcome = { user: { phone: currentFlow.phone } };
        }
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }

  if (outcome.status) throw new HttpError(outcome.status, outcome.message);
  setSessionCookie(res, sessionToken);
  sendJson(res, 200, { ok: true, user: { phone: outcome.user.phone } });
}

async function handleApiRoute(req, res, url) {
  requireSameOrigin(req);
  if (req.method === "POST") {
    const body = await readJson(req);
    if (url.pathname === "/api/auth/start") return handleStart(req, res, body);
    if (url.pathname === "/api/auth/verify") return handleVerify(req, res, body);
    if (url.pathname === "/api/auth/logout") {
      const session = await getSession(req);
      if (session) await getPool().query("DELETE FROM sessions WHERE token_hash = $1", [session.token_hash]);
      clearSessionCookie(res);
      return sendJson(res, 200, { ok: true });
    }
  }

  if (req.method === "GET" && url.pathname === "/api/auth/status") {
    const flow = await requireFlow(url.searchParams.get("token"));
    return sendJson(res, 200, { status: flow.status, message: flow.failure_message || undefined });
  }
  if (req.method === "GET" && url.pathname === "/api/auth/me") {
    const session = await getSession(req);
    return sendJson(res, 200, { user: session ? { phone: session.phone } : null });
  }
  throw new HttpError(404, "So'ralgan manzil topilmadi.");
}

async function handleApiRequest(req, res) {
  setSecurityHeaders(res);
  try {
    const url = new URL(req.url, getConfig().appOrigin);
    await handleApiRoute(req, res, url);
  } catch (error) {
    const databaseUnavailable = ["DATABASE_URL_MISSING", "DATABASE_URL_INVALID", "DATABASE_URL_TLS_REQUIRED"]
      .includes(error.code);
    const status = error instanceof HttpError ? error.status : databaseUnavailable ? 503 : 500;
    if (status >= 500) logApiError(req, error);
    if (!res.headersSent) {
      sendJson(res, status, {
        error: databaseUnavailable
          ? "Ma'lumotlar bazasi sozlanmagan yoki hozircha mavjud emas."
          : status === 500 ? "Serverda xatolik yuz berdi. Keyinroq qayta urinib ko'ring." : error.message
      });
    } else {
      res.end();
    }
  }
}

function webhookSecretMatches(req) {
  const configured = getConfig().webhookSecret;
  const supplied = req.headers["x-telegram-bot-api-secret-token"];
  if (!configured || typeof supplied !== "string") return false;
  const expectedBuffer = Buffer.from(configured);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && crypto.timingSafeEqual(expectedBuffer, suppliedBuffer);
}

async function handleTelegramWebhook(req, res) {
  setSecurityHeaders(res);
  try {
    if (req.method !== "POST") throw new HttpError(405, "Bu HTTP usuli qo'llab-quvvatlanmaydi.");
    if (!getConfig().webhookSecret) {
      throw new HttpError(503, "Telegram webhook hali sozlanmagan.");
    }
    if (!webhookSecretMatches(req)) throw new HttpError(401, "Webhook autentifikatsiyasi muvaffaqiyatsiz.");
    const update = await readJson(req);
    await processTelegramUpdate(update);
    sendJson(res, 200, { ok: true });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) logApiError(req, error);
    sendJson(res, status, {
      error: status >= 500 ? "Webhook so'rovini bajarib bo'lmadi." : error.message
    });
  }
}

module.exports = {
  handleApiRequest,
  handleTelegramWebhook
};
