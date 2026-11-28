// Reconciled traffic accounting (dev tooling, not shipped).
// Server access log is authoritative for byte counts. Page events are reconciled
// against it per run — never merged, never deduplicated via sets.
// Usage: node lambda/summarize-traffic.mjs   (reads e2e/tmp/srv-*.log + traffic-*.json)
import fs from 'node:fs';

const readLog = (name) =>
  fs.readFileSync(`e2e/tmp/${name}.log`, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'))
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((o) => o && o.method);

const SIX_MB = 6 * 1024 * 1024;

function summarize(name, entries) {
  for (const r of entries) {
    if (r.method === 'HEAD' && r.responseBodyBytes !== 0) {
      throw new Error(`HEAD with nonzero body bytes in ${name}: ${r.path}`);
    }
  }
  const gets = entries.filter((r) => r.method === 'GET');
  const heads = entries.filter((r) => r.method === 'HEAD');
  const getBodyBytes = gets.reduce((a, r) => a + (r.responseBodyBytes || 0), 0);
  const headBodyBytes = heads.reduce((a, r) => a + (r.responseBodyBytes || 0), 0);
  const streamChargeable = gets.reduce((a, r) => a + Math.max(0, (r.responseBodyBytes || 0) - SIX_MB), 0);
  const largest = entries.slice().sort((a, b) => (b.responseBodyBytes || 0) - (a.responseBodyBytes || 0))[0] || null;
  return {
    name, requests: entries.length,
    getRequests: gets.length, headRequests: heads.length,
    getResponseBodyBytes: getBodyBytes, headResponseBodyBytes: headBodyBytes,
    totalResponseBodyBytes: getBodyBytes + headBodyBytes,
    streamChargeableBytes: streamChargeable,
    largest: largest && { method: largest.method, path: largest.path, status: largest.status, responseBodyBytes: largest.responseBodyBytes, contentType: largest.contentType, cacheControl: largest.cacheControl },
    records: entries,
  };
}

function parseAuthority(base) {
  try {
    const u = new URL(base);
    return {
      scheme: u.protocol.replace(':', '').toLowerCase(),
      host: u.hostname.toLowerCase(),
      port: u.port || (u.protocol === 'https:' ? '443' : '80'),
    };
  } catch {
    return { scheme: 'http', host: 'localhost', port: '' };
  }
}

// Exact-identity multiset reconciliation (Phase 1.2.4B.2 accuracy patch).
// A. Exact authority: scheme, hostname and port must equal the run base exactly.
//    localhost / 127.0.0.1 / ::1 are NOT interchangeable.
// B. Strict timestamp window: server.t must satisfy -1000ms <= page.t - server.t <= 60000ms.
//    No silent nearest-outside-window selection. Status browser vs server compared.
// C. Same-tuple extras are NOT called confirmed duplicates without proof; they are
//    additionalSameTupleBrowserEvents with full status/timestamp preserved.
// D. Body-read: old files lack bodyOk. INFERRING via legacy driver code path is
//    documented, but completion flag stays UNKNOWN (never convert missing to success).
//    blob:/data: excluded from HTTP body-read counts.
const FUTURE_SLACK_MS = 1000;
const PAST_WINDOW_MS = 60000;

function reconcile(pageReqs, serverEntries, expectedAuthority) {
  const expected = expectedAuthority || { scheme: 'http', host: 'localhost', port: '' };
  const pages = (pageReqs || []).slice().sort((a, b) => (a.t || 0) - (b.t || 0));
  const serverPool = (serverEntries || []).slice().sort((a, b) => (a.t || 0) - (b.t || 0)).map((r) => ({ rec: r }));
  const matched = [];
  const additionalSameTupleBrowserEvents = [];
  const blobResponses = [];
  const dataResponses = [];
  const otherBrowserManaged = [];
  const unmatchedBrowserHttp = [];
  const statusMismatches = [];
  const directUnreadable = [];

  const tupleKey = (method, path, query) =>
    `${String(method || 'GET').toUpperCase()}|${String(path || '')}|${String(query || '')}`;
  const seenTuples = new Map();

  const isApplicableHttp = (p) => {
    const s = String(p.scheme || '').toLowerCase();
    return s === 'http' || s === 'https';
  };

  for (const p of pages) {
    const scheme = String(p.scheme || 'unknown').toLowerCase();
    if (p.bodyOk === false) directUnreadable.push(p);
    if (scheme === 'blob') { blobResponses.push(p); continue; }
    if (scheme === 'data') { dataResponses.push(p); continue; }
    if (scheme !== 'http' && scheme !== 'https') { otherBrowserManaged.push(p); continue; }

    // A. Exact authority equality (no local-host interchange).
    const hostOk = String(p.host || '').toLowerCase() === String(expected.host || '').toLowerCase();
    const portOk = String(p.port || '') === String(expected.port || '');
    const schemeOk = scheme === String(expected.scheme || 'http').toLowerCase();
    if (!hostOk || !portOk || !schemeOk) {
      unmatchedBrowserHttp.push({
        ...p,
        bodyOk: ('bodyOk' in p) ? p.bodyOk : 'NOT_RECORDED',
        _reason: 'authority-mismatch',
        _expected: expected,
      });
      continue;
    }

    // Candidate server entries: exact method + exact path + exact query.
    const candidates = [];
    for (let i = 0; i < serverPool.length; i++) {
      const s = serverPool[i].rec;
      if (String(s.method || 'GET').toUpperCase() !== String(p.method || 'GET').toUpperCase()) continue;
      if (String(s.path || '') !== String(p.path || '')) continue;
      if (String(s.query || '') !== String(p.query || '')) continue;
      candidates.push({ index: i, rec: s });
    }
    if (candidates.length === 0) {
      const key = tupleKey(p.method, p.path, p.query);
      if ((seenTuples.get(key) || 0) > 0) {
        // C. Same tuple previously matched but pool exhausted: extra event, NOT confirmed duplicate.
        additionalSameTupleBrowserEvents.push({
          ...p,
          bodyOk: ('bodyOk' in p) ? p.bodyOk : 'NOT_RECORDED',
          _reason: 'same-tuple-extra-no-server-record-remaining; duplicate NOT proven',
        });
      } else {
        unmatchedBrowserHttp.push({
          ...p,
          bodyOk: ('bodyOk' in p) ? p.bodyOk : 'NOT_RECORDED',
          _reason: 'no-server-candidate-same-method-path-query',
        });
      }
      continue;
    }

    // B. Strict timestamp window; never select outside window.
    const pt = Number(p.t || 0);
    let best = null;
    let bestAbs = Infinity;
    const inWindow = [];
    for (const c of candidates) {
      const st = Number(c.rec.t || 0);
      const delta = pt - st;
      if (delta >= -FUTURE_SLACK_MS && delta <= PAST_WINDOW_MS) {
        inWindow.push({ c, delta, abs: Math.abs(delta) });
        if (Math.abs(delta) < bestAbs) { bestAbs = Math.abs(delta); best = c; }
      }
    }
    if (!best) {
      const key = tupleKey(p.method, p.path, p.query);
      const nearest = candidates
        .map((c) => ({ c, delta: pt - Number(c.rec.t || 0) }))
        .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];
      if ((seenTuples.get(key) || 0) > 0) {
        additionalSameTupleBrowserEvents.push({
          ...p,
          bodyOk: ('bodyOk' in p) ? p.bodyOk : 'NOT_RECORDED',
          _reason: 'same-tuple-extra-no-in-window-candidate; duplicate NOT proven',
          _nearestDeltaMs: nearest.delta,
          _nearestServerT: nearest.c.rec.t,
        });
      } else {
        unmatchedBrowserHttp.push({
          ...p,
          bodyOk: ('bodyOk' in p) ? p.bodyOk : 'NOT_RECORDED',
          _reason: 'no-in-window-server-candidate',
          _nearestDeltaMs: nearest.delta,
          _nearestServerT: nearest.c.rec.t,
        });
      }
      continue;
    }

    // B. Status comparison: browser vs server.
    const srv = best.rec;
    if (Number(p.status) !== Number(srv.status)) {
      statusMismatches.push({ page: p, server: srv, deltaMs: pt - Number(srv.t || 0) });
      unmatchedBrowserHttp.push({
        ...p,
        bodyOk: ('bodyOk' in p) ? p.bodyOk : 'NOT_RECORDED',
        _reason: 'status-mismatch',
        _serverStatus: srv.status, _serverT: srv.t,
      });
      continue;
    }

    const hitIdx = best.index;
    const [hit] = serverPool.splice(hitIdx, 1);
    const key = tupleKey(p.method, p.path, p.query);
    seenTuples.set(key, (seenTuples.get(key) || 0) + 1);
    matched.push({
      page: p,
      server: hit.rec,
      deltaMs: pt - Number(hit.rec.t || 0),
      statusMatch: true,
    });
  }

  const unmatchedServerHttp = serverPool.map((s) => s.rec);

  // D. Body-read evidence (applicable HTTP only; blob/data excluded).
  const applicableHttp = pages.filter(isApplicableHttp);
  let directSuccess = 0, directFailure = 0, inferred = 0, notRecorded = 0;
  for (const p of applicableHttp) {
    if (p.bodyOk === true) directSuccess++;
    else if (p.bodyOk === false) directFailure++;
    else if (typeof p.bytes === 'number') inferred++;
    else notRecorded++;
  }
  // Legacy driver (backups/phase-1.2.4b.1-pre/traffic-run.mjs): bytes was set ONLY
  // inside try { b = await r.body(); ... bytes: b.length } and the catch path pushed
  // {url, error, t} with NO bytes field. Hence a numeric bytes field implies
  // response.body() completed in that driver — documented inference, NOT direct proof.
  const bodyReadInferenceNote = 'Legacy driver set bytes=b.length only after await r.body() succeeded; catch pushed {url,error,t} without bytes. Numeric bytes therefore IMPLIES body() success in that driver, but bodyOk flag was not recorded, so this remains inference, not direct proof. Missing values are NOT converted to success.';
  const bodyReadEvidenceComplete = 'UNKNOWN';
  const matchedOneToOne = matched.length;
  const additionalSameTupleCount = additionalSameTupleBrowserEvents.length;
  // Every applicable HTTP event must fall into exactly one bucket.
  const allHttpEventsClassified =
    matched.length + additionalSameTupleBrowserEvents.length + unmatchedBrowserHttp.length === applicableHttp.length
    && statusMismatches.length <= unmatchedBrowserHttp.length;
  // One-to-one is complete ONLY when every applicable HTTP has its own server
  // record and no unproven extra remains. An additional same-tuple event keeps
  // this false even when everything is classified.
  const oneToOneHttpMappingComplete =
    unmatchedBrowserHttp.length === 0 && unmatchedServerHttp.length === 0
    && statusMismatches.length === 0 && additionalSameTupleBrowserEvents.length === 0;
  const overallReconciliationComplete = false;

  return {
    expectedAuthority: expected,
    authorityRule: 'exact scheme/host/port equality; localhost/127.0.0.1/::1 NOT interchangeable',
    timestampRule: `server.t must satisfy -${FUTURE_SLACK_MS}ms <= page.t - server.t <= ${PAST_WINDOW_MS}ms; otherwise unmatched, never silent nearest-outside-window selection`,
    pageEventCount: pages.length,
    serverRequestCount: (serverEntries || []).length,
    matched,
    matchedCount: matched.length,
    matchedOneToOne,
    additionalSameTupleBrowserEvents,
    additionalSameTupleCount,
    confirmedDuplicates: [],
    confirmedDuplicateNote: 'No event is promoted to confirmed duplicate without direct evidence; same-tuple extras stay in additionalSameTupleBrowserEvents.',
    blobResponses,
    dataResponses,
    otherBrowserManaged,
    browserManagedNonHttp: [...blobResponses, ...dataResponses, ...otherBrowserManaged].map((p) => p.url),
    duplicatePageEvents: [],
    duplicateNote: 'No event is called a confirmed duplicate: same-tuple extras are listed separately as additionalSameTupleBrowserEvents with reason duplicate-NOT-proven.',
    unmatchedBrowserHttp,
    unmatchedPageEvents: unmatchedBrowserHttp.map((p) => p.url),
    unmatchedServerHttp,
    unmatchedServerRequests: unmatchedServerHttp.map((r) => `${r.method} ${r.path}`),
    statusMismatches,
    directUnreadableBodyEvents: directUnreadable,
    bodyRead: {
      applicableHttpEvents: applicableHttp.length,
      directSuccess, directFailure,
      inferredViaLegacyBytes: inferred,
      notRecorded,
      inferenceNote: bodyReadInferenceNote,
      evidence: bodyReadEvidenceComplete,
    },
    bodyOkMissing: applicableHttp.filter((p) => p.bodyOk === undefined).length,
    matchedOneToOne,
    additionalSameTupleCount,
    allHttpEventsClassified,
    oneToOneHttpMappingComplete,
    bodyReadEvidenceComplete,
    overallReconciliationComplete,
  };
}

