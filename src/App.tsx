import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  APPLICATION_DEADLINE,
  deadlinePhase,
  GUIDELINE_URL,
  INSTITUTION_POLICY_NOTE_EN,
  INSTITUTION_POLICY_NOTE_HI,
  NSP_ALL_SCHOLARSHIPS_URL,
  REQUIRED_UPLOADS,
  SCHEME_AY,
  SLOT_LIST_URL,
} from './lib/scheme';
import { emptyInput, getDocCategoryIssues, getDocDobIssues, getDocIncomeIssues, getDocNameIssues, summarize, validate, type StudentInput } from './lib/validate';
import { t, type Lang } from './lib/i18n';
import { downloadEnglishPdf } from './lib/report';
import {
  checkLocalAssets,
  extractPdfTextLocal,
  makeDocId,
  ocrImageFile,
  suggestNameCandidates,
  terminateOcr,
  type DocCategory,
  type DocRecord,
  type OcrAvailability,
} from './lib/ocr';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  );
}

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100';
const smallInputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100';

const DOC_CATS: Array<{ key: DocCategory; en: string; hi: string }> = [
  { key: 'income', en: 'Income certificate', hi: 'आय प्रमाणपत्र' },
  { key: 'caste', en: 'Caste certificate', hi: 'जाति प्रमाणपत्र' },
  { key: 'bank', en: 'Bank details / passbook', hi: 'बैंक विवरण' },
  { key: 'rank', en: 'Admission rank card (Fresh)', hi: 'रैंक कार्ड (नवीन)' },
  { key: 'fee', en: 'Fee receipt / structure', hi: 'फीस रसीद' },
  { key: 'other', en: 'Other declaration', hi: 'अन्य घोषणा' },
];

const STATUS_LABEL: Record<DocRecord['status'], { en: string; hi: string }> = {
  pending: { en: 'pending', hi: 'लंबित' },
  reading: { en: 'reading…', hi: 'पढ़ रहे…' },
  done: { en: 'OCR done — confirm below', hi: 'OCR पूर्ण — नीचे पुष्टि करें' },
  empty: { en: 'empty — fill manually', hi: 'खाली — मैनुअल भरें' },
  failed: { en: 'failed — fill manually', hi: 'असफल — मैनुअल भरें' },
  'pdf-text': { en: 'PDF text extracted — confirm below', hi: 'PDF टेक्स्ट मिला — नीचे पुष्टि करें' },
  'pdf-scanned': { en: 'scanned PDF — no text layer, fill manually', hi: 'स्कैन PDF — टेक्स्ट लेयर नहीं, मैनुअल भरें' },
};

