// Req 56 - renders the DISPLAYED transcript (same object the JSON endpoint returns) into a PDF with pdfkit.
// pdfkit is loaded when a PDF is requested, so the app starts even before `npm install pdfkit` has run.

const SEASON_LABEL = { WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer' };
const SITTING_LABEL = { REGULAR: 'Regular', FIRST_MAKEUP: 'First makeup', SECOND_MAKEUP: 'Second makeup' };
const COLS = [
  { key: 'courseCode', title: 'Code', x: 50, w: 70 },
  { key: 'courseName', title: 'Course', x: 120, w: 205 },
  { key: 'creditHours', title: 'Hrs', x: 325, w: 30 },
  { key: 'sitting', title: 'Sitting', x: 355, w: 85 },
  { key: 'grade', title: 'Grade', x: 440, w: 45 },
  { key: 'status', title: 'Result', x: 485, w: 60 },
];
const INK = '#1B2A41';
const MUTED = '#5B6777';
const LINE = '#C9D1DA';

const resultLabel = (r) => {
  if (r.status === 'UNATTENDED') return 'Unattended';
  return r.passed ? 'Passed' : 'Failed';
};

const cell = (r, key) => {
  if (key === 'sitting') return SITTING_LABEL[r.sitting] || r.sitting;
  if (key === 'status') return resultLabel(r);
  if (key === 'grade') return r.grade || '-';
  const v = r[key];
  return v === null || v === undefined ? '-' : String(v);
};

const renderTranscriptPdf = ({ student, transcript }) => {
  const PDFDocument = require('pdfkit');
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Transcript ${transcript.academicYear} - ${student.studentId}` } });

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(18).text('German University in Cairo', { align: 'left' });
  doc.font('Helvetica').fontSize(11).fillColor(MUTED).text('Academic transcript (system generated)');
  doc.moveDown(0.8);

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text(student.fullName);
  doc.font('Helvetica').fontSize(10).fillColor(MUTED);
  doc.text(`Student ID: ${student.studentId}    Major: ${student.major || '-'}    Semester: ${student.currentSemester ?? '-'}`);
  doc.text(`Academic year: ${transcript.academicYear}`);
  doc.moveDown(0.6);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor(LINE).stroke();
  doc.moveDown(0.6);

  transcript.seasons.forEach((season) => {
    if (doc.y > 700) doc.addPage();
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text(`${SEASON_LABEL[season.season]} semester`);
    doc.moveDown(0.3);

    let y = doc.y;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED);
    COLS.forEach((c) => doc.text(c.title, c.x, y, { width: c.w }));
    y += 14;
    doc.moveTo(50, y - 2).lineTo(545, y - 2).strokeColor(LINE).stroke();

    doc.font('Helvetica').fontSize(9).fillColor(INK);
    season.results.forEach((r) => {
      if (y > 760) { doc.addPage(); y = 50; }
      COLS.forEach((c) => doc.text(cell(r, c.key), c.x, y, { width: c.w - 4, lineBreak: false, ellipsis: true }));
      y += 15;
    });
    doc.y = y + 10;
    doc.x = 50;
  });

  if (doc.y > 720) doc.addPage();
  doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor(LINE).stroke();
  doc.moveDown(0.5);
  const { yearGpa, cumulativeGpa, cumulativeCompletedHours } = transcript.summary;
  doc.font('Helvetica-Bold').fontSize(10).fillColor(INK);
  doc.text(`Year GPA: ${yearGpa ?? '-'}      Cumulative GPA: ${cumulativeGpa ?? '-'}      Completed hours: ${cumulativeCompletedHours}`, 50);
  doc.moveDown(0.4);
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('GUC grading scale: 1.0 is the highest grade and 5.0 the lowest. Generated on ' + new Date().toISOString().slice(0, 10) + '.', 50);

  return doc; // caller pipes it to the response and calls doc.end()
};

module.exports = { renderTranscriptPdf };
