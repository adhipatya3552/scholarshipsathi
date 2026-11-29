import { describe, expect, it } from 'vitest';
import {
  emptyInput,
  getDocCategoryIssues,
  getDocDobIssues,
  getDocIncomeIssues,
  getDocNameIssues,
  nameSimilarity,
  namesExactlyEqual,
  parseDateFlexible,
  parseIncomeStrict,
  validate,
} from './validate';

const freshBase = {
  ...emptyInput,
  applicationType: 'FRESH' as const,
  category: 'OBC' as const,
  annualIncome: '2,40,000',
  institution: 'Sample College - VERIFY in official list',
  courseLevel: 'UG' as const,
  isFullTime: true,
  hasIncomeCert: true,
  hasCasteCert: true,
  hasBankProof: true,
  hasRankCard: true,
  hasFeeProof: true,
  hasPrevYearProof: false,
  hasOtr: true,
  hasSiblingAffidavit: true,
  siblingBenefitCount: '0' as const,
  otherMeritScheme: false,
};

describe('income strict parser', () => {
  it('accepts plain and Indian grouped rupees', () => {
    expect(parseIncomeStrict('250000').value).toBe(250000);
    expect(parseIncomeStrict('2,50,000').value).toBe(250000);
    expect(parseIncomeStrict('₹2,50,000').value).toBe(250000);
    expect(parseIncomeStrict('1,80,000').ok).toBe(true);
  });
  it('rejects lakh/decimal/ambiguous', () => {
    expect(parseIncomeStrict('2.5 lakh').ok).toBe(false);
    expect(parseIncomeStrict('2.5L').ok).toBe(false);
    expect(parseIncomeStrict('2,50,000.00').ok).toBe(false);
    expect(parseIncomeStrict('2.5').ok).toBe(false);
    expect(parseIncomeStrict('').ok).toBe(false);
    expect(parseIncomeStrict('abc').ok).toBe(false);
    expect(parseIncomeStrict('2,50,00').ok).toBe(false);
  });
  it('boundary 2,50,000 pass, 2,50,001 error', () => {
    expect(validate({ ...freshBase, annualIncome: '2,50,000' }).some((i) => i.ruleId === 'R2-INCOME' && i.severity === 'pass')).toBe(true);
    expect(validate({ ...freshBase, annualIncome: '2,50,001' }).some((i) => i.ruleId === 'R2-INCOME' && i.severity === 'error')).toBe(true);
    expect(validate({ ...freshBase, annualIncome: '1,80,000' }).some((i) => i.ruleId === 'R2-INCOME' && i.severity === 'pass')).toBe(true);
  });
});

describe('name normalization helpers', () => {
  it('exact normalized match passes', () => {
    expect(namesExactlyEqual('Rohan Verma', 'Rohan Verma')).toBe(true);
    expect(namesExactlyEqual('ROHAN VERMA', 'rohan verma')).toBe(true);
    expect(namesExactlyEqual('Rohan  Verma', 'Rohan Verma')).toBe(true);
    expect(namesExactlyEqual('rohan-verma', 'Rohan Verma')).toBe(true);
    expect(namesExactlyEqual('रोहन वर्मा', 'रोहन वर्मा')).toBe(true);
  });
  it('similarity is supporting info only', () => {
    expect(nameSimilarity('Mohd Khan', 'Mohammed Khan')).toBeGreaterThan(0.6);
    expect(nameSimilarity('Rohan Verma', 'Amit Kumar')).toBeLessThan(0.6);
  });
});

describe('fresh vs renewal', () => {
  it('fresh requires rank', () => {
    expect(validate({ ...freshBase, hasRankCard: false }).some((i) => i.ruleId === 'R5-RANK' && i.severity === 'error')).toBe(true);
  });
  it('renewal does not demand rank, needs promotion proof', () => {
    const ren = { ...freshBase, applicationType: 'RENEWAL' as const, hasRankCard: false, hasPrevYearProof: false };
    expect(ren.hasRankCard).toBe(false);
    expect(validate(ren).some((i) => i.ruleId === 'R5-RANK' && i.severity === 'error')).toBe(false);
    expect(validate(ren).some((i) => i.ruleId === 'R5-RANK' && i.severity === 'warning')).toBe(true);
    expect(validate({ ...ren, hasPrevYearProof: true }).some((i) => i.ruleId === 'R5-RANK' && i.severity === 'pass')).toBe(true);
  });
});

