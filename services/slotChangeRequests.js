// Req 43: the list of advising-student slot-change requests for an Advisor or a Coordinator.
// Req 44: the same list searched by student ID, student name or course code (?q=).
//   Advisor      -> requests of the advising students currently assigned to them
//   Coordinator  -> every advising student's requests
// Who a student's Advisor is comes from student_profiles.assigned_advisor_id at read time, so a reassigned
// student's requests move to the new Advisor's list at once.
const SlotChangeRequest = require('../models/SlotChangeRequest');
const { SLOT_CHANGE_STATUSES } = require('../models/SlotChangeRequest');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');

const STATUS_LABEL = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', WITHDRAWN: 'Withdrawn' };
const COMPONENT_LABEL = { LECTURE: 'Lecture', TUTORIAL: 'Tutorial', LAB: 'Lab' };

const presentSlot = (s) => (s ? {
  groupNumber: s.group_number ?? null, day: s.day ?? null, startTime: s.start_time ?? null, endTime: s.end_time ?? null, room: s.room ?? null,
} : null);

function presentRequest(r, { profiles, users }) {
  const profile = profiles.get(r.student_id);
  const advisor = profile?.assigned_advisor_id ? users.get(profile.assigned_advisor_id) : null;
  return {
    id: r._id,
    requestNumber: r.request_number,
    status: r.status,
    statusLabel: STATUS_LABEL[r.status] ?? r.status,
    student: {
      id: r.student_id,
      studentId: profile?.guc_student_id ?? null,
      fullName: users.get(r.student_id)?.full_name ?? 'Unknown student',
      major: profile?.major ?? null,
      currentSemester: profile?.current_semester ?? null,
    },
    advisor: advisor ? { id: advisor._id, fullName: advisor.full_name, email: advisor.guc_email } : null,
    course: { code: r.course_code, name: r.course_name ?? null },
    componentType: r.component_type,
    componentLabel: COMPONENT_LABEL[r.component_type] ?? r.component_type,
    currentSlot: presentSlot(r.current_slot),
    preferenceNote: r.preference_note || null,
    replacementSlot: presentSlot(r.replacement_slot),
    responseNote: r.response_note || null,
    submittedAt: r.created_at,
    decidedAt: r.decided_at ?? null,
  };
}

// Search text is compared without case, and without spaces or dashes for IDs and course codes, so
// "csen301" finds CSEN 301 and "531004" finds 53-1004.
const fold = (v) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const compact = (v) => fold(v).replace(/[\s-]/g, '');
const MAX_SEARCH = 100;

/**
 * Req 43. `viewer` is the signed-in Advisor or Coordinator. Pending requests come first (they need an answer),
 * then the newest. Returns one page plus a count per status over everything the viewer may see.
 * Req 44: `query.q` keeps only the requests whose student ID, student name or course code contains it;
 * the counts then describe the matches.
 */
async function listForStaff(viewer, query = {}) {
  const scope = { student_type: 'ADVISING' };
  if (viewer.role === 'ADVISOR') scope.assigned_advisor_id = viewer._id;
  const profileRows = await StudentProfile.find(scope)
    .select('guc_student_id major current_semester assigned_advisor_id').lean();
  const profiles = new Map(profileRows.map((p) => [p._id, p]));

  let rows = await SlotChangeRequest.find({ student_id: { $in: [...profiles.keys()] } }).sort({ created_at: -1 }).lean();

  const q = String(query.q ?? '').trim().slice(0, MAX_SEARCH);
  if (q) {
    const text = fold(q);
    const tight = compact(q);
    const studentIds = [...new Set(rows.map((r) => r.student_id))];
    const names = new Map((await User.find({ _id: { $in: studentIds } }).select('full_name').lean()).map((u) => [u._id, u.full_name]));
    rows = rows.filter((r) => fold(names.get(r.student_id)).includes(text)
      || (tight && (compact(profiles.get(r.student_id)?.guc_student_id).includes(tight) || compact(r.course_code).includes(tight))));
  }
  rows.sort((a, b) => (b.status === 'PENDING') - (a.status === 'PENDING')); // stable: keeps newest first inside each part

  const counts = Object.fromEntries(SLOT_CHANGE_STATUSES.map((s) => [s, 0]));
  for (const r of rows) counts[r.status] += 1;

  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  const total = rows.length;
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  const page = Math.min(Math.max(parseInt(query.page, 10) || 1, 1), totalPages);
  const pageRows = rows.slice((page - 1) * limit, page * limit);

  const userIds = new Set();
  for (const r of pageRows) {
    userIds.add(r.student_id);
    const advisorId = profiles.get(r.student_id)?.assigned_advisor_id;
    if (advisorId) userIds.add(advisorId);
  }
  const users = new Map((await User.find({ _id: { $in: [...userIds] } }).select('full_name guc_email').lean()).map((u) => [u._id, u]));

  return {
    scope: viewer.role === 'ADVISOR' ? 'ASSIGNED_STUDENTS' : 'ALL_ADVISING_STUDENTS',
    requests: pageRows.map((r) => presentRequest(r, { profiles, users })),
    q, total, page, totalPages, counts,
  };
}

module.exports = { STATUS_LABEL, COMPONENT_LABEL, presentRequest, listForStaff };
