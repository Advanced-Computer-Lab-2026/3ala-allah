// Req 43: the list of advising-student slot-change requests for an Advisor or a Coordinator.
// Req 44: the same list searched by student ID, student name or course code (?q=).
// Req 46: one request opened from that list, with the student's and the response's full details (details()).
// Req 47: the student's current slot beside the other slots of that component, with remaining seats and
//         timetable clashes (compare()).
// Req 45: filtered by request status, Advisor, course and submission date (?status=&advisorId=&course=&from=&to=).
//   Advisor      -> requests of the advising students currently assigned to them
//   Coordinator  -> every advising student's requests
// Who a student's Advisor is comes from student_profiles.assigned_advisor_id at read time, so a reassigned
// student's requests move to the new Advisor's list at once.
const SlotChangeRequest = require('../models/SlotChangeRequest');
const { SLOT_CHANGE_STATUSES } = require('../models/SlotChangeRequest');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const CourseOffering = require('../models/CourseOffering');
const { remainingOf, groupsOverlap, byWeek } = require('./offeringRules');
const { HttpError } = require('./httpError');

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

const NO_ADVISOR = 'NONE'; // advisorId value for students who have no Advisor at the moment

/** A YYYY-MM-DD day in the server's time zone: its first moment, or its last when `endOfDay`. */
function parseDay(value, name, endOfDay) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}`) : new Date(NaN);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `The "${name}" date must look like 2026-11-16.`, { errors: { [name]: 'Not a valid date.' } });
  return d;
}

/**
 * Req 43. `viewer` is the signed-in Advisor or Coordinator. Pending requests come first (they need an answer),
 * then the newest. Returns one page plus a count per status over everything the viewer may see.
 * Req 44: `query.q` keeps only the requests whose student ID, student name or course code contains it;
 * the counts then describe the matches.
 * Req 45: `status`, `advisorId` (a user id, or NONE for students without an Advisor), `course` (a course code)
 * and `from` / `to` (submission date, YYYY-MM-DD, both inclusive) narrow the list and combine with the search.
 * The counts ignore the status filter, so they show how many requests each status would give.
 * `filterOptions` lists the Advisors and courses that appear in the viewer's requests.
 */
async function listForStaff(viewer, query = {}) {
  const scope = { student_type: 'ADVISING' };
  if (viewer.role === 'ADVISOR') scope.assigned_advisor_id = viewer._id;
  const profileRows = await StudentProfile.find(scope)
    .select('guc_student_id major current_semester assigned_advisor_id').lean();
  const profiles = new Map(profileRows.map((p) => [p._id, p]));

  let rows = await SlotChangeRequest.find({ student_id: { $in: [...profiles.keys()] } }).sort({ created_at: -1 }).lean();
  const advisorOf = (r) => profiles.get(r.student_id)?.assigned_advisor_id ?? null;

  // What the filter menus offer: taken from everything the viewer may see, before any filter.
  const advisorIds = [...new Set(rows.map(advisorOf).filter(Boolean))];
  const advisorUsers = await User.find({ _id: { $in: advisorIds } }).select('full_name guc_email').lean();
  const courseNames = new Map();
  for (const r of rows) if (!courseNames.has(r.course_code)) courseNames.set(r.course_code, r.course_name ?? null);
  const filterOptions = {
    statuses: SLOT_CHANGE_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] })),
    advisors: [
      ...advisorUsers.map((a) => ({ value: a._id, label: a.full_name, email: a.guc_email })).sort((a, b) => a.label.localeCompare(b.label)),
      ...(rows.some((r) => !advisorOf(r)) ? [{ value: NO_ADVISOR, label: 'Not assigned', email: null }] : []),
    ],
    courses: [...courseNames].map(([value, name]) => ({ value, label: name ? `${value} · ${name}` : value })).sort((a, b) => a.value.localeCompare(b.value)),
  };

  const status = String(query.status ?? '').trim().toUpperCase();
  if (status && !SLOT_CHANGE_STATUSES.includes(status)) throw new HttpError(400, 'Unknown status.', { errors: { status: 'Choose Pending, Approved, Rejected or Withdrawn.' } });
  const advisorId = String(query.advisorId ?? '').trim();
  const course = String(query.course ?? '').trim();
  const from = parseDay(query.from, 'from', false);
  const to = parseDay(query.to, 'to', true);
  if (from && to && from > to) throw new HttpError(400, 'The "from" date must not be after the "to" date.', { errors: { from: 'After the "to" date.' } });

  if (advisorId) rows = rows.filter((r) => (advisorId.toUpperCase() === NO_ADVISOR ? !advisorOf(r) : advisorOf(r) === advisorId));
  if (course) rows = rows.filter((r) => compact(r.course_code) === compact(course));
  if (from) rows = rows.filter((r) => new Date(r.created_at) >= from);
  if (to) rows = rows.filter((r) => new Date(r.created_at) <= to);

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
  if (status) rows = rows.filter((r) => r.status === status);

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
    q, total, page, totalPages, counts, filterOptions,
  };
}

/** The request and its student, or 404 / 403 when the viewer may not open it. */
async function loadVisible(viewer, id) {
  const r = await SlotChangeRequest.findById(String(id)).lean();
  const profile = r && await StudentProfile.findById(r.student_id)
    .select('guc_student_id student_type major current_semester academic_standing assigned_advisor_id workflow_status').lean();
  if (!r || !profile || profile.student_type !== 'ADVISING') throw new HttpError(404, 'Slot-change request not found.');
  if (viewer.role === 'ADVISOR' && profile.assigned_advisor_id !== viewer._id) {
    throw new HttpError(403, 'You can only open slot-change requests of your assigned advising students.');
  }
  return { r, profile };
}

/**
 * Req 46: one request with everything staff need to read it. The same visibility rule as the list:
 * a Coordinator may open any advising student's request, an Advisor only their assigned students'.
 */
async function details(viewer, id) {
  const { r, profile } = await loadVisible(viewer, id);

  const ids = [r.student_id, profile.assigned_advisor_id, r.decided_by].filter(Boolean);
  const [userRows, term] = await Promise.all([
    User.find({ _id: { $in: ids } }).select('full_name guc_email role').lean(),
    r.term_id ? AcademicTerm.findById(r.term_id).select('name').lean() : null,
  ]);
  const users = new Map(userRows.map((u) => [u._id, u]));
  const base = presentRequest(r, { profiles: new Map([[profile._id, profile]]), users });
  const decider = r.decided_by ? users.get(r.decided_by) : null;
  return {
    ...base,
    student: {
      ...base.student,
      email: users.get(r.student_id)?.guc_email ?? null,
      academicStanding: profile.academic_standing ?? null,
      workflowStatus: profile.workflow_status ?? null,
    },
    term: term ? { id: term._id, name: term.name } : null,
    decidedBy: decider ? { id: decider._id, fullName: decider.full_name, role: decider.role } : null,
    withdrawnAt: r.withdrawn_at ?? null,
    updatedAt: r.updated_at ?? null,
  };
}

/** The student's schedule for the request: the one it was made on, else that term's, else the newest. */
async function scheduleFor(r) {
  const byId = r.schedule_id ? await AdvisingSchedule.findById(r.schedule_id).lean() : null;
  if (byId) return byId;
  const rows = await AdvisingSchedule.find({ student_id: r.student_id }).sort({ created_at: -1 }).lean();
  return rows.find((s) => s.term_id === r.term_id) ?? rows[0] ?? null;
}

/**
 * Req 47: compares the slot the student has now with every other slot of the same course and component.
 * For each slot: its remaining seats (calculated, never stored) and the lessons of the student's own
 * timetable it would clash with. The slot being replaced is left out of the clash check, because the
 * student gives it up. An alternative is `available` when it has a seat and no clash.
 * Everything is read live, so a seat taken a moment ago already shows here.
 */
async function compare(viewer, id) {
  const { r } = await loadVisible(viewer, id);
  const [offering, schedule] = await Promise.all([CourseOffering.findById(r.offering_id).lean(), scheduleFor(r)]);
  if (!offering) throw new HttpError(404, `The ${r.course_code} offering of this request no longer exists.`);

  const sameType = (offering.groups || []).filter((g) => g.type === r.component_type);
  const entry = schedule?.entries.find((e) => e.offering_id === r.offering_id);
  // The slot of this component the student holds today (after an approval that is the replacement slot).
  const current = sameType.find((g) => entry?.slot_ids.includes(g._id)) ?? sameType.find((g) => g._id === r.current_slot_id) ?? null;

  // The rest of the student's week: every other lesson in their schedule.
  const others = [];
  if (schedule) {
    const offerings = new Map((await CourseOffering.find({ _id: { $in: schedule.entries.map((e) => e.offering_id) } }).lean()).map((o) => [o._id, o]));
    for (const e of schedule.entries) {
      for (const g of offerings.get(e.offering_id)?.groups ?? []) {
        if (e.slot_ids.includes(g._id) && g._id !== current?._id) others.push({ ...g, course_code: e.course_code, course_name: e.course_name ?? null });
      }
    }
  }

  const present = (g) => {
    const clashes = others.filter((o) => groupsOverlap(g, o)).sort(byWeek).map((o) => ({
      courseCode: o.course_code, courseName: o.course_name, componentType: o.type, componentLabel: COMPONENT_LABEL[o.type] ?? o.type,
      groupNumber: o.group_number, day: o.day, startTime: o.start_time, endTime: o.end_time, room: o.room,
    }));
    const remainingSeats = remainingOf(g);
    return {
      slotId: g._id, groupNumber: g.group_number, day: g.day, startTime: g.start_time, endTime: g.end_time, room: g.room,
      maxCapacity: g.max_capacity, assignedCount: g.assigned_count ?? 0, remainingSeats, isFull: remainingSeats <= 0,
      clashes, available: remainingSeats > 0 && clashes.length === 0,
    };
  };
  const alternatives = sameType.filter((g) => g._id !== current?._id).sort(byWeek).map(present);

  return {
    requestId: r._id,
    status: r.status,
    course: { code: r.course_code, name: r.course_name ?? null },
    componentType: r.component_type,
    componentLabel: COMPONENT_LABEL[r.component_type] ?? r.component_type,
    hasSchedule: Boolean(schedule),
    currentSlot: current ? present(current) : null,
    alternatives,
    availableCount: alternatives.filter((a) => a.available).length,
  };
}

module.exports = { STATUS_LABEL, COMPONENT_LABEL, presentRequest, listForStaff, details, compare };