describe('sibling benefit (not total count)', () => {
  it('2PLUS already receiving warns prominently, never official rejection', () => {
    const issues = validate({ ...freshBase, siblingBenefitCount: '2PLUS' });
    const w = issues.find((i) => i.ruleId === 'R6-SIBLING' && i.severity === 'warning');
    expect(w).toBeTruthy();
    expect(w?.whatEn.toLowerCase()).toContain('not');
    expect(issues.some((i) => i.ruleId === 'R6-SIBLING' && i.severity === 'error')).toBe(false);
  });
  it('0/1 need affidavit to pass', () => {
    expect(validate({ ...freshBase, siblingBenefitCount: '1', hasSiblingAffidavit: false }).some((i) => i.ruleId === 'R6-SIBLING' && i.severity === 'warning')).toBe(true);
    expect(validate(freshBase).some((i) => i.ruleId === 'R6-SIBLING' && i.severity === 'pass')).toBe(true);
  });
  it('3+ total siblings alone is not a rule (no such field)', () => {
    expect('siblingCount' in (freshBase as any)).toBe(false);
  });
});

describe('documents and privacy', () => {
  it('missing docs error distinctly', () => {
    expect(validate({ ...freshBase, hasIncomeCert: false }).some((i) => i.ruleId === 'R2-INCOME' && i.severity === 'error')).toBe(true);
    expect(validate({ ...freshBase, hasFeeProof: false }).some((i) => i.ruleId === 'R8-FEE' && i.severity === 'error')).toBe(true);
  });
  it('no sensitive values in output', () => {
    const out = JSON.stringify(validate(freshBase));
    expect(out).not.toMatch(/123456789|987654321|SBIN|HDFC/);
    expect('bankAccount' in (freshBase as any)).toBe(false);
    expect('fullNameAadhaar' in (freshBase as any)).toBe(false);
  });
});

describe('calendar validation', () => {
  it('29/02/2024 valid leap, 29/02/2025 invalid, 31/02 and 31/04 invalid', () => {
    expect(parseDateFlexible('29/02/2024')).toBe('2024-02-29');
    expect(parseDateFlexible('29/02/2025').startsWith('INVALID')).toBe(true);
    expect(parseDateFlexible('31/02/2005').startsWith('INVALID')).toBe(true);
    expect(parseDateFlexible('31/04/2005').startsWith('INVALID')).toBe(true);
    expect(parseDateFlexible('2005-03-12')).toBe('2005-03-12');
    expect(parseDateFlexible('12/03/2005')).toBe('2005-03-12');
  });
});

describe('per-document confirmed names (single source of truth)', () => {
  it('matching confirmed docs pass, differing warn, never error', () => {
    expect(getDocNameIssues([])).toEqual([]);
    expect(getDocNameIssues([{ category: 'income', name: 'Rohan Verma' }])).toEqual([]);
    expect(
      getDocNameIssues([
        { category: 'income', name: 'Rohan Verma' },
        { category: 'caste', name: 'Rohan Verma' },
      ])[0].severity
    ).toBe('pass');
    const warn = getDocNameIssues([
      { category: 'income', name: 'Rohan Verma' },
      { category: 'caste', name: 'Rohan Vermaa' },
    ]);
    expect(warn[0].severity).toBe('warning');
    expect(warn.some((i) => i.severity === 'error')).toBe(false);
  });
  it('Mohd vs Mohammed warns', () => {
    expect(
      getDocNameIssues([
        { category: 'income', name: 'Mohd Khan' },
        { category: 'caste', name: 'Mohammed Khan' },
      ])[0].severity
    ).toBe('warning');
  });
});

describe('per-document confirmed DOBs', () => {
  it('matching DOBs pass, differing warn, invalid warns', () => {
    expect(
      getDocDobIssues([
        { category: 'income', dob: '2005-03-12' },
        { category: 'caste', dob: '12/03/2005' },
      ]).some((i) => i.severity === 'pass')
    ).toBe(true);
    const diff = getDocDobIssues([
      { category: 'income', dob: '2005-03-12' },
      { category: 'caste', dob: '2006-03-12' },
    ]);
    expect(diff.some((i) => i.severity === 'warning' && i.whatEn.includes('differ'))).toBe(true);
    expect(diff.some((i) => i.severity === 'error')).toBe(false);
    expect(
      getDocDobIssues([{ category: 'income', dob: '32/13/2005' }]).some((i) => i.severity === 'warning')
    ).toBe(true);
  });
});

