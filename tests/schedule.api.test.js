// End-to-end tests for Req 31-34 and 49 (Person 7) against an in-memory MongoDB, through the real app.
// A normal student's schedule is built from: student_group_assignments -> schedule_templates -> course_offerings.
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const GroupAssignment = require('../models/GroupAssignment');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const WorkflowAction = require('../models/WorkflowAction');
const { createSessions } = require('./helpers/session');

const secret = 'schedule-test-secret-32-characters-minimum';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const get = (url, user) => request(app).get(url).set(user ? auth(user) : {});

let mongo; let term; let otherTerm;
let sara; let omar; let nour; let dina; let advisor; let coordinator; let admin;
let off301; let off302; let off303; let tmplA; let tmplB; let tmplFree;

const id = () => require('crypto').randomUUID();
const slot = (type, group_number, day, start, end, room, max = 30, assigned = 0) =>
  ({ _id: id(), type, group_number, day, start_time: start, end_time: end, room, max_capacity: max, assigned_count: assigned });

async function makeOffering(course, groups, term_id = term._id, published = true) {
  return CourseOffering.create({
    term_id, academic_year: '2026/2027', season: 'WINTER', course_id: course._id,
    course_code: course.course_code, course_name: course.course_name, instructors: ['Dr. Test'],
    eligible_groups: [{ major: 'CS', semester: 3 }], is_published: published, groups,
  });
}
const entry = (offering, slots) => ({ offering_id: offering._id, course_code: offering.course_code, course_name: offering.course_name, slot_ids: slots.map((s) => s._id) });
const makeTemplate = (group, entries, over = {}) =>
  ScheduleTemplate.create({ term_id: term._id, major: 'CS', semester: 3, study_group: group, is_published: true, entries, ...over });

