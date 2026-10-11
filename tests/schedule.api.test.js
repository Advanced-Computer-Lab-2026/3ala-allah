// End-to-end tests for Req 31-34 and 49 (schedule viewing), through the real app.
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
const { createSessions } = require('./helpers/session');

const secret = 'schedule-test-secret-32-characters-minimum';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const get = (url, user) => request(app).get(url).set(auth(user));

let mongo, term, otherTerm, omar, laila, sara, advisor, coordinator, admin, templates;

const slot = (type, group_number, day, start_time, end_time, room) =>
  ({ type, group_number, day, start_time, end_time, room, max_capacity: 30, assigned_count: 3 });

async function offering(termDoc, code, name, groups) {
  return CourseOffering.create({ term_id: termDoc._id, academic_year: '2026/2027', season: 'WINTER',
    course_id: (await Course.findOne({ course_code: code }))._id, course_code: code, course_name: name,
    instructors: ['Dr. Hana Sayed'], eligible_groups: [{ major: 'CS', semester: 3 }], is_published: true, groups });
}
const entryOf = (o, slotIndexes) => ({ offering_id: o._id, course_code: o.course_code, course_name: o.course_name,
  slot_ids: slotIndexes.map((i) => o.groups[i]._id) });

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const base = { password_hash: 'x' };
  const mk = (full_name, guc_email, role) => User.create({ ...base, full_name, guc_email, role });
  [omar, laila, sara, advisor, coordinator, admin] = await Promise.all([
    mk('Omar Khaled', 'omar.khaled@student.guc.edu.eg', 'STUDENT'),
    mk('Laila Mahmoud', 'laila.mahmoud@student.guc.edu.eg', 'STUDENT'),
    mk('Sara Nabil', 'sara.nabil@student.guc.edu.eg', 'STUDENT'),
    mk('Amr Hassan', 'amr.hassan@guc.edu.eg', 'ADVISOR'),
    mk('Rania Lotfy', 'coordinator@guc.edu.eg', 'COORDINATOR'),
    mk('Ahmed Saeed', 'admin@guc.edu.eg', 'ADMIN'),
  ]);
  await StudentProfile.create({ _id: omar._id, guc_student_id: '56-1001', student_type: 'NORMAL', major: 'CS', current_semester: 3 });
  await StudentProfile.create({ _id: laila._id, guc_student_id: '56-1002', student_type: 'NORMAL', major: 'CS', current_semester: 3 });
  await StudentProfile.create({ _id: sara._id, guc_student_id: '52-1003', student_type: 'ADVISING', major: 'CS', current_semester: 5 });

  const dates = { term_start: '2026-09-12', teaching_start: '2026-09-19', teaching_end: '2026-12-31', term_end: '2027-01-31',
    advising_deadline: '2026-10-31T21:59:00Z', swap_deadline: '2026-09-30T21:59:00Z' };
  term = await AcademicTerm.create({ academic_year: '2026/2027', season: 'WINTER', name: 'Winter 2026/2027', ...dates });
  otherTerm = await AcademicTerm.create({ academic_year: '2026/2027', season: 'SPRING', name: 'Spring 2026/2027', ...dates });
  for (const [course_code, course_name, credit_hours] of [
    ['CSEN 301', 'Data Structures and Algorithms', 6], ['MATH 301', 'Mathematics III', 4], ['PHYS 301', 'Physics III', 3],
  ]) await Course.create({ course_code, course_name, credit_hours, course_type: 'CORE', majors: ['CS'], recommended_semester: 3 });

  const csen = await offering(term, 'CSEN 301', 'Data Structures and Algorithms', [
    slot('LECTURE', '1', 'SATURDAY', '08:15', '09:45', 'C3.101'),
    slot('TUTORIAL', 'T1', 'SUNDAY', '11:00', '12:30', 'C5.201'),
    slot('LAB', 'P1', 'SUNDAY', '14:15', '15:45', 'LAB-4'),
    slot('LECTURE', '2', 'MONDAY', '08:15', '09:45', 'C3.102'),
  ]);
  const math = await offering(term, 'MATH 301', 'Mathematics III', [
    slot('LECTURE', '1', 'SATURDAY', '11:00', '12:30', 'C2.101'),
    slot('TUTORIAL', 'T1', 'MONDAY', '11:00', '12:30', 'C2.201'),
  ]);
  const phys = await offering(term, 'PHYS 301', 'Physics III', [slot('LECTURE', '1', 'THURSDAY', '08:15', '09:45', 'C1.101')]);
  const springCsen = await offering(otherTerm, 'CSEN 301', 'Data Structures and Algorithms', [slot('LECTURE', '1', 'SATURDAY', '08:15', '09:45', 'C3.101')]);
  const springMath = await offering(otherTerm, 'MATH 301', 'Mathematics III', [slot('LECTURE', '1', 'SUNDAY', '08:15', '09:45', 'C2.101')]);

  const tpl = (t, study_group, entries, is_published = true) =>
    ScheduleTemplate.create({ term_id: t._id, major: 'CS', semester: 3, study_group, is_published, entries });
  templates = {
    own: await tpl(term, '1', [entryOf(csen, [0, 1, 2]), entryOf(math, [0, 1])]),
    same: await tpl(term, '2', [entryOf(csen, [3, 1, 2]), entryOf(math, [0, 1])]),
    extra: await tpl(term, '3', [entryOf(csen, [0, 1, 2]), entryOf(math, [0, 1]), entryOf(phys, [0])]),
    missing: await tpl(term, '4', [entryOf(csen, [0, 1, 2])]),
    draft: await tpl(term, '5', [entryOf(csen, [0, 1, 2]), entryOf(math, [0, 1])], false),
    otherTerm: await tpl(otherTerm, '6', [entryOf(springCsen, [0]), entryOf(springMath, [0])]),
  };
  await GroupAssignment.create({ student_id: omar._id, term_id: term._id, template_id: templates.own._id,
    major: 'CS', semester: 3, study_group: '1', assigned_by: coordinator._id });
  await Promise.all([omar, laila, sara, advisor, coordinator, admin].map(signIn));
});

