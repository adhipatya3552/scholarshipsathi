// Supported scheme (rules are data: adding a scheme means adding a rule set).
// PM YASASVI Central Sector Scheme of Top Class Education in College for OBC, EBC and DNT Students
// AY 2026-27, NSP deadline 30-11-2026 (scheme card). Do NOT copy Bihar PMS rules.

export const SCHEME_ID = 'PM-YASASVI-TOPCLASS-OBC-EBC-DNT';
export const SCHEME_AY = '2026-27';
export const NSP_ALL_SCHOLARSHIPS_URL = 'https://scholarships.gov.in/All-Scholarships';
export const GUIDELINE_URL =
  'https://scholarships.gov.in/public/schemeGuidelines/ApprovedmodifieddraftofTopClassCollege.pdf';
export const SLOT_LIST_URL = 'https://socialjustice.gov.in/schemes/110';
export const OTR_FAQ_URL = 'https://scholarships.gov.in/public/FAQ/OTR%20FAQ%20v1.4.pdf';
export const NSP_FAQ_URL = 'https://scholarships.gov.in/public/FAQ/NSP_FAQsORApplicationUsermanul_V2.2.pdf';

export const APPLICATION_DEADLINE = '2026-11-30';
export const INSTITUTE_DEADLINE = '2026-12-15';

// Windows end at 23:59:59 IST on the stated dates.
export const STUDENT_WINDOW_END_MS = Date.parse('2026-11-30T23:59:59+05:30');
export const INSTITUTE_WINDOW_END_MS = Date.parse('2026-12-15T23:59:59+05:30');

export type DeadlinePhase = 'open' | 'institute' | 'closed';

export function deadlinePhase(now: number = Date.now()): DeadlinePhase {
  if (now <= STUDENT_WINDOW_END_MS) return 'open';
  if (now <= INSTITUTE_WINDOW_END_MS) return 'institute';
  return 'closed';
}

export type CheckType = 'presence' | 'format' | 'threshold' | 'consistency' | 'verify-human';

export interface SchemeRule {
  id: string;
  titleEn: string;
  titleHi: string;
  descriptionEn: string;
  descriptionHi: string;
  sourceUrl: string;
  section: string;
  ay: string;
  checkType: CheckType;
  correctionEn: string;
  correctionHi: string;
}

