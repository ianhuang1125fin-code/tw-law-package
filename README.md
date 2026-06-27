# 自選法規打包下載 · TW Law Package Downloader

從**中華民國全國法規資料庫**搜尋、勾選任意法規，一鍵抓取現行條文與修法沿革，
打包成 **PDF / Word / Markdown / 純文字** 下載（多部自動壓成 ZIP）。

🔗 線上版：<https://tw-law-package.pages.dev>

---

## 功能

- 🔍 **全法規名稱搜尋**：涵蓋全部現行法規（約 8,200+ 部），結果依**法位階**排序（法 → 律 → 條例 → 通則 → 規程 → … → 其他）。
- ☑️ **多次搜尋、分批勾選**：已勾選的法規會保留，不因換關鍵字而消失。
- 📥 **多格式輸出**：每部法可各自選 PDF / Word(.doc) / Markdown / 純文字；2 部以上自動打包成 ZIP。
- 📜 **可選含修法沿革**（預設不含）。
- 🖨️ **PDF 由後端產生**（Cloudflare Browser Rendering），中文正常、文字可選取、長法規正確分頁。

## 架構

```
前端 (Cloudflare Pages)
  frontend/index.html  ──呼叫──▶  後端 Worker
  frontend/laws-index.json                │
                                          ▼
後端 (Cloudflare Worker)            kong0107/mojLawSplitJSON
  worker/worker.js                  （全國法規資料庫 JSON 鏡像）
   ├ GET /api/law?pcode=…  →  條文 + 沿革 JSON
   └ GET /api/pdf?pcode=…&hist=0|1  →  PDF（headless Chrome 產生）
  KV 快取（LAW_CACHE）：法條 7 天、PDF 7 天
```

## 資料來源

法規條文與沿革取自 [kong0107/mojLawSplitJSON](https://github.com/kong0107/mojLawSplitJSON)
（全國法規資料庫官方資料的開源 JSON 鏡像）。資料約落後官網兩週；正式引用請以
[全國法規資料庫](https://law.moj.gov.tw/) 為準。

## 部署

### 後端 Worker（`worker/`）

```bash
cd worker
npm install
npx wrangler kv namespace create LAW_CACHE   # 把回傳的 id 填進 wrangler.toml
npx wrangler deploy                          # 需在帳號啟用 Browser Rendering
```

### 前端 Pages（`frontend/`）

1. 編輯 `frontend/index.html`，把最上方的 `const API_BASE = ""` 填入你的 Worker 網址。
2. 部署：

```bash
cd frontend
npx wrangler pages deploy .
```

## 授權

[MIT License](LICENSE) © 2026 黃楷鈞 (Ian Huang)

法規條文本身為政府公開資訊，不在本授權範圍內。