const out = {
  method: 'Server access log authoritative (responseBodyBytes only; HEAD bodies are 0 by construction). Page events reconciled per run, never merged or set-collapsed.',
  cold: [],
  warm: null,
  pageServerReconciliation: {},
};

const reconciliationDetail = {
  method: out.method,
  generatedAt: new Date().toISOString(),
  accuracyPatch: '1.2.4B.3: separate allHttpEventsClassified vs oneToOneHttpMappingComplete; additional same-tuple never completes one-to-one; full original events preserved; PDF worker HEAD+GET+GET clarified; warm-11 remain UNKNOWN.',
  pdfWorkerClarification: 'Each cold run records 3 pdf.worker browser events: 1x HEAD (resourceType fetch, bytes 0) matched to server HEAD, plus 2x GET (resourceType script, bytes 1271915, status 200) of which the earliest GET matches the single server GET and the later GET remains additionalSameTuple (duplicate NOT proven). The HEAD diagnostic seen in B2 was the HEAD event, not the additional GET.',
  notes: [
    'Server access log is authoritative for byte counts; page events are reconciled per run, never merged or set-collapsed.',
    'Multiset matching: server entries are consumed on match; same-tuple extras with exhausted pool are additionalSameTupleBrowserEvents (duplicate NOT proven).',
    'blob:/data:/other non-http(s) are browser-managed and never counted as Lambda HTTP requests; excluded from HTTP body-read counts.',
    'bodyOk/bodyError were not recorded in the existing traffic-*.json files (older driver); see bodyRead.inferenceNote. Missing values are NOT converted to success; bodyReadEvidenceComplete stays UNKNOWN.',
    'Warm revisit: 11 unmatched browser HTTP events remain explicitly unresolved; origin UNKNOWN, NOT claimed as cache-served, never force-matched.',
  ],
  bodyReadProducerEvidence: 'backups/phase-1.2.4b.1-pre/traffic-run.mjs: try{ b=await r.body(); push({... bytes:b.length ...}) }catch{ push({url,error,t}) }. Current lambda/traffic-run.mjs records explicit bodyOk/bodyError. Old files predate bodyOk; numeric bytes implies body() success in that driver (inference only).',
  runs: {},
};

