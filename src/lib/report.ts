import type { Issue } from './validate';
import { GUIDELINE_URL, SLOT_LIST_URL, SCHEME_AY } from './scheme';

// English PDF only (jsPDF cannot shape Devanagari conjuncts correctly).
// Hindi report uses browser print (correct shaping).
// jsPDF is loaded on demand so it never weighs down the first page load on mobile data.
export async function downloadEnglishPdf(issues: Issue[], studentLabel: string) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48;
  const width = 500;
  const top = 56;
  const bottom = 800; // A4 is 842pt tall; keep a footer margin
  let y = top;

  const ensure = (needed: number) => {
    if (y + needed > bottom) {
      doc.addPage();
      y = top;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('ScholarshipSathi - Readiness Report (English)', margin, y);
  y += 22;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Scheme: PM YASASVI Top Class College OBC/EBC/DNT | AY ${SCHEME_AY}`, margin, y);
  y += 14;
  doc.text(`Student (masked label): ${studentLabel} | Date: ${new Date().toLocaleDateString('en-IN')}`, margin, y);
  y += 14;
  const guide = doc.splitTextToSize(`Guideline: ${GUIDELINE_URL}`, width);
  doc.text(guide, margin, y);
  y += guide.length * 12 + 14;

  const groups: Array<[string, Issue[]]> = [
    ['MUST FIX', issues.filter((i) => i.severity === 'error')],
    ['REVIEW', issues.filter((i) => i.severity === 'warning')],
    ['NOTE', issues.filter((i) => i.severity === 'info')],
    ['LOOKS OK', issues.filter((i) => i.severity === 'pass')],
  ];

  for (const [title, list] of groups) {
    if (list.length === 0) continue;
    ensure(40);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(`${title} (${list.length})`, margin, y);
    y += 16;
    doc.setFontSize(10);
    for (const it of list) {
      // Measure title and body first, so a wrapped title never overlaps its body
      // and an item is never split awkwardly across a page break.
      doc.setFont('helvetica', 'bold');
      const head: string[] = doc.splitTextToSize(`[${it.ruleId}] ${it.whatEn}`, width);
      doc.setFont('helvetica', 'normal');
      const body: string[] = doc.splitTextToSize(
        `Fields: ${it.fieldsEn}\nWhy: ${it.whyEn}\nNext: ${it.nextEn}\nSource: ${it.section} | ${it.sourceUrl}`,
        width
      );
      ensure(head.length * 13 + body.length * 12 + 10);
      doc.setFont('helvetica', 'bold');
      doc.text(head, margin, y);
      y += head.length * 13;
      doc.setFont('helvetica', 'normal');
      doc.text(body, margin, y);
      y += body.length * 12 + 10;
    }
  }

  ensure(40);
  doc.setFont('helvetica', 'bold');
  doc.text('Verify institution:', margin, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.text(SLOT_LIST_URL, margin, y, { maxWidth: width });

  doc.save('ScholarshipSathi-TopClass-readiness-EN.pdf');
}
