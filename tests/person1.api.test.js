const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { createApp } = require('../app');
const { hashCode } = require('../services/authSecurity');
const { calendarEvents } = require('../services/googleCalendar');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const AuthSession = require('../models/AuthSession');
const CourseOffering = require('../models/CourseOffering');
const GroupAssignment = require('../models/GroupAssignment');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { recordWorkflowAction } = require('../services/workflowStatus');

const secret = 'person-one-test-secret-at-least-32-characters';
const mail = [];
const api = request(createApp({ secret, sendProbationEmail: async message => { mail.push(message); } }));
let mongo, source, term, offering, a, b, c, admin, advising;
const day = 86400000;
const now = Date.now();

async function actor(id, role, studentType) {
  const domain = studentType ? 'student.guc.edu.eg' : 'guc.edu.eg';
  const user = await User.create({ _id: id, full_name: id, guc_email: `${id}@${domain}`, role, password_hash: 'test' });
  if (studentType) await StudentProfile.create({ _id: id, student_type: studentType, guc_student_id: id, major: 'CS', current_semester: 3 });
  const session = await AuthSession.create({ user_id: id, credential_hash: hashCode(id, user.password_hash, secret),
    expires_at: new Date(now + day) });
  const token = jwt.sign({ id }, secret, { jwtid: session._id, issuer: 'guc-scheduling', audience: 'guc-scheduling' });
  return (method, path) => api[method](path).set('Authorization', `Bearer ${token}`);
}

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  a = await actor('student-a', 'STUDENT', 'NORMAL');
  b = await actor('student-b', 'STUDENT', 'NORMAL');
  c = await actor('student-c', 'STUDENT', 'NORMAL');
  admin = await actor('admin', 'ADMIN');
  advising = await actor('student-d', 'STUDENT', 'ADVISING');
  source = await AcademicTerm.create({ name: 'Previous', academic_year: '2025/2026', season: 'WINTER',
    term_start: new Date(now - 100 * day), teaching_start: new Date(now - 99 * day),
    teaching_end: new Date(now - 81 * day), term_end: new Date(now - 80 * day),
    advising_deadline: new Date(now - 90 * day), swap_deadline: new Date(now - 90 * day) });
  term = await AcademicTerm.create({ name: 'Current', academic_year: '2026/2027', season: 'WINTER',
    term_start: new Date(now - day), teaching_start: new Date(now), teaching_end: new Date(now + 30 * day),
    term_end: new Date(now + 31 * day), advising_deadline: new Date(now + day), swap_deadline: new Date(now + day) });
  const groups = ['1', '2', '3'].map(group_number => ({ _id: `slot-${group_number}`, type: 'LECTURE', group_number,
    day: 'MONDAY', start_time: '10:00', end_time: '11:00', room: `Room ${group_number}`, max_capacity: 1, assigned_count: 1 }));
  const base = { course_id: 'course', course_code: 'CSEN 301', course_name: 'Algorithms',
    instructors: ['Instructor'], eligible_groups: [{ major: 'CS', semester: 3 }], groups, is_published: true };
  offering = await CourseOffering.create({ ...base, term_id: term._id, academic_year: term.academic_year, season: term.season });
  await CourseOffering.create({ ...base, term_id: source._id, academic_year: source.academic_year, season: source.season,
    course_id: 'course-2', course_code: 'CSEN 302' });
  const entries = group => [{ offering_id: offering._id, course_code: offering.course_code, slot_ids: [`slot-${group}`] }];
  for (const [student_id, study_group] of [['student-a', '1'], ['student-b', '2'], ['student-c', '3']]) {
    const template_id = `template-${study_group}`;
    await ScheduleTemplate.create({ _id: template_id, term_id: term._id, major: 'CS', semester: 3,
      study_group, is_published: true, entries: entries(study_group) });
    await GroupAssignment.create({ student_id, term_id: term._id, template_id, major: 'CS', semester: 3, study_group });
  }
  await AdvisingSchedule.create({ student_id: 'student-d', term_id: term._id, entries: entries('1') });
  await recordWorkflowAction('student-d', 'SENT_FOR_STUDENT_REVIEW', 'admin');
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

