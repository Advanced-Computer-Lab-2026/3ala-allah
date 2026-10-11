// Person 8 - academic history and transcript (Req 54-56).
//   Req 54  completed (with grades), current and remaining courses + Advisor, major, GPA, completed hours, semester
//   Req 55  pick an attended academic year and see its transcript (Winter / Spring / Summer + makeup sittings)
//   Req 56  download the displayed transcript as a PDF
// Access (own record only for a student) is enforced by middleware/studentAccess.js.
const AcademicRecord = require('../models/AcademicRecord');
const Course = require('../models/Course');
const { HttpError } = require('../services/httpError');
const { buildAcademicHistory } = require('../services/academicHistory');
const { listAttendedYears, buildTranscript } = require('../services/transcript');
const { presentStudentCore } = require('../services/presenters');
const { renderTranscriptPdf } = require('../services/transcriptPdf');

const loadData = async (profile) => {
  const [records, courses] = await Promise.all([
    AcademicRecord.find({ student_id: profile._id }).lean(),
    Course.find().lean(),
  ]);
  return { records, catalogue: new Map(courses.map((c) => [c.course_code, c])) };
};

const requireYear = (req, years) => {
  const year = req.query.academicYear;
  if (!year) throw new HttpError(400, 'Choose an academic year, for example 2025-2026.', { errors: { attendedYears: years } });
  if (!years.includes(year)) throw new HttpError(404, `This student has no results for ${year}.`, { errors: { attendedYears: years } });
  return year;
};

// Req 54: GET /api/records/:studentRef/academic-history
async function getAcademicHistory(req, res) {
  const { profile, user, advisor } = req.target;
  const { records, catalogue } = await loadData(profile);
  const history = buildAcademicHistory({ records, catalogue, major: profile.major });
  res.json({
    student: presentStudentCore({ profile, user, advisor }), // Advisor, major, current semester
    gpa: history.gpa,
    completedHours: history.completedHours,
    completedCourses: history.completedCourses,
    currentCourses: history.currentCourses,
    remainingCourses: history.remainingCourses,
  });
}

// Req 55 (year picker): GET /api/records/:studentRef/transcript/years
async function getAttendedYears(req, res) {
  const { records } = await loadData(req.target.profile);
  res.json({ academicYears: listAttendedYears(records) });
}

// Req 55: GET /api/records/:studentRef/transcript?academicYear=2025-2026
async function getTranscript(req, res) {
  const { profile, user, advisor } = req.target;
  const { records, catalogue } = await loadData(profile);
  const year = requireYear(req, listAttendedYears(records));
  res.json({
    student: presentStudentCore({ profile, user, advisor }),
    transcript: buildTranscript({ records, catalogue, academicYear: year }),
  });
}

// Req 56: GET /api/records/:studentRef/transcript/pdf?academicYear=2025-2026
async function downloadTranscriptPdf(req, res) {
  const { profile, user, advisor } = req.target;
  const { records, catalogue } = await loadData(profile);
  const year = requireYear(req, listAttendedYears(records));
  const student = presentStudentCore({ profile, user, advisor });
  const transcript = buildTranscript({ records, catalogue, academicYear: year });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="transcript-${student.studentId}-${year}.pdf"`);
  const doc = renderTranscriptPdf({ student, transcript });
  doc.pipe(res);
  doc.end();
}

module.exports = { getAcademicHistory, getAttendedYears, getTranscript, downloadTranscriptPdf };
