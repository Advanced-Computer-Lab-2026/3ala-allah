// Req 54: academic history (completed courses with grades, current courses, remaining courses)
//         + Advisor, major, GPA, completed hours, current semester
// Req 55: select an attended academic year and view its transcript
// Req 56: download the displayed transcript as a PDF
// Req 61: failed and unattended courses as mandatory-course candidates
// Req 59: advising reason, credit-hour allowance, schedule status, bachelor eligibility (Sprint 2)
//
// Access: an Advising Student sees only their own data (`:studentId` = "me" or their own id);
// Advisors and Coordinators see any advising student (enforced in services/studentAccess.js).
const AcademicRecord = require('../models/AcademicRecord');
const { loadCatalogue } = require('../services/courseCatalog');
const {
  buildAcademicHistory, listAttendedYears, buildTranscript, mandatoryCandidates,
  advisingReasons, creditHourAllowance, bachelorEligibility,
} = require('../services/academicService');
const externalData = require('../services/externalData');
const { BLOCKING_STEP, defaultStatus } = require('../services/workflowStatus');
const { HttpError, loadStudent, assertCanView, loadAdvisor } = require('../services/studentAccess');
const { writeTranscriptPdf } = require('../services/transcriptPdf');

const YEAR_RX = /^\d{4}\/\d{4}$/;

async function loadAcademicData(req, options) {
  const { profile, user } = await loadStudent(req.params.studentId, req.user);
  assertCanView(req.user, profile, options);
  const [records, catalogue] = await Promise.all([
    AcademicRecord.find({ student_id: profile._id }).lean(),
    loadCatalogue(),
  ]);
  return { profile, user, records, catalogue };
}

// GET /api/academic/:studentId/history   (Req 54)
async function getAcademicHistory(req, res, next) {
  try {
    const data = await loadAcademicData(req);
    const advisor = await loadAdvisor(data.profile);
    res.json(buildAcademicHistory({ ...data, advisor }));
  } catch (err) {
    next(err);
  }
}

// GET /api/academic/:studentId/transcript/years   (Req 55 — the year dropdown)
async function getTranscriptYears(req, res, next) {
  try {
    const { records } = await loadAcademicData(req);
    res.json({ years: listAttendedYears(records) });
  } catch (err) {
    next(err);
  }
}

async function transcriptFor(req) {
  const year = String(req.query.year || '');
  if (!YEAR_RX.test(year)) throw new HttpError(400, 'Choose an academic year, e.g. 2025/2026');
  const data = await loadAcademicData(req);
  if (!listAttendedYears(data.records).includes(year)) {
    throw new HttpError(404, `No results found for the academic year ${year}`);
  }
  return { ...data, year, transcript: buildTranscript({ records: data.records, year, catalogue: data.catalogue }) };
}

// GET /api/academic/:studentId/transcript?year=2025/2026   (Req 55)
async function getTranscript(req, res, next) {
  try {
    const { transcript } = await transcriptFor(req);
    res.json(transcript);
  } catch (err) {
    next(err);
  }
}

// GET /api/academic/:studentId/transcript/pdf?year=2025/2026   (Req 56)
async function downloadTranscriptPdf(req, res, next) {
  try {
    const { profile, user, transcript, year } = await transcriptFor(req);
    const filename = `transcript_${profile.guc_student_id}_${year.replace('/', '-')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    writeTranscriptPdf(
      {
        fullName: user.full_name,
        studentId: profile.guc_student_id,
        email: user.guc_email,
        major: profile.major || 'Undeclared',
        currentSemester: profile.current_semester,
      },
      transcript,
      res
    );
  } catch (err) {
    next(err);
  }
}

// GET /api/academic/:studentId/mandatory-courses   (Req 61 — Advisor / Coordinator)
async function getMandatoryCourses(req, res, next) {
  try {
    const { profile, records, catalogue } = await loadAcademicData(req);
    const removedCodes = await externalData.approvedRemovalCodes(profile._id);
    const courses = mandatoryCandidates({ records, catalogue, removedCodes });
    res.json({
      courses,
      totalMandatoryHours: courses.filter((c) => c.mandatory).reduce((s, c) => s + c.creditHours, 0),
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/academic/:studentId/advising-info   (Req 59 — Advisor / Coordinator / Administrator)
async function getAdvisingInfo(req, res, next) {
  try {
    const { profile, records, catalogue } = await loadAcademicData(req, { allowAdmin: true });
    const { gpa, reasons, labels } = advisingReasons({ profile, records, catalogue });
    const status = profile.workflow_status || defaultStatus('ADVISING');
    res.json({
      gpa,
      advisingReasons: reasons,
      advisingReasonLabels: labels,
      creditHourAllowance: creditHourAllowance(profile.current_semester, reasons.includes('PROBATION')),
      scheduleStatus: status,
      blockingStep: BLOCKING_STEP[status] ?? null,
      bachelorProject: bachelorEligibility({ profile, records, catalogue }),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getAcademicHistory,
  getTranscriptYears,
  getTranscript,
  downloadTranscriptPdf,
  getMandatoryCourses,
  getAdvisingInfo,
};
