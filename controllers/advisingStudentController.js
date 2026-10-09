// Req 50: Advisor views ALL advising students (also those assigned to other Advisors) with
//         assigned Advisor, workflow status, blocking step and last update time
// Req 51: search by student ID (XX-XXXX), full name or GUC email
// Req 52: filter by Advisor ("me" = My assigned students), major, advising reason,
//         schedule status and pending-request type — filters can be combined and cleared
// Req 53: select a student from the results to open their advising details
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicRecord = require('../models/AcademicRecord');
const WorkflowAction = require('../models/WorkflowAction');
const { ADVISING_STATUSES, BLOCKING_STEP, defaultStatus } = require('../services/workflowStatus');
const { loadCatalogue } = require('../services/courseCatalog');
const {
  advisingReasons, creditHourAllowance, courseOutcomes, REASON_LABELS, ADVISING_REASONS,
} = require('../services/academicService');
const externalData = require('../services/externalData');
const { PENDING_REQUEST_TYPES } = externalData;
const { UUID_RX, loadStudent, assertCanView, loadAdvisor } = require('../services/studentAccess');

const SORTERS = {
  name: (a, b) => a.fullName.localeCompare(b.fullName),
  studentId: (a, b) => a.studentId.localeCompare(b.studentId),
  semester: (a, b) => (a.currentSemester ?? 0) - (b.currentSemester ?? 0),
  updated: (a, b) => new Date(a.lastUpdated || 0) - new Date(b.lastUpdated || 0),
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Mongo filter on student_profiles for the filters that are stored columns. Pure -> unit tested. */
function buildProfileFilter(q, viewerId) {
  const and = [{ student_type: 'ADVISING' }];
  if (q.advisor) {
    if (q.advisor === 'me') and.push({ assigned_advisor_id: viewerId });
    else if (q.advisor === 'none') and.push({ assigned_advisor_id: null });
    else if (UUID_RX.test(q.advisor)) and.push({ assigned_advisor_id: q.advisor });
  }
  if (q.major) {
    and.push(q.major === 'UNDECLARED'
      ? { $or: [{ major: null }, { major: '' }, { major: 'UNDECLARED' }] }
      : { major: q.major });
  }
  if (q.status) {
    // Profiles without a status yet are shown as "Not Started".
    and.push(q.status === defaultStatus('ADVISING')
      ? { $or: [{ workflow_status: null }, { workflow_status: q.status }] }
      : { workflow_status: q.status });
  }
  return and.length === 1 ? and[0] : { $and: and };
}

/** Case-insensitive search on ID (prefix), full name and email. Pure -> unit tested. */
function matchesSearch(item, search) {
  const s = String(search || '').trim();
  if (!s) return true;
  const rx = new RegExp(escapeRegex(s), 'i');
  return new RegExp('^' + escapeRegex(s), 'i').test(item.studentId) || rx.test(item.fullName) || rx.test(item.email);
}

const lastActionDates = async (ids) => {
  if (!ids.length) return new Map();
  const rows = await WorkflowAction.aggregate([
    { $match: { student_id: { $in: ids } } },
    { $group: { _id: '$student_id', last: { $max: '$created_at' } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.last]));
};

const groupBy = (rows, key) => {
  const m = new Map();
  for (const r of rows) {
    const k = String(r[key]);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
};

/** Builds one row per advising student (shared by the list and the details page). */
async function buildRows(profiles) {
  const ids = profiles.map((p) => p._id);
  const advisorIds = [...new Set(profiles.map((p) => p.assigned_advisor_id).filter(Boolean))];
  const [users, advisors, records, lastDates, pending, catalogue] = await Promise.all([
    User.find({ _id: { $in: ids }, role: 'STUDENT' }).lean(),
    User.find({ _id: { $in: advisorIds } }).lean(),
    AcademicRecord.find({ student_id: { $in: ids } }).lean(),
    lastActionDates(ids),
    externalData.pendingRequestsByStudent(ids),
    loadCatalogue(),
  ]);
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const advisorById = new Map(advisors.map((a) => [String(a._id), a]));
  const recordsByStudent = groupBy(records, 'student_id');

  return profiles
    .filter((p) => userById.has(String(p._id)))
    .map((p) => {
      const user = userById.get(String(p._id));
      const advisor = advisorById.get(String(p.assigned_advisor_id));
      const status = p.workflow_status || defaultStatus('ADVISING');
      const studentRecords = recordsByStudent.get(String(p._id)) || [];
      const { gpa, reasons, labels } = advisingReasons({ profile: p, records: studentRecords, catalogue });
      return {
        id: p._id,
        fullName: user.full_name,
        email: user.guc_email,
        studentId: p.guc_student_id,
        major: p.major || 'Undeclared',
        currentSemester: p.current_semester ?? null,
        academicStanding: p.academic_standing ?? null,
        accountStatus: user.account_status,
        gpa,
        assignedAdvisor: advisor ? { id: advisor._id, fullName: advisor.full_name, email: advisor.guc_email } : null,
        advisingReasons: reasons,
        advisingReasonLabels: labels,
        workflowStatus: status,
        blockingStep: BLOCKING_STEP[status] ?? null,
        pendingRequests: pending.get(String(p._id)) || [],
        lastUpdated: lastDates.get(String(p._id)) || user.created_at || null,
        _records: studentRecords,
        _catalogue: catalogue,
      };
    });
}

const publicRow = ({ _records, _catalogue, ...row }) => row;

// GET /api/advising/students?search=&advisor=&major=&reason=&status=&pendingType=&sort=&page=&limit=
async function listAdvisingStudents(req, res, next) {
  try {
    const q = req.query;
    const page = Math.max(parseInt(q.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(q.limit, 10) || 20, 1), 100);

    const profiles = await StudentProfile.find(buildProfileFilter(q, req.user._id)).lean();
    let rows = (await buildRows(profiles)).map(publicRow);

    rows = rows.filter((r) => matchesSearch(r, q.search));
    if (q.reason && ADVISING_REASONS.includes(q.reason)) rows = rows.filter((r) => r.advisingReasons.includes(q.reason));
    if (q.pendingType && PENDING_REQUEST_TYPES[q.pendingType]) {
      rows = rows.filter((r) => r.pendingRequests.includes(q.pendingType));
    }

    const sortParam = String(q.sort || '-updated');
    const desc = sortParam.startsWith('-');
    const sorter = SORTERS[sortParam.replace(/^-/, '')] || SORTERS.updated;
    rows.sort((a, b) => (desc ? -sorter(a, b) : sorter(a, b)) || String(a.id).localeCompare(String(b.id)));

    const total = rows.length;
    res.json({
      students: rows.slice((page - 1) * limit, page * limit),
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/advising/students/filter-options  -> values for the Req 52 dropdowns
async function getFilterOptions(req, res, next) {
  try {
    const [advisors, majors] = await Promise.all([
      User.find({ role: 'ADVISOR', account_status: 'ACTIVE' }).lean(),
      StudentProfile.distinct('major', { student_type: 'ADVISING' }),
    ]);
    res.json({
      advisors: [
        { value: 'me', label: 'My assigned students' },
        { value: 'none', label: 'No advisor assigned' },
        ...advisors
          .sort((a, b) => a.full_name.localeCompare(b.full_name))
          .map((a) => ({ value: a._id, label: a.full_name, email: a.guc_email })),
      ],
      majors: [...majors.filter((m) => m && m !== 'UNDECLARED').sort(), 'UNDECLARED'],
      reasons: ADVISING_REASONS.map((value) => ({ value, label: REASON_LABELS[value] })),
      statuses: ADVISING_STATUSES,
      pendingTypes: Object.entries(PENDING_REQUEST_TYPES).map(([value, t]) => ({ value, label: t.label })),
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/advising/students/:id  (Req 53) — :id is student_profiles.student_id
async function getAdvisingStudentDetails(req, res, next) {
  try {
    const { profile } = await loadStudent(req.params.id, req.user);
    assertCanView(req.user, profile);
    const [row] = await buildRows([profile]);
    const completedHours = [...courseOutcomes(row._records).values()]
      .filter((o) => o.passed)
      .reduce((s, o) => s + (row._catalogue.get(o.code)?.creditHours || 0), 0);
    const advisor = await loadAdvisor(profile);
    res.json({
      student: {
        ...publicRow(row),
        isMine: String(profile.assigned_advisor_id) === String(req.user._id),
        assignedAdvisor: advisor ? { id: advisor._id, fullName: advisor.full_name, email: advisor.guc_email } : null,
      },
      summary: {
        gpa: row.gpa,
        completedHours,
        creditHourAllowance: creditHourAllowance(profile.current_semester, row.advisingReasons.includes('PROBATION')),
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listAdvisingStudents,
  getFilterOptions,
  getAdvisingStudentDetails,
  buildProfileFilter,
  matchesSearch,
};
