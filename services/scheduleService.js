// Req 31-34, 49 (Person 7): read-only views of a student's schedule (standard or advising).
// A normal student's schedule is never stored on its own. It is built on read:
//   student_group_assignments (Req 30) -> schedule_templates (Req 28) -> course_offerings.groups (Req 22)
// so a change to an offering's slot shows up here at once. Nothing in this file writes to the database.
const GroupAssignment = require('../models/GroupAssignment');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const { resolveEntries, weeklyCalendar } = require('./templateRules');
const { TYPE_LABEL } = require('./offeringRules');
const { getCurrentTerm, termStatus } = require('./termRules');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingSchedule = require('../models/AdvisingSchedule');

const offeringMap = async (termId, ids = null) => {
  const filter = ids ? { _id: { $in: ids } } : { term_id: termId };
  return new Map((await CourseOffering.find(filter).lean()).map((o) => [o._id, o]));
};

// The slot as the student sees it: course, kind of class, group number, day, time, room.
const slotView = (s) => ({
  slot_id: s.slot_id, offering_id: s.offering_id, course_code: s.course_code, course_name: s.course_name,
  type: s.type, type_label: TYPE_LABEL?.[s.type] ?? s.type, group_number: s.group_number,
  day: s.day, start_time: s.start_time, end_time: s.end_time, room: s.room, label: s.label,
});

const calendarView = (slots) => weeklyCalendar(slots).map((d) => ({
  day: d.day, label: d.label, is_day_off: d.slots.length === 0, slots: d.slots.map(slotView),
}));

/** The assignment a student is shown: the current term's, else their most recent one. */
async function findAssignment(studentId) {
  const rows = await GroupAssignment.find({ student_id: studentId }).lean();
  if (!rows.length) return null;
  const term = await getCurrentTerm();
  return (term && rows.find((r) => r.term_id === term._id))
    || rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
}

/**
 * Turns schedule entries (offering + slot ids) into what the student sees: every course with its credit
 * hours, every slot and the weekly calendar. Shared by standard schedules and advising schedules.
 */
async function buildSchedule({ termId, entries, studyGroup = null }) {
  const term = await AcademicTerm.findById(termId).lean();
  const offerings = await offeringMap(termId, entries.map((e) => e.offering_id));
  const { courses, slots, missing } = resolveEntries(entries, offerings);

  const courseDocs = await Course.find({ _id: { $in: [...offerings.values()].map((o) => o.course_id) } }).lean();
  const creditsById = new Map(courseDocs.map((c) => [c._id, c.credit_hours]));

  const registered = courses.map((c) => {
    const offering = offerings.get(c.offering_id);
    return {
      offering_id: c.offering_id,
      course_code: c.course_code,
      course_name: c.course_name,
      credit_hours: offering ? (creditsById.get(offering.course_id) ?? null) : null,
      instructors: c.instructors || [],
      available: c.available,
      slots: (c.slots || []).map(slotView),
    };
  });
  const total_credit_hours = registered.reduce((sum, c) => sum + (Number(c.credit_hours) || 0), 0);

  return {
    term: term ? { term_id: term._id, name: term.name } : { term_id: termId, name: null },
    study_group: studyGroup,
    courses: registered,
    total_credit_hours,
    slots: slots.map(slotView),
    calendar: calendarView(slots),
    warnings: missing, // e.g. an offering was deleted after the schedule was built
  };
}

/**
 * The full schedule of one normal student, or null when no standard schedule has been assigned yet.
 * Returns the term, the study group, every course (with credit hours), every slot and the weekly calendar.
 */
async function loadSchedule(studentId) {
  const assignment = await findAssignment(studentId);
  if (!assignment) return null;
  const template = await ScheduleTemplate.findById(assignment.template_id).lean();
  if (!template) return null;
  return buildSchedule({
    termId: template.term_id,
    entries: template.entries,
    studyGroup: { template_id: template._id, major: template.major, semester: template.semester, study_group: template.study_group },
  });
}

/**
 * The schedule an Advisor or Coordinator built for one Advising Student: the current term's, else the most
 * recent one. Null when none exists yet. Who may see it is decided by the caller (workflow status).
 */
async function loadAdvisingSchedule(studentId) {
  const rows = await AdvisingSchedule.find({ student_id: studentId }).lean();
  if (!rows.length) return null;
  const term = await getCurrentTerm();
  const schedule = (term && rows.find((r) => r.term_id === term._id))
    || rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
  return buildSchedule({ termId: schedule.term_id, entries: schedule.entries });
}

/**
 * Req 34: the other standard schedule groups of the same term whose set of course codes is exactly the
 * student's (no extra and no missing subject), each with its complete weekly schedule.
 */
async function listEligibleGroups(studentId) {
  const assignment = await findAssignment(studentId);
  if (!assignment) return null;
  const mine = await ScheduleTemplate.findById(assignment.template_id).lean();
  if (!mine) return null;

  const key = (t) => [...new Set(t.entries.map((e) => e.course_code))].sort().join('|');
  const myKey = key(mine);

  const candidates = (await ScheduleTemplate.find({ term_id: mine.term_id, is_published: true }).lean())
    .filter((t) => t._id !== mine._id && key(t) === myKey);

  const offerings = await offeringMap(mine.term_id);
  const term = await AcademicTerm.findById(mine.term_id).lean();

  const groups = candidates.map((t) => {
    const { slots } = resolveEntries(t.entries, offerings);
    const full = slots.find((s) => Number(s.remaining_capacity) <= 0);
    return {
      template_id: t._id, major: t.major, semester: t.semester, study_group: t.study_group,
      has_free_seats: !full, // a full group cannot take another student
      calendar: calendarView(slots),
    };
  }).sort((a, b) => String(a.study_group).localeCompare(String(b.study_group), undefined, { numeric: true }));

  return {
    term: term ? { term_id: term._id, name: term.name } : null,
    swap_open: term ? termStatus(term).swapOpen : null,
    my_group: { template_id: mine._id, study_group: mine.study_group },
    groups,
  };
}

module.exports = { loadSchedule, loadAdvisingSchedule, listEligibleGroups, findAssignment, buildSchedule };
