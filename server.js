"use strict";

const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { getConfig } = require("./lib/config");
const { handleApiRequest } = require("./lib/api");

const ROOT = __dirname;
const config = getConfig();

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

function staticFile(pathname) {
  const files = {
    "/": ["index.html", "text/html; charset=utf-8"],
    "/index.html": ["index.html", "text/html; charset=utf-8"],
    "/script.js": ["script.js", "text/javascript; charset=utf-8"],
    "/style.css": ["style.css", "text/css; charset=utf-8"],
    "/chevrolet-cobalt.jpg": ["chevrolet-cobalt.jpg", "image/jpeg"],
    "/chevrolet-malibu.jpg": ["chevrolet-malibu.jpg", "image/jpeg"],
    "/chevrolet-onix.jpg": ["chevrolet-onix.jpg", "image/jpeg"],
    "/hyundai-sonata.jpg": ["hyundai-sonata.jpg", "image/jpeg"],
    "/kia-k5.jpg": ["kia-k5.jpg", "image/jpeg"],
    "/toyota-camry.jpg": ["toyota-camry.jpg", "image/jpeg"]
  };
  const match = pathname.match(/^\/(images\/)?(toyota-camry)\.jpg$/);
  if (match) files[pathname] = [`${match[1] || ""}${match[2]}.jpg`, "image/jpeg"];
  return files[pathname] || null;
}

async function handleRequest(req, res) {
  setSecurityHeaders(res);
  try {
    const url = new URL(req.url, config.appOrigin);
    if (url.pathname.startsWith("/api/")) {
      await handleApiRequest(req, res);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Bu HTTP usuli qo'llab-quvvatlanmaydi." }));
      return;
    }

    const file = staticFile(decodeURIComponent(url.pathname));
    if (!file) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Sahifa topilmadi." }));
      return;
    }
    const filePath = path.join(ROOT, file[0]);
    const data = await fs.promises.readFile(filePath);
    res.writeHead(200, {
      "Content-Type": file[1],
      "Content-Length": data.length,
      "Cache-Control": file[0].endsWith(".jpg") ? "public, max-age=86400" : "no-cache"
    });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    console.error("CARZONE so'rovini bajarishda xatolik.");
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Serverda xatolik yuz berdi. Keyinroq qayta urinib ko'ring." }));
    } else {
      res.end();
    }
  }
}

const server = http.createServer((req, res) => {
  handleRequest(req, res);
});

server.listen(config.port, () => {
  console.log(`CARZONE server http://localhost:${config.port} manzilida ishga tushdi.`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
