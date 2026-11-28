// AWS Lambda Function URL handler (invoke mode RESPONSE_STREAM) for ScholarshipSathi.
// Serves the complete static frontend from the deployment package. No compute beyond
// file serving; no PII is ever received, stored, or forwarded (the app is local-first).
//
// Deploy (Phase 2, manual — NOT executed in this phase):
//   1. node18+ runtime, handler = handler.handler, memory 128 MB, timeout 10 s, ephemeral 512 MB.
//   2. Function URL with AuthType NONE (public prototype) and InvokeMode RESPONSE_STREAM.
//   3. Zip: handler.mjs + static.mjs at root, app under ./dist/  (see lambda/README.md).
//
// Verified API shape (AWS docs: response-streaming tutorial + config-rs-invoke-furls):
//   export const handler = awslambda.streamifyResponse(async (event, responseStream, context) => {
//     responseStream = awslambda.HttpResponseStream.from(responseStream, { statusCode, headers });
//     responseStream.write(...); responseStream.end(); await responseStream.finished();
//   });
// `awslambda` is a runtime-provided global; it does not exist locally.

import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { cacheFor, mimeFor, resolveStaticRoot, routeStatic, securityHeaders } from './static.mjs';

const STATIC_ROOT = resolveStaticRoot();

async function handlerImpl(event, responseStream, _context) {
  const method = event?.requestContext?.http?.method ?? 'GET';
  const rawPath = event?.rawPath ?? '/';

  if (method !== 'GET' && method !== 'HEAD') {
    const s = awslambda.HttpResponseStream.from(responseStream, {
      statusCode: 405,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' },
    });
    s.end('Method Not Allowed');
    await s.finished();
    return;
  }

  const routed = await routeStatic(STATIC_ROOT, rawPath);
  let file = null;
  if (routed.kind === 'file') {
    file = routed.file;
  } else if (routed.kind === 'spa') {
    // SPA fallback: serve index.html with 200 for extensionless app routes.
    const spa = await routeStatic(STATIC_ROOT, '/index.html');
    if (spa.kind !== 'file') {
      const s = awslambda.HttpResponseStream.from(responseStream, {
        statusCode: 500,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
      s.end('index.html missing from deployment package');
      await s.finished();
      return;
    }
    file = spa.file;
  } else {
    const s = awslambda.HttpResponseStream.from(responseStream, {
      statusCode: routed.kind === 'blocked' ? 403 : 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
    s.end(routed.kind === 'blocked' ? 'Forbidden' : 'Not Found');
    await s.finished();
    return;
  }

  const stream = awslambda.HttpResponseStream.from(responseStream, {
    statusCode: 200,
    headers: {
      ...securityHeaders(),
      'Content-Type': mimeFor(file),
      'Cache-Control': cacheFor(file),
    },
  });
  if (method === 'HEAD') {
    stream.end();
    await stream.finished();
    return;
  }
  // Stream the file in chunks — never buffer large assets in memory.
  await pipeline(createReadStream(file), stream);
}

const streamify = globalThis.awslambda?.streamifyResponse;
if (!streamify) {
  throw new Error(
    'awslambda global not found: this handler runs only in the AWS Lambda Node.js runtime. Use lambda/local-server.mjs for local verification.'
  );
}

export const handler = streamify(handlerImpl);
