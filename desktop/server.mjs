import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "dist");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

function json(res, status, body, extra = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(data),
    ...extra,
  });
  res.end(data);
}

function iso(day) {
  return day.toISOString().slice(0, 10);
}

function weekdays(now, count) {
  const days = [];
  for (let i = 0; days.length < count && i < 400; i++) {
    const day = new Date(now.getTime() + i * 86400000);
    const week = day.getUTCDay();
    if (week !== 0 && week !== 6) days.push(iso(day));
  }
  return days;
}

function session(time) {
  return time === "time-pre-market" ? "bmo" : time === "time-after-hours" ? "amc" : "tbd";
}

async function dayReports(date) {
  const r = await fetch(`https://api.nasdaq.com/api/calendar/earnings?date=${date}`, {
    headers: { Accept: "application/json", "User-Agent": "TradeGrade/1.0" },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Error(`Provider returned ${r.status}`);
  const data = await r.json();
  const rows = Array.isArray(data?.data?.rows) ? data.data.rows : [];
  return rows.flatMap((e) => {
    const symbol = (e.symbol || "").toUpperCase();
    if (!/^[A-Z.\-]{1,10}$/.test(symbol)) return [];
    return [{
      symbol,
      name: e.name || "",
      date,
      hour: session(e.time || ""),
      epsForecast: e.epsForecast || "—",
      lastYearEPS: e.lastYearEPS || "—",
      fiscalQuarterEnding: e.fiscalQuarterEnding || "",
    }];
  });
}

async function earnings(url) {
  const symbol = (url.searchParams.get("symbol") || "").toUpperCase();
  if (symbol && !/^[A-Z.\-]{1,10}$/.test(symbol)) return { status: 400, body: { error: "Invalid ticker" } };
  const headers = { "Cache-Control": "public, max-age=900" };
  if (symbol) {
    const dates = weekdays(new Date(), 80);
    for (let i = 0; i < dates.length; i += 6) {
      const batch = await Promise.all(dates.slice(i, i + 6).map(async (date) => {
        try { return await dayReports(date); } catch { return []; }
      }));
      const hit = batch.flat().find((e) => e.symbol === symbol);
      if (hit) return { status: 200, body: { earnings: [hit] }, headers };
    }
    return { status: 200, body: { earnings: [] }, headers };
  }
  const dates = weekdays(new Date(), 22);
  const list = [];
  let failed = 0;
  for (let i = 0; i < dates.length; i += 6) {
    const batch = await Promise.all(dates.slice(i, i + 6).map(async (date) => {
      try { return await dayReports(date); } catch { failed++; return []; }
    }));
    list.push(...batch.flat());
  }
  if (!list.length && failed === dates.length) return { status: 502, body: { error: "Earnings provider unavailable. Try again later." } };
  list.sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol));
  return { status: 200, body: { earnings: list }, headers };
}

const sector = {
  AAPL: "technology", MSFT: "technology", NVDA: "semiconductors", AMD: "semiconductors",
  TSLA: "electric vehicles", META: "technology", AMZN: "consumer discretionary",
  GOOGL: "technology", JPM: "banks", XOM: "energy",
};

function clean(s) {
  return s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
}

async function feed(query, kind) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 TradeGrade/1.0" }, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw Error("RSS failed");
  const xml = await r.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 4).map((m) => {
    const field = (name) => clean(m[1].match(new RegExp(`<${name}(?: [^>]*)?>([\\s\\S]*?)<\\/${name}>`))?.[1] || "");
    return { kind, title: field("title"), url: field("link"), source: field("source"), date: field("pubDate") };
  }).filter((x) => x.title && x.url);
}

let linked = true;

async function quote(url) {
  const symbol = (url.searchParams.get("symbol") || "").toUpperCase();
  if (!/^[A-Z.\-]{1,10}$/.test(symbol)) return { status: 400, body: { error: "Invalid ticker" } };
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1d`, { headers: { Accept: "application/json", "User-Agent": "TradeGrade/1.0" }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return { status: 502, body: { error: "Quote unavailable" } };
  const data = await r.json();
  const meta = data?.chart?.result?.[0]?.meta;
  const price = Number(meta?.regularMarketPrice);
  if (!Number.isFinite(price)) return { status: 404, body: { error: "No quote" } };
  const prev = Number(meta?.chartPreviousClose ?? meta?.previousClose);
  const change = Number.isFinite(prev) ? Math.round((price - prev) * 100) / 100 : 0;
  const changePercent = Number.isFinite(prev) && prev !== 0 ? Math.round(((price - prev) / prev) * 10000) / 100 : 0;
  return { status: 200, body: { symbol, price, change, changePercent, currency: meta?.currency || "USD" }, headers: { "Cache-Control": "public, max-age=10" } };
}

async function news(url) {
  const ticker = (url.searchParams.get("ticker") || "").toUpperCase();
  if (!/^[A-Z.\-]{1,10}$/.test(ticker)) return { status: 400, body: { error: "Invalid ticker" } };
  const queries = [
    [`${ticker} stock earnings market when:7d`, "TICKER"],
    [`${sector[ticker] || ticker} sector stocks when:7d`, "SECTOR"],
    ["DXY US dollar index stocks yields when:7d", "DXY"],
    ["US 10 year Treasury yield stocks technology when:7d", "US10Y"],
  ];
  const results = await Promise.allSettled(queries.map(([q, k]) => feed(q, k)));
  const stories = results.flatMap((x) => (x.status === "fulfilled" ? x.value : []));
  return { status: 200, body: { stories, asOf: new Date().toISOString() }, headers: { "Cache-Control": "public, max-age=300" } };
}

function staticFile(urlPath) {
  const rel = decodeURIComponent(urlPath);
  const target = path.resolve(dist, `.${rel}`);
  if ((target === dist || target.startsWith(dist + path.sep)) && fs.existsSync(target) && fs.statSync(target).isFile()) return target;
  return path.join(dist, "index.html");
}

export function start() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname === "/api/link") {
        if (req.method === "POST") {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          let body = {};
          try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch {}
          linked = body.online !== false;
        }
        json(res, 200, { online: linked });
        return;
      }
      if (!linked && (url.pathname === "/api/earnings" || url.pathname === "/api/quote" || url.pathname === "/api/news")) {
        json(res, 503, { error: "Internet off" });
        return;
      }
      if (url.pathname === "/api/earnings") {
        const result = await earnings(url);
        json(res, result.status, result.body, result.headers);
        return;
      }
      if (url.pathname === "/api/quote") {
        const result = await quote(url);
        json(res, result.status, result.body, result.headers);
        return;
      }
      if (url.pathname === "/api/news") {
        const result = await news(url);
        json(res, result.status, result.body, result.headers);
        return;
      }
      const file = staticFile(url.pathname);
      res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    } catch {
      json(res, 500, { error: "Request failed" });
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ port: typeof addr === "object" && addr ? addr.port : 0, close: () => server.close() });
    });
  });
}
