// Req 56: renders the transcript returned by academicService.buildTranscript() as a PDF.
const PDFDocument = require('pdfkit');

const fmt = (n) => (n == null ? '—' : Number(n).toFixed(2));
const STATUS = { COMPLETED: 'Passed', FAILED: 'Failed', UNATTENDED: 'Unattended', IN_PROGRESS: 'In progress' };

/**
 * @param {object} student   { fullName, studentId, email, major, currentSemester }
 * @param {object} transcript  result of buildTranscript()
 * @param {import('stream').Writable} out  e.g. the Express response
 */
function writeTranscriptPdf(student, transcript, out) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Transcript ${transcript.academicYear}` } });
  doc.pipe(out);
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  doc.font('Helvetica-Bold').fontSize(16).text('German University in Cairo', { align: 'center' });
  doc.font('Helvetica').fontSize(12).text(`Academic Transcript — ${transcript.academicYear}`, { align: 'center' });
  doc.moveDown();

  doc.fontSize(10);
  [
    ['Student', student.fullName],
    ['Student ID', student.studentId],
    ['GUC email', student.email],
    ['Major', student.major],
    ['Current semester', student.currentSemester ?? '—'],
  ].forEach(([k, v]) => doc.font('Helvetica-Bold').text(`${k}: `, { continued: true }).font('Helvetica').text(String(v ?? '—')));
  doc.moveDown();

  // Columns: code | name | hours | grade | points | status
  const cols = [
    { title: 'Code', w: 70 },
    { title: 'Course', w: width - 70 - 45 - 45 - 50 - 75 },
    { title: 'Hours', w: 45, align: 'right' },
    { title: 'Grade', w: 45, align: 'center' },
    { title: 'Points', w: 50, align: 'right' },
    { title: 'Status', w: 75, align: 'right' },
  ];
  const row = (cells, bold = false) => {
    if (doc.y > doc.page.height - 90) doc.addPage();
    const y = doc.y;
    let x = left;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    let h = 0;
    cells.forEach((c, i) => {
      const opts = { width: cols[i].w - 4, align: cols[i].align || 'left' };
      doc.text(String(c), x, y, opts);
      h = Math.max(h, doc.heightOfString(String(c), opts));
      x += cols[i].w;
    });
    doc.y = y + h + 4;
    doc.x = left;
  };

  for (const section of transcript.sections) {
    if (doc.y > doc.page.height - 140) doc.addPage();
    doc.moveDown(0.5).font('Helvetica-Bold').fontSize(11).text(section.title, left);
    doc.moveDown(0.3);
    row(cols.map((c) => c.title), true);
    doc.moveTo(left, doc.y - 2).lineTo(left + width, doc.y - 2).strokeColor('#999').stroke();
    for (const r of section.rows) {
      const name = section.key.endsWith('MAKEUP') ? `${r.name} (${r.seasonLabel})` : r.name;
      row([r.code, name, r.creditHours, r.grade ?? '—', fmt(r.gradePoints), STATUS[r.status] || r.status]);
    }
    doc.font('Helvetica').fontSize(9)
      .text(`Term GPA: ${fmt(section.termGpa)}    Hours attempted: ${section.hoursAttempted}    Hours earned: ${section.hoursEarned}`, left);
  }

  doc.moveDown();
  doc.font('Helvetica-Bold').fontSize(10)
    .text(`Year GPA: ${fmt(transcript.yearGpa)}    Cumulative GPA: ${fmt(transcript.cumulativeGpa)}    ` +
      `Cumulative hours earned: ${transcript.cumulativeHoursEarned}`, left);
  doc.moveDown(0.5).font('Helvetica').fontSize(8).fillColor('#666')
    .text('GUC grading scale: 0.7 (A+) is the highest grade, 4.0 (D) is the lowest passing grade, 5.0 (F) is a fail.', left)
    .text(`Generated on ${new Date().toISOString().slice(0, 10)} by the University Schedule Management System.`, left);

  doc.end();
}

module.exports = { writeTranscriptPdf };
