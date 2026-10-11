// Req 31-34, 49 (Person 7): read-side helpers that turn a normal student's group assignment into
// what the student sees. P6 owns the data: student_group_assignments -> schedule_templates ->
// course_offerings.groups. Nothing here writes to the database.
const GroupAssignment = require('../models/GroupAssignment');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const CourseOffering = require('../models/CourseOffering');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const { resolveEntries, weeklyCalendar } = require('./templateRules');
const { DAY_LABEL, TYPE_LABEL } = require('./offeringRules');

/** One slot as a student reads it: no capacities or seat counts. */
function slotView(slot) {
  return {
    slot_id: slot.slot_id,
    course_code: slot.course_code,
    course_name: slot.course_name,
    type: slot.type,
    type_label: TYPE_LABEL[slot.type] ?? slot.type,
    group_number: slot.group_number,
    day: slot.day,
    day_label: DAY_LABEL[slot.day] ?? slot.day,
    start_time: slot.start_time,
    end_time: slot.end_time,
    room: slot.room,
  };
}

/** The weekly calendar, one row per teaching day; a day without slots is a day off (Req 31). */
function weekView(slots) {
  return weeklyCalendar(slots).map((row) => ({
    day: row.day,
    label: row.label,
    is_day_off: row.slots.length === 0,
    slots: row.slots.map(slotView),
  }));
}

/** Loads a template's courses, slots and credit hours. */
async function expandTemplate(template) {
  const offerings = await CourseOffering.find({ term_id: template.term_id }).lean();
  const offeringsById = new Map(offerings.map((o) => [o._id, o]));
  const { courses, slots, missing } = resolveEntries(template.entries, offeringsById);

  const codes = (template.entries || []).map((e) => e.course_code);
  const catalogue = await Course.find({ course_code: { $in: codes } }).lean();
  const creditsOf = new Map(catalogue.map((c) => [c.course_code, c.credit_hours]));

  const courseViews = courses.map((c) => ({
    course_code: c.course_code,
    course_name: c.course_name,
    credit_hours: creditsOf.get(c.course_code) ?? 0,
    instructors: c.instructors || [],
    lectures: c.slots.filter((s) => s.type === 'LECTURE').map(slotView),
    tutorials: c.slots.filter((s) => s.type === 'TUTORIAL').map(slotView),
    labs: c.slots.filter((s) => s.type === 'LAB').map(slotView),
  }));

  return {
    courses: courseViews,
    total_credit_hours: courseViews.reduce((sum, c) => sum + c.credit_hours, 0),
    week: weekView(slots),
    warnings: missing,
  };
}

/**
 * A normal student's processed standard schedule, or null when none was assigned.
 * Without `termId` the most recently changed assignment is used.
 */
async function loadStudentSchedule(studentId, termId) {
  const filter = { student_id: studentId, ...(termId ? { term_id: String(termId) } : {}) };
  const assignment = await GroupAssignment.findOne(filter).sort({ updated_at: -1 }).lean();
  if (!assignment) return null;
  const [template, term] = await Promise.all([
    ScheduleTemplate.findById(assignment.template_id).lean(),
    AcademicTerm.findById(assignment.term_id).lean(),
  ]);
  if (!template) return null;
  const expanded = await expandTemplate(template);
  return {
    term: term ? { term_id: term._id, name: term.name } : { term_id: assignment.term_id, name: null },
    group: {
      template_id: template._id,
      major: template.major,
      semester: template.semester,
      study_group: template.study_group,
      label: `${template.major} semester ${template.semester}, group ${template.study_group}`,
    },
    ...expanded,
  };
}

/**
 * Req 34: the other published standard schedules of the same term whose set of course codes is
 * exactly the student's own set (no extra and no missing subject), each with its full schedule.
 */
async function eligibleSwapGroups(studentId, termId) {
  const mine = await GroupAssignment.findOne({ student_id: studentId, ...(termId ? { term_id: String(termId) } : {}) })
    .sort({ updated_at: -1 }).lean();
  if (!mine) return null;
  const own = await ScheduleTemplate.findById(mine.template_id).lean();
  if (!own) return null;
  const key = (t) => [...new Set((t.entries || []).map((e) => e.course_code))].sort().join('|');
  const ownKey = key(own);

  const others = await ScheduleTemplate.find({ term_id: own.term_id, is_published: true, _id: { $ne: own._id } }).lean();
  const matches = others.filter((t) => key(t) === ownKey);
  const groups = [];
  for (const t of matches) {
    const expanded = await expandTemplate(t);
    groups.push({
      template_id: t._id,
      group_number: t.study_group,
      major: t.major,
      semester: t.semester,
      courses: expanded.courses,
      week: expanded.week,
    });
  }
  groups.sort((a, b) => String(a.group_number).localeCompare(String(b.group_number), undefined, { numeric: true }));
  return {
    term_id: own.term_id,
    current_group: { template_id: own._id, group_number: own.study_group },
    eligible_groups: groups,
  };
}

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Req 49: a plain page that prints well (the browser's Print / Save as PDF does the rest). */
function printableHtml(studentName, schedule) {
  const rows = schedule.week.map((day) => `
    <tr><th>${esc(day.label)}</th><td>${day.is_day_off ? '<em>Day off</em>' : day.slots.map((s) =>
      `${esc(s.start_time)}-${esc(s.end_time)} &middot; ${esc(s.course_code)} ${esc(s.type_label)} ${esc(s.group_number)} &middot; ${esc(s.room)}`).join('<br>')}</td></tr>`).join('');
  const courses = schedule.courses.map((c) =>
    `<tr><td>${esc(c.course_code)}</td><td>${esc(c.course_name)}</td><td>${esc(c.credit_hours)}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Schedule - ${esc(studentName)}</title>
<style>body{font-family:Arial,sans-serif;margin:24px;color:#111}table{border-collapse:collapse;width:100%;margin:12px 0}
th,td{border:1px solid #888;padding:6px 8px;text-align:left;vertical-align:top}th{background:#eee;width:110px}h1{font-size:20px}h2{font-size:16px}
@media print{body{margin:0}}</style></head><body>
<h1>Weekly schedule - ${esc(studentName)}</h1>
<p>${esc(schedule.term.name ?? '')} &middot; ${esc(schedule.group.label)}</p>
<table><tbody>${rows}</tbody></table>
<h2>Registered courses (${esc(schedule.total_credit_hours)} credit hours)</h2>
<table><thead><tr><th>Code</th><th>Course</th><th>Credit hours</th></tr></thead><tbody>${courses}</tbody></table>
</body></html>`;
}

/** Req 49: the same schedule as a CSV file that opens in Excel. */
function scheduleCsv(schedule) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [['Day', 'Start', 'End', 'Course code', 'Course name', 'Type', 'Group', 'Room'].join(',')];
  for (const day of schedule.week) {
    if (day.is_day_off) lines.push([day.label, 'Day off'].map(cell).join(','));
    for (const s of day.slots) {
      lines.push([day.label, s.start_time, s.end_time, s.course_code, s.course_name, s.type_label, s.group_number, s.room].map(cell).join(','));
    }
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

module.exports = { loadStudentSchedule, eligibleSwapGroups, printableHtml, scheduleCsv, slotView, weekView };
