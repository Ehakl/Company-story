# FileSure — Company Story

Turns raw MCA-style company filings (`filings.json`) into a clear, trustworthy 60-second story for business owners, CAs, and lawyers.

## 1. What It Does & Key Features
- **60-Second Executive Summary**: Plain-English narrative of incorporation, growth, losses, and data-quality notes, paired with latest-year KPIs (Revenue, Net Profit, Net Margin, and Issues Detected).
- **Interactive Revenue & Profit Chart**: Accessible, keyboard- and touch-friendly SVG chart with a zero baseline, coral loss bars, and a selected-year detail panel (no hover-only dependencies).
- **Automated Data-Quality Intelligence**:
  - Deduplicates repeated filing IDs (`S1081`) with mixed date formats (`29/10/2019` vs `2019-10-29`).
  - Handles revised accounts (`S1166` superseded by `S1171` for FY `2021-22`) while preserving history.
  - Flags missing financial years (`2020-21`) as explicit gaps—never interpolated or treated as `₹0`.
  - Normalizes mixed units (`rupees`, `lakhs`, `crores`) to canonical INR (`₹`) with Indian numbering, while preserving suspicious source values (`S1239`, `₹8.91 L`) as filed and flagging them.
  - Detects chronological contradictions (`S1190` loan repaid before `S1102` loan registered).
- **Safe Local JSON Import**: Upload or paste custom company JSON to inspect another dataset without overwriting the active story if the input is invalid.

## 2. Tech Stack & Architecture
Zero-dependency static web application using native ES Modules, HTML5, and CSS3—no build step or bundler required:

- `data/filings.json` — Original, unmodified source dataset.
- `src/parser.js` — JSON structural validation, malformed-record filtering, and calendar-aware date/FY parsing.
- `src/normalizer.js` — Deterministic unit conversion (`rupees`, `lakhs`, `crores`) to canonical INR (`₹`) with floating-point rounding and Indian currency formatting.
- `src/quality.js` — Data-quality audit engine producing structured findings with severity, filing IDs, handling notes, and uncertainty status.
- `src/story.js` — Narrative generator, YoY calculations (only across consecutive years with positive baselines), and chronological timeline.
- `src/charts.js` — Interactive SVG chart and selected-year detail panel.
- `src/app.js` — UI rendering, loading skeleton, and safe JSON import/reset handlers.
- `tests/pipeline.test.js` — Automated unit and financial reconciliation tests using Node's built-in `node:test` runner.

## 3. Local Setup in 3 Steps
Requires **Node.js 20+** (tested on Node `v24.18.0`). No `.env` file or API keys are required—everything runs client-side.

1. **Run the automated test suite**:
   ```bash
   npm test
   ```
2. **Start the local static server**:
   ```bash
   npm start
   ```
3. **Open in your browser**: Visit `http://localhost:3000` (or the port printed by `serve`).

## 4. Edge Cases & Reliability
- **Input Validation**: Gracefully rejects empty strings, malformed JSON, non-object structures, missing `filings` arrays, and invalid calendar dates (e.g., `2020-02-31`) with inline error alerts—never crashing or destroying the currently displayed story.
- **Financial Edge Cases**: Tested against negative profits, missing years, unknown units, and 500+ filing stress inputs.
- **Responsive & Accessible**: Verified at `375px`, `768px`, and `1440px` with zero horizontal page overflow, keyboard-navigable chart bars (`Tab` + `Enter`/`Space`), and `prefers-reduced-motion` support.
