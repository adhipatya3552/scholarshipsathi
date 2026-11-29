# Idea Brief — ScholarshipSathi

**Team:** Lowkey Sentient · **Event:** Campus to Cloud Hackathon, Techfest IIT Bombay × AWS (Round 1)

## 1. The problem

Central post-matric scholarships are a lifeline for students from OBC, EBC and DNT families,
and the National Scholarship Portal (NSP) is the only way to apply. The application itself
is short, but it fails for reasons that have nothing to do with merit:

- **Eligibility mistakes:** family income above the Rs 2.50 lakh cap, wrong category, course below Class XII.
- **Missing or mismatched documents:** no caste certificate uploaded, income on the form ≠ income on the certificate, name spelled differently across documents (Mohd / Mohammed, Kumar / Kumari), conflicting dates of birth.
- **Process misses:** One-Time Registration (OTR) and face authentication not done; a fresh applicant without admission-rank proof; a renewal applicant without previous-year proof; applying to two merit schemes in the same year (not allowed from AY 2026-27).

These surface only at **institute verification or later**, often after the student window
(30-11-2026 for AY 2026-27) has closed. The student loses a year of support. Guidance is
mostly in English legalese PDFs, and the "help" websites that exist ask students to upload
Aadhaar and certificates to unknown servers.

**Who:** first-generation college students, often on a phone, often more comfortable in Hindi,
applying alone near a deadline.

## 2. Our solution

**ScholarshipSathi ("scholarship companion")** is a free, bilingual web app that acts like a
careful senior checking your form *before* you hit submit.

1. **Tell it your situation:** Fresh/Renewal, category, income, college, course, which documents you have.
2. **(Optional) Scan documents:** on-device OCR (English + Hindi) and PDF text extraction suggest names, dates and amounts. The student confirms each value; nothing is filled in silently.
3. **Get a verdict and a fix-list:** *NOT READY / ALMOST READY / READY*, with every issue sorted by urgency and explained as **what is wrong → why it matters → the exact next step → the official source** (guideline section, NSP FAQ, OTR FAQ).
4. **Take it to the institute:** English PDF or Hindi printout.

### What makes it trustworthy
- **Deterministic rules, not guesses:** 11 rules taken from the official scheme guideline (as amended 2023-24, active for 2026-27), NSP FAQ v2.2 and OTR FAQ, each cited.
- **Honest severity:** only real blockers are "must fix". Name/DOB/income mismatches are review warnings, because only the institute can decide. The app never claims a college is eligible; it links the official 2026-27 list.
- **Privacy by architecture:** documents are processed entirely in the browser. A browser-enforced Content-Security-Policy blocks any request to another origin, so the app *cannot* upload your data even if someone tried to add tracking. No login, no cookies, no stored personal data. "Clear my data" wipes everything, including OCR workers and image previews.
- **Indian-document aware:** understands `Rs. 2,40,000/-`, `2,50,000`, Devanagari numerals and `DD.MM.YYYY` dates.
- **Deadline aware:** changes its advice automatically after the student and institute windows close.

## 3. Why the cloud (AWS)

A tool for students across India must be **free to use, fast on mobile data, always available
near deadlines, and cost nothing when idle**. That's why we chose serverless:
- **AWS Lambda** (Node.js 22 on arm64/Graviton, in Mumbai) serves the whole app through a **Function URL with response streaming**, so even the 11 MB OCR model streams efficiently. No servers to manage, it scales automatically on deadline day and costs nothing when idle.
- **AWS IAM** least privilege: the function's role can only write its own logs.
- **Amazon CloudWatch Logs** keeps runtime logs only (the app sends no personal data, so there is none to log).

All within the AWS Free Tier. Details: [BUILD_SUMMARY.md](BUILD_SUMMARY.md).

## 4. Impact and what's next

- **Immediate:** fewer avoidable defects at institute verification, fewer lost scholarship years, and no privacy cost to the student.
- **Next:** add more NSP schemes (the engine is scheme-agnostic), a regional-language UI beyond Hindi, a "college help-desk" mode for scholarship cells, and anonymous, opt-in aggregate statistics (e.g. "most common blocker this week: OTR not done") so institutes can run targeted help camps without collecting any personal data.

## 5. Status

Working prototype live on AWS: https://geng5xl6d2cxew3nqxl3yduwpq0ztxkk.lambda-url.ap-south-1.on.aws/ 30 unit tests, 14 server/Lambda contract tests and
20 end-to-end browser tests (including a full privacy audit) pass.
