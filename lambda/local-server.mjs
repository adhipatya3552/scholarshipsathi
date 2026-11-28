// Local verification harness for lambda/static.mjs routing.
// Serves the same files with the same MIME + Cache-Control decisions over plain
// Node.js HTTP (chunked transfer — no Content-Length is set, so Node streams in
// chunks, exercising the same code path the Lambda handler uses).
// This verifies the STATIC SERVING LOGIC ONLY. It does not prove AWS Lambda
// runtime behaviour (streamifyResponse, invoke mode, IAM, Function URL auth);
// that verification requires an actual deployment and is recorded as NOT TESTED.
//
// Usage:  node lambda/local-server.mjs [--port 4174] [--root ./dist]
// Every request is logged as JSON to stdout: {method,path,status,bytes,ms}

import http from 'node:http';
import { createReadStream, promises as fsp } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { cacheFor, mimeFor, resolveStaticRoot, routeStatic, securityHeaders } from './static.mjs';

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
const rootIdx = args.indexOf('--root');
const PORT = portIdx >= 0 ? Number(args[portIdx + 1]) : 4174;
const ROOT = rootIdx >= 0 ? args[rootIdx + 1] : resolveStaticRoot();

const server = http.createServer(async (req, res) => {
  const t0 = Date.now();
  const rawUrl = req.url ?? '/';
  const urlPath = rawUrl.split('?')[0];
  const query = rawUrl.includes('?') ? rawUrl.slice(rawUrl.indexOf('?') + 1) : '';
  const method = req.method ?? 'GET';
  let status = 200;
  let bytes = 0; // ACTUAL response-body bytes written on the wire (HEAD = 0)
  let representationBytes = 0; // underlying file size, diagnostic only
  let contentType = '';
  let contentEncoding = '';
  let cacheControl = '';
  // Count body bytes actually emitted (not stat sizes): HEAD sends none,
  // error paths send short bodies, GET streams the file.
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  res.write = (chunk, ...rest) => {
    if (chunk) bytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
    return origWrite(chunk, ...rest);
  };
  res.end = (chunk, ...rest) => {
    if (chunk) bytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
    return origEnd(chunk, ...rest);
  };
  try {
    if (method !== 'GET' && method !== 'HEAD') {
      status = 405;
      contentType = 'text/plain; charset=utf-8';
      res.writeHead(status, { 'Content-Type': contentType, Allow: 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }
    const routed = await routeStatic(ROOT, urlPath);
    let file = null;
    if (routed.kind === 'file') {
      file = routed.file;
    } else if (routed.kind === 'spa') {
      const spa = await routeStatic(ROOT, '/index.html');
      if (spa.kind !== 'file') {
        status = 500;
        contentType = 'text/plain; charset=utf-8';
        res.writeHead(status, { 'Content-Type': contentType });
        res.end('index.html missing');
        return;
      }
      file = spa.file;
    } else {
      status = routed.kind === 'blocked' ? 403 : 404;
      contentType = 'text/plain; charset=utf-8';
      res.writeHead(status, { 'Content-Type': contentType });
      res.end(routed.kind === 'blocked' ? 'Forbidden' : 'Not Found');
      return;
    }
    const st = await fsp.stat(file);
    representationBytes = st.size;
    contentType = mimeFor(file);
    cacheControl = cacheFor(file);
    res.writeHead(200, {
      ...securityHeaders(),
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }
    // No Content-Length header -> Node sends chunked transfer-encoding (streamed).
    await pipeline(createReadStream(file), res);
  } catch (e) {
    status = 500;
    contentType = 'text/plain; charset=utf-8';
    try {
      res.writeHead(status, { 'Content-Type': contentType });
      res.end('Internal Error');
    } catch { /* ignore */ }
  } finally {
    // Server access log is the authoritative traffic record (sees worker-internal fetches too).
    // responseBodyBytes = actual body bytes on the wire (HEAD => 0).
    // representationFileBytes = underlying file size (diagnostic only, NOT transferred for HEAD).
    // Header/blocked/error bodies are counted as written; header bytes themselves are NOT measured.
    console.log(JSON.stringify({ t: Date.now(), method, path: urlPath, query, status, responseBodyBytes: bytes, representationFileBytes: representationBytes, contentType, contentEncoding, cacheControl, ms: Date.now() - t0 }));
  }
});

server.listen(PORT, () => {
  console.log(JSON.stringify({ ready: true, port: PORT, root: ROOT }));
});
