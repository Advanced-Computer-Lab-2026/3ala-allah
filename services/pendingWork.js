// Req 122: the Coordinator's pending-work dashboard. Every student's workflow status, blocking step and the
// requests awaiting action, grouped by student type, by request type and by Advisor.
//
// Statuses are SYSTEM-DERIVED: each one is calculated here from the student's completed workflow actions
// (services/workflowStatus.js#computeWorkflow), never read from a value someone typed. There is no endpoint
// that lets an Advisor (or anyone) set a status.
//
// Requests awaiting action are read from where each feature keeps them:
//   SLOT_CHANGE               ScheduleRequest (kind SLOT_CHANGE, Pending)          -> Advisor or Coordinator
//   EXTRA_HOURS               ExtraHoursRequest PENDING_APPROVAL                   -> Coordinator
//                             ExtraHoursRequest AWAITING_PAYMENT_CHOICE            -> the student (settlement)
//   MANDATORY_COURSE_REMOVAL  student_profiles.pending_request_types (flag only)   -> Coordinator
//   GRADUATION_PLAN           GraduationPlan SUBMITTED                             -> Coordinator
//   EXIT_EXAM                 ExitExamRequest PENDING                              -> Coordinator
//   FINANCIAL_REVERSAL        ExtraHoursFinancialRecord with an Advisor's reversal_request, not reversed yet
//                                                                                  -> Coordinator (Person 9, Req 102/120)
//   SWAP                      ScheduleRequest (kind SWAP, Open)                    -> a swap partner
// Completed normal-student swaps are counted too (they need no action).
// Each request carries its `id`, so the page can link to the screen where it is handled.
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const WorkflowAction = require('../models/WorkflowAction');
const ScheduleRequest = require('../models/ScheduleRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const FinancialRecord = require('../models/ExtraHoursFinancialRecord');
const { computeWorkflow, NORMAL_STATUSES, ADVISING_STATUSES, BLOCKING_STEP } = require('./workflowStatus');

const REQUEST_TYPES = [
  { key: 'SLOT_CHANGE', label: 'Slot change', waitingOn: 'Advisor or Coordinator' },
  { key: 'EXTRA_HOURS', label: 'Extra hours', waitingOn: 'Coordinator' },
  { key: 'MANDATORY_COURSE_REMOVAL', label: 'Mandatory-course removal', waitingOn: 'Coordinator' },
  { key: 'GRADUATION_PLAN', label: 'Graduation plan', waitingOn: 'Coordinator' },
  { key: 'EXIT_EXAM', label: 'Exit exam', waitingOn: 'Coordinator' },
  { key: 'FINANCIAL_REVERSAL', label: 'Financial reversal', waitingOn: 'Coordinator' },
  { key: 'SWAP', label: 'Group swap', waitingOn: 'Swap partner' },
];
const TYPE = Object.fromEntries(REQUEST_TYPES.map((t) => [t.key, t]));
const STUDENT_TYPES = [
  { key: 'NORMAL', label: 'Normal students', statuses: NORMAL_STATUSES },
  { key: 'ADVISING', label: 'Advising students', statuses: ADVISING_STATUSES },
];
const NO_ADVISOR = 'NONE';
const shortRef = (prefix, id) => `${prefix}-${String(id).slice(0, 8).toUpperCase()}`;

/** Every request that is waiting for someone, keyed by student id. Plus the completed-swap count. */
async function loadRequests(profiles) {
  const byStudent = new Map();
  const add = (studentId, type, extra) => {
    if (!profiles.has(studentId)) return; // a request of a student that no longer exists
    const list = byStudent.get(studentId) ?? byStudent.set(studentId, []).get(studentId);
    list.push({ type, id: null, label: TYPE[type].label, waitingOn: TYPE[type].waitingOn, reference: null, detail: null, since: null, ...extra });
  };

  const [schedule, extraHours, exitExams, plans, completedSwaps, reversals] = await Promise.all([
    ScheduleRequest.find({ $or: [{ kind: 'SLOT_CHANGE', status: 'Pending' }, { kind: 'SWAP', status: 'Open' }] }).lean(),
    ExtraHoursRequest.find({ status: { $in: ['PENDING_APPROVAL', 'AWAITING_PAYMENT_CHOICE'] } }).select('student_id request_number status total_hours created_at').lean(),
    ExitExamRequest.find({ status: 'PENDING' }).select('student_id request_number course_code created_at').lean(),
    GraduationPlan.find({ status: 'SUBMITTED' }).select('student_id submitted_at').lean(),
    ScheduleRequest.countDocuments({ kind: 'SWAP', status: 'Completed' }),
    FinancialRecord.find({ reversal_request: { $ne: null }, reversal: null })
      .select('student_id request_number status amount reversal_request').lean(),
  ]);

  for (const r of schedule) {
    if (r.kind === 'SLOT_CHANGE') {
      add(r.student_id, 'SLOT_CHANGE', { id: r._id, reference: shortRef('SC', r._id), detail: [r.course_code, String(r.component_type ?? '').toLowerCase()].filter(Boolean).join(' '), since: r.created_at });
    } else {
      add(r.student_id, 'SWAP', { id: r._id, reference: shortRef('SW', r._id), detail: r.desired_groups?.length ? `wants group ${r.desired_groups.join(' or ')}` : null, since: r.created_at });
    }
  }
  for (const r of extraHours) {
    const settling = r.status === 'AWAITING_PAYMENT_CHOICE';
    add(r.student_id, 'EXTRA_HOURS', { id: r._id, reference: r.request_number ?? shortRef('EH', r._id), since: r.created_at,
      detail: `${r.total_hours} extra hour${r.total_hours === 1 ? '' : 's'}${settling ? ', approved' : ''}`,
      ...(settling ? { waitingOn: 'Student payment choice' } : {}) });
  }
  for (const r of exitExams) add(r.student_id, 'EXIT_EXAM', { id: r._id, reference: r.request_number, detail: r.course_code, since: r.created_at });
  for (const r of plans) add(r.student_id, 'GRADUATION_PLAN', { id: r._id, since: r.submitted_at });
  for (const r of reversals) {
    add(r.student_id, 'FINANCIAL_REVERSAL', { id: r._id, reference: r.request_number, since: r.reversal_request.at,
      detail: `${r.status === 'DEFERRED' ? 'cancel deferred charge' : 'refund'} of EGP ${(r.amount / 100).toFixed(2)}` });
  }
  // Mandatory-course removal requests are only known through the profile flag the feature maintains.
  for (const p of profiles.values()) {
    if ((p.pending_request_types || []).includes('MANDATORY_COURSE_REMOVAL')) add(p._id, 'MANDATORY_COURSE_REMOVAL', {});
  }
  for (const list of byStudent.values()) list.sort((a, b) => new Date(a.since ?? 0) - new Date(b.since ?? 0));
  return { byStudent, completedSwaps };
}

/** Counts per status, in workflow order, leaving out statuses nobody is in unless `all` is set. */
function statusCounts(students, statuses, all = false) {
  return statuses.map((status) => ({ status, blockingStep: BLOCKING_STEP[status], count: students.filter((s) => s.workflowStatus === status).length }))
    .filter((row) => all || row.count > 0);
}

const groupTotals = (students) => ({
  total: students.length,
  blocked: students.filter((s) => s.blockingStep !== 'None').length,
  awaitingRequests: students.reduce((n, s) => n + s.requests.length, 0),
  studentIds: students.map((s) => s.id),
});

/** GET /api/dashboard/pending-work */
async function pendingWork() {
  const users = new Map((await User.find({ role: { $in: ['STUDENT', 'ADVISOR'] } }).select('full_name guc_email role account_status created_at').lean()).map((u) => [u._id, u]));
  const profiles = new Map((await StudentProfile.find({}).lean()).filter((p) => users.get(p._id)?.role === 'STUDENT').map((p) => [p._id, p]));

  const actions = new Map();
  for (const a of await WorkflowAction.find({ student_id: { $in: [...profiles.keys()] } }).select('student_id action_type created_at').lean()) {
    (actions.get(a.student_id) ?? actions.set(a.student_id, []).get(a.student_id)).push(a);
  }
  const { byStudent, completedSwaps } = await loadRequests(profiles);

  const order = new Map([...NORMAL_STATUSES, ...ADVISING_STATUSES].map((s, i) => [s, i]));
  const students = [...profiles.values()].map((p) => {
    const user = users.get(p._id);
    const workflow = computeWorkflow(p.student_type, actions.get(p._id) ?? [], user.created_at);
    const advisor = p.assigned_advisor_id ? users.get(p.assigned_advisor_id) : null;
    return {
      id: p._id,
      fullName: user.full_name,
      email: user.guc_email,
      studentId: p.guc_student_id,
      studentType: p.student_type,
      major: p.major ?? null,
      currentSemester: p.current_semester ?? null,
      accountStatus: user.account_status,
      advisor: advisor ? { id: advisor._id, fullName: advisor.full_name, email: advisor.guc_email } : null,
      workflowStatus: workflow.status,
      blockingStep: workflow.blockingStep,
      lastUpdated: workflow.updatedAt ?? null,
      requests: byStudent.get(p._id) ?? [],
    };
  }).sort((a, b) => (order.get(a.workflowStatus) ?? 99) - (order.get(b.workflowStatus) ?? 99) || a.fullName.localeCompare(b.fullName));

  const byType = STUDENT_TYPES.map((t) => {
    const mine = students.filter((s) => s.studentType === t.key);
    return { key: t.key, label: t.label, ...groupTotals(mine), statuses: statusCounts(mine, t.statuses, true) };
  });

  const byRequest = REQUEST_TYPES.map((t) => {
    const mine = students.filter((s) => s.requests.some((r) => r.type === t.key));
    return {
      key: t.key, label: t.label, waitingOn: t.waitingOn,
      count: mine.reduce((n, s) => n + s.requests.filter((r) => r.type === t.key).length, 0),
      studentIds: mine.map((s) => s.id),
      ...(t.key === 'SWAP' ? { completed: completedSwaps } : {}),
    };
  });

  // Advisors look after advising students only; every Advisor is listed, even with nobody assigned.
  const advising = students.filter((s) => s.studentType === 'ADVISING');
  const advisors = [...users.values()].filter((u) => u.role === 'ADVISOR').sort((a, b) => a.full_name.localeCompare(b.full_name));
  const byAdvisor = advisors.map((a) => {
    const mine = advising.filter((s) => s.advisor?.id === a._id);
    return { key: a._id, label: a.full_name, email: a.guc_email, ...groupTotals(mine), statuses: statusCounts(mine, ADVISING_STATUSES) };
  });
  const unassigned = advising.filter((s) => !s.advisor);
  if (unassigned.length) byAdvisor.push({ key: NO_ADVISOR, label: 'No Advisor assigned', email: null, ...groupTotals(unassigned), statuses: statusCounts(unassigned, ADVISING_STATUSES) });

  const totals = groupTotals(students);
  return {
    generatedAt: new Date(),
    summary: {
      students: totals.total, blocked: totals.blocked, awaitingRequests: totals.awaitingRequests,
      swaps: { open: byRequest.find((g) => g.key === 'SWAP').count, completed: completedSwaps },
    },
    groups: { studentType: byType, requestType: byRequest, advisor: byAdvisor },
    students,
  };
}

module.exports = { REQUEST_TYPES, pendingWork };
