// Deterministic validation engine - no AI, no network, no storage.
// Guideline: PM YASASVI Top Class College OBC/EBC/DNT, as amended 2023-24, active spec for 2026-27.
// Name mismatch = REVIEW warning only. DOB mismatch = REVIEW warning only, no authority claim.

import { RULES, deadlinePhase } from './scheme';

export type ApplicationType = '' | 'FRESH' | 'RENEWAL';

export interface StudentInput {
  applicationType: ApplicationType;
  category: '' | 'OBC' | 'EBC' | 'DNT' | 'OTHER';
  annualIncome: string;
  institution: string;
  courseLevel: '' | 'UG' | 'PG' | 'DIPLOMA' | 'BELOW12';
  isFullTime: boolean;
  hasIncomeCert: boolean;
  hasCasteCert: boolean;
  hasBankProof: boolean;
  hasRankCard: boolean;
  hasFeeProof: boolean;
  hasPrevYearProof: boolean;
  hasOtr: boolean;
  hasSiblingAffidavit: boolean;
  siblingBenefitCount: '' | '0' | '1' | '2PLUS';
  otherMeritScheme: boolean;
}

export const emptyInput: StudentInput = {
  applicationType: '',
  category: '',
  annualIncome: '',
  institution: '',
  courseLevel: '',
  isFullTime: false,
  hasIncomeCert: false,
  hasCasteCert: false,
  hasBankProof: false,
  hasRankCard: false,
  hasFeeProof: false,
  hasPrevYearProof: false,
  hasOtr: false,
  hasSiblingAffidavit: false,
  siblingBenefitCount: '',
  otherMeritScheme: false,
};

export type Severity = 'error' | 'warning' | 'info' | 'pass';

export interface Issue {
  ruleId: string;
  severity: Severity;
  whatEn: string;
  whatHi: string;
  fieldsEn: string;
  fieldsHi: string;
  whyEn: string;
  whyHi: string;
  nextEn: string;
  nextHi: string;
  sourceUrl: string;
  section: string;
}

export function normName(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.\-_/|\\]/g, ' ')
    .replace(/[‘’'ʼ`´]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function nameSimilarity(a: string, b: string): number {
  const na = normName(a);
  const nb = normName(b);
  if (!na || !nb) return 0;
  const dist = levenshtein(na, nb);
  const maxLen = Math.max(na.length, nb.length);
  return maxLen === 0 ? 1 : 1 - dist / maxLen;
}

export function namesExactlyEqual(a: string, b: string): boolean {
  return normName(a) !== '' && normName(a) === normName(b);
}

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  if ([4, 6, 9, 11].includes(m)) return 30;
  return 31;
}

