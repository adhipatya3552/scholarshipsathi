# ScholarshipSathi — *Trust, before submission*

**Campus to Cloud Hackathon (Techfest IIT Bombay × AWS) · Team Lowkey Sentient**

🔗 **Live app:** https://geng5xl6d2cxew3nqxl3yduwpq0ztxkk.lambda-url.ap-south-1.on.aws/
🎬 **Demo video (< 3 min):** DEMO_VIDEO_URL_PENDING
📄 [Idea brief](docs/IDEA_BRIEF.md) · [Build summary (AWS services)](docs/BUILD_SUMMARY.md) · [Deployment guide](docs/DEPLOY.md)

---

## The problem

Every year lakhs of OBC / EBC / DNT students apply for central scholarships on the
National Scholarship Portal (NSP). Many applications are **marked defective or rejected for
avoidable reasons**: an income above the cap, a missing caste certificate, OTR not
completed, a name spelled differently on two documents, a fee receipt that doesn't match.
The student usually finds out weeks later, after the window has closed. Help is scarce in Hindi, and
"just upload your Aadhaar and certificates to this website" is the last thing a careful
student should do.

## The solution

**ScholarshipSathi** is a bilingual (Hindi + English) pre-submission checker for the
**PM YASASVI Top Class Education in College scheme (OBC / EBC / DNT), AY 2026-27**.
In about two minutes a student:

1. **Enters their details** (category, income, college, course, Fresh / Renewal, documents ready).
2. **Optionally scans documents.** OCR runs **inside the browser** (Tesseract, English + Hindi) and suggests
   values; the student confirms every value, so nothing is auto-filled silently.
3. **Gets a readiness report:** a clear verdict (*NOT READY / ALMOST READY / READY*) and every
   issue sorted by urgency, each with *what's wrong → why it matters → exact next step → official source*.
4. **Downloads an English PDF** or prints the Hindi report to take to their institute.

It cross-checks documents against each other: declared income vs income certificate,
declared category vs caste certificate, names and dates of birth across documents. A mismatch is
always a *review warning*, never a fake "rejection". Every rule cites the official guideline section.

## Why it's different

| | |
|---|---|
| 🔒 **Privacy by architecture** | Documents never leave the device. A strict `Content-Security-Policy` (`connect-src 'self'`) means the **browser itself blocks** any upload, so it isn't just a promise. No accounts, no cookies, no storage of personal data. |
| 🇮🇳 **Built for Indian documents** | Accepts `Rs. 2,40,000/-`, Indian digit grouping, Devanagari numerals, `DD.MM.YYYY` dates. Full Hindi UI and a Hindi print report. |
| 📚 **Rules with receipts** | 11 rules from the official guideline, NSP FAQ and OTR FAQ, each linked to its source. Honest limits: the institute decides; we never claim eligibility we can't verify. |
| 📅 **Deadline-aware** | Knows the AY 2026-27 windows (student: 30-11-2026, institute verification: 15-12-2026) and changes its advice once they pass. |
| ☁️ **Serverless on AWS Free Tier** | AWS Lambda (Node.js 22, arm64) in Mumbai serves the app through a Function URL with response streaming, so there are no servers to run, it scales to zero, and the cost is ₹0. See the [build summary](docs/BUILD_SUMMARY.md). |

## Architecture

```
 Student's phone / laptop                          AWS Free Tier · ap-south-1 (Mumbai)
┌────────────────────────────────┐   HTTPS    ┌─────────────────────────────────────────┐
│ React app (Hindi / English)    │ ◀───────── │ AWS Lambda Function URL                 │
│ • rules engine (validate.ts)   │ app files  │ • Node.js 22 · arm64 (Graviton)         │
│ • Tesseract OCR (WASM, local)  │ only       │ • response streaming (11 MB OCR models) │
│ • pdf.js text extraction       │            │ • CSP + security headers on every file  │
│ • jsPDF report                 │            └───────────────┬─────────────────────────┘
│ Documents NEVER sent ──✕──▶    │                  IAM role: write logs only
└────────────────────────────────┘                            ▼
                                                  Amazon CloudWatch Logs (runtime only, no PII)
```

## Run locally

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # production build into dist/
node lambda/local-server.mjs --port 4174   # same routing/headers as the Lambda
```

## Tests

```bash
npm test               # 30 unit tests: rules engine, parsers, deadline logic
npm run test:static    # static routing / MIME / cache contract
npm run test:handler   # Lambda handler contract (streaming, HEAD, 404/403/405)
npx playwright test    # 20 end-to-end browser tests: real OCR, PDF, Hindi, privacy audit
```

The end-to-end privacy test runs every workflow (English/Hindi OCR, digital and scanned PDF,
validation, PDF download, language switch, Clear) and asserts **zero external requests, zero
personal data in any URL/body/header, and no personal data left in storage after "Clear my data"**.

## Project layout

```
src/lib/scheme.ts     rules + official sources + deadline windows
src/lib/validate.ts   deterministic rules engine (no AI guesswork, no network)
src/lib/ocr.ts        local-only OCR and PDF text extraction
src/lib/report.ts     English PDF report
src/App.tsx           UI (bilingual)
lambda/               Lambda handler + shared static-serving core + tests
e2e/                  Playwright tests and synthetic fixtures (no real personal data)
docs/                 idea brief, build summary, deployment guide
```

## Honest limitations

- One scheme today (PM YASASVI Top Class). The rules engine is scheme-agnostic; adding a scheme means adding a rule set.
- Hindi OCR of complex conjuncts is partial. That's why every OCR value must be confirmed by the student.
- Institution eligibility can't be verified automatically; the app links the official 2026-27 list and requires a human check.

## Team

**Lowkey Sentient**, Techfest 2026-27 Campus to Cloud Hackathon.
Third-party licences: [THIRD-PARTY-NOTICES.md](public/THIRD-PARTY-NOTICES.md). All test data is synthetic.
