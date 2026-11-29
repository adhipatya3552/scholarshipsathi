# Deploying ScholarshipSathi to AWS Lambda (Free Tier)

Region used: `ap-south-1` (Mumbai). Commands use AWS CLI v2 with a profile named `hackathon`
(`aws login --profile hackathon`).

```bash
# 1. Build the app and a Lambda package with POSIX zip paths
npm ci && npm run build
python scripts/make-lambda-zip.py                 # -> .aws-deploy/lambda.zip (~18 MB)

# 2. Execution role: CloudWatch Logs only
aws iam create-role --role-name scholarshipsathi-lambda-role \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
aws iam attach-role-policy --role-name scholarshipsathi-lambda-role \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole

# 3. Function (Node.js 22, arm64)
aws lambda create-function --function-name scholarshipsathi --runtime nodejs22.x \
  --architectures arm64 --handler handler.handler --memory-size 256 --timeout 30 \
  --role arn:aws:iam::<ACCOUNT_ID>:role/scholarshipsathi-lambda-role \
  --zip-file fileb://.aws-deploy/lambda.zip

# 4. Public Function URL with response streaming
aws lambda create-function-url-config --function-name scholarshipsathi \
  --auth-type NONE --invoke-mode RESPONSE_STREAM
aws lambda add-permission --function-name scholarshipsathi --statement-id url \
  --action lambda:InvokeFunctionUrl --principal '*' --function-url-auth-type NONE
aws lambda add-permission --function-name scholarshipsathi --statement-id url-invoke \
  --action lambda:InvokeFunction --principal '*' --invoked-via-function-url

# 5. Updates
python scripts/make-lambda-zip.py && aws lambda update-function-code \
  --function-name scholarshipsathi --zip-file fileb://.aws-deploy/lambda.zip
```

## Smoke test

| Request | Expected |
|---|---|
| `GET /` | 200 `text/html`, `Cache-Control: no-cache`, `Content-Security-Policy` present |
| `GET /tesseract/eng.traineddata.gz` | 200 `application/gzip`, **no** `Content-Encoding` |
| `HEAD /tesseract/worker.min.js` | 200, empty body |
| `GET /any/app/route` | 200 `index.html` (SPA fallback) |
| `GET /assets/missing-abc123.js` | 404 (never falls back to HTML) |
| `POST /` | 405 |

Full browser suite against the deployment:
`E2E_BASE=https://<function-url>/ npx playwright test e2e/app.spec.ts`

## Do not

- Set reserved concurrency to 1–2: one page load issues parallel requests and would be throttled.
- Add `Content-Encoding: gzip` to `.traineddata.gz` (Tesseract gunzips it itself).
- Use Windows PowerShell 5.1 `Compress-Archive` for the package (it writes backslash paths).