test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('every schedule route needs a login and the right role', async () => {
  for (const url of ['/api/schedule/me', '/api/schedule/me/courses', '/api/schedule/me/courses/CSEN%20301',
    '/api/schedule/me/swap-options', '/api/schedule/me/print', '/api/schedule/me/download']) {
    await request(app).get(url).expect(401);
    await get(url, advisor).expect(403); // staff use /student/:id instead
  }
  await request(app).get(`/api/schedule/student/${omar._id}`).expect(401);
  await get(`/api/schedule/student/${omar._id}`, omar).expect(403); // a student cannot read by id
  await get(`/api/schedule/student/${omar._id}`, laila).expect(403);
});

test('Req 31: a student sees their own weekly calendar with course, times, rooms and days off', async () => {
  const { body } = await get('/api/schedule/me', omar).expect(200);
  const { schedule } = body;
  assert.equal(schedule.term.name, 'Winter 2026/2027');
  assert.equal(schedule.group.study_group, '1');
  assert.deepEqual(schedule.week.map((d) => d.day), ['SATURDAY', 'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY']);
  const byDay = Object.fromEntries(schedule.week.map((d) => [d.day, d]));
  assert.equal(byDay.TUESDAY.is_day_off, true);
  assert.equal(byDay.WEDNESDAY.is_day_off, true);
  assert.equal(byDay.THURSDAY.is_day_off, true);
  assert.equal(byDay.SATURDAY.is_day_off, false);
  // Saturday is read in time order: CSEN lecture 08:15 first, MATH lecture 11:00 second.
  assert.deepEqual(byDay.SATURDAY.slots.map((s) => [s.start_time, s.course_code, s.type, s.room]),
    [['08:15', 'CSEN 301', 'LECTURE', 'C3.101'], ['11:00', 'MATH 301', 'LECTURE', 'C2.101']]);
  assert.equal(byDay.SATURDAY.slots[0].course_name, 'Data Structures and Algorithms');
  // No seat counts or capacities leak to students.
  assert.equal('max_capacity' in byDay.SATURDAY.slots[0], false);
  assert.equal('assigned_count' in byDay.SATURDAY.slots[0], false);
});

test('Req 31: a student with no processed schedule, and an advising student, get an empty answer', async () => {
  for (const user of [laila, sara]) {
    const { body } = await get('/api/schedule/me', user).expect(200);
    assert.equal(body.schedule, null);
    assert.match(body.message, /No processed schedule/);
  }
});

test('Req 31: advisors, coordinators and administrators read a student schedule; unknown ids are 404', async () => {
  for (const user of [advisor, coordinator, admin]) {
    const { body } = await get(`/api/schedule/student/${omar._id}`, user).expect(200);
    assert.equal(body.student.full_name, 'Omar Khaled');
    assert.equal(body.schedule.group.study_group, '1');
  }
  await get(`/api/schedule/student/${advisor._id}`, admin).expect(404); // not a student
  await get('/api/schedule/student/does-not-exist', admin).expect(404);
  const { body } = await get(`/api/schedule/student/${sara._id}`, advisor).expect(200);
  assert.equal(body.schedule, null); // advising drafts are not shown here
});

