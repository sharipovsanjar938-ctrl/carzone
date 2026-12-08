"use strict";

const { Pool } = require("pg");
const { getConfig } = require("./config");

let pool;

function getPool() {
  const { databaseUrl, nodeEnv } = getConfig();
  if (!databaseUrl) {
    const error = new Error("DATABASE_URL sozlanmagan.");
    error.code = "DATABASE_URL_MISSING";
    throw error;
  }

  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    const error = new Error("DATABASE_URL noto'g'ri URL formatida.");
    error.code = "DATABASE_URL_INVALID";
    throw error;
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    const error = new Error("DATABASE_URL PostgreSQL ulanish manzili bo'lishi kerak.");
    error.code = "DATABASE_URL_INVALID";
    throw error;
  }
  if (nodeEnv === "production" && !["require", "verify-ca", "verify-full"].includes(parsed.searchParams.get("sslmode"))) {
    const error = new Error("Production DATABASE_URL TLS/SSL ulanishidan foydalanishi kerak.");
    error.code = "DATABASE_URL_TLS_REQUIRED";
    throw error;
  }

  if (!pool) {
    pool = new Pool({
      connectionString: databaseUrl,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 8000,
      allowExitOnIdle: true
    });
    pool.on("error", () => {
      console.error("Kutilmagan PostgreSQL pool xatoligi.");
    });
  }
  return pool;
}

module.exports = { getPool };