async function makeUser(name, role, type, extra = {}) {
  const user = await User.create({ full_name: name, guc_email: `${name.toLowerCase().replace(/\s/g, '.')}@guc.edu.eg`, password_hash: 'x', role });
  if (type) await StudentProfile.create({ _id: user._id, guc_student_id: `64-${Math.floor(10000 + Math.random() * 89999)}`, student_type: type, major: 'CS', current_semester: 3, ...extra });
  await signIn(user);
  return user;
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  const day = 86400e3; const now = Date.now();
  term = await AcademicTerm.create({ academic_year: '2026/2027', season: 'WINTER', name: 'Winter 2026/2027',
    term_start: new Date(now - 10 * day), term_end: new Date(now + 90 * day), teaching_start: new Date(now - 5 * day),
    teaching_end: new Date(now + 80 * day), advising_deadline: new Date(now + 5 * day), swap_deadline: new Date(now + 10 * day) });
  otherTerm = await AcademicTerm.create({ academic_year: '2027/2028', season: 'WINTER', name: 'Winter 2027/2028',
    term_start: new Date(now + 200 * day), term_end: new Date(now + 300 * day), teaching_start: new Date(now + 205 * day),
    teaching_end: new Date(now + 295 * day), advising_deadline: new Date(now + 210 * day), swap_deadline: new Date(now + 220 * day) });

  const c301 = await Course.create({ course_code: 'CSEN 301', course_name: 'Algorithms', credit_hours: 3, course_type: 'CORE', majors: ['CS'] });
  const c302 = await Course.create({ course_code: 'CSEN 302', course_name: 'Databases', credit_hours: 4, course_type: 'CORE', majors: ['CS'] });
  const c303 = await Course.create({ course_code: 'CSEN 303', course_name: 'Networks', credit_hours: 3, course_type: 'CORE', majors: ['CS'] });

  // Group A's slots: Saturday lecture, Monday tutorial, Wednesday lab (301) and a Sunday lecture (302). Thursday has no class.
  const a301 = [slot('LECTURE', '1', 'SATURDAY', '08:15', '09:45', 'C3.101'), slot('TUTORIAL', 'T1', 'MONDAY', '10:00', '11:30', 'D4.201'), slot('LAB', 'P1', 'WEDNESDAY', '13:45', '15:15', 'Lab 5')];
  const a302 = [slot('LECTURE', '1', 'SUNDAY', '11:45', '13:15', 'C3.102')];
  // Other groups of the same two courses.
  const b301 = [slot('LECTURE', '2', 'SUNDAY', '08:15', '09:45', 'C3.103', 1, 1)]; // full: one seat, one student
  const b302 = [slot('LECTURE', '2', 'MONDAY', '08:15', '09:45', 'C3.104')];
  const f301 = [slot('LECTURE', '3', 'TUESDAY', '08:15', '09:45', 'C3.105')];
  const f302 = [slot('LECTURE', '3', 'THURSDAY', '08:15', '09:45', 'C3.106')];
  const n303 = [slot('LECTURE', '1', 'TUESDAY', '10:00', '11:30', 'C3.107')];

  off301 = await makeOffering(c301, [...a301, ...b301, ...f301]);
  off302 = await makeOffering(c302, [...a302, ...b302, ...f302]);
  off303 = await makeOffering(c303, n303);

  tmplA = await makeTemplate('1', [entry(off301, a301), entry(off302, a302)]);
  tmplB = await makeTemplate('2', [entry(off301, b301), entry(off302, b302)]);
  tmplFree = await makeTemplate('3', [entry(off301, f301), entry(off302, f302)]);
  await makeTemplate('4', [entry(off301, f301), entry(off302, f302)], { is_published: false }); // draft: never offered
  await makeTemplate('5', [entry(off301, f301)]); //                                                 missing a subject
  await makeTemplate('6', [entry(off301, f301), entry(off302, f302), entry(off303, n303)]); //       one extra subject
  await ScheduleTemplate.create({ term_id: otherTerm._id, major: 'CS', semester: 3, study_group: '7', is_published: true, entries: [] }); // other term

  sara = await makeUser('Sara Normal', 'STUDENT', 'NORMAL');
  nour = await makeUser('Nour Normal', 'STUDENT', 'NORMAL');
  omar = await makeUser('Omar Unassigned', 'STUDENT', 'NORMAL');
  dina = await makeUser('Dina Advising', 'STUDENT', 'ADVISING');
  advisor = await makeUser('Amr Advisor', 'ADVISOR');
  coordinator = await makeUser('Cora Coordinator', 'COORDINATOR');
  admin = await makeUser('Adam Admin', 'ADMIN');

  await GroupAssignment.create({ student_id: sara._id, term_id: term._id, template_id: tmplA._id, major: 'CS', semester: 3, study_group: '1' });
  await GroupAssignment.create({ student_id: nour._id, term_id: term._id, template_id: tmplB._id, major: 'CS', semester: 3, study_group: '2' });
});

test.after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test('every route needs a login and the right role', async () => {
  for (const url of ['/api/schedule/me', '/api/schedule/me/courses', '/api/schedule/swap-groups', '/api/schedule/me/export', `/api/schedule/student/${sara._id}`]) {
    await get(url).expect(401);
  }
  await get(`/api/schedule/student/${sara._id}`, sara).expect(403); // a student cannot name another student
  await get('/api/schedule/me', advisor).expect(403); //             staff use /student/:id
  await get('/api/schedule/swap-groups', coordinator).expect(403);
});

test('Req 31: a normal student sees their own weekly calendar, Saturday first, with days off', async () => {
  const res = await get('/api/schedule/me', sara).expect(200);
  const { calendar, courses, study_group, term: t } = res.body;
  assert.equal(t.name, 'Winter 2026/2027');
  assert.deepEqual(study_group, { template_id: tmplA._id, major: 'CS', semester: 3, study_group: '1' });
  assert.deepEqual(calendar.map((d) => d.day), ['SATURDAY', 'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY']);
  const byDay = Object.fromEntries(calendar.map((d) => [d.day, d]));
  assert.equal(byDay.SATURDAY.slots[0].course_code, 'CSEN 301');
  assert.equal(byDay.SATURDAY.slots[0].course_name, 'Algorithms');
  assert.equal(byDay.SATURDAY.slots[0].type, 'LECTURE');
  assert.equal(byDay.SATURDAY.slots[0].room, 'C3.101');
  assert.equal(byDay.SATURDAY.slots[0].start_time, '08:15');
  assert.equal(byDay.MONDAY.slots[0].type, 'TUTORIAL');
  assert.equal(byDay.WEDNESDAY.slots[0].type, 'LAB');
  // Days with no class are shown as days off.
  assert.equal(byDay.TUESDAY.is_day_off, true);
  assert.equal(byDay.THURSDAY.is_day_off, true);
  assert.equal(byDay.SATURDAY.is_day_off, false);
  assert.equal(courses.length, 2);
  // Only my own group's slots are in my calendar, not the other groups' lectures of the same course.
  assert.equal(res.body.slots.length, 4);
});

