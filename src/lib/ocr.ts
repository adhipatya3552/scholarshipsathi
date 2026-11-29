// Local-first OCR. All worker/core/lang assets served from same origin (/tesseract/*).
// No CDN. Manual entry is primary. Per-document results, never auto-insert.
// tesseract.js 7.0.0 verified: createWorker(langs, oem, {workerPath, langPath, corePath}).

export type DocCategory =
  | 'income'
  | 'caste'
  | 'bank'
  | 'rank'
  | 'fee'
  | 'other';

export interface DocRecord {
  id: string;
  category: DocCategory;
  fileName: string;
  kind: 'image' | 'pdf' | 'manual';
  ocrText: string;
  confidence: number | null;
  status: 'pending' | 'reading' | 'done' | 'empty' | 'failed' | 'pdf-text' | 'pdf-scanned';
  error: string;
  objectUrl: string | null;
  confirmedName: string;
  confirmedDob: string;
  confirmedAmount: string;
  confirmedCategory: string;
  confirmed: boolean;
}

export interface OcrAvailability {
  worker: boolean;
  core: boolean;
  eng: boolean;
  hin: boolean;
  pdfWorker: boolean;
  allLocal: boolean;
  detailEn: string;
  detailHi: string;
}

let workerPromise: Promise<any> | null = null;
let availabilityCache: OcrAvailability | null = null;

async function headOk(path: string): Promise<boolean> {
  try {
    const r = await fetch(path, { method: 'HEAD' });
    return r.ok;
  } catch {
    return false;
  }
}

export async function checkLocalAssets(): Promise<OcrAvailability> {
  if (availabilityCache) return availabilityCache;
  const [worker, core, eng, hin, pdfWorker] = await Promise.all([
    headOk('/tesseract/worker.min.js'),
    headOk('/tesseract/tesseract-core-simd-lstm.wasm.js'),
    headOk('/tesseract/eng.traineddata.gz'),
    headOk('/tesseract/hin.traineddata.gz'),
    headOk('/pdf/pdf.worker.min.mjs'),
  ]);
  const allLocal = worker && core && eng && hin;
  availabilityCache = {
    worker, core, eng, hin, pdfWorker, allLocal,
    detailEn: allLocal
      ? 'Local OCR assets present (same origin).'
      : `Local OCR incomplete — worker:${worker} core:${core} eng:${eng} hin:${hin}. Manual entry remains fully available.`,
    detailHi: allLocal
      ? 'लोकल OCR एसेट उपलब्ध (same origin)।'
      : 'लोकल OCR अधूरा — मैनुअल जारी रखें।',
  };
  return availabilityCache;
}

async function getWorker(langs: string[]) {
  if (!workerPromise) {
    const { createWorker } = await import('tesseract.js');
    // Strictly local paths. Never CDN.
    const p = createWorker(langs as any, 1, {
      workerPath: '/tesseract/worker.min.js',
      langPath: '/tesseract',
      corePath: '/tesseract',
      cacheMethod: 'write',
      gzip: true,
    } as any);
    workerPromise = p;
    // A failed start must not be cached forever: clear it so the next file can retry.
    p.catch(() => {
      if (workerPromise === p) workerPromise = null;
    });
  }
  return workerPromise;
}

export function terminateOcr() {
  if (workerPromise) {
    workerPromise.then((w: any) => w?.terminate?.().catch(() => {})).catch(() => {});
    workerPromise = null;
  }
}

export async function ocrImageFile(file: File, langs: string[] = ['eng', 'hin']): Promise<{ text: string; confidence: number }> {
  const avail = await checkLocalAssets();
  if (!avail.allLocal) throw new Error('Local OCR assets missing — use manual entry.');
  const worker: any = await getWorker(langs);
  const ret = await worker.recognize(file);
  return { text: ret?.data?.text ?? '', confidence: typeof ret?.data?.confidence === 'number' ? Math.round(ret.data.confidence) : 0 };
}

export async function extractPdfTextLocal(file: File, maxPages = 2): Promise<{ text: string; scanned: boolean }> {
  const pdfjs: any = await import('pdfjs-dist');
  try {
    if (pdfjs.GlobalWorkerOptions) {
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf/pdf.worker.min.mjs';
    }
  } catch { /* keep local default */ }
  const buf = await file.arrayBuffer();
  // pdf.js 6.5.438 lifecycle: keep the loading task; destroy it exactly once
  // at the end (PDFDocumentLoadingTask.destroy aborts transport + worker).
  // PDFDocumentProxy has no destroy(); pages are released via page.cleanup().
  // isEvalSupported:false keeps pdf.js compatible with the strict Content-Security-Policy.
  const loadingTask = pdfjs.getDocument({ data: buf, useSystemFonts: true, isEvalSupported: false });
  const doc = await loadingTask.promise;
  let out = '';
  try {
    const n = Math.min(doc.numPages, maxPages);
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const strs = (tc.items || []).map((it: any) => it.str).join(' ');
      out += `\n--- page ${i} ---\n` + strs;
      try {
        const pg = page as any;
        if (pg && typeof pg.cleanup === 'function') pg.cleanup();
      } catch { /* best-effort per-page release */ }
    }
  } finally {
    // Single teardown: destroy the loading task exactly once.
    try {
      if (loadingTask && typeof loadingTask.destroy === 'function') await loadingTask.destroy();
    } catch { /* best-effort teardown */ }
  }
  const text = out.trim();
  // Heuristic: <20 chars => scanned image-only PDF, no text layer
  return { text, scanned: text.replace(/[^A-Za-z0-9\u0900-\u097F]/g, '').length < 20 };
}

export function suggestNameCandidates(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  for (const l of lines.slice(0, 15)) {
    // "Student Name: Rohan Verma" -> suggest only the value, never the field label.
    const value = l.includes(':') ? l.slice(l.lastIndexOf(':') + 1) : l;
    const clean = value.replace(/[^A-Za-z\u0900-\u097F .]/g, '').replace(/\s+/g, ' ').trim();
    if (clean.split(/\s+/).length >= 2 && clean.length <= 42 && /[A-Za-z\u0900-\u097F]/.test(clean)) {
      if (!out.includes(clean)) out.push(clean);
      if (out.length >= 3) break;
    }
  }
  return out;
}

export function makeDocId(): string {
  return `doc-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}