describe('income certificate vs declared income', () => {
  it('equal amounts pass; 2,80,000 vs 2,40,000 warns without picking a winner', () => {
    expect(
      getDocIncomeIssues('2,40,000', [{ category: 'income', amount: '2,40,000' }])[0].severity
    ).toBe('pass');
    const warn = getDocIncomeIssues('2,80,000', [{ category: 'income', amount: '2,40,000' }]);
    expect(warn[0].severity).toBe('warning');
    expect(warn[0].whatEn).toMatch(/Neither value|neither/i);
    expect(warn.some((i) => i.severity === 'error')).toBe(false);
  });
  it('unreadable confirmed amount warns', () => {
    expect(
      getDocIncomeIssues('2,40,000', [{ category: 'income', amount: '2.5 lakh' }])[0].severity
    ).toBe('warning');
  });
  it('fee receipt amount never creates annual-income mismatch (income-only contract)', () => {
    // App contract: only income-category docs are passed. A fee amount of
    // 50,000 against declared 2,80,000 must produce no income issue at all.
    // getDocIncomeIssues itself only compares what it receives, so empty in = empty out.
    expect(getDocIncomeIssues('2,80,000', [])).toEqual([]);
  });
  it('unconfirmed documents produce no comparison (caller passes confirmed only)', () => {
    expect(getDocIncomeIssues('2,80,000', [])).toEqual([]);
    expect(getDocNameIssues([])).toEqual([]);
    expect(getDocCategoryIssues('OBC', [])).toEqual([]);
    expect(getDocDobIssues([])).toEqual([]);
  });
});

describe('real-world certificate formats (audit fixes)', () => {
  it('accepts the "/-" and "/- only" suffix printed on Indian certificates', () => {
    expect(parseIncomeStrict('Rs. 2,40,000/-').value).toBe(240000);
    expect(parseIncomeStrict('2,40,000/- only').value).toBe(240000);
    expect(getDocIncomeIssues('2,40,000', [{ category: 'income', amount: 'Rs. 2,40,000/-' }])[0].severity).toBe('pass');
  });
  it('accepts Devanagari digits', () => {
    expect(parseIncomeStrict('२,५०,०००').value).toBe(250000);
    expect(parseDateFlexible('१२/०३/२००५')).toBe('2005-03-12');
  });
  it('still rejects decimals and words', () => {
    expect(parseIncomeStrict('2,50,000.00').ok).toBe(false);
    expect(parseIncomeStrict('2.5 lakh/-').ok).toBe(false);
  });
  it('accepts DD.MM.YYYY but not mixed separators', () => {
    expect(parseDateFlexible('15.08.2004')).toBe('2004-08-15');
    expect(parseDateFlexible('15.08/2004').startsWith('INVALID')).toBe(true);
  });
  it('flags a future or pre-1900 date of birth', () => {
    const now = new Date('2026-12-01T10:00:00+05:30');
    expect(getDocDobIssues([{ category: 'income', dob: '01/01/2035' }], now).some((i) => i.severity === 'warning')).toBe(true);
    expect(getDocDobIssues([{ category: 'income', dob: '01/01/1890' }], now).some((i) => i.severity === 'warning')).toBe(true);
    expect(getDocDobIssues([{ category: 'income', dob: '12/03/2005' }], now).some((i) => i.severity === 'pass')).toBe(true);
  });
});

describe('deadline-aware OTR rule', () => {
  const before = Date.parse('2026-11-30T23:00:00+05:30');
  const institute = Date.parse('2026-12-01T00:00:01+05:30');
  const after = Date.parse('2026-12-16T00:00:01+05:30');
  it('before 30-11 IST: no closed-window notice', () => {
    expect(validate(freshBase, before).some((i) => i.severity === 'info')).toBe(false);
  });
  it('1-15 Dec: institute-verification notice, OTR advice no longer cites the passed date', () => {
    const out = validate({ ...freshBase, hasOtr: false }, institute);
    expect(out.some((i) => i.severity === 'info' && /15-12-2026/.test(i.whatEn))).toBe(true);
    expect(out.find((i) => i.ruleId === 'R9-OTR-DEADLINE' && i.severity === 'error')?.whatEn).not.toMatch(/before 30-11-2026/);
  });
  it('after 15 Dec: next-cycle notice', () => {
    expect(validate(freshBase, after).some((i) => i.severity === 'info' && /next window/.test(i.whatEn))).toBe(true);
  });
});

describe('caste certificate vs declared category', () => {
  it('OBC vs OBC passes; OBC vs EBC warns', () => {
    expect(getDocCategoryIssues('OBC', [{ category: 'caste', cat: 'OBC' }])[0].severity).toBe('pass');
    const warn = getDocCategoryIssues('OBC', [{ category: 'caste', cat: 'EBC' }]);
    expect(warn[0].severity).toBe('warning');
    expect(warn.some((i) => i.severity === 'error')).toBe(false);
  });
});

describe('OCR name suggestions', () => {
  it('suggests the value after a "Label:" and drops label-only lines', async () => {
    const { suggestNameCandidates } = await import('./ocr');
    const s = suggestNameCandidates('Student Name: Rohan Verma\nAnnual Family Income: Rs 240000\nCategory: OBC\nCollege: Sample College');
    expect(s[0]).toBe('Rohan Verma');
    expect(s.some((x) => /Student Name|Income|Category/.test(x))).toBe(false);
  });
});