test('Req 31: Advisor, Coordinator and Administrator may read a named normal student; nobody else', async () => {
  for (const viewer of [advisor, coordinator, admin]) {
    const res = await get(`/api/schedule/student/${sara._id}`, viewer).expect(200);
    assert.equal(res.body.study_group.study_group, '1');
  }
  const nours = await get(`/api/schedule/student/${nour._id}`, advisor).expect(200);
  assert.equal(nours.body.study_group.study_group, '2'); // a different student gets their own schedule, not Sara's
  await get('/api/schedule/student/does-not-exist', advisor).expect(404);
});

test('Req 31: no schedule yet is a clear 404 and never somebody else\'s data', async () => {
  const none = await get('/api/schedule/me', omar).expect(404);
  assert.match(none.body.message, /No standard schedule/);
  const advising = await get('/api/schedule/me', dina).expect(404); // advising student, Not Started, no schedule
  assert.match(advising.body.message, /not ready yet/i);
  await get(`/api/schedule/student/${dina._id}`, advisor).expect(404);
});

// An advising student at a given workflow stage, with a schedule of CSEN 301 group A + CSEN 302 group A.
async function advisingAt(name, actions) {
  const student = await makeUser(name, 'STUDENT', 'ADVISING');
  let at = Date.now() - 3600e3;
  for (const action_type of actions) {
    await WorkflowAction.collection.insertOne({ student_id: student._id, action_type, performed_by: advisor._id, created_at: new Date(at += 1000) });
  }
  await AdvisingSchedule.create({ student_id: student._id, term_id: term._id, created_by: advisor._id,
    entries: tmplA.entries.map(({ offering_id, course_code, course_name, slot_ids }) => ({ offering_id, course_code, course_name, slot_ids })) });
  return student;
}
const REVIEW = ['DRAFT_CREATED', 'SENT_FOR_STUDENT_REVIEW'];
const PROCESSED = [...REVIEW, 'STUDENT_ACCEPTED', 'SCHEDULE_APPROVED', 'PAYMENT_CHOSEN', 'SCHEDULE_PROCESSED'];

test('Req 31: an advising student never sees an incomplete draft; staff may read it at any stage', async () => {
  for (const [name, actions] of [['Ada NotStarted', []], ['Ada Drafting', ['DRAFT_CREATED']]]) {
    const student = await advisingAt(name, actions);
    for (const url of ['/api/schedule/me', '/api/schedule/me/courses', '/api/schedule/me/export']) {
      const res = await get(url, student).expect(404);
      assert.match(res.body.message, /not ready yet/i);
    }
    for (const viewer of [advisor, coordinator, admin]) {
      const res = await get(`/api/schedule/student/${student._id}`, viewer).expect(200);
      assert.equal(res.body.courses.length, 2);
      assert.equal(res.body.is_final, false);
    }
  }
});

test('Req 31-33: an advising student sees the schedule from Ready for Student Review onwards', async () => {
  const student = await advisingAt('Ada Reviewing', REVIEW);
  const res = await get('/api/schedule/me', student).expect(200);
  assert.equal(res.body.workflow_status, 'Ready for Student Review');
  assert.equal(res.body.is_final, false);
  assert.equal(res.body.slots.length, 4);
  assert.equal(res.body.calendar.find((d) => d.day === 'TUESDAY').is_day_off, true);
  const courses = await get('/api/schedule/me/courses', student).expect(200);
  assert.equal(courses.body.total_credit_hours, 7);
  const one = await get(`/api/schedule/me/courses/${off301._id}`, student).expect(200);
  assert.equal(one.body.labs[0].room, 'Lab 5');
  // Not processed yet, so it cannot be downloaded (Req 49), and swaps are for normal students only (Req 34).
  await get('/api/schedule/me/export?format=csv', student).expect(409);
  await get('/api/schedule/swap-groups', student).expect(404);
});

