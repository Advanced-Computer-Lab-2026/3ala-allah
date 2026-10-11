// Person 8, Req 54-56: GPA, academic history, transcript and PDF. No database needed.
// Run: node --test tests/academicHistory.unit.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { computeGpa, latestAttempts, attemptRank } = require('../services/gpa');
const { buildAcademicHistory } = require('../services/academicHistory');
const { listAttendedYears, buildTranscript } = require('../services/transcript');
const { gradePoints, isPassingGrade } = require('../services/grades');
const { BLOCKING_STEP, ADVISING_STATUSES } = require('../services/workflowStatus');
const { catalogue, records, rec } = require('./helpers/academicFixtures');

test('grades: GUC scale, lower is better; D passes, F does not', () => {
  assert.strictEqual(gradePoints('A+'), 0.7);
  assert.strictEqual(gradePoints('F'), 5.0);
  assert.strictEqual(gradePoints('Z'), null);
  assert.ok(isPassingGrade('D'));
  assert.ok(!isPassingGrade('F'));
  assert.ok(!isPassingGrade(null));
});

test('GPA: a makeup replaces the earlier failed attempt', () => {
  const math = latestAttempts(records).find((r) => r.course_code === 'MATH 103');
  assert.strictEqual(math.grade, 'C');
  assert.strictEqual(math.sitting, 'FIRST_MAKEUP');
});

test('GPA: in-progress courses are ignored', () => {
  assert.ok(!latestAttempts(records).some((r) => r.course_code === 'CSEN 301'));
});

test('GPA: credit-hour weighted GPA and completed hours', () => {
  // CSEN102 A(1.0)*6 + MATH103 C(3.0)*8 + CSEN202 B(2.0)*6 = 42 over 20 hours = 2.10
  const { gpa, completedHours } = computeGpa(latestAttempts(records), catalogue);
  assert.strictEqual(gpa, 2.1);
  assert.strictEqual(completedHours, 20);
});

test('GPA: a still-failed course counts in GPA but not in completed hours', () => {
  const { gpa, completedHours } = computeGpa(latestAttempts([rec('CSEN 102', 'F', 'WINTER', '2024-2025', 'FAILED')]), catalogue);
  assert.strictEqual(gpa, 5);
  assert.strictEqual(completedHours, 0);
});

test('GPA: no graded courses gives null', () => {
  assert.strictEqual(computeGpa([], catalogue).gpa, null);
});

test('attempts are ordered by year, then season, then sitting', () => {
  const a = rec('X', 'A', 'SUMMER', '2023-2024', 'COMPLETED');
  const b = rec('X', 'A', 'WINTER', '2024-2025', 'COMPLETED');
  const c = rec('X', 'A', 'WINTER', '2024-2025', 'COMPLETED', 'SECOND_MAKEUP');
  assert.ok(attemptRank(a) < attemptRank(b));
  assert.ok(attemptRank(b) < attemptRank(c));
});

test('Req 54: completed courses carry grades; current courses are the in-progress ones', () => {
  const cs = buildAcademicHistory({ records, catalogue, major: 'CS' });
  assert.deepStrictEqual(cs.completedCourses.map((c) => [c.courseCode, c.grade]),
    [['CSEN 102', 'A'], ['CSEN 202', 'B'], ['MATH 103', 'C']]);
  assert.deepStrictEqual(cs.currentCourses.map((c) => c.courseCode), ['CSEN 301']);
  assert.strictEqual(cs.gpa, 2.1);
  assert.strictEqual(cs.completedHours, 20);
});