for (const i of [1, 2, 3]) {
  const entries = readLog(`srv-cold${i}`);
  out.cold.push(summarize(`cold-${i}`, entries));
  const page = JSON.parse(fs.readFileSync(`e2e/tmp/traffic-cold${i}.json`, 'utf8'));
  const expected = parseAuthority(page.base || 'http://localhost/');
  const rec = reconcile(page.pageReqs || [], entries, expected);
  rec.base = page.base;
  rec.mode = page.mode;
  rec.events = page.events;
  out.pageServerReconciliation[`cold-${i}`] = {
    pageEvents: rec.pageEventCount,
    serverRequests: rec.serverRequestCount,
    matched: rec.matchedCount,
    matchedOneToOne: rec.matchedOneToOne,
    additionalSameTupleBrowserEvents: rec.additionalSameTupleBrowserEvents.map((p) => `${p.method} ${p.url} t=${p.t} status=${p.status} bytes=${p.bytes}`),
    browserManagedNonHttp: rec.browserManagedNonHttp,
    unmatchedPageEvents: rec.unmatchedPageEvents,
    unmatchedServerRequests: rec.unmatchedServerRequests,
    statusMismatches: rec.statusMismatches.length,
    allHttpEventsClassified: rec.allHttpEventsClassified,
    oneToOneHttpMappingComplete: rec.oneToOneHttpMappingComplete,
    bodyReadEvidenceComplete: rec.bodyReadEvidenceComplete,
    overallReconciliationComplete: rec.overallReconciliationComplete,
    bodyOkMissingApplicableHttp: rec.bodyOkMissing,
  };
  reconciliationDetail.runs[`cold-${i}`] = rec;
}

