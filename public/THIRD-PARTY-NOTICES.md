# Third-party notices — ScholarshipSathi (Team Lowkey Sentient)

All dependencies are free and open-source. No paid services are used.

## Runtime (bundled in dist/)

- tesseract.js 7.0.0 — Apache-2.0 — https://github.com/naptha/tesseract.js
  - Files: public/tesseract/worker.min.js
- tesseract.js-core (Emscripten port of Tesseract OCR) — Apache-2.0 — https://github.com/naptha/tesseract.js-core
  - Files: public/tesseract/tesseract-core*.js + .wasm (simd / lstm / relaxedsimd variants)
- Tesseract language data (eng.traineddata.gz, hin.traineddata.gz, 4.0.0) — Apache-2.0 — https://github.com/tesseract-ocr/tessdata
  - Files: public/tesseract/eng.traineddata.gz, hin.traineddata.gz
  - Downloaded once from tessdata.projectnaptha.com, served same-origin. No CDN at runtime.
- pdfjs-dist 6.5.438 (Mozilla PDF.js) — Apache-2.0 — https://github.com/mozilla/pdf.js
  - Files: public/pdf/pdf.worker.min.mjs
- jspdf 4.2.1 — MIT — https://github.com/parallax/jsPDF (client-side English PDF only)
- React 19 / Vite 8 / Tailwind CSS 4 — MIT — lazy-loaded OCR/PDF chunks excluded from initial bundle

## Dev/test only (not shipped to users)

- TypeScript, Vitest, jsdom, @playwright/test + Chromium — MIT/Apache-2.0
- Python fpdf2 (fixture generation only) — DBAD — not shipped

## Fonts

- System fonts only (Arial, Mangal/Nirmala on Windows for fixture generation).
- Web UI uses system font stack incl. "Noto Sans Devanagari" if present on device. No webfont downloads.
