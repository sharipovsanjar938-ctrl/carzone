"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const ROOT = path.join(__dirname, "..");
const BACKUP_DIR = path.join(ROOT, "backups");
const TABLES = {
  users: ["id", "phone", "telegram_chat_id", "created_at"],
  auth_flows: [
    "id", "start_hash", "poll_hash", "phone", "telegram_chat_id", "status",
    "link_used", "otp_hash", "otp_expires_at", "attempts", "resend_window_started_at",
    "resend_count", "failure_message", "created_at", "expires_at"
  ],
  sessions: ["token_hash", "user_id", "expires_at", "created_at"],
  rate_limits: ["key_hash", "window_started_at", "count"],
  app_state: ["key", "value"]
};
const INSERT_ORDER = ["users", "auth_flows", "sessions", "rate_limits", "app_state"];
const ORDER_BY = {
  users: "id",
  auth_flows: "id",
  sessions: "token_hash",
  rate_limits: "key_hash",
  app_state: "key"
};
const NUMERIC_COLUMNS = new Set([
  "id", "user_id", "created_at", "expires_at", "otp_expires_at", "attempts",
  "link_used", "resend_window_started_at", "resend_count", "window_started_at", "count"
]);

function findLatestBackup() {
  const files = fs.readdirSync(BACKUP_DIR)
    .filter(name => /^carzone-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.sqlite$/.test(name))
    .sort()
    .reverse();
  if (!files.length) throw new Error("backups papkasida tekshiriladigan SQLite backup topilmadi.");
  return path.join(BACKUP_DIR, files[0]);
}

function sourceRows(sqlite, table) {
  const order = ORDER_BY[table];
  if (table === "auth_flows") {
    return sqlite.prepare(`SELECT *, typeof(otp_hash) AS otp_storage_type FROM auth_flows ORDER BY ${order}`).all();
  }
  return sqlite.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();
}

function toBytea(row) {
  const value = row.otp_hash;
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === "string" && row.otp_storage_type === "text") return Buffer.from(value, "utf8");
  throw new Error("auth_flows.otp_hash qiymati qo'llab-quvvatlanadigan SQLite turi emas.");
}

function canonicalValue(column, value, table) {
  if (value === null || value === undefined) return null;
  if (table === "auth_flows" && column === "otp_hash") {
    const bytes = Buffer.isBuffer(value) || value instanceof Uint8Array
      ? Buffer.from(value)
      : Buffer.from(String(value), "utf8");
    return `bytea:${bytes.toString("hex")}`;
  }
  if (NUMERIC_COLUMNS.has(column)) return String(value);
  return String(value);
}

function checksum(table, rows) {
  const serialized = rows.map(row =>
    TABLES[table].map(column => canonicalValue(column, row[column], table))
  );
  return crypto.createHash("sha256").update(JSON.stringify(serialized)).digest("hex");
}

function redact(message, databaseUrl) {
  let safe = String(message || "unknown error");
  if (databaseUrl) safe = safe.split(databaseUrl).join("[redacted]");
  safe = safe.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]");
  return safe;
}

async function main() {
  const envFile = path.join(ROOT, ".env");
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const databaseUrl = process.env.DATABASE_URL || "";
  if (!databaseUrl) throw new Error("DATABASE_URL yo'q. Migratsiya boshlanmadi va Neon bazasi o'zgartirilmadi.");

  const sourcePath = path.resolve(process.argv[2] || findLatestBackup());
  if (!sourcePath.startsWith(`${BACKUP_DIR}${path.sep}`)) {
    throw new Error("Migratsiya manbasi CARZONE backups papkasi ichida bo'lishi kerak.");
  }
  if (!fs.existsSync(sourcePath)) throw new Error("Ko'rsatilgan SQLite backup topilmadi.");

  const { Pool } = require("pg");
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 1,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true
  });
  let sqlite;
  let client;
  try {
    sqlite = new DatabaseSync(sourcePath, { readOnly: true });
    const integrity = sqlite.prepare("PRAGMA integrity_check").get().integrity_check;
    if (integrity !== "ok") throw new Error("SQLite backup integrity_check muvaffaqiyatsiz.");

    const sqliteTables = sqlite.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).all().map(row => row.name);
    const requiredTables = Object.keys(TABLES).sort();
    if (JSON.stringify(sqliteTables) !== JSON.stringify(requiredTables)) {
      throw new Error("SQLite backup sxemasi kutilgan jadvallarga mos emas.");
    }
    const rowsByTable = Object.fromEntries(
      requiredTables.map(table => [table, sourceRows(sqlite, table)])
    );

    client = await pool.connect();
    await client.query("BEGIN");
    const schema = fs.readFileSync(path.join(ROOT, "migrations", "001_initial_schema.sql"), "utf8");
    await client.query(schema);
    for (const table of [...requiredTables, "telegram_updates"]) {
      const result = await client.query(`SELECT COUNT(*) AS count FROM ${table}`);
      if (Number(result.rows[0].count) !== 0) {
        throw new Error(`Neon jadvali ${table} bo'sh emas; mavjud ma'lumotlar ustiga yozish rad etildi.`);
      }
    }

    for (const table of INSERT_ORDER) {
      const columns = TABLES[table];
      const quotedColumns = columns.map(column => `"${column}"`).join(", ");
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(", ");
      const insert = `INSERT INTO ${table} (${quotedColumns}) VALUES (${placeholders})`;
      for (const row of rowsByTable[table]) {
        const values = columns.map(column =>
          table === "auth_flows" && column === "otp_hash" ? toBytea(row) : row[column]
        );
        await client.query(insert, values);
      }
    }

    for (const table of ["users", "auth_flows"]) {
      await client.query(`
        SELECT setval(
          pg_get_serial_sequence($1, 'id')::regclass,
          COALESCE(MAX(id), 1),
          COUNT(*) > 0
        )
        FROM ${table}
      `, [table]);
    }

    for (const table of requiredTables) {
      const columns = TABLES[table];
      const result = await client.query(
        `SELECT ${columns.map(column => `"${column}"`).join(", ")} FROM ${table} ORDER BY ${ORDER_BY[table]}`
      );
      if (result.rows.length !== rowsByTable[table].length) {
        throw new Error(`Migratsiyadan keyin ${table} jadvali qatorlar soni mos kelmadi.`);
      }
      if (checksum(table, result.rows) !== checksum(table, rowsByTable[table])) {
        throw new Error(`Migratsiyadan keyin ${table} jadvali ma'lumotlari tekshiruvdan o'tmadi.`);
      }
      console.log(`${table}: SQLite=${rowsByTable[table].length}, Neon=${result.rows.length}, checksum=match`);
    }
    const updateCount = await client.query("SELECT COUNT(*) AS count FROM telegram_updates");
    if (Number(updateCount.rows[0].count) !== 0) {
      throw new Error("Yangi telegram_updates jadvali kutilmaganda bo'sh emas.");
    }

    await client.query("COMMIT");
    console.log("MIGRATION_STATUS: success");
    console.log("telegram_updates: 0 (yangi webhook deduplikatsiya jadvali)");
  } catch (error) {
    if (client) {
      try { await client.query("ROLLBACK"); } catch {}
    }
    throw error;
  } finally {
    if (client) client.release();
    if (sqlite) sqlite.close();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error("MIGRATION_STATUS: failed");
    console.error("REASON:", redact(error.message, process.env.DATABASE_URL || ""));
    process.exitCode = 1;
  });
}

module.exports = { checksum, toBytea };
