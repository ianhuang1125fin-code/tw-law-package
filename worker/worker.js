/**
 * 自選法規打包下載 — Cloudflare Worker（正式版後端）
 *
 * 路由：
 *   GET /api/law?pcode=J0070007            -> { pcode, law_name, history, articles[] }（給前端做 Word/MD/TXT）
 *   GET /api/pdf?pcode=J0070007&hist=0|1    -> application/pdf（伺服器端產生、文字可選取、可被前端打包進 ZIP）
 *
 * 資料來源：kong0107/mojLawSplitJSON（全國法規資料庫官方 XML 的開源 JSON 鏡像，走 raw.githubusercontent.com）
 * PDF 產生：Cloudflare Browser Rendering（headless Chrome）+ puppeteer，中文字型用 Google Fonts Noto 載入
 * 快取：KV 綁定 LAW_CACHE（法條 JSON 7 天、PDF 7 天）
 */
import puppeteer from "@cloudflare/puppeteer";

const MIRROR = (p) =>
  `https://raw.githubusercontent.com/kong0107/mojLawSplitJSON/master/FalVMingLing/${p}.json`;
const TTL = 60 * 60 * 24 * 7;
const PCODE_RE = /^[A-Z][0-9]{7}$/;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (o, s = 200) =>
  new Response(JSON.stringify(o), {
    status: s,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    // ── 法條 JSON ──
    if (url.pathname === "/api/law") {
      const p = (url.searchParams.get("pcode") || "").toUpperCase();
      if (!PCODE_RE.test(p)) return json({ error: "pcode 格式不正確（例：J0070007）" }, 400);
      const key = `law:${p}`;
      if (env.LAW_CACHE) {
        const hit = await env.LAW_CACHE.get(key);
        if (hit) return json({ ...JSON.parse(hit), cached: true });
      }
      const data = await fetchLaw(p);
      if (env.LAW_CACHE && data.articles && data.articles.length)
        await env.LAW_CACHE.put(key, JSON.stringify(data), { expirationTtl: TTL });
      return json({ ...data, cached: false });
    }

    // ── PDF（伺服器端產生）──
    if (url.pathname === "/api/pdf") {
      const p = (url.searchParams.get("pcode") || "").toUpperCase();
      const withHist = url.searchParams.get("hist") === "1";
      if (!PCODE_RE.test(p)) return json({ error: "pcode 格式不正確" }, 400);

      const cacheKey = `pdf:${p}:${withHist ? 1 : 0}`;
      if (env.LAW_CACHE) {
        const hit = await env.LAW_CACHE.get(cacheKey, { type: "arrayBuffer" });
        if (hit) return pdfResp(hit, p);
      }
      const data = await fetchLaw(p);
      if (!data.articles || !data.articles.length)
        return json({ error: data.error || "查無全文，無法產生 PDF" }, 404);

      const browser = await puppeteer.launch(env.BROWSER);
      try {
        const page = await browser.newPage();
        await page.setContent(printHTML(data, withHist), { waitUntil: "networkidle0" });
        await page.evaluate(async () => { try { await document.fonts.ready; } catch (e) {} });
        const pdf = await page.pdf({
          format: "A4",
          printBackground: true,
          margin: { top: "18mm", bottom: "18mm", left: "16mm", right: "16mm" },
        });
        if (env.LAW_CACHE) await env.LAW_CACHE.put(cacheKey, pdf, { expirationTtl: TTL });
        return pdfResp(pdf, p);
      } finally {
        await browser.close();
      }
    }

    return json({ ok: true, usage: "/api/law?pcode=J0070007 ; /api/pdf?pcode=J0070007&hist=1" });
  },
};

function pdfResp(buf, p) {
  return new Response(buf, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${p}.pdf"`, ...CORS },
  });
}

async function fetchLaw(p) {
  let r;
  try { r = await fetch(MIRROR(p), { headers: { "User-Agent": "TWLawPack/1.0" } }); }
  catch (e) { return { pcode: p, error: "來源連線失敗：" + e.message, articles: [] }; }
  if (r.status === 404) return { pcode: p, error: "查無此法規（鏡像未收錄）", articles: [] };
  if (!r.ok) return { pcode: p, error: "來源回應 " + r.status, articles: [] };
  let d;
  try { d = await r.json(); } catch (e) { return { pcode: p, error: "來源解析失敗", articles: [] }; }
  const articles = [];
  for (const x of d["法規內容"] || []) {
    if (x && x["條號"] && x["條文內容"] != null) {
      const m = String(x["條號"]).match(/第\s*([0-9]+(?:[-之][0-9]+)?)\s*條/);
      articles.push({ no: m ? m[1].replace("之", "-") : x["條號"], content: x["條文內容"] });
    }
  }
  return {
    pcode: p,
    law_name: d["法規名稱"] || "",
    history: d["沿革內容"] || "",
    last_update: d["最新異動日期"] || "",
    articles,
  };
}

function printHTML(g, withHist) {
  let body = `<div class="lt">${esc(g.law_name)}</div>`;
  if (withHist && g.history)
    body += `<div class="h2">修法沿革</div><div class="hist">${esc(g.history)}</div>`;
  for (const a of g.articles)
    body += `<div class="no">第 ${esc(a.no)} 條</div><div class="art">${esc(a.content)}</div>`;
  return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@400;600&display=swap" rel="stylesheet">
<style>
@page{margin:0}
*{box-sizing:border-box}
body{font-family:"Noto Serif TC","PMingLiU",serif;color:#000;line-height:1.75;font-size:12pt;margin:0}
.lt{font-size:20pt;font-weight:600;margin:0 0 12pt}
.h2{font-size:13pt;color:#7d6420;font-weight:600;margin:8pt 0 4pt}
.no{font-size:12pt;color:#7d6420;font-weight:600;margin:12pt 0 3pt;page-break-after:avoid}
.art,.hist{white-space:pre-wrap;margin:0 0 4pt}
.hist{font-size:10.5pt;color:#333}
</style></head><body>${body}</body></html>`;
}