test('copies drafts with new slots, zero assignments, conflict flags and a safe repeat', async () => {
  const body = { source_term_id: source._id, target_term_id: term._id };
  await a('post', '/api/offerings/duplicate').send(body).expect(403);
  const result = await admin('post', '/api/offerings/duplicate').send(body).expect(201);
  const [copy] = result.body.copied;
  assert.equal(copy.is_published, false);
  assert.notEqual(copy.groups[0]._id, 'slot-1');
  assert.equal(copy.groups[0].remaining_capacity, 1);
  assert.ok(copy.conflicts.length);
  const repeat = await admin('post', '/api/offerings/duplicate').send(body).expect(201);
  assert.deepEqual(repeat.body.skipped, ['CSEN 302']);
});

test('eligible students see anonymous swaps and only one concurrent completion succeeds', async () => {
  const path = '/api/schedule/swaps';
  await a('post', path).send({ desired_template_ids: ['template-2'] }).expect(201);
  await a('post', path).send({ desired_template_ids: ['template-2'] }).expect(409);
  assert.deepEqual((await c('get', path).expect(200)).body.eligible, []);
  const { body } = await b('get', path).expect(200);
  const [swap] = body.eligible;
  assert.equal(swap.current_schedule.study_group.study_group, '1');
  assert.ok(!JSON.stringify(swap).includes('student-a'));
  const completions = await Promise.all([b('post', `${path}/${swap._id}/complete`), b('post', `${path}/${swap._id}/complete`)]);
  assert.deepEqual(completions.map(result => result.status).sort(), [200, 409]);
  const rows = await GroupAssignment.find().sort('student_id').lean();
  assert.deepEqual(rows.map(row => row.study_group), ['2', '1', '3']);
  assert.deepEqual((await CourseOffering.findById(offering._id)).groups.map(row => row.assigned_count), [1, 1, 1]);
  assert.equal((await b('get', path)).body.requests[0].status, 'Completed');
});

test('slot requests require an assigned slot and only the owner can withdraw', async () => {
  const path = '/api/schedule/slot-changes';
  await advising('post', path).send({ slot_id: 'slot-2' }).expect(400);
  const { body } = await advising('post', path).send({ slot_id: 'slot-1', preference: 'Earlier in the day' }).expect(201);
  assert.equal(body.status, 'Pending');
  await a('post', `${path}/${body._id}/withdraw`).expect(404);
  await advising('post', `${path}/${body._id}/withdraw`).expect(200);
  await advising('post', `${path}/${body._id}/withdraw`).expect(409);
  assert.equal((await advising('get', '/api/schedule/me')).body.workflow_status, 'Ready for Student Review');
});

test('calendar events recur in Cairo time and end within teaching dates', () => {
  const schedule = { term: { term_id: 'term' }, courses: [{ offering_id: 'course', instructors: ['Instructor'] }],
    slots: [{ offering_id: 'course', slot_id: 'slot', day: 'MONDAY', start_time: '10:00', end_time: '11:00',
      room: 'C1', course_code: 'CSEN 301', course_name: 'Algorithms', type_label: 'Lecture' }] };
  const dates = { _id: 'term', teaching_start: new Date('2026-09-19'), teaching_end: new Date('2026-10-05') };
  const [event] = calendarEvents(schedule, dates, 'student-a');
  assert.equal(event.start.dateTime, '2026-09-21T10:00:00');
  assert.equal(event.start.timeZone, 'Africa/Cairo');
  assert.deepEqual(event.recurrence, ['RRULE:FREQ=WEEKLY;COUNT=3']);
  assert.match(event.description, /Instructor/);
  assert.notEqual(event.id, calendarEvents(schedule, dates, 'student-b')[0].id);
});

test('the second consecutive probation standing triggers a single warning to the GUC address', async () => {
  const path = '/api/semester-standings/student-d';
  await advising('put', `${path}/1`).send({ standing: 'PROBATION' }).expect(403);
  const save = (semester, standing = 'PROBATION') => admin('put', `${path}/${semester}`).send({ standing }).expect(200);
  assert.equal((await save(1)).body.warning_sent, false);
  assert.equal((await save(2)).body.warning_sent, true);
  assert.equal((await save(2)).body.warning_sent, false);
  assert.equal((await save(3)).body.warning_sent, false);
  assert.equal((await save(4, 'GOOD_STANDING')).body.warning_sent, false);
  assert.equal((await save(5)).body.warning_sent, false);
  assert.equal((await save(6)).body.warning_sent, true);
  assert.equal(mail.length, 2);
  assert.equal(mail[0].email, 'student-d@student.guc.edu.eg');
  assert.match(mail[0].text, /following semester.*termination/);
});