test('Req 31 and 49: a processed advising schedule is final and can be downloaded or printed', async () => {
  const student = await advisingAt('Ada Processed', PROCESSED);
  const res = await get('/api/schedule/me', student).expect(200);
  assert.equal(res.body.workflow_status, 'Processed');
  assert.equal(res.body.is_final, true);
  const csv = await get('/api/schedule/me/export?format=csv', student).expect(200);
  assert.ok(csv.text.includes('Saturday,08:15,09:45,CSEN 301,Algorithms,Lecture,1,C3.101'));
  await get('/api/schedule/me/export', student).expect(200).expect('Content-Type', /text\/html/);
});

test('Req 32: registered courses with credit hours and the total', async () => {
  const res = await get('/api/schedule/me/courses', sara).expect(200);
  assert.deepEqual(res.body.courses.map((c) => [c.course_code, c.course_name, c.credit_hours]),
    [['CSEN 301', 'Algorithms', 3], ['CSEN 302', 'Databases', 4]]);
  assert.equal(res.body.total_credit_hours, 7);
  const empty = await get('/api/schedule/me/courses', omar).expect(404);
  assert.match(empty.body.message, /No standard schedule/);
});

test('Req 33: one registered course shows its lecture, tutorial and lab details', async () => {
  const res = await get(`/api/schedule/me/courses/${off301._id}`, sara).expect(200);
  assert.equal(res.body.course_code, 'CSEN 301');
  assert.equal(res.body.credit_hours, 3);
  assert.deepEqual(res.body.lectures.map((s) => [s.group_number, s.day, s.start_time, s.end_time, s.room]), [['1', 'SATURDAY', '08:15', '09:45', 'C3.101']]);
  assert.deepEqual(res.body.tutorials.map((s) => [s.group_number, s.day, s.room]), [['T1', 'MONDAY', 'D4.201']]);
  assert.deepEqual(res.body.labs.map((s) => [s.group_number, s.day, s.room]), [['P1', 'WEDNESDAY', 'Lab 5']]);
  // A course the student is not registered in is refused.
  await get(`/api/schedule/me/courses/${off303._id}`, sara).expect(404);
  await get('/api/schedule/me/courses/nope', sara).expect(404);
});

test('Req 34: only groups of the same term with exactly the same courses are offered, each with its weekly schedule', async () => {
  const res = await get('/api/schedule/swap-groups', sara).expect(200);
  assert.equal(res.body.my_group.study_group, '1');
  assert.equal(res.body.swap_open, true);
  // 2 and 3 match. 4 is a draft, 5 misses a subject, 6 has an extra subject, 7 is another term.
  assert.deepEqual(res.body.groups.map((g) => g.study_group), ['2', '3']);
  const g2 = res.body.groups[0];
  assert.equal(g2.has_free_seats, false); // group 2's only lecture seat is taken
  assert.equal(res.body.groups[1].has_free_seats, true);
  assert.deepEqual(g2.calendar.map((d) => d.day), ['SATURDAY', 'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY']);
  const sunday = g2.calendar.find((d) => d.day === 'SUNDAY');
  assert.equal(sunday.slots[0].course_code, 'CSEN 301');
  assert.equal(sunday.slots[0].room, 'C3.103');
  // The student's own group is never offered as a destination.
  assert.ok(!res.body.groups.some((g) => g.template_id === tmplA._id));
});