export default function App() {
  const [lang, setLang] = useState<Lang>('en');
  const [form, setForm] = useState<StudentInput>(emptyInput);
  const [checked, setChecked] = useState(false);
  const [docs, setDocs] = useState<DocRecord[]>([]);
  const [cat, setCat] = useState<DocCategory>('income');
  const [busy, setBusy] = useState(false);
  const [docError, setDocError] = useState('');
  const [avail, setAvail] = useState<OcrAvailability | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const docsRef = useRef<DocRecord[]>([]);
  docsRef.current = docs;

  const catLabel = (c: DocCategory) => {
    const found = DOC_CATS.find((x) => x.key === c);
    return found ? (lang === 'hi' ? found.hi : found.en) : c;
  };

  const docIssues = useMemo(() => {
    if (!checked) return [];
    const conf = docs.filter((d) => d.confirmed);
    return [
      ...getDocNameIssues(conf.map((d) => ({ category: catLabel(d.category), name: d.confirmedName }))),
      ...getDocDobIssues(conf.map((d) => ({ category: catLabel(d.category), dob: d.confirmedDob }))),
      // Annual family income is compared ONLY against confirmed income-certificate
      // amounts. Fee receipts keep their own records and never enter this comparison.
      ...getDocIncomeIssues(form.annualIncome, conf.filter((d) => d.category === 'income').map((d) => ({ category: catLabel(d.category), amount: d.confirmedAmount }))),
      ...getDocCategoryIssues(form.category, conf.filter((d) => d.category === 'caste').map((d) => ({ category: catLabel(d.category), cat: d.confirmedCategory }))),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, docs, form.annualIncome, form.category, lang]);

  const baseIssues = useMemo(() => (checked ? validate(form) : []), [checked, form]);
  // Most urgent first: must-fix, then review, then notes, then passes (stable within each group).
  const issues = useMemo(() => {
    const rank = { error: 0, warning: 1, info: 2, pass: 3 } as const;
    return [...baseIssues, ...docIssues].map((it, i) => ({ it, i })).sort((a, b) => rank[a.it.severity] - rank[b.it.severity] || a.i - b.i).map((x) => x.it);
  }, [baseIssues, docIssues]);
  const sum = useMemo(() => summarize(issues), [issues]);
  const phase = deadlinePhase();
  const reportRef = useRef<HTMLElement>(null);
  const sevLabel = { error: t(lang, 'sevError'), warning: t(lang, 'sevWarning'), info: t(lang, 'sevInfo'), pass: t(lang, 'sevPass') } as const;

  function runCheck() {
    setChecked(true);
    // Bring the report into view (it sits below the form, off-screen on phones).
    requestAnimationFrame(() => reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  function printHindi() {
    const prev = lang;
    flushSync(() => setLang('hi'));
    window.print();
    setLang(prev);
  }

  function downloadPdf() {
    downloadEnglishPdf(issues, 'student').catch((e) => {
      setDocError(lang === 'hi' ? `PDF नहीं बन सका: ${String(e?.message ?? e)}` : `Could not create PDF: ${String(e?.message ?? e)}`);
    });
  }

  useEffect(() => {
    checkLocalAssets().then(setAvail).catch(() => {});
  }, []);

  useEffect(() => {
    const onUnload = () => {
      docsRef.current.forEach((d) => d.objectUrl && URL.revokeObjectURL(d.objectUrl));
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      docsRef.current.forEach((d) => d.objectUrl && URL.revokeObjectURL(d.objectUrl));
    };
  }, []);

  // Once checked, the report stays visible and updates live as the student edits.
  const set = (k: keyof StudentInput, v: any) => {
    setForm((f) => ({ ...f, [k]: v }));
  };

  function clearAll() {
    terminateOcr();
    docsRef.current.forEach((d) => d.objectUrl && URL.revokeObjectURL(d.objectUrl));
    setDocs([]);
    setForm(emptyInput);
    setChecked(false);
    setDocError('');
    if (fileRef.current) fileRef.current.value = '';
  }

  function loadDemoFail() {
    setChecked(false);
    setDocs([]);
    setForm({
      ...emptyInput,
      applicationType: 'FRESH',
      category: 'OBC',
      annualIncome: '2,80,000',
      institution: 'Sample College - VERIFY in official list',
      courseLevel: 'UG',
      isFullTime: true,
      hasIncomeCert: true,
      hasCasteCert: false,
      hasBankProof: true,
      hasRankCard: false,
      hasFeeProof: true,
      hasPrevYearProof: false,
      hasOtr: false,
      hasSiblingAffidavit: false,
      siblingBenefitCount: '1',
      otherMeritScheme: false,
    });
  }

  function loadDemoPass() {
    setChecked(false);
    setDocs([]);
    setForm({
      ...emptyInput,
      applicationType: 'RENEWAL',
      category: 'EBC',
      annualIncome: '1,80,000',
      institution: 'Sample College - VERIFY in official list',
      courseLevel: 'UG',
      isFullTime: true,
      hasIncomeCert: true,
      hasCasteCert: true,
      hasBankProof: true,
      hasRankCard: false,
      hasFeeProof: true,
      hasPrevYearProof: true,
      hasOtr: true,
      hasSiblingAffidavit: true,
      siblingBenefitCount: '0',
      otherMeritScheme: false,
    });
  }

  function updateDoc(id: string, patch: Partial<DocRecord>) {
    setDocs((ds) => ds.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  function addManualDoc() {
    const rec: DocRecord = {
      id: makeDocId(),
      category: cat,
      fileName: lang === 'hi' ? 'मैनुअल प्रविष्टि (कोई फाइल नहीं)' : 'Manual entry (no file)',
      kind: 'manual',
      ocrText: '',
      confidence: null,
      status: 'empty',
      error: '',
      objectUrl: null,
      confirmedName: '',
      confirmedDob: '',
      confirmedAmount: '',
      confirmedCategory: '',
      confirmed: false,
    };
    setDocs((d) => [...d, rec]);
  }

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setDocError('');
    // One document at a time: reject multi-file batches explicitly, never partially process.
    if (files.length > 1) {
      setDocError(lang === 'hi' ? 'एक बार में केवल एक दस्तावेज चुनें।' : 'Select only one document at a time.');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setBusy(true);
    // One document at a time: the selected category applies to this single file.
    const f = Array.from(files)[0];
    const id = makeDocId();
    const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
    const rec: DocRecord = {
      id,
      category: cat,
      fileName: f.name,
      kind: isPdf ? 'pdf' : 'image',
      ocrText: '',
      confidence: null,
      status: 'reading',
      error: '',
      objectUrl: !isPdf ? URL.createObjectURL(f) : null,
      confirmedName: '',
      confirmedDob: '',
      confirmedAmount: '',
      confirmedCategory: '',
      confirmed: false,
    };
    setDocs((d) => [...d, rec]);
    try {
      const availNow = avail ?? (await checkLocalAssets());
      setAvail(availNow);
      if (isPdf) {
        const { text, scanned } = await extractPdfTextLocal(f, 2);
        setDocs((ds) =>
          ds.map((d) =>
            d.id === id
              ? { ...d, ocrText: text.slice(0, 3000), status: scanned ? 'pdf-scanned' : text ? 'pdf-text' : 'empty', error: scanned ? (lang === 'hi' ? 'स्कैन PDF: टेक्स्ट लेयर नहीं। मैनुअल भरें।' : 'Scanned PDF: no text layer. Fill manually.') : '' }
              : d
          )
        );
      } else if (!availNow.allLocal) {
        setDocs((ds) => ds.map((d) => (d.id === id ? { ...d, status: 'failed', error: lang === 'hi' ? 'लोकल OCR एसेट गायब। मैनुअल पूरी तरह उपलब्ध।' : 'Local OCR assets missing. Manual fully available.' } : d)));
      } else {
        const r = await ocrImageFile(f, ['eng', 'hin']);
        setDocs((ds) =>
          ds.map((d) =>
            d.id === id
              ? { ...d, ocrText: r.text.slice(0, 3000), confidence: r.confidence, status: r.text.trim() ? 'done' : 'empty', error: r.text.trim() ? '' : (lang === 'hi' ? 'टेक्स्ट नहीं मिला। मैनुअल भरें।' : 'No text found. Fill manually.') }
              : d
          )
        );
      }
    } catch (e: any) {
      setDocs((ds) => ds.map((d) => (d.id === id ? { ...d, status: 'failed', error: String(e?.message ?? e) } : d)));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-700 font-bold text-white">SS</div>
          <div className="mr-auto">
            <h1 className="text-lg font-bold leading-tight">{t(lang, 'appTitle')} <span className="ml-1 rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{t(lang, 'team')}</span></h1>
            <p className="text-xs text-slate-500">{t(lang, 'tagline')} · {t(lang, 'schemeName')}</p>
          </div>
          <div className="no-print flex items-center gap-2">
            <span className={`text-xs ${phase === 'open' ? 'text-slate-500' : 'font-semibold text-amber-700'}`}>
              {t(lang, phase === 'open' ? 'deadline' : phase === 'institute' ? 'deadlineInstitute' : 'deadlineClosed')}
            </span>
            <button onClick={() => setLang(lang === 'en' ? 'hi' : 'en')} className="rounded-full border border-slate-300 px-3 py-1 text-sm font-semibold hover:bg-slate-50" aria-label="Language toggle">
              {lang === 'en' ? 'हिंदी' : 'English'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 py-6">
        <section className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-700 to-indigo-900 p-5 text-white">
          <p className="text-xs uppercase tracking-widest text-indigo-200">IIT Bombay Techfest · Campus to Cloud · AWS</p>
          <h2 className="mt-1 text-xl font-bold">{lang === 'hi' ? 'टॉप क्लास कॉलेज (OBC/EBC/DNT) — पात्रता प्री-फ्लाइट' : 'Top Class College (OBC/EBC/DNT) — eligibility pre-flight'}</h2>
          <p className="mt-1 text-sm text-indigo-100">
            {phase === 'open'
              ? lang === 'hi' ? `AY ${SCHEME_AY} · आय सीमा Rs 2.50 लाख · OTR + 30-11-2026 तक आवेदन` : `AY ${SCHEME_AY} · Income cap Rs 2.50 lakh · OTR + apply by ${APPLICATION_DEADLINE}`
              : lang === 'hi' ? `AY ${SCHEME_AY} · आय सीमा Rs 2.50 लाख · छात्र आवेदन 30-11-2026 को बंद — अगली अवधि की तैयारी करें` : `AY ${SCHEME_AY} · Income cap Rs 2.50 lakh · student window closed ${APPLICATION_DEADLINE} — get ready for the next cycle`}
          </p>
          <p className="mt-1 text-xs text-indigo-200">Guideline as amended 2023-24, active spec for 2026-27. Not a new 2026-27 reprint.</p>
          <div className="no-print mt-3 flex flex-wrap gap-2 text-xs">
            <a className="rounded-full bg-white/15 px-3 py-1.5 underline hover:bg-white/25" href={NSP_ALL_SCHOLARSHIPS_URL} target="_blank" rel="noreferrer">NSP All Scholarships (2026-27 dates)</a>
            <a className="rounded-full bg-white/15 px-3 py-1.5 underline hover:bg-white/25" href={GUIDELINE_URL} target="_blank" rel="noreferrer">Official guideline PDF</a>
            <a className="rounded-full bg-white/15 px-3 py-1.5 underline hover:bg-white/25" href={SLOT_LIST_URL} target="_blank" rel="noreferrer">2026-27 institution / slot list</a>
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="font-bold">{t(lang, 'step1')}</h3>
            <p className="mt-1 text-xs text-slate-500">{t(lang, 'privacyNote')}</p>

            <div className="mt-4">
              <Field label={t(lang, 'appType')}>
                <select className={inputCls} value={form.applicationType} onChange={(e) => set('applicationType', e.target.value)}>
                  <option value="">--</option>
                  <option value="FRESH">{t(lang, 'fresh')}</option>
                  <option value="RENEWAL">{t(lang, 'renewal')}</option>
                </select>
              </Field>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label={t(lang, 'category')}>
                <select className={inputCls} value={form.category} onChange={(e) => set('category', e.target.value)}>
                  <option value="">--</option>
                  <option value="OBC">OBC</option>
                  <option value="EBC">EBC</option>
                  <option value="DNT">DNT</option>
                  <option value="OTHER">Other</option>
                </select>
              </Field>
              <Field label={t(lang, 'income')}>
                <input className={inputCls} inputMode="numeric" value={form.annualIncome} onChange={(e) => set('annualIncome', e.target.value)} placeholder="2,50,000" autoComplete="off" />
              </Field>
              <div className="sm:col-span-2">
                <Field label={t(lang, 'college')}>
                  <input className={inputCls} value={form.institution} onChange={(e) => set('institution', e.target.value)} placeholder={lang === 'hi' ? 'पूरा नाम ठीक-ठीक लिखें' : 'Type full name exactly'} autoComplete="off" />
                </Field>
                <p className="mt-1 text-xs text-amber-700">{lang === 'hi' ? INSTITUTION_POLICY_NOTE_HI : INSTITUTION_POLICY_NOTE_EN}</p>
              </div>
              <Field label={t(lang, 'course')}>
                <select className={inputCls} value={form.courseLevel} onChange={(e) => set('courseLevel', e.target.value)}>
                  <option value="">--</option>
                  <option value="UG">UG</option>
                  <option value="PG">PG</option>
                  <option value="DIPLOMA">Diploma</option>
                  <option value="BELOW12">Below Class XII</option>
                </select>
              </Field>
              <Field label={t(lang, 'siblings')}>
                <select className={inputCls} value={form.siblingBenefitCount} onChange={(e) => set('siblingBenefitCount', e.target.value)}>
                  <option value="">--</option>
                  <option value="0">0</option>
                  <option value="1">1</option>
                  <option value="2PLUS">2 or more</option>
                </select>
              </Field>
            </div>

            <div className="mt-4 grid gap-2 text-sm">
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <input type="checkbox" checked={form.isFullTime} onChange={(e) => set('isFullTime', e.target.checked)} />
                <span>{t(lang, 'fullTime')}</span>
              </label>
              {[
                ['hasIncomeCert', REQUIRED_UPLOADS[0]],
                ['hasCasteCert', REQUIRED_UPLOADS[1]],
                ['hasBankProof', REQUIRED_UPLOADS[2]],
                ...(form.applicationType === 'FRESH' ? [['hasRankCard', REQUIRED_UPLOADS[3]] as any] : []),
                ['hasFeeProof', REQUIRED_UPLOADS[4]],
              ].map(([k, meta]: any) => (
                <label key={k} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                  <input type="checkbox" checked={(form as any)[k]} onChange={(e) => set(k, e.target.checked)} />
                  <span>{lang === 'hi' ? meta.hi : meta.en} <span className="text-xs text-slate-400">[{meta.kind}]</span></span>
                </label>
              ))}
              {form.applicationType === 'RENEWAL' && (
                <label className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2">
                  <input type="checkbox" checked={form.hasPrevYearProof} onChange={(e) => set('hasPrevYearProof', e.target.checked)} />
                  <span>{t(lang, 'renewalProof')}</span>
                </label>
              )}
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <input type="checkbox" checked={form.hasOtr} onChange={(e) => set('hasOtr', e.target.checked)} />
                <span>{t(lang, 'otr')}</span>
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <input type="checkbox" checked={form.hasSiblingAffidavit} onChange={(e) => set('hasSiblingAffidavit', e.target.checked)} />
                <span>{t(lang, 'affidavit')}</span>
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <input type="checkbox" checked={form.otherMeritScheme} onChange={(e) => set('otherMeritScheme', e.target.checked)} />
                <span>{t(lang, 'otherMerit')}</span>
              </label>
            </div>
            <p className="mt-2 text-xs text-slate-500">{t(lang, 'privacyLine2')}</p>

            <div className="no-print mt-4 flex flex-wrap gap-2">
              <button onClick={runCheck} className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-800">
                {t(lang, 'checkBtn')}
              </button>
              <button onClick={loadDemoFail} className="rounded-xl bg-amber-100 border border-amber-300 px-4 py-2.5 text-sm font-semibold text-amber-900 hover:bg-amber-200">
                {t(lang, 'demoFail')}
              </button>
              <button onClick={loadDemoPass} className="rounded-xl bg-emerald-100 border border-emerald-300 px-4 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-200">
                {t(lang, 'demoPass')}
              </button>
              <button onClick={clearAll} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50">
                {t(lang, 'clearBtn')}
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="font-bold">{t(lang, 'step2')}</h3>
            <p className="mt-1 text-xs text-slate-500">{t(lang, 'ocrHint')}</p>
            <p className="mt-1 text-xs text-slate-500">
              {avail ? (avail.allLocal ? t(lang, 'localOk') : t(lang, 'localMissing')) : t(lang, 'checkingAssets')}
            </p>
            <div className="mt-3 flex gap-2">
              <select className={inputCls} value={cat} onChange={(e) => setCat(e.target.value as DocCategory)} aria-label={lang === 'hi' ? 'अपलोड हेतु दस्तावेज श्रेणी चुनें' : 'Choose upload document category'}>
                {DOC_CATS.map((c) => (
                  <option key={c.key} value={c.key}>{lang === 'hi' ? c.hi : c.en}</option>
                ))}
              </select>
            </div>
            <div className="no-print mt-2 flex flex-wrap gap-2">
              <label className={`rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold ${busy ? 'cursor-wait opacity-50' : 'cursor-pointer hover:bg-slate-50'}`}>
                {lang === 'hi' ? 'एक दस्तावेज चुनें (इस श्रेणी हेतु)' : 'Choose one document (for this category)'}
                <input ref={fileRef} type="file" accept="image/*,application/pdf" disabled={busy} onChange={(e) => onFiles(e.target.files)} className="hidden" />
              </label>
              <button onClick={addManualDoc} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">
                {t(lang, 'addManual')}
              </button>
            </div>
            {busy && <p className="mt-2 text-sm text-indigo-700">{t(lang, 'readingLocal')}</p>}
            {docError && <p className="mt-2 rounded-lg bg-amber-50 border border-amber-200 p-2 text-xs text-amber-800">{docError}</p>}
            <div className="mt-3 space-y-3">
              {docs.map((d) => {
                const cands = d.ocrText ? suggestNameCandidates(d.ocrText) : [];
                return (
                  <div key={d.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <select
                        className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs text-white"
                        value={d.category}
                        onChange={(e) => updateDoc(d.id, { category: e.target.value as DocCategory })}
                        aria-label={lang === 'hi' ? 'दस्तावेज श्रेणी' : 'Document category'}
                      >
                        {DOC_CATS.map((c) => (
                          <option key={c.key} value={c.key}>{lang === 'hi' ? c.hi : c.en}</option>
                        ))}
                      </select>
                      <span className="font-semibold">{d.fileName}</span>
                      <span className="text-slate-500">{lang === 'hi' ? STATUS_LABEL[d.status].hi : STATUS_LABEL[d.status].en}{d.confidence !== null ? ` · ${d.confidence}%` : ''}</span>
                    </div>
                    {d.objectUrl && <img src={d.objectUrl} alt={`${d.category} preview`} className="mt-2 h-20 w-full rounded-lg border object-cover" />}
                    {d.error && <p className="mt-2 text-xs text-amber-800">{d.error}</p>}
                    {d.ocrText && <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-xs text-slate-700">{d.ocrText}</pre>}
                    {cands.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {cands.map((c, i) => (
                          <span key={i} className="flex items-center gap-1 rounded-full border border-slate-300 px-2 py-1 text-xs">
                            {c}
                            <button className="underline" onClick={() => updateDoc(d.id, { confirmedName: c })}>{t(lang, 'useSuggestion')}</button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-2 grid gap-2">
                      <input className={smallInputCls} value={d.confirmedName} onChange={(e) => updateDoc(d.id, { confirmedName: e.target.value, confirmed: false })} placeholder={t(lang, 'confName')} />
                      <input className={smallInputCls} value={d.confirmedDob} onChange={(e) => updateDoc(d.id, { confirmedDob: e.target.value, confirmed: false })} placeholder={t(lang, 'confDob')} />
                      {(d.category === 'income' || d.category === 'fee') && (
                        <input className={smallInputCls} value={d.confirmedAmount} onChange={(e) => updateDoc(d.id, { confirmedAmount: e.target.value, confirmed: false })} placeholder={t(lang, 'confAmount')} />
                      )}
                      {d.category === 'caste' && (
                        <select className={smallInputCls} value={d.confirmedCategory} onChange={(e) => updateDoc(d.id, { confirmedCategory: e.target.value, confirmed: false })} aria-label={t(lang, 'confCat')}>
                          <option value="">--</option>
                          <option value="OBC">OBC</option>
                          <option value="EBC">EBC</option>
                          <option value="DNT">DNT</option>
                        </select>
                      )}
                      <label className="flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={d.confirmed} onChange={(e) => updateDoc(d.id, { confirmed: e.target.checked })} />
                        {t(lang, 'confirmedCheck')}
                      </label>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{t(lang, 'confirmHint')}</p>
                  </div>
                );
              })}
              {docs.length === 0 && <p className="text-xs text-slate-400">{t(lang, 'noDocs')}</p>}
            </div>
          </section>
        </div>

        <section ref={reportRef} className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="font-bold">{t(lang, 'step3')}</h3>
            {checked && (
              <div className="flex gap-2 text-xs font-bold">
                <span className="rounded-full bg-red-100 px-3 py-1 text-red-800">{t(lang, 'errors')}: {sum.errors}</span>
                <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">{t(lang, 'warnings')}: {sum.warnings}</span>
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">{t(lang, 'passes')}: {sum.passes}</span>
              </div>
            )}
            {checked && (
              <div className="no-print ml-auto flex gap-2">
                <button onClick={downloadPdf} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700">
                  {t(lang, 'downloadEn')}
                </button>
                <button onClick={printHindi} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold hover:bg-slate-50">
                  {t(lang, 'printHi')}
                </button>
              </div>
            )}
          </div>

          {!checked && <p className="mt-2 text-sm text-slate-500">{t(lang, 'fillPrompt')}</p>}

          {checked && (
            <div
              role="status"
              className={`mt-4 rounded-xl border-2 p-4 text-base font-bold ${sum.errors > 0 ? 'border-red-300 bg-red-50 text-red-800' : sum.warnings > 0 ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-emerald-300 bg-emerald-50 text-emerald-800'}`}
            >
              {sum.errors > 0 ? `${t(lang, 'verdictNotReady')} (${sum.errors})` : sum.warnings > 0 ? `${t(lang, 'verdictReview')} (${sum.warnings})` : t(lang, 'verdictReady')}
            </div>
          )}

          {checked && (
            <div className="mt-4 space-y-3">
              {issues.map((it, idx) => (
                <article key={idx} className={`rounded-xl border p-4 ${it.severity === 'error' ? 'border-red-200 bg-red-50' : it.severity === 'warning' ? 'border-amber-200 bg-amber-50' : it.severity === 'info' ? 'border-sky-200 bg-sky-50' : 'border-emerald-200 bg-emerald-50'}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${it.severity === 'error' ? 'bg-red-700 text-white' : it.severity === 'warning' ? 'bg-amber-600 text-white' : it.severity === 'info' ? 'bg-sky-700 text-white' : 'bg-emerald-700 text-white'}`}>
                      {sevLabel[it.severity]}
                    </span>
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs text-white">{it.ruleId}</span>
                    <h4 className="font-bold">{lang === 'hi' ? it.whatHi : it.whatEn}</h4>
                  </div>
                  <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                    <div><dt className="font-semibold text-slate-500">{lang === 'hi' ? 'संबंधित फील्ड' : 'Fields involved'}</dt><dd>{lang === 'hi' ? it.fieldsHi : it.fieldsEn}</dd></div>
                    <div><dt className="font-semibold text-slate-500">{lang === 'hi' ? 'क्यों जरूरी' : 'Why it matters'}</dt><dd>{lang === 'hi' ? it.whyHi : it.whyEn}</dd></div>
                  </dl>
                  <p className="mt-2 text-sm"><span className="font-semibold">{lang === 'hi' ? 'अगला कदम: ' : 'Next step: '}</span>{lang === 'hi' ? it.nextHi : it.nextEn}</p>
                  <p className="mt-1 text-xs text-slate-500">{t(lang, 'source')}: {it.section} · <a className="underline" href={it.sourceUrl} target="_blank" rel="noreferrer">{it.sourceUrl}</a></p>
                </article>
              ))}
            </div>
          )}
        </section>

        <footer className="pb-10 text-center text-xs text-slate-400">
          ScholarshipSathi · {t(lang, 'team')} · {t(lang, 'tagline')} · {lang === 'hi' ? 'AWS पर चलता है · आपके दस्तावेज ब्राउज़र से बाहर नहीं जाते' : 'Runs on AWS · your documents never leave your browser'}
        </footer>
      </main>
    </div>
  );
}