// Devanagari digits (०-९) are common when typing in Hindi; treat them as 0-9.
export function normalizeDigits(s: string): string {
  return s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

export function parseDateFlexible(s: string): string {
  const t = normalizeDigits(s).trim();
  if (!t) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const [ys, ms, ds] = t.split('-');
    const y = Number(ys);
    const m = Number(ms);
    const d = Number(ds);
    if (m < 1 || m > 12) return `INVALID:${t}`;
    if (d < 1 || d > daysInMonth(y, m)) return `INVALID:${t}`;
    return t;
  }
  // DD/MM/YYYY, DD-MM-YYYY or DD.MM.YYYY (the dotted form is common on Indian certificates)
  const m = t.match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/);
  if (m) {
    const dd = Number(m[1]);
    const mm = Number(m[3]);
    const yy = Number(m[4]);
    if (mm < 1 || mm > 12) return `INVALID:${t}`;
    if (dd < 1 || dd > daysInMonth(yy, mm)) return `INVALID:${t}`;
    return `${m[4]}-${m[3].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return `INVALID:${t}`;
}

export interface IncomeParse {
  ok: boolean;
  value: number | null;
  reasonEn: string;
  reasonHi: string;
}

// Strict: plain rupees or Indian/international comma-grouped rupees only.
// Accepted extras: Rs/INR/₹ prefix, the "/-" or "/- only" suffix printed on Indian
// certificates, Devanagari digits, and spaces between digit groups.
// Rejected: lakh/crore words, decimals, suffixes like L/k.
export function parseIncomeStrict(s: string): IncomeParse {
  const raw = normalizeDigits(s)
    .trim()
    .replace(/\s*only\.?$/i, '')
    .replace(/\s*\/\s*[-=]$/, '')
    .trim();
  if (!raw) return { ok: false, value: null, reasonEn: 'Empty', reasonHi: 'खाली' };
  const lower = raw.toLowerCase();
  if (/lakh|lac|crore|cr\b|l\b|k\b|[a-z]/.test(lower.replace(/^(rs\.?|inr|₹)\s*/i, ''))) {
    // Allow only Rs/INR/₹ prefix; any other letters => ambiguous
    const withoutPrefix = raw.replace(/^(rs\.?|inr|₹)\s*/i, '');
    if (/[a-zA-Z]/.test(withoutPrefix)) {
      return { ok: false, value: null, reasonEn: 'Ambiguous unit (lakh/words not accepted). Enter rupees digits only.', reasonHi: 'अस्पष्ट इकाई। केवल रुपये के अंक लिखें।' };
    }
  }
  const cleaned = raw.replace(/^(rs\.?|inr|₹)\s*/i, '').replace(/\s/g, '');
  if (/\./.test(cleaned)) {
    return { ok: false, value: null, reasonEn: 'Decimals/paise not accepted. Enter whole rupees.', reasonHi: 'दशमलव स्वीकार नहीं। पूर्ण रुपये लिखें।' };
  }
  if (!/^[0-9,]+$/.test(cleaned)) {
    return { ok: false, value: null, reasonEn: 'Digits and commas only.', reasonHi: 'केवल अंक और अल्पविराम।' };
  }
  if (cleaned.includes(',')) {
    const indian = /^\d{1,2}(,\d{2})*(,\d{3})$/;
    const intl = /^\d{1,3}(,\d{3})+$/;
    if (!indian.test(cleaned) && !intl.test(cleaned)) {
      return { ok: false, value: null, reasonEn: 'Comma grouping invalid. Use 2,50,000 or 250000.', reasonHi: 'अल्पविराम गलत। 2,50,000 या 250000 लिखें।' };
    }
  }
  const digits = cleaned.replace(/,/g, '');
  if (!/^[0-9]+$/.test(digits) || digits.length > 9) {
    return { ok: false, value: null, reasonEn: 'Invalid amount.', reasonHi: 'अमान्य राशि।' };
  }
  const v = Number(digits);
  if (!Number.isFinite(v)) return { ok: false, value: null, reasonEn: 'Invalid amount.', reasonHi: 'अमान्य राशि।' };
  return { ok: true, value: v, reasonEn: 'OK', reasonHi: 'ठीक' };
}

function ruleById(id: string) {
  return RULES.find((r) => r.id === id)!;
}

function issueFor(ruleId: string, severity: Severity, override: Partial<Issue>): Issue {
  const r = ruleById(ruleId);
  return {
    ruleId,
    severity,
    whatEn: r.titleEn,
    whatHi: r.titleHi,
    fieldsEn: '',
    fieldsHi: '',
    whyEn: r.descriptionEn,
    whyHi: r.descriptionHi,
    nextEn: r.correctionEn,
    nextHi: r.correctionHi,
    sourceUrl: r.sourceUrl,
    section: r.section,
    ...override,
  };
}

export function validate(input: StudentInput, now: number = Date.now()): Issue[] {
  const out: Issue[] = [];
  const phase = deadlinePhase(now);

  if (!input.applicationType) {
    out.push(
      issueFor('R5-RANK', 'error', {
        fieldsEn: 'Application type',
        fieldsHi: 'आवेदन प्रकार',
        whatEn: 'Select Fresh or Renewal — requirements differ',
        whatHi: 'नवीन या नवीनीकरण चुनें — आवश्यकताएं अलग हैं',
      })
    );
  }

  // R1 category
  if (!input.category) {
    out.push(issueFor('R1-CATEGORY', 'error', { fieldsEn: 'Category', fieldsHi: 'श्रेणी', whatEn: 'Category not selected', whatHi: 'श्रेणी नहीं चुनी' }));
  } else if (input.category === 'OTHER') {
    out.push(
      issueFor('R1-CATEGORY', 'error', {
        fieldsEn: 'Category = Other',
        fieldsHi: 'श्रेणी = अन्य',
        whatEn: 'Category is not OBC/EBC/DNT - not eligible for this scheme',
        whatHi: 'श्रेणी OBC/EBC/DNT नहीं है - इस योजना हेतु पात्र नहीं',
      })
    );
  } else if (!input.hasCasteCert) {
    out.push(
      issueFor('R1-CATEGORY', 'error', {
        fieldsEn: 'Caste certificate (upload) missing',
        fieldsHi: 'जाति प्रमाणपत्र (अपलोड) गायब',
        whatEn: 'OBC/EBC/DNT selected but caste certificate upload not marked',
        whatHi: 'श्रेणी चुनी पर जाति प्रमाणपत्र अपलोड चिह्नित नहीं',
      })
    );
  } else {
    out.push(
      issueFor('R1-CATEGORY', 'pass', {
        fieldsEn: `Category = ${input.category} + certificate upload marked`,
        fieldsHi: `श्रेणी = ${input.category}`,
        whatEn: 'Category + caste certificate upload presence OK (genuineness verified by institute)',
        whatHi: 'श्रेणी + प्रमाणपत्र अपलोड ठीक (प्रामाणिकता संस्थान जांचेगा)',
      })
    );
  }

  // R2 income - strict parser
  if (!input.hasIncomeCert) {
    out.push(
      issueFor('R2-INCOME', 'error', {
        fieldsEn: 'Income certificate (upload) missing',
        fieldsHi: 'आय प्रमाणपत्र (अपलोड) गायब',
        whatEn: 'Income certificate upload not marked - mandatory upload',
        whatHi: 'आय प्रमाणपत्र अपलोड चिह्नित नहीं - अनिवार्य',
      })
    );
  }
  const inc = parseIncomeStrict(input.annualIncome);
  if (!inc.ok || inc.value === null) {
    out.push(
      issueFor('R2-INCOME', 'error', {
        fieldsEn: 'Annual income',
        fieldsHi: 'वार्षिक आय',
        whatEn: `Annual income needs correction: ${inc.reasonEn}`,
        whatHi: `वार्षिक आय सुधारें: ${inc.reasonHi}`,
      })
    );
  } else if (inc.value > 250000) {
    out.push(
      issueFor('R2-INCOME', 'error', {
        fieldsEn: `Income Rs ${inc.value.toLocaleString('en-IN')}`,
        fieldsHi: `आय Rs ${inc.value.toLocaleString('en-IN')}`,
        whatEn: `Income Rs ${inc.value.toLocaleString('en-IN')} exceeds Rs 2,50,000 threshold`,
        whatHi: `आय Rs ${inc.value.toLocaleString('en-IN')} Rs 2,50,000 सीमा से अधिक है`,
      })
    );
  } else if (input.hasIncomeCert) {
    out.push(
      issueFor('R2-INCOME', 'pass', {
        fieldsEn: `Income Rs ${inc.value.toLocaleString('en-IN')} within limit + certificate marked`,
        fieldsHi: 'आय सीमा में + प्रमाणपत्र उपलब्ध',
        whatEn: 'Income within Rs 2.50 lakh + certificate presence OK',
        whatHi: 'आय सीमा में + प्रमाणपत्र ठीक',
      })
    );
  }

  // R3 institution - human verification only
  if (!input.institution.trim()) {
    out.push(
      issueFor('R3-INSTITUTION', 'error', {
        fieldsEn: 'Institution name empty',
        fieldsHi: 'संस्थान नाम खाली',
        whatEn: 'Institution not entered - cannot proceed',
        whatHi: 'संस्थान दर्ज नहीं - आगे नहीं बढ़ सकते',
      })
    );
  } else {
    out.push(
      issueFor('R3-INSTITUTION', 'warning', {
        fieldsEn: 'Institution entered - human verification required',
        fieldsHi: 'संस्थान दर्ज - मानव सत्यापन जरूरी',
        whatEn: 'Typing a college name does NOT prove eligibility. YOU must confirm it is in official 2026-27 notified list.',
        whatHi: 'कॉलेज नाम लिखने से पात्रता सिद्ध नहीं होती। आधिकारिक 2026-27 सूची में स्वयं जांचें।',
      })
    );
  }

  // R4 level + full-time prescribed course
  if (!input.courseLevel) {
    out.push(issueFor('R4-LEVEL', 'error', { fieldsEn: 'Course level', fieldsHi: 'कोर्स स्तर', whatEn: 'Course level not selected', whatHi: 'कोर्स स्तर नहीं चुना' }));
  } else if (input.courseLevel === 'BELOW12') {
    out.push(
      issueFor('R4-LEVEL', 'error', {
        fieldsEn: 'Course = below Class XII',
        fieldsHi: 'कोर्स = 12 से नीचे',
        whatEn: 'Below Class XII is not eligible for Top Class College scheme',
        whatHi: '12वीं से नीचे इस योजना हेतु पात्र नहीं',
      })
    );
  } else if (!input.isFullTime) {
    out.push(
      issueFor('R4-LEVEL', 'warning', {
        fieldsEn: `Level = ${input.courseLevel}, full-time not confirmed`,
        fieldsHi: 'फुल-टाइम अपुष्ट',
        whatEn: 'Scheme needs full-time prescribed course. Confirm full-time status; institute verifies prescribed nature.',
        whatHi: 'योजना में फुल-टाइम निर्धारित कोर्स चाहिए। फुल-टाइम कन्फर्म करें; संस्थान निर्धारित प्रकृति जांचेगा।',
      })
    );
  } else {
    out.push(
      issueFor('R4-LEVEL', 'pass', {
        fieldsEn: `Level = ${input.courseLevel} + full-time marked (prescribed nature verified by institute)`,
        fieldsHi: 'स्तर + फुल-टाइम चिह्नित',
        whatEn: 'Post-Class XII + full-time marked OK. Prescribed-course decision is by institute.',
        whatHi: '12वीं के बाद + फुल-टाइम ठीक। निर्धारित कोर्स निर्णय संस्थान का।',
      })
    );
  }

  // R5 rank fresh vs renewal
  if (input.applicationType === 'FRESH') {
    if (!input.hasRankCard) {
      out.push(
        issueFor('R5-RANK', 'error', {
          fieldsEn: 'Admission rank details missing (Fresh)',
          fieldsHi: 'प्रवेश रैंक विवरण गायब (नवीन)',
          whatEn: 'Fresh applicants: Admission Rank details required to claim. Keep rank card / allotment letter.',
          whatHi: 'नवीन आवेदक: Admission Rank विवरण अनिवार्य। रैंक कार्ड रखें।',
        })
      );
    } else {
      out.push(
        issueFor('R5-RANK', 'pass', {
          fieldsEn: 'Fresh: rank details marked',
          fieldsHi: 'नवीन: रैंक विवरण चिह्नित',
          whatEn: 'Fresh rank presence OK. Merit decision by institute only.',
          whatHi: 'रैंक उपलब्धता ठीक। मेरिट निर्णय संस्थान का।',
        })
      );
    }
  } else if (input.applicationType === 'RENEWAL') {
    if (!input.hasPrevYearProof) {
      out.push(
        issueFor('R5-RANK', 'warning', {
          fieldsEn: 'Renewal promotion proof missing',
          fieldsHi: 'नवीनीकरण प्रोन्नति प्रमाण गायब',
          whatEn: 'Renewal: show previous-year satisfactory performance + admission continuity for institute. Rank card from first year is not demanded again.',
          whatHi: 'नवीनीकरण: पिछले वर्ष प्रदर्शन + प्रवेश निरंतरता संस्थान को दिखाएं। प्रथम वर्ष का रैंक कार्ड दोबारा अनिवार्य नहीं।',
        })
      );
    } else {
      out.push(
        issueFor('R5-RANK', 'pass', {
          fieldsEn: 'Renewal: promotion proof marked',
          fieldsHi: 'नवीनीकरण: प्रोन्नति प्रमाण चिह्नित',
          whatEn: 'Renewal checklist OK. Institute verifies performance and continuity.',
          whatHi: 'नवीनीकरण जांच-सूची ठीक। संस्थान जांचेगा।',
        })
      );
    }
  }

  // R6 sibling benefit declaration (NOT total siblings)
  if (!input.siblingBenefitCount) {
    out.push(
      issueFor('R6-SIBLING', 'warning', {
        fieldsEn: 'Sibling benefit declaration missing',
        fieldsHi: 'भाई-बहन लाभ घोषणा गायब',
        whatEn: 'Declare how many siblings already receive THIS scholarship (0/1/2+). Total family size alone does not decide.',
        whatHi: 'घोषणा करें कि कितने भाई-बहन पहले से यही छात्रवृत्ति पा रहे हैं। कुल संख्या से स्वतः निर्णय नहीं।',
      })
    );
  } else if (input.siblingBenefitCount === '2PLUS') {
    out.push(
      issueFor('R6-SIBLING', 'warning', {
        fieldsEn: 'Declaration: 2 siblings already receiving (prominent - verify with institute)',
        fieldsHi: 'घोषणा: 2 पहले से प्राप्त (संस्थान से जांचें)',
        whatEn: 'You declared 2 siblings already receive this scheme — you would be the 3rd. This is NOT an official rejection; only the institute can decide after seeing affidavits. Confirm urgently with institute.',
        whatHi: 'आपने घोषित किया 2 पहले से पा रहे हैं — आप तीसरे होंगे। यह आधिकारिक अस्वीकृति नहीं है; संस्थान ही तय करेगा। तुरंत पुष्टि करें।',
      })
    );
  } else if (!input.hasSiblingAffidavit) {
    out.push(
      issueFor('R6-SIBLING', 'warning', {
        fieldsEn: 'Sibling affidavit not marked',
        fieldsHi: 'शपथपत्र चिह्नित नहीं',
        whatEn: 'Affidavit for institute not marked ready - required at institute verification.',
        whatHi: 'संस्थान हेतु शपथपत्र तैयार नहीं चिह्नित।',
      })
    );
  } else {
    out.push(
      issueFor('R6-SIBLING', 'pass', {
        fieldsEn: `Declaration: ${input.siblingBenefitCount} already receiving + affidavit marked (institute verifies)`,
        fieldsHi: 'घोषणा + शपथपत्र ठीक',
        whatEn: 'Sibling benefit declaration ready for institute.',
        whatHi: 'शपथपत्र संस्थान हेतु तैयार।',
      })
    );
  }

  // R7 bank - declaration only, NO account numbers stored or shown
  if (!input.hasBankProof) {
    out.push(
      issueFor('R7-BANK', 'error', {
        fieldsEn: 'Bank details declaration missing',
        fieldsHi: 'बैंक विवरण घोषणा गायब',
        whatEn: 'Bank account details declaration not marked. Provide details on NSP; confirm Aadhaar seeding at bank separately.',
        whatHi: 'बैंक विवरण घोषणा चिह्नित नहीं। NSP पर विवरण दें; seeding बैंक में अलग से कन्फर्म करें।',
      })
    );
  } else {
    out.push(
      issueFor('R7-BANK', 'pass', {
        fieldsEn: 'Bank details declaration marked (no numbers stored, seeding NOT verified)',
        fieldsHi: 'बैंक घोषणा चिह्नित (नंबर संग्रहित नहीं)',
        whatEn: 'Bank checklist OK. We never ask for full account numbers. Confirm seeding at bank.',
        whatHi: 'बैंक जांच-सूची ठीक। हम खाता नंबर नहीं मांगते।',
      })
    );
  }

  // R8 fee
  if (!input.hasFeeProof) {
    out.push(issueFor('R8-FEE', 'error', { fieldsEn: 'Fee details missing', fieldsHi: 'फीस विवरण गायब', whatEn: 'Fee receipt / structure not marked', whatHi: 'फीस रसीद / स्ट्रक्चर चिह्नित नहीं' }));
  } else {
    out.push(issueFor('R8-FEE', 'pass', { fieldsEn: 'Fee details marked', fieldsHi: 'फीस विवरण चिह्नित', whatEn: 'Fee details presence OK (institute matches totals)', whatHi: 'फीस विवरण ठीक' }));
  }

  // R9 OTR
  if (!input.hasOtr) {
    out.push(
      issueFor('R9-OTR-DEADLINE', 'error', {
        fieldsEn: 'OTR not completed',
        fieldsHi: 'OTR पूर्ण नहीं',
        whatEn:
          phase === 'open'
            ? 'OTR mandatory from AY 2024-25. Complete OTR + face-auth before 30-11-2026.'
            : 'OTR not done. It is mandatory for every NSP application (fresh and renewal) — complete OTR + face-auth now so you are ready for the next window.',
        whatHi:
          phase === 'open'
            ? 'AY 2024-25 से OTR अनिवार्य। 30-11-2026 से पहले पूरा करें।'
            : 'OTR पूर्ण नहीं। हर NSP आवेदन (नवीन व नवीनीकरण) हेतु अनिवार्य — अगली अवधि के लिए अभी पूरा करें।',
      })
    );
  } else {
    out.push(issueFor('R9-OTR-DEADLINE', 'pass', { fieldsEn: 'OTR marked done. Deadline 30-11-2026.', fieldsHi: 'OTR पूर्ण', whatEn: 'OTR checklist OK.', whatHi: 'OTR ठीक।' }));
  }

  // Date-aware notice: the AY 2026-27 student window closes 30-11-2026 (IST).
  if (phase === 'institute') {
    out.push(
      issueFor('R9-OTR-DEADLINE', 'info', {
        fieldsEn: 'Student window closed 30-11-2026 · institute verification until 15-12-2026',
        fieldsHi: 'छात्र आवेदन 30-11-2026 को बंद · संस्थान सत्यापन 15-12-2026 तक',
        whatEn: 'The AY 2026-27 student application window has closed. If you applied, ask your institute to verify before 15-12-2026 and fix any defect it flags. If not, use this report to be ready for the next window.',
        whatHi: 'AY 2026-27 छात्र आवेदन अवधि बंद। यदि आवेदन किया है तो 15-12-2026 से पहले संस्थान सत्यापन कराएं। नहीं तो अगली अवधि के लिए यह रिपोर्ट उपयोग करें।',
      })
    );
  } else if (phase === 'closed') {
    out.push(
      issueFor('R9-OTR-DEADLINE', 'info', {
        fieldsEn: 'AY 2026-27 application and verification windows closed',
        fieldsHi: 'AY 2026-27 आवेदन व सत्यापन अवधि बंद',
        whatEn: 'AY 2026-27 windows have closed. Renewals need a fresh application every year — keep these documents ready and watch NSP for the next window.',
        whatHi: 'AY 2026-27 अवधि बंद। नवीनीकरण हेतु हर वर्ष नया आवेदन — दस्तावेज तैयार रखें और NSP पर अगली अवधि देखें।',
      })
    );
  }

  if (input.otherMeritScheme) {
    out.push(
      issueFor('R10-ONE-MERIT', 'warning', {
        fieldsEn: 'Another merit scheme selected',
        fieldsHi: 'दूसरी मेरिट योजना',
        whatEn: 'From 2026-27 only ONE merit scheme per year. Choose one; welfare schemes can be multiple.',
        whatHi: '2026-27 से प्रति वर्ष केवल एक मेरिट योजना। एक चुनें।',
      })
    );
  }

  // Names and DOBs live ONLY in per-document confirmed values (single source of truth).
  // See getDocNameIssues / getDocDobIssues below. No generic Document 1 / Document 2 fields.

  return out;
}

// Per-document confirmed names: compare student-confirmed values across docs.
// Never auto-fills; caller passes only confirmed strings. Any difference => warning.
export function getDocNameIssues(confirmed: Array<{ category: string; name: string }>): Issue[] {
  const cleaned = confirmed.map((c) => ({ category: c.category, name: c.name.trim() })).filter((c) => c.name !== '');
  if (cleaned.length < 2) return [];
  const first = normName(cleaned[0].name);
  const differs = cleaned.some((c) => normName(c.name) !== first);
  if (!differs) {
    return [
      issueFor('R11-NAME-CONSISTENCY', 'pass', {
        fieldsEn: `Per-doc confirmed names match (${cleaned.map((c) => `${c.category}`).join(', ')})`,
        fieldsHi: 'दस्तावेज-वार पुष्ट नाम समान',
        whatEn: 'Confirmed names across documents match after normalization.',
        whatHi: 'पुष्ट नाम समान हैं।',
      }),
    ];
  }
  const sims = cleaned.map((c) => `${c.category}: "${c.name}"`).join(' vs ');
  return [
    issueFor('R11-NAME-CONSISTENCY', 'warning', {
      fieldsEn: sims,
      fieldsHi: sims,
      whatEn: 'Confirmed names differ across documents - REVIEW WARNING, not rejection. Confirm with institute which spelling to use.',
      whatHi: 'पुष्ट नाम भिन्न — समीक्षा चेतावनी, अस्वीकृति नहीं। संस्थान से पुष्टि करें।',
    }),
  ];
}

// Per-document confirmed DOBs: invalid format or differences => warning only.
// Neither document is treated as authoritative.
export function getDocDobIssues(confirmed: Array<{ category: string; dob: string }>, now: Date = new Date()): Issue[] {
  const cleaned = confirmed.map((c) => ({ category: c.category, raw: c.dob.trim() })).filter((c) => c.raw !== '');
  if (cleaned.length === 0) return [];
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  // A date of birth in the future or before 1900 is a typo, not a real DOB.
  const plausible = (norm: string) =>
    norm.startsWith('INVALID:') || (norm <= todayIso && norm >= '1900-01-01') ? norm : `INVALID:${norm}`;
  const parsed = cleaned.map((c) => ({ ...c, norm: plausible(parseDateFlexible(c.raw)) }));
  const invalid = parsed.filter((c) => c.norm.startsWith('INVALID:'));
  const out: Issue[] = [];
  if (invalid.length > 0) {
    out.push({
      ruleId: 'R11-NAME-CONSISTENCY',
      severity: 'warning',
      whatEn: 'Date format needs correction in confirmed document values',
      whatHi: 'पुष्ट तिथि फॉर्मेट सुधारें',
      fieldsEn: invalid.map((c) => `${c.category}: ${c.raw}`).join(' vs '),
      fieldsHi: 'जन्मतिथि इनपुट',
      whyEn: 'Unparseable, impossible or future date. Use DD/MM/YYYY, DD.MM.YYYY or YYYY-MM-DD with a valid day/month.',
      whyHi: 'अमान्य या भविष्य की तिथि। DD/MM/YYYY, DD.MM.YYYY या YYYY-MM-DD में सही दिन/माह लिखें।',
      nextEn: 'Correct the confirmed value; neither document is automatically authoritative.',
      nextHi: 'पुष्ट मान सुधारें; कोई दस्तावेज स्वतः प्रामाणिक नहीं।',
      sourceUrl: ruleById('R11-NAME-CONSISTENCY').sourceUrl,
      section: 'Defective flow (human verification)',
    });
  }
  const valid = parsed.filter((c) => !c.norm.startsWith('INVALID:'));
  if (valid.length >= 2 && valid.some((c) => c.norm !== valid[0].norm)) {
    out.push({
      ruleId: 'R11-NAME-CONSISTENCY',
      severity: 'warning',
      whatEn: 'Confirmed dates of birth differ between documents',
      whatHi: 'पुष्ट जन्मतिथियां भिन्न हैं',
      fieldsEn: valid.map((c) => `${c.category}: ${c.raw}`).join(' vs '),
      fieldsHi: 'जन्मतिथि दस्तावेज-वार',
      whyEn: 'DOB differences may need correction at verification. Review warning only; neither document is authoritative.',
      whyHi: 'जन्मतिथि भिन्नता पर सत्यापन में सुधार लग सकता है। केवल चेतावनी।',
      nextEn: 'Check both documents and confirm with institute which DOB to use in NSP form.',
      nextHi: 'दोनों दस्तावेज जांचकर संस्थान से पुष्टि करें।',
      sourceUrl: ruleById('R11-NAME-CONSISTENCY').sourceUrl,
      section: 'Defective flow (human verification)',
    });
  } else if (invalid.length === 0 && valid.length >= 1) {
    out.push(
      issueFor('R11-NAME-CONSISTENCY', 'pass', {
        fieldsEn: `Confirmed DOB present (${valid.map((c) => c.category).join(', ')})`,
        fieldsHi: 'पुष्ट जन्मतिथि दर्ज',
        whatEn: 'Confirmed date(s) of birth look consistent.',
        whatHi: 'पुष्ट जन्मतिथि सुसंगत लग रही।',
      })
    );
  }
  return out;
}

// Declared application income vs student-confirmed income-certificate amount.
// Mismatch => warning. Never silently selects one value as correct.
export function getDocIncomeIssues(declaredRaw: string, confirmedDocs: Array<{ category: string; amount: string }>): Issue[] {
  const docs = confirmedDocs.map((c) => ({ category: c.category, amount: c.amount.trim() })).filter((c) => c.amount !== '');
  if (docs.length === 0) return [];
  const declared = parseIncomeStrict(declaredRaw);
  const out: Issue[] = [];
  for (const d of docs) {
    const conf = parseIncomeStrict(d.amount);
    if (!conf.ok || conf.value === null) {
      out.push(
        issueFor('R2-INCOME', 'warning', {
          fieldsEn: `${d.category} confirmed amount: "${d.amount}" (${conf.reasonEn})`,
          fieldsHi: 'पुष्ट आय अपठनीय',
          whatEn: 'Confirmed income-certificate amount needs correction before comparison.',
          whatHi: 'पुष्ट आय राशि सुधारें, फिर तुलना होगी।',
        })
      );
      continue;
    }
    if (!declared.ok || declared.value === null) {
      out.push(
        issueFor('R2-INCOME', 'warning', {
          fieldsEn: `${d.category} certificate: Rs ${conf.value.toLocaleString('en-IN')} vs declared: needs correction`,
          fieldsHi: 'घोषित आय सुधारें',
          whatEn: 'Certificate amount is readable but declared income needs correction. Fix declared income first.',
          whatHi: 'प्रमाणपत्र राशि पठनीय है; घोषित आय पहले सुधारें।',
        })
      );
      continue;
    }
    if (conf.value !== declared.value) {
      out.push(
        issueFor('R2-INCOME', 'warning', {
          fieldsEn: `Application: Rs ${declared.value.toLocaleString('en-IN')} vs ${d.category}: Rs ${conf.value.toLocaleString('en-IN')}`,
          fieldsHi: `आवेदन बनाम प्रमाणपत्र: Rs ${declared.value.toLocaleString('en-IN')} vs Rs ${conf.value.toLocaleString('en-IN')}`,
          whatEn: 'Declared income differs from confirmed certificate amount - REVIEW WARNING. Neither value is assumed correct; recheck both against the original certificate.',
          whatHi: 'घोषित आय प्रमाणपत्र राशि से भिन्न — समीक्षा चेतावनी। कोई मान स्वतः सही नहीं; मूल प्रमाणपत्र से दोनों मिलाएं।',
        })
      );
    } else {
      out.push(
        issueFor('R2-INCOME', 'pass', {
          fieldsEn: `Declared Rs ${declared.value.toLocaleString('en-IN')} matches ${d.category} certificate`,
          fieldsHi: 'घोषित आय प्रमाणपत्र से मेल खाती',
          whatEn: 'Declared income matches confirmed certificate amount.',
          whatHi: 'घोषित आय पुष्ट राशि से मेल खाती है।',
        })
      );
    }
  }
  return out;
}

// Declared category vs student-confirmed caste-certificate category. Mismatch => warning.
export function getDocCategoryIssues(declared: string, confirmedDocs: Array<{ category: string; cat: string }>): Issue[] {
  const docs = confirmedDocs.map((c) => ({ category: c.category, cat: c.cat })).filter((c) => c.cat !== '');
  if (docs.length === 0 || !declared || declared === 'OTHER') return [];
  const out: Issue[] = [];
  for (const d of docs) {
    if (d.cat !== declared) {
      out.push(
        issueFor('R1-CATEGORY', 'warning', {
          fieldsEn: `Application: ${declared} vs ${d.category} certificate: ${d.cat}`,
          fieldsHi: `आवेदन: ${declared} बनाम प्रमाणपत्र: ${d.cat}`,
          whatEn: 'Declared category differs from confirmed caste-certificate category - REVIEW WARNING. Recheck the original certificate; do not submit until they agree.',
          whatHi: 'घोषित श्रेणी प्रमाणपत्र श्रेणी से भिन्न — समीक्षा चेतावनी। मूल प्रमाणपत्र जांचें; मिलान तक जमा न करें।',
        })
      );
    } else {
      out.push(
        issueFor('R1-CATEGORY', 'pass', {
          fieldsEn: `Declared ${declared} matches ${d.category} certificate`,
          fieldsHi: 'घोषित श्रेणी प्रमाणपत्र से मेल खाती',
          whatEn: 'Declared category matches confirmed certificate category.',
          whatHi: 'घोषित श्रेणी पुष्ट प्रमाणपत्र से मेल खाती है।',
        })
      );
    }
  }
  return out;
}

export function summarize(issues: Issue[]) {
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const passes = issues.filter((i) => i.severity === 'pass').length;
  return { errors, warnings, passes, total: issues.length };
}