test('Req 54: remaining courses show hours, prerequisites and season; no electives or other majors', () => {
  const cs = buildAcademicHistory({ records, catalogue, major: 'CS' });
  assert.deepStrictEqual(cs.remainingCourses.map((c) => c.courseCode), ['CSEN 502']);
  assert.strictEqual(cs.remainingCourses[0].creditHours, 6);
  assert.strictEqual(cs.remainingCourses[0].offeringSeason, 'WINTER');
  assert.deepStrictEqual(cs.remainingCourses[0].prerequisites, []);
  assert.strictEqual(cs.remainingCourses[0].recommendedSemester, 5);
  const dmet = buildAcademicHistory({ records, catalogue, major: 'DMET' });
  assert.deepStrictEqual(dmet.remainingCourses.map((c) => c.courseCode), ['DMET 502']);
});

test('Req 54: an UNDECLARED student sees every non-elective course not yet done', () => {
  const h = buildAcademicHistory({ records, catalogue, major: 'UNDECLARED' });
  assert.deepStrictEqual(h.remainingCourses.map((c) => c.courseCode), ['CSEN 502', 'DMET 502']);
});

test('Req 54: a failed course that was never retaken stays in remaining, flagged FAILED', () => {
  const only = [rec('CSEN 102', 'F', 'WINTER', '2024-2025', 'FAILED')];
  const h = buildAcademicHistory({ records: only, catalogue, major: 'CS' });
  assert.strictEqual(h.remainingCourses.find((c) => c.courseCode === 'CSEN 102').reason, 'FAILED');
  assert.strictEqual(h.completedCourses.length, 0);
});

test('Req 55: lists only years with finished results', () => {
  assert.deepStrictEqual(listAttendedYears(records), ['2024-2025']); // 2025-2026 has only an in-progress course
});

test('Req 55: transcript groups by season, regular before makeups, with the right summary', () => {
  const t = buildTranscript({ records, catalogue, academicYear: '2024-2025' });
  assert.deepStrictEqual(t.seasons.map((s) => s.season), ['WINTER', 'SPRING', 'SUMMER']);
  const winter = t.seasons[0].results;
  assert.deepStrictEqual(winter.map((r) => [r.courseCode, r.sitting]),
    [['CSEN 102', 'REGULAR'], ['MATH 103', 'REGULAR'], ['MATH 103', 'FIRST_MAKEUP']]);
  assert.strictEqual(winter[1].grade, 'F');
  assert.strictEqual(winter[1].passed, false);
  assert.strictEqual(t.seasons[1].results[0].status, 'UNATTENDED');
  assert.deepStrictEqual(t.summary, { yearGpa: 2.1, cumulativeGpa: 2.1, cumulativeCompletedHours: 20 });
});

test('Req 55: a year the student did not attend gives null', () => {
  assert.strictEqual(buildTranscript({ records, catalogue, academicYear: '2019-2020' }), null);
});

test('every advising status has a blocking step (shared with Person 3)', () => {
  ADVISING_STATUSES.forEach((s) => assert.ok(s in BLOCKING_STEP, s));
  assert.strictEqual(BLOCKING_STEP.Processed, 'None');
});

let hasPdfkit = true;
try { require.resolve('pdfkit'); } catch { hasPdfkit = false; }
test('Req 56: the transcript PDF is a valid PDF', { skip: hasPdfkit ? false : 'run: npm install pdfkit' }, async () => {
  const os = require('node:os');
  const path = require('node:path');
  const { renderTranscriptPdf } = require('../services/transcriptPdf');
  const transcript = buildTranscript({ records, catalogue, academicYear: '2024-2025' });
  const student = { studentId: '64-12345', fullName: 'Ahmed Mostafa', major: 'CS', currentSemester: 5 };
  const file = path.join(os.tmpdir(), `transcript-test-${process.pid}.pdf`);
  const doc = renderTranscriptPdf({ student, transcript });
  await new Promise((resolve) => {
    const out = fs.createWriteStream(file);
    doc.pipe(out);
    out.on('finish', resolve);
    doc.end();
  });
  const bytes = fs.readFileSync(file);
  assert.strictEqual(bytes.subarray(0, 5).toString(), '%PDF-');
  assert.ok(bytes.length > 1500);
  fs.unlinkSync(file);
});
