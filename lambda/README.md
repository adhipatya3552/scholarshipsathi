# Lambda deployment package — ScholarshipSathi (ProofForge)

Strictly ₹0 (AWS Free Tier).

## Contents (deployment ZIP layout)

```
lambda-deployment.zip
├── handler.mjs      # Function URL entrypoint (RESPONSE_STREAM)
├── static.mjs       # shared routing/MIME/cache logic (also used locally)
└── dist/            # production build output (the whole app)
    ├── index.html
    ├── assets/*
    ├── tesseract/*  # worker, *-lstm cores, eng+hin traineddata (local, same origin)
    └── pdf/*        # pdf.js worker (local, same origin)
```

No `node_modules` (zero dependencies — Node.js built-ins only).
No test fixtures, screenshots, or model backups in the ZIP.

## Build and deploy

Deployed and verified on AWS (nodejs22.x, arm64, ap-south-1). Full, tested steps: [docs/DEPLOY.md](../docs/DEPLOY.md).

```bash
npm run build
python scripts/make-lambda-zip.py   # POSIX paths; Compress-Archive on Windows PowerShell 5.1 writes backslashes and breaks Lambda
```

Do **not** set reserved concurrency to 1–2: a page load issues parallel requests and would be throttled.

Runtime notes verified in production: the real `HttpResponseStream` has no `finished()` method
(use `stream/promises.finished`), and `end(body)` skips the status/header prelude (use `write(body)` then `end()`).

## Content-Type contract (must hold in S3 or Lambda alike)

| suffix | Content-Type | notes |
|---|---|---|
| .html | text/html; charset=utf-8 | Cache-Control: no-cache |
| .js/.mjs | text/javascript; charset=utf-8 | immutable when Vite-hashed |
| .css | text/css; charset=utf-8 | immutable when hashed |
| .wasm | application/wasm | Required **if shipped** — WASM will not compile otherwise. Current package omits standalone .wasm files: the *-lstm.wasm.js loaders are self-contained (verified: full OCR passes with zero .wasm files on disk). |
| .traineddata.gz | application/gzip | **never add Content-Encoding: gzip** (Tesseract gunzips itself; double decoding breaks it) |
| .svg | image/svg+xml | |
| .pdf | application/pdf | fixtures only; app PDFs are client-generated |
| .json/.map | application/json | |

## Logging

Handler emits no application logs (only runtime START/END/REPORT lines, which cannot
be disabled). Keep the execution role to `logs:CreateLogGroup/CreateLogStream/PutLogEvents`
on its own log group only. At demo scale this is KBs — inside the 5 GB/month
CloudWatch Logs free tier.