{
  const warmLog = readLog('srv-warm');
  const meta = JSON.parse(fs.readFileSync('e2e/tmp/traffic-warm.json', 'utf8'));
  const start = meta.events.find((e) => e.boundary === 'warm-start').t;
  const warmEntries = warmLog.filter((r) => r.t >= start);
  const primeEntries = warmLog.filter((r) => r.t < start);
  out.warm = summarize('warm-revisit', warmEntries);
  out.warmPrime = summarize('warm-run-prime-visit', primeEntries);
  const expected = parseAuthority(meta.base || 'http://localhost/');
  const warmPages = (meta.pageReqs || []).filter((p) => (p.t || 0) >= start);
  const rec = reconcile(warmPages, warmEntries, expected);
  rec.base = meta.base;
  rec.mode = meta.mode;
  rec.events = meta.events;
  rec.note = 'page events filtered to t >= warm-start boundary; server entries likewise segmented (prime visit excluded from revisit match). 11 unmatched browser HTTP events remain unresolved; origin UNKNOWN, not claimed as cache-served.';
  out.pageServerReconciliation.warm = {
    pageEvents: rec.pageEventCount,
    serverRequests: rec.serverRequestCount,
    matched: rec.matchedCount,
    matchedOneToOne: rec.matchedOneToOne,
    additionalSameTupleBrowserEvents: rec.additionalSameTupleBrowserEvents.map((p) => `${p.method} ${p.url} t=${p.t} status=${p.status} bytes=${p.bytes}`),
    browserManagedNonHttp: rec.browserManagedNonHttp,
    unmatchedPageEvents: rec.unmatchedPageEvents,
    unmatchedServerRequests: rec.unmatchedServerRequests,
    statusMismatches: rec.statusMismatches.length,
    allHttpEventsClassified: rec.allHttpEventsClassified,
    oneToOneHttpMappingComplete: rec.oneToOneHttpMappingComplete,
    bodyReadEvidenceComplete: rec.bodyReadEvidenceComplete,
    overallReconciliationComplete: rec.overallReconciliationComplete,
    bodyOkMissingApplicableHttp: rec.bodyOkMissing,
    note: rec.note,
  };
  reconciliationDetail.runs['warm-revisit'] = rec;
  out.warm.windowNote = 'server window starts at warm-start boundary; page events span prime+warm (see per-visit breakdown in traffic-warm.json)';
}

