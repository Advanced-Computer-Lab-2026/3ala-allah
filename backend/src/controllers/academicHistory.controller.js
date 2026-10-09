const AcademicHistory = require('../models/AcademicHistory');
const CourseCatalogue = require('../models/CourseCatalogue');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { buildAcademicHistory } = require('../services/academicHistory');
const { listAttendedYears, buildTranscript } = require('../services/transcript');
const { presentStudentCore } = require('../services/presenters');
const { renderTranscriptPdf } = require('../services/transcriptPdf');

const loadData = async (profile) => {
  const [records, courses] = await Promise.all([
    AcademicHistory.find({ student_id: profile._id }).lean(),
    CourseCatalogue.find().lean(),
  ]);
  return { records, catalogue: new Map(courses.map((c) => [c.course_code, c])) };
};

const requireYear = (req, years) => {
  const year = req.query.academicYear;
  if (!year) throw new ApiError(400, 'Choose an academic year, for example 2025-2026.', { attendedYears: years });
  if (!years.includes(year)) throw new ApiError(404, `This student has no results for ${year}.`, { attendedYears: years });
  return year;
};

// Req 54: GET /api/students/:studentRef/academic-history
exports.getAcademicHistory = asyncHandler(async (req, res) => {
  const { profile, user, advisor } = req.target;
  const { records, catalogue } = await loadData(profile);
  const history = buildAcademicHistory({ records, catalogue, major: profile.major });
  res.json({
    student: presentStudentCore({ profile, user, advisor }), // includes Advisor, major, current semester
    gpa: history.gpa,
    completedHours: history.completedHours,
    completedCourses: history.completedCourses,
    currentCourses: history.currentCourses,
    remainingCourses: history.remainingCourses,
  });
});

// Req 55 (year picker): GET /api/students/:studentRef/transcript/years
exports.getAttendedYears = asyncHandler(async (req, res) => {
  const { records } = await loadData(req.target.profile);
  res.json({ academicYears: listAttendedYears(records) });
});

// Req 55: GET /api/students/:studentRef/transcript?academicYear=2025-2026
exports.getTranscript = asyncHandler(async (req, res) => {
  const { profile, user, advisor } = req.target;
  const { records, catalogue } = await loadData(profile);
  const year = requireYear(req, listAttendedYears(records));
  res.json({
    student: presentStudentCore({ profile, user, advisor }),
    transcript: buildTranscript({ records, catalogue, academicYear: year }),
  });
});

// Req 56: GET /api/students/:studentRef/transcript/pdf?academicYear=2025-2026
exports.downloadTranscriptPdf = asyncHandler(async (req, res) => {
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
});