test('Req 34: only normal students with a schedule; the page says when the swap deadline has passed', async () => {
  await get('/api/schedule/swap-groups', omar).expect(404);
  await get('/api/schedule/swap-groups', dina).expect(404);
  const original = term.swap_deadline;
  await AcademicTerm.updateOne({ _id: term._id }, { $set: { swap_deadline: new Date(Date.now() - 1000) } });
  try {
    const res = await get('/api/schedule/swap-groups', sara).expect(200);
    assert.equal(res.body.swap_open, false);
  } finally {
    await AcademicTerm.updateOne({ _id: term._id }, { $set: { swap_deadline: original } });
  }
});

test('Req 49: the schedule downloads as a CSV file with every slot and the days off', async () => {
  const res = await get('/api/schedule/me/export?format=csv', sara).expect(200);
  assert.match(res.headers['content-type'], /text\/csv/);
  assert.match(res.headers['content-disposition'], /attachment; filename="weekly-schedule\.csv"/);
  const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines[0], 'Day,Start,End,Course code,Course name,Type,Group,Room');
  assert.ok(lines.includes('Saturday,08:15,09:45,CSEN 301,Algorithms,Lecture,1,C3.101'));
  assert.ok(lines.some((l) => l.startsWith('Tuesday,') && l.includes('Day off')));
  await get('/api/schedule/me/export?format=csv', omar).expect(404);
});

test('Req 49: the printable page shows the schedule and cannot be used to inject script or spreadsheet formulas', async () => {
  const evil = await Course.create({ course_code: 'CSEN 399', course_name: '=HYPERLINK("http://x")<script>alert(1)</script>', credit_hours: 1, course_type: 'CORE' });
  const original = await CourseOffering.findById(off302._id).lean();
  await CourseOffering.updateOne({ _id: off302._id }, { $set: { course_name: evil.course_name } });
  try {
    const html = await get('/api/schedule/me/export', sara).expect(200);
    assert.match(html.headers['content-type'], /text\/html/);
    assert.match(html.text, /Weekly schedule/);
    assert.match(html.text, /Sara Normal/);
    assert.ok(!html.text.includes('<script>alert(1)</script>'), 'course names must be escaped');
    assert.match(html.text, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    const csv = await get('/api/schedule/me/export?format=csv', sara).expect(200);
    assert.ok(csv.text.includes(`"'=HYPERLINK(""http://x"")<script>alert(1)</script>"`), 'a leading = must be neutralised');
  } finally {
    await CourseOffering.updateOne({ _id: off302._id }, { $set: { course_name: original.course_name } });
  }
});

test('the schedule follows the offering: a room change shows up at once', async () => {
  const before = await get('/api/schedule/me', sara).expect(200);
  const lecture = before.body.slots.find((s) => s.course_code === 'CSEN 301' && s.type === 'LECTURE');
  const setRoom = async (room) => {
    const offering = await CourseOffering.findById(off301._id).lean();
    const groups = offering.groups.map((g) => (g._id === lecture.slot_id ? { ...g, room } : g));
    await CourseOffering.updateOne({ _id: off301._id }, { $set: { groups } });
  };
  await setRoom('NEW.9');
  try {
    const after = await get('/api/schedule/me', sara).expect(200);
    assert.equal(after.body.slots.find((s) => s.slot_id === lecture.slot_id).room, 'NEW.9');
  } finally {
    await setRoom('C3.101');
  }
});

test('a deleted offering is reported as a warning instead of crashing the page', async () => {
  const solo = await makeUser('Sol Solo', 'STUDENT', 'NORMAL');
  const gone = await makeOffering(await Course.create({ course_code: 'CSEN 888', course_name: 'Gone', credit_hours: 2, course_type: 'CORE' }), [slot('LECTURE', '1', 'SATURDAY', '08:15', '09:45', 'X1')]);
  const t = await makeTemplate('8', [entry(gone, gone.groups)]);
  await GroupAssignment.create({ student_id: solo._id, term_id: term._id, template_id: t._id, major: 'CS', semester: 3, study_group: '8' });
  await CourseOffering.deleteOne({ _id: gone._id });
  const res = await get('/api/schedule/me', solo).expect(200);
  assert.equal(res.body.slots.length, 0);
  assert.equal(res.body.courses[0].available, false);
  assert.match(res.body.warnings[0], /no longer offered/);
});