export const RULES: SchemeRule[] = [
  {
    id: 'R1-CATEGORY',
    titleEn: 'Category must be OBC / EBC / DNT',
    titleHi: 'श्रेणी OBC / EBC / DNT होनी चाहिए',
    descriptionEn: 'Scheme covers OBC, Economically Backward Class and Denotified/Nomadic/Semi-nomadic Tribes. Caste certificate must be uploaded on NSP.',
    descriptionHi: 'यह योजना OBC, EBC और DNT वर्ग के लिए है। NSP पर जाति प्रमाणपत्र अपलोड करना जरूरी है।',
    sourceUrl: GUIDELINE_URL,
    section: 'Sec 3(i) + Sec 6(iii)',
    ay: '2023-24 guideline, active spec for 2026-27',
    checkType: 'presence',
    correctionEn: 'Select OBC/EBC/DNT and keep a clear caste certificate scan ready to upload on NSP.',
    correctionHi: 'OBC/EBC/DNT चुनें और जाति प्रमाणपत्र की साफ स्कैन कॉपी तैयार रखें।',
  },
  {
    id: 'R2-INCOME',
    titleEn: 'Annual family income up to Rs 2.50 lakh',
    titleHi: 'वार्षिक पारिवारिक आय Rs 2.50 लाख तक',
    descriptionEn: 'Total annual family income from all sources must not exceed Rs 2,50,000. Income certificate must be uploaded.',
    descriptionHi: 'सभी स्रोतों से कुल वार्षिक आय Rs 2,50,000 से अधिक नहीं होनी चाहिए। आय प्रमाणपत्र अपलोड जरूरी है।',
    sourceUrl: GUIDELINE_URL,
    section: 'Sec 3(i) + Sec 6(iii)',
    ay: '2023-24 guideline, active spec for 2026-27',
    checkType: 'threshold',
    correctionEn: 'Enter income exactly as on certificate. If above 2.50 lakh, you are not eligible for this scheme this year.',
    correctionHi: 'प्रमाणपत्र वाली आय ही लिखें। यदि 2.50 लाख से अधिक है तो इस वर्ष यह योजना लागू नहीं होगी।',
  },
  {
    id: 'R3-INSTITUTION',
    titleEn: 'College must be in 2026-27 notified list',
    titleHi: 'कॉलेज 2026-27 अधिसूचित सूची में होना चाहिए',
    descriptionEn: 'Only full-time courses in Ministry-notified institutions for that FY, within slot limits. Verify on socialjustice.gov.in 28 Jul 2026 list.',
    descriptionHi: 'केवल अधिसूचित संस्थानों में फुल-टाइम कोर्स मान्य है। 28 Jul 2026 सूची में अपना कॉलेज जांचें।',
    sourceUrl: SLOT_LIST_URL,
    section: 'Sec 3(i), Sec 4 + slot list',
    ay: '2026-27 slot list',
    checkType: 'verify-human',
    correctionEn: 'Open the official slot list link and confirm your college + course. If absent, do not apply under this scheme.',
    correctionHi: 'आधिकारिक सूची लिंक खोलकर कॉलेज जांचें। सूची में न हो तो इस योजना में आवेदन न करें।',
  },
  {
    id: 'R4-LEVEL',
    titleEn: 'Studies beyond Class XII',
    titleHi: 'कक्षा 12 के बाद की पढ़ाई',
    descriptionEn: 'Scheme objective covers post-Class XII full-time prescribed courses.',
    descriptionHi: 'यह योजना कक्षा 12 के बाद फुल-टाइम कोर्स के लिए है।',
    sourceUrl: GUIDELINE_URL,
    section: 'Sec 1 Objective + Sec 3(i)',
    ay: '2023-24 guideline, active spec for 2026-27',
    checkType: 'presence',
    correctionEn: 'Select UG/PG/Diploma above Class XII. Class IX-XII students are not eligible.',
    correctionHi: 'UG/PG/Diploma चुनें। कक्षा 9-12 के छात्र पात्र नहीं हैं।',
  },
  {
    id: 'R5-RANK',
    titleEn: 'Admission rank (fresh) / promotion proof (renewal)',
    titleHi: 'प्रवेश रैंक (नवीन) / प्रोन्नति प्रमाण (नवीनीकरण)',
    descriptionEn: 'Guideline new-entrant provisions select on entrance-exam merit per Annexure-I and require Admission Rank + fee details to claim. Renewal continues subject to satisfactory performance with yearly application; institute verifies promotion/admission continuity. Merit decision is by institute in both cases.',
    descriptionHi: 'नवीन प्रवेश मेरिट से होता है और Rank + फीस विवरण देना होता है। नवीनीकरण संतोषजनक प्रदर्शन पर जारी रहता है; संस्थान प्रोन्नति जांचता है।',
    sourceUrl: GUIDELINE_URL,
    section: 'Sec 2(ii) + Sec 3(ii)(iii) + Sec 6(iii) — guideline as amended 2023-24, active spec for 2026-27',
    ay: '2023-24 guideline, active spec for 2026-27',
    checkType: 'presence',
    correctionEn: 'Fresh: keep rank card / allotment letter. Renewal: keep previous-year pass proof + admission continuity for institute. We check presence only.',
    correctionHi: 'नवीन: रैंक कार्ड रखें। नवीनीकरण: पिछले वर्ष उत्तीर्ण प्रमाण + प्रवेश निरंतरता रखें।',
  },
  {
    id: 'R6-SIBLING',
    titleEn: 'Sibling benefit declaration for institute (max 2 under this scheme)',
    titleHi: 'इस योजना में भाई-बहन लाभ घोषणा (अधिकतम 2)',
    descriptionEn: 'Guideline limits benefit to max 2 siblings per family under this scheme, with affidavit submitted to institution. This app records your declaration only; total siblings in family alone does not decide eligibility. Institute verifies.',
    descriptionHi: 'इस योजना में प्रति परिवार अधिकतम 2 बच्चों को लाभ, शपथपत्र संस्थान को। कुल भाई-बहन संख्या से स्वतः अपात्रता तय नहीं होती। संस्थान जांचेगा।',
    sourceUrl: GUIDELINE_URL,
    section: 'Sec 3(vi) — guideline as amended 2023-24, active spec for 2026-27',
    ay: '2023-24 guideline, active spec for 2026-27',
    checkType: 'presence',
    correctionEn: 'Declare how many siblings already receive THIS scholarship. If 2 already receive it, you would be the 3rd — confirm with institute. Keep affidavit ready.',
    correctionHi: 'घोषणा करें कि कितने भाई-बहन पहले से यही छात्रवृत्ति पा रहे हैं। शपथपत्र तैयार रखें।',
  },
  {
    id: 'R7-BANK',
    titleEn: 'Bank account details checklist (no seeding verification)',
    titleHi: 'बैंक खाता विवरण जांच-सूची (seeding सत्यापन नहीं)',
    descriptionEn: 'Provide bank account details on NSP; payment is via DBT. This app never asks for account numbers — it only records that your bank details/passbook are ready. Aadhaar seeding status needs a bank/NPCI check.',
    descriptionHi: 'NSP पर बैंक विवरण दें; DBT से भुगतान होगा। यह ऐप खाता नंबर कभी नहीं मांगता — केवल यह दर्ज करता है कि पासबुक तैयार है। Aadhaar seeding बैंक/NPCI से जांचें।',
    sourceUrl: GUIDELINE_URL,
    section: 'Sec 5(ii)-(iv)',
    ay: '2023-24 guideline, active spec for 2026-27',
    checkType: 'presence',
    correctionEn: 'Recheck account number and IFSC from passbook. Confirm Aadhaar seeding at bank. We do not verify seeding.',
    correctionHi: 'पासबुक से खाता नंबर और IFSC मिलाएं। बैंक में Aadhaar seeding कन्फर्म करें।',
  },
  {
    id: 'R8-FEE',
    titleEn: 'Fee details must be provided',
    titleHi: 'फीस विवरण देना जरूरी',
    descriptionEn: 'Student must submit fee details to claim. Cross-checked by institute against fee receipt/structure.',
    descriptionHi: 'दावे के लिए फीस विवरण जरूरी है। संस्थान रसीद से मिलान करेगा।',
    sourceUrl: GUIDELINE_URL,
    section: 'Sec 6(iii)',
    ay: '2023-24 guideline, active spec for 2026-27',
    checkType: 'presence',
    correctionEn: 'Keep fee receipt / fee structure PDF ready with matching totals.',
    correctionHi: 'फीस रसीद / फीस स्ट्रक्चर तैयार रखें।',
  },
  {
    id: 'R9-OTR-DEADLINE',
    titleEn: 'OTR required + apply by 30-11-2026',
    titleHi: 'OTR जरूरी + 30-11-2026 तक आवेदन',
    descriptionEn: 'OTR mandatory from AY 2024-25 via NSP OTR app + face-auth. Student application open till 30-11-2026, institute till 15-12-2026.',
    descriptionHi: 'AY 2024-25 से OTR अनिवार्य है। छात्र आवेदन 30-11-2026 तक, संस्थान सत्यापन 15-12-2026 तक।',
    sourceUrl: OTR_FAQ_URL,
    section: 'OTR FAQ + All-Scholarships dates',
    ay: '2026-27',
    checkType: 'presence',
    correctionEn: 'Complete OTR + face-auth early. Submit well before 30-11-2026 to allow defect correction.',
    correctionHi: 'OTR + face-auth जल्दी पूरा करें। सुधार के लिए समय रखकर 30-11-2026 से पहले जमा करें।',
  },
  {
    id: 'R10-ONE-MERIT',
    titleEn: 'Only one merit scheme per year from 2026-27',
    titleHi: '2026-27 से प्रति वर्ष केवल एक मेरिट योजना',
    descriptionEn: 'From AY 2026-27: max one merit-based scheme per AY; welfare schemes can be multiple. Must apply every year even for renewal.',
    descriptionHi: 'AY 2026-27 से: प्रति वर्ष अधिकतम एक मेरिट योजना; कल्याण योजनाएं एक से अधिक हो सकती हैं। नवीनीकरण हेतु हर वर्ष आवेदन करें।',
    sourceUrl: NSP_FAQ_URL,
    section: 'NSP FAQ V2.2 Q3 + homepage notice',
    ay: '2026-27',
    checkType: 'consistency',
    correctionEn: 'If you already applied to another merit scheme, choose one. Renewal still needs fresh application.',
    correctionHi: 'यदि दूसरी मेरिट योजना में आवेदन किया है तो एक चुनें। नवीनीकरण में भी नया आवेदन जरूरी है।',
  },
  {
    id: 'R11-NAME-CONSISTENCY',
    titleEn: 'Name consistency across documents (review warning)',
    titleHi: 'दस्तावेजों में नाम एकरूपता (समीक्षा चेतावनी)',
    descriptionEn: 'Name differences across documents may require correction at institute verification. This is a review warning, never an automatic rejection. Prevalence varies; institute verifies.',
    descriptionHi: 'दस्तावेजों में नाम भिन्नता पर संस्थान सत्यापन में सुधार लग सकता है। यह केवल समीक्षा चेतावनी है, स्वतः अस्वीकृति नहीं।',
    sourceUrl: NSP_FAQ_URL,
    section: 'Defective flow (human verification)',
    ay: '2026-27',
    checkType: 'consistency',
    correctionEn: 'Match NSP form name to your documents carefully; confirm with institute which spelling to use. Fix spacing, Kumar/Kumari, Mohd/Mohammed before submit.',
    correctionHi: 'NSP फॉर्म का नाम दस्तावेजों से सावधानीपूर्वक मिलाएं; संस्थान से पुष्टि करें।',
  },
];

