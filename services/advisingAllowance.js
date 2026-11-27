'use strict';
// Req 59: advising reasons, credit-hour allowance, workflow status, bachelor eligibility.
const C = require('./advisingConstants');

const norm = (s) => String(s || '').trim().toUpperCase();
// Course codes are stored as "CSEN 102" in records but "CSEN102" in the curriculum lists: compare without spaces.
const normCourse = (s) => norm(s).replace(/\s+/g, '');

/**
 * Probation, decided the same way everywhere in the app: the student's recorded academic standing (the one drafts,
 * extra hours and graduation plans use) when there is one, else the Req 59 rule "GPA 3.70 or above" on the GUC scale.
 * Before, this summary used only the GPA while the rest of the app used the standing, so they could disagree.
 */
function isProbation(student) {
  const standing = norm(student.academicStanding);
  if (standing) return standing === 'PROBATION';
  if (typeof student.gpa === 'number' && !Number.isNaN(student.gpa)) return student.gpa >= C.PROBATION_GPA;
  return false;
}

/**
 * student.transcript: [{ code, semester, status: 'passed'|'failed'|'unattended', season? }]
 */
function getAdvisingReasons(student) {
  const reasons = [];
  const transcript = student.transcript || [];
  if (isProbation(student)) reasons.push(C.ADVISING_REASONS.PROBATION);

  const failedBySeason = {};
  transcript.filter((t) => t.status === 'failed').forEach((t) => {
    const key = t.season || 'ANY';
    failedBySeason[key] = (failedBySeason[key] || 0) + 1;
  });
  if (Object.values(failedBySeason).some((n) => n > 2)) reasons.push(C.ADVISING_REASONS.FAILED_MORE_THAN_TWO);

  if (transcript.some((t) => t.status === 'unattended')) reasons.push(C.ADVISING_REASONS.UNATTENDED);
  if (!['CS', 'CSEN', 'DMET'].includes(norm(student.major))) reasons.push(C.ADVISING_REASONS.UNDECLARED_MAJOR);
  if (student.transferred) reasons.push(C.ADVISING_REASONS.TRANSFER);
  return reasons;
}

/** Credit-hour allowance. Probation: 25% less, rounded UP, no increase possible. */
function calculateAllowance(student) {
  const standard = C.standardAllowance(student.currentSemester);
  if (standard === null) {
    return { standard: null, allowed: null, probation: isProbation(student), canIncrease: false, note: 'Allowance is defined from semester 3 onward' };
  }
  const probation = isProbation(student);
  const allowed = probation ? Math.ceil(standard * (1 - C.PROBATION_REDUCTION)) : standard;
  return { standard, allowed, probation, canIncrease: !probation };
}

/**
 * Bachelor-project eligibility (req 59).
 * Eligible when every course of semesters 1-6 is passed and every English course (incl. RPW) is passed.
 * Exception: one or two FAILED courses from semesters 1-6 are tolerated if all English courses are complete.
 */
function bachelorEligibility(student, curriculum) {
  const passed = new Set((student.transcript || []).filter((t) => t.status === 'passed').map((t) => normCourse(t.code)));
  const failed = new Set((student.transcript || []).filter((t) => t.status === 'failed').map((t) => normCourse(t.code)));
  const required = (curriculum.semesters1to6 || []).map(normCourse);
  const english = (curriculum.english || []).map(normCourse);

  const missing = required.filter((c) => !passed.has(c));
  const missingEnglish = english.filter((c) => !passed.has(c));
  const missingAreAllFailed = missing.every((c) => failed.has(c));

  let eligible = false;
  let reason;
  if (missingEnglish.length) reason = `English courses not completed: ${missingEnglish.join(', ')}`;
  else if (missing.length === 0) eligible = true;
  else if (missing.length <= 2 && missingAreAllFailed) eligible = true;
  else if (missing.length > 2) reason = `${missing.length} courses from semesters 1-6 are not completed`;
  else reason = 'Courses from semesters 1-6 are unattended (only failed courses may remain)';
  return { eligible, reason, missingCourses: missing, missingEnglish };
}

/**
 * Workflow status is derived, never selected manually (req 59).
 * ctx: { hasDraft, draftReady, hasPendingSlotChange, hasPendingApproval, awaitingPaymentChoice,
 *        deferredToNextInstallment, readyToProcess, processed, reopened }
 * The upstream status owner (Persons 4/5/8) can pass their own flags; the order below mirrors the
 * status list from req 6.
 */
function calculateWorkflowStatus(ctx = {}) {
  if (ctx.reopened && !ctx.processed) return 'Reopened';
  if (ctx.processed) return 'Processed';
  if (ctx.readyToProcess) return 'Ready to Process';
  if (ctx.deferredToNextInstallment) return 'Deferred to Next Installment';
  if (ctx.awaitingPaymentChoice) return 'Awaiting Payment Choice';
  if (ctx.hasPendingApproval) return 'Pending Approval';
  if (ctx.hasPendingSlotChange) return 'Change Request Pending';
  if (ctx.draftReady) return 'Ready for Student Review';
  if (ctx.hasDraft) return 'Draft';
  return 'Not Started';
}

function buildAdvisingSummary(student, curriculum, workflowCtx) {
  return {
    studentId: student.studentId,
    fullName: student.fullName,
    major: student.major,
    currentSemester: student.currentSemester,
    gpa: student.gpa,
    advisingReasons: getAdvisingReasons(student).map((code) => ({ code, label: C.REASON_LABELS[code] })),
    allowance: calculateAllowance(student),
    scheduleStatus: student.workflowStatus || calculateWorkflowStatus(workflowCtx), // team's services/workflowStatus.js owns the stored value
    bachelorProject: bachelorEligibility(student, curriculum),
  };
}

module.exports = { isProbation, getAdvisingReasons, calculateAllowance, bachelorEligibility, calculateWorkflowStatus, buildAdvisingSummary };