out.consistency = {
  coldTotals: out.cold.map((c) => c.totalResponseBodyBytes),
  identical: out.cold[0].totalResponseBodyBytes === out.cold[1].totalResponseBodyBytes && out.cold[1].totalResponseBodyBytes === out.cold[2].totalResponseBodyBytes,
  coldRequests: out.cold.map((c) => c.requests),
  warmRequests: out.warm.requests,
  warmBytes: out.warm.totalResponseBodyBytes,
};

out.billingInputs = {
  perColdVisit: {
    requests: out.cold[0].requests,
    getRequests: out.cold[0].getRequests,
    headRequests: out.cold[0].headRequests,
    responseBodyBytes: out.cold[0].totalResponseBodyBytes,
    streamChargeableBytes: out.cold[0].streamChargeableBytes,
  },
  perWarmRevisit: { requests: out.warm.requests, responseBodyBytes: out.warm.totalResponseBodyBytes },
  streamingRule: 'chargeable_i = max(0, responseBodyBytes_i - 6MiB) summed per individual response (never on page totals)',
  onlyResponseOver6MiB: 'eng.traineddata.gz (10923060 - 6291456 = 4631604 chargeable bytes); all others < 6MiB => 0',
  headerBytesNote: 'HTTP header bytes are NOT measured and NOT included; only response bodies count toward billed transfer/streaming here.',
};

fs.writeFileSync('e2e/tmp/final-traffic-measurement.json', JSON.stringify(out, null, 2));
fs.writeFileSync('e2e/tmp/final-page-server-reconciliation.json', JSON.stringify(reconciliationDetail, null, 2));
console.log('cold totals:', out.consistency.coldTotals.join(', '), 'identical=' + out.consistency.identical);
console.log('cold reqs:', out.consistency.coldRequests.join(', '), 'warm reqs/bytes:', out.warm.requests, out.warm.totalResponseBodyBytes);
for (const [k, v] of Object.entries(reconciliationDetail.runs)) {
  console.log(`${k}: page=${v.pageEventCount} server=${v.serverRequestCount} matched=${v.matchedCount} sameTupleExtra=${v.additionalSameTupleBrowserEvents.length} blob=${v.blobResponses.length} data=${v.dataResponses.length} unmatchedPage=${v.unmatchedBrowserHttp.length} unmatchedServer=${v.unmatchedServerHttp.length} statusMismatch=${v.statusMismatches.length} allClassified=${v.allHttpEventsClassified} oneToOne=${v.oneToOneHttpMappingComplete} bodyRead=${v.bodyReadEvidenceComplete} overall=${v.overallReconciliationComplete}`);
}