// Institution verification policy: do NOT hardcode inclusion.
// Full 2026-27 notified list must be verified from SLOT_LIST_URL before claiming eligibility.
// MVP keeps a clearly-marked SAMPLE ONLY list for UI demo + forces human verification link.
export const INSTITUTION_POLICY_NOTE_EN =
  'The notified list has 200+ institutions. This app does not claim your college is included. Open the official 2026-27 slot list and confirm. The checker only confirms you typed a name and reminds you to verify.';
export const INSTITUTION_POLICY_NOTE_HI =
  'अधिसूचित सूची में 200+ संस्थान हैं। यह ऐप दावा नहीं करता कि आपका कॉलेज शामिल है। आधिकारिक सूची खोलकर जांचें।';

export const SAMPLE_INSTITUTIONS_NOTE =
  'SAMPLE ONLY - verify against official list. Do not treat as exhaustive.';

// A few well-known centrally-funded examples shown ONLY as typing examples, not eligibility proof.
// Kept intentionally tiny to avoid implying coverage.
export const SAMPLE_INSTITUTIONS: string[] = [];

export const REQUIRED_UPLOADS = [
  { key: 'income', en: 'Income certificate — UPLOAD (mandatory)', hi: 'आय प्रमाणपत्र — अपलोड (अनिवार्य)', kind: 'upload' },
  { key: 'caste', en: 'Caste certificate (OBC/EBC/DNT) — UPLOAD (mandatory)', hi: 'जाति प्रमाणपत्र — अपलोड (अनिवार्य)', kind: 'upload' },
  { key: 'bank', en: 'Bank account details — DETAILS (no account number in this app)', hi: 'बैंक खाता विवरण — विवरण (इस ऐप में नंबर नहीं)', kind: 'details' },
  { key: 'rank', en: 'Admission rank — FRESH only (details)', hi: 'प्रवेश रैंक — केवल नवीन (विवरण)', kind: 'conditional' },
  { key: 'fee', en: 'Fee receipt / fee structure — DETAILS', hi: 'फीस रसीद / स्ट्रक्चर — विवरण', kind: 'details' },
] as const;