test('Req 32: registered courses with the credit hours of each and the total', async () => {
  const { body } = await get('/api/schedule/me/courses', omar).expect(200);
  assert.deepEqual(body.courses.map((c) => [c.course_code, c.credit_hours]), [['CSEN 301', 6], ['MATH 301', 4]]);
  assert.equal(body.total_credit_hours, 10);
  const none = await get('/api/schedule/me/courses', laila).expect(200);
  assert.deepEqual(none.body.courses, []);
  assert.equal(none.body.total_credit_hours, 0);
});

test('Req 33: one registered course shows its lecture, tutorial and lab details', async () => {
  const { body } = await get('/api/schedule/me/courses/csen%20301', omar).expect(200); // case-insensitive
  assert.equal(body.course.course_name, 'Data Structures and Algorithms');
  assert.equal(body.course.credit_hours, 6);
  assert.deepEqual(body.course.instructors, ['Dr. Hana Sayed']);
  assert.deepEqual(body.course.lectures.map((s) => [s.group_number, s.day, s.start_time, s.room]), [['1', 'SATURDAY', '08:15', 'C3.101']]);
  assert.deepEqual(body.course.tutorials.map((s) => [s.group_number, s.day, s.room]), [['T1', 'SUNDAY', 'C5.201']]);
  assert.deepEqual(body.course.labs.map((s) => [s.group_number, s.day, s.room]), [['P1', 'SUNDAY', 'LAB-4']]);
  await get('/api/schedule/me/courses/PHYS%20301', omar).expect(404); // not registered
  await get('/api/schedule/me/courses/CSEN%20301', laila).expect(404); // nothing registered
});

test('Req 34: only published groups of the same term with exactly the same course codes are offered', async () => {
  const { body } = await get('/api/schedule/me/swap-options', omar).expect(200);
  assert.equal(body.current_group.group_number, '1');
  // Group 2 matches. 3 has an extra subject, 4 misses one, 5 is unpublished, 6 is another term.
  assert.deepEqual(body.eligible_groups.map((g) => g.group_number), ['2']);
  const group = body.eligible_groups[0];
  assert.deepEqual(group.courses.map((c) => c.course_code), ['CSEN 301', 'MATH 301']);
  const monday = group.week.find((d) => d.day === 'MONDAY');
  assert.equal(monday.slots[0].course_code, 'CSEN 301'); // group 2 has the Monday lecture
  assert.equal(group.week.find((d) => d.day === 'THURSDAY').is_day_off, true);
});

test('Req 34: advising students cannot use swap options; a student without a group gets an empty list', async () => {
  await get('/api/schedule/me/swap-options', sara).expect(403);
  const { body } = await get('/api/schedule/me/swap-options', laila).expect(200);
  assert.deepEqual(body.eligible_groups, []);
});

test('Req 49: the schedule can be printed as a page and downloaded as a CSV file', async () => {
  const page = await get('/api/schedule/me/print', omar).expect(200).expect('Content-Type', /text\/html/);
  assert.match(page.text, /Weekly schedule - Omar Khaled/);
  assert.match(page.text, /CSEN 301 Lecture 1/);
  assert.match(page.text, /Day off/);
  assert.match(page.text, /10 credit hours/);

  const file = await get('/api/schedule/me/download', omar).expect(200)
    .expect('Content-Type', /text\/csv/).expect('Content-Disposition', /attachment; filename="my-schedule.csv"/);
  const lines = file.text.replace('﻿', '').trim().split('\r\n');
  assert.equal(lines[0], 'Day,Start,End,Course code,Course name,Type,Group,Room');
  assert.ok(lines.includes('Saturday,08:15,09:45,CSEN 301,Data Structures and Algorithms,Lecture,1,C3.101'));
  assert.ok(lines.includes('Tuesday,Day off'));

  await get('/api/schedule/me/print', laila).expect(404); // no processed schedule to print
  await get('/api/schedule/me/download', laila).expect(404);
});

test('Req 49: names and rooms are escaped in the printable page and spreadsheet formulas are neutralised', async () => {
  const { printableHtml, scheduleCsv } = require('../services/studentSchedule');
  const schedule = { term: { name: 'T' }, group: { label: 'g' }, total_credit_hours: 1, courses: [],
    week: [{ day: 'SATURDAY', label: 'Saturday', is_day_off: false, slots: [{ start_time: '08:15', end_time: '09:45',
      course_code: 'X', course_name: '=HYPERLINK("http://evil")', type_label: 'Lecture', group_number: '1', room: '<script>alert(1)</script>' }] }] };
  assert.doesNotMatch(printableHtml('<b>Mallory</b>', schedule), /<script>|<b>Mallory/);
  assert.match(scheduleCsv(schedule), /"'=HYPERLINK/);
});
