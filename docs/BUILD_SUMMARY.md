# Build Summary — ScholarshipSathi

**Team:** Lowkey Sentient · **Live:** https://geng5xl6d2cxew3nqxl3yduwpq0ztxkk.lambda-url.ap-south-1.on.aws/
**Code:** https://github.com/adhipatya3552/scholarshipsathi

## AWS services used, and why

| Service | How we use it | Why we chose it |
|---|---|---|
| **AWS Lambda** (Node.js 22, **arm64 / Graviton**, 256 MB, 30 s timeout) | Serves the complete web app (HTML, JS, CSS, the Tesseract OCR engine and its English + Hindi language models, the pdf.js worker) from the deployment package. A dependency-free handler routes requests, sets MIME types and cache headers, adds security headers, and streams files. | Scholarship traffic is extremely spiky (deadline week vs. the rest of the year). Lambda scales automatically, costs nothing when idle and needs no server patching. Graviton (arm64) gives better price-performance than x86 for pure-Node workloads. |
| **Lambda Function URL** with **response streaming** (`InvokeMode: RESPONSE_STREAM`) | Public HTTPS endpoint for the app, with no API Gateway needed. Files are piped to the client in chunks, never buffered in memory. | Response streaming lets a single function deliver large assets (the English OCR model is 10.9 MB) beyond the 6 MB buffered-response limit, with lower time-to-first-byte. A Function URL is the simplest secure HTTPS front for one function. |
| **AWS IAM** | Execution role `scholarshipsathi-lambda-role` with only `AWSLambdaBasicExecutionRole` (create/write its own CloudWatch log streams). Resource policy allows public invoke via the Function URL only. | Least privilege: the function can't read or write any other AWS resource. Since the app never receives personal data, no data store permissions are needed at all. |
| **Amazon CloudWatch Logs** | Runtime START/END/REPORT lines and errors for `/aws/lambda/scholarshipsathi`. The handler writes no application logs. | Observability for debugging (it caught a real runtime incompatibility during deployment, see below) with zero personal data in logs. |
| **AWS Free Tier (Free plan)** | The entire deployment runs inside the Free plan, region **ap-south-1 (Mumbai)**. | ₹0 running cost, and the region closest to the Indian students the app serves. |

## What runs where

- **In the student's browser:** React UI (Hindi/English), the deterministic rules engine (11 rules from the official guideline, NSP FAQ and OTR FAQ), Tesseract OCR (WebAssembly), pdf.js text extraction, and jsPDF report generation. **Documents never leave the device.**
- **On AWS:** only static app delivery. No database, no uploads, no accounts. This is deliberate: the most privacy-preserving data store is no data store.

## Security headers served by Lambda

`Content-Security-Policy` with `connect-src 'self'` (the browser itself blocks any attempt to send data to another origin, which we demonstrate live in the demo video), `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, plus `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff` and a restrictive `Permissions-Policy`.

## Cost and capacity

- Lambda Free Tier: 1M requests and 400,000 GB-seconds per month. A full page load with OCR is about 15 requests and under 2 GB-s, so tens of thousands of student sessions a month fit inside the free allowance.
- Cache headers: hashed bundles are `immutable` (1 year), OCR models 1 day, `index.html` `no-cache`, so repeat visits download almost nothing.
- We deliberately do **not** set reserved concurrency: the account limit is 10, and throttling a page that issues parallel requests would break it for judges.

## Engineering notes (found and fixed while deploying)

1. **`HttpResponseStream.finished()` does not exist in the real `nodejs22.x` runtime.** Local mocks had it, so HEAD/404/405 responses crashed in production. We switched to `stream/promises.finished()` and made the test mock behave like the runtime.
2. **`end(body)` skips the streaming prelude**, so the Function URL returned 502 for small error bodies. The fix is `write(body)` then `end()`.
3. **Windows `Compress-Archive` writes backslash ZIP paths**, which Lambda can't resolve. We added `scripts/make-lambda-zip.py`, which builds a POSIX-path package and verifies it against Lambda's size limits.

## Verification

- 30 unit tests (rules engine, Indian number/date formats, deadline logic, OCR suggestions)
- 14 static-routing / Lambda-handler contract tests
- 20 Playwright end-to-end tests. **19 app tests re-run against the live AWS URL pass**, including real OCR, PDF, Hindi, and a privacy audit asserting zero external requests and no personal data in storage.

## Next steps on AWS

- **Amazon CloudFront** in front of the Function URL for edge caching across India (the request is pending AWS account verification for CloudFront on our new account).
- Opt-in, anonymous aggregate counters (e.g. "most common blocker this week") in **Amazon DynamoDB**, so institutes can run targeted help camps without collecting personal data.
