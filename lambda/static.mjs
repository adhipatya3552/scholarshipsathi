// Shared static-file core used by BOTH:
//  - lambda/handler.mjs      (AWS Lambda Function URL, RESPONSE_STREAM)
//  - lambda/local-server.mjs (local Node.js verification harness)
// Only Node.js built-ins. No dependencies. No PII handling — all files are public app assets.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Deployment ZIP layout: handler.mjs + static.mjs at package root, app under ./dist/.
// Repo layout (local dev):        lambda/*.mjs with ../dist/ next to lambda/.
export function resolveStaticRoot() {
  if (process.env.STATIC_DIR && fs.existsSync(process.env.STATIC_DIR)) return process.env.STATIC_DIR;
  for (const cand of [path.join(HERE, 'dist'), path.join(HERE, '..', 'dist')]) {
    try {
      if (fs.statSync(cand).isDirectory()) return cand;
    } catch { /* try next */ }
  }
  return path.join(HERE, 'dist');
}

// Content types are part of the deployment contract. In particular:
//  - .wasm MUST be application/wasm (browsers refuse to compile otherwise).
//  - .traineddata.gz MUST be application/gzip WITHOUT Content-Encoding: gzip.
//    Tesseract.js fetches `${langPath}/${lang}.traineddata.gz` and gunzips it
//    itself (gzip:true). If the server/S3 also sets Content-Encoding: gzip the
//    browser pre-decompresses and Tesseract's gunzip then fails.
export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.traineddata.gz': 'application/gzip',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

// Security headers sent with every successful response (Lambda and local harness alike).
// connect-src 'self' makes the "nothing is uploaded" promise browser-enforced: the page
// cannot send data to any other origin. 'wasm-unsafe-eval' lets the local Tesseract
// WebAssembly core compile; blob: covers the OCR worker bootstrap and image previews.
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data:",
  "img-src 'self' blob: data:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function securityHeaders() {
  return {
    'Content-Security-Policy': CSP,
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Permissions-Policy': 'geolocation=(), microphone=(), payment=(), usb=()',
  };
}

export function mimeFor(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.traineddata.gz')) return MIME['.traineddata.gz'];
  return MIME[path.extname(lower)] ?? 'application/octet-stream';
}

// Versioned bundles (Vite hashes: name-HASH.js) are immutable.
// index.html must revalidate so clients pick up new hashes.
export function cacheFor(filePath) {
  const base = path.basename(filePath);
  if (base === 'index.html' || base.endsWith('.html')) return 'no-cache';
  if (/-[A-Za-z0-9_-]{6,}\.[a-z0-9]+$/.test(base)) return 'public, max-age=31536000, immutable';
  if (/\.(wasm|traineddata\.gz)$/.test(base)) return 'public, max-age=86400';
  return 'public, max-age=3600';
}

export function hasExtension(p) {
  const last = p.split('/').pop() ?? '';
  return last.includes('.');
}

// Pure routing decision. Returns:
//  { kind:'file', file } | { kind:'spa' } | { kind:'blocked' } | { kind:'missing' }
export async function routeStatic(rootDir, urlPath) {
  let p = String(urlPath || '/').split('?')[0].split('#')[0];
  try {
    p = decodeURIComponent(p);
  } catch {
    return { kind: 'blocked' };
  }
  if (p.endsWith('/')) p += 'index.html';
  // prevent traversal: normalize then re-anchor
  const joined = path.normalize(path.join(rootDir, '.' + (p.startsWith('/') ? p : '/' + p)));
  const rootWithSep = rootDir.endsWith(path.sep) ? rootDir : rootDir + path.sep;
  if (joined !== rootDir && !joined.startsWith(rootWithSep)) return { kind: 'blocked' };
  let st = null;
  try {
    st = await fsp.stat(joined);
  } catch {
    st = null;
  }
  if (st && st.isFile()) return { kind: 'file', file: joined };
  if (st && st.isDirectory()) {
    const idx = path.join(joined, 'index.html');
    try {
      const s2 = await fsp.stat(idx);
      if (s2.isFile()) return { kind: 'file', file: idx };
    } catch { /* fall through */ }
    return { kind: 'blocked' };
  }
  // SPA fallback ONLY for extensionless app routes — never for missing assets.
  if (!hasExtension(p)) return { kind: 'spa' };
  return { kind: 'missing' };
}
