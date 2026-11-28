# Lambda deployment package — ScholarshipSathi (ProofForge)

Strictly ₹0. No resources are created by anything in this folder.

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

## Build the deployment ZIP (local, reproducible)

```powershell
npm run build
Remove-Item e2e\tmp\lambda-deployment.zip -ErrorAction SilentlyContinue
Compress-Archive -Path lambda\handler.mjs,lambda\static.mjs,dist -DestinationPath e2e\tmp\lambda-deployment.zip
Get-FileHash e2e\tmp\lambda-deployment.zip -Algorithm SHA256
```

Limits: 50 MB direct-upload ZIP, 250 MB unzipped.

## Deploy (Phase 2, MANUAL — not executed)

1. Runtime `nodejs22.x` (or current), handler `handler.handler`, memory **128 MB**,
   timeout **10 s**, ephemeral storage 512 MB, NO VPC, execution role with
   **CloudWatch Logs write only** (no other permissions needed).
2. Function URL: AuthType **NONE**, InvokeMode **RESPONSE_STREAM**.
3. Upload the ZIP (direct upload if ≤ 50 MB, else S3 staging — the latter bills
   request/storage and breaks strict ₹0 on this account, so re-trim first).
4. Smoke test: `/` → 200 index.html; one hashed `.js` → immutable cache;
   `/tesseract/eng.traineddata.gz` → `application/gzip`, **no**
   `Content-Encoding: gzip`; `/pdf/pdf.worker.min.mjs` → JavaScript;
   `/no/such/route` → 200 index.html (SPA fallback);
   `/assets/missing-abc123.js` → 404 (missing assets must NOT fall back).
5. Set reserved concurrency 1–2 to bound cost during judging traffic.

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
