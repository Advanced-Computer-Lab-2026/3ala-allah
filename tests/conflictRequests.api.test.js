// Sprint 3, Feature 5: One-Time Conflict Request, end to end against an in-memory MongoDB through the real app.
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
const ConflictRequest = require('../models/ConflictRequest');
const Notification = require('../models/Notification');
const { todayInCairo } = require('../services/conflictRules');
const { createSessions } = require('./helpers/session');

const secret = 'conflict-request-test-secret-32-characters';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const get = (url, user) => request(app).get(url).set(auth(user));
const post = (url, user, body) => request(app).post(url).set(auth(user)).send(body);

let mongo; let term; let off401; let off402;
let sara; let adam; let draftStudent; let advisor; let otherAdvisor; let coordinator; let admin;
const S = {}; // slots by name

const id = () => require('crypto').randomUUID();
const slot = (name, type, group_number, day, start, end, room) => {
  S[name] = { _id: id(), type, group_number, day, start_time: start, end_time: end, room, max_capacity: 30, assigned_count: 10 };
  return S[name];
};
const JS_DAY = { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, SATURDAY: 6 };
/** The first date on `day` at least a week from today (Cairo), so the whole teaching week is in the future. */
function dateOn(day, weeks = 1) {
  const d = new Date(`${todayInCairo()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 * weeks);
  while (d.getUTCDay() !== JS_DAY.SATURDAY) d.setUTCDate(d.getUTCDate() + 1); // start of a teaching week
  while (d.getUTCDay() !== JS_DAY[day]) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const pdf = { file_name: 'quiz-announcement.pdf', mime_type: 'application/pdf', data_base64: Buffer.from('%PDF-1.4 quiz 2 at 10:00').toString('base64') };
const body = (over = {}) => ({
  slot_id: S.labP1._id, session_date: dateOn('MONDAY'), reason_type: 'EVALUATION', reason_details: 'CSEN 702 quiz 2 at the same time.',
  requested_action: 'ATTEND_OTHER_GROUP', alternative_slot_id: S.labP2._id, evidence: pdf, ...over,
});

async function makeUser(name, role, type, extra = {}) {
  const user = await User.create({ full_name: name, guc_email: `${name.toLowerCase().replace(/\s/g, '.')}@guc.edu.eg`, password_hash: 'x', role });
  if (type) await StudentProfile.create({ _id: user._id, guc_student_id: `58-${Math.floor(10000 + Math.random() * 89999)}`, student_type: type, major: 'CS', current_semester: 4, ...extra });
  await signIn(user);
  return user;
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const day = 86400e3; const now = Date.now();
  term = await AcademicTerm.create({ academic_year: '2026/2027', season: 'WINTER', name: 'Winter 2026/2027',
    term_start: new Date(now - 10 * day), term_end: new Date(now + 120 * day), teaching_start: new Date(now - 5 * day),
    teaching_end: new Date(now + 100 * day), advising_deadline: new Date(now + 5 * day), swap_deadline: new Date(now + 10 * day) });

  const c401 = await Course.create({ course_code: 'CSEN 401', course_name: 'Computer Programming Lab', credit_hours: 4, course_type: 'CORE', majors: ['CS'] });
  const c402 = await Course.create({ course_code: 'CSEN 402', course_name: 'Computer Organization', credit_hours: 4, course_type: 'CORE', majors: ['CS'] });
  const mk = (c, groups) => CourseOffering.create({ term_id: term._id, academic_year: '2026/2027', season: 'WINTER', course_id: c._id,
    course_code: c.course_code, course_name: c.course_name, is_published: true, groups });
  off401 = await mk(c401, [
    slot('lec1', 'LECTURE', '1', 'SATURDAY', '08:15', '09:45', 'H1'),
    slot('labP1', 'LAB', 'P1', 'MONDAY', '10:00', '11:30', 'C7.01'),
    slot('labP2', 'LAB', 'P2', 'TUESDAY', '08:15', '09:45', 'C7.02'), //  fits
    slot('labP3', 'LAB', 'P3', 'WEDNESDAY', '13:45', '15:15', 'C7.03'), // clashes with the CSEN 402 tutorial
  ]);
  off402 = await mk(c402, [slot('tutT1', 'TUTORIAL', 'T1', 'WEDNESDAY', '13:45', '15:15', 'D2.10')]);
  const entries = [
    { offering_id: off401._id, course_code: 'CSEN 401', course_name: c401.course_name, slot_ids: [S.lec1._id, S.labP1._id] },
    { offering_id: off402._id, course_code: 'CSEN 402', course_name: c402.course_name, slot_ids: [S.tutT1._id] },
  ];

  advisor = await makeUser('Amr Advisor', 'ADVISOR');
  otherAdvisor = await makeUser('Other Advisor', 'ADVISOR');
  coordinator = await makeUser('Cora Coordinator', 'COORDINATOR');
  admin = await makeUser('Adam Admin', 'ADMIN');
  sara = await makeUser('Sara Normal', 'STUDENT', 'NORMAL');
  adam = await makeUser('Adam Advising', 'STUDENT', 'ADVISING', { assigned_advisor_id: advisor._id });
  draftStudent = await makeUser('Dana Draft', 'STUDENT', 'ADVISING');

  const template = await ScheduleTemplate.create({ term_id: term._id, major: 'CS', semester: 4, study_group: '1', is_published: true, entries });
  await GroupAssignment.create({ student_id: sara._id, term_id: term._id, template_id: template._id, major: 'CS', semester: 4, study_group: '1' });
  await AdvisingSchedule.create({ student_id: adam._id, term_id: term._id, entries });
  await WorkflowAction.create({ student_id: adam._id, action_type: 'SCHEDULE_PROCESSED' });
  await AdvisingSchedule.create({ student_id: draftStudent._id, term_id: term._id, entries }); // still a draft
});

test.after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test('roles: students submit, Advisors and Coordinators review, Administrators do neither', async () => {
  await request(app).get('/api/conflict-requests/mine').expect(401);
  await get('/api/conflict-requests/options', advisor).expect(403);
  await post('/api/conflict-requests', coordinator, body()).expect(403);
  await get('/api/conflict-requests', sara).expect(403);
  await get('/api/conflict-requests', admin).expect(403);
});

test('a student without a visible schedule cannot report a conflict', async () => {
  const res = await get('/api/conflict-requests/options', draftStudent).expect(409);
  assert.match(res.body.message, /need a schedule/);
});

test('options list the student\'s own classes and the term', async () => {
  const res = await get('/api/conflict-requests/options', sara).expect(200);
  assert.equal(res.body.term.name, 'Winter 2026/2027');
  assert.deepEqual(res.body.slots.map((s) => s.slot_id).sort(), [S.lec1._id, S.labP1._id, S.tutT1._id].sort());
});

test('alternatives are the other lab groups that week that do not clash', async () => {
  const res = await get(`/api/conflict-requests/alternatives?slot_id=${S.labP1._id}&date=${dateOn('MONDAY')}`, sara).expect(200);
  assert.deepEqual(res.body.alternatives.map((a) => [a.group_number, a.date]), [['P2', dateOn('TUESDAY')]]); // P3 clashes with T1
  await get(`/api/conflict-requests/alternatives?slot_id=${S.labP1._id}&date=${dateOn('TUESDAY')}`, sara).expect(400); // not a Monday
  await get(`/api/conflict-requests/alternatives?slot_id=${S.labP3._id}&date=${dateOn('WEDNESDAY')}`, sara).expect(400); // not my class
});

test('submissions are validated and nothing is stored when they fail', async () => {
  await post('/api/conflict-requests', sara, body({ evidence: undefined })).expect(400);
  await post('/api/conflict-requests', sara, body({ evidence: { ...pdf, mime_type: 'image/png' } })).expect(400); // content is not a PNG
  await post('/api/conflict-requests', sara, body({ reason_details: '  ' })).expect(400);
  await post('/api/conflict-requests', sara, body({ requested_action: 'SWAP' })).expect(400);
  await post('/api/conflict-requests', sara, body({ alternative_slot_id: S.labP3._id })).expect(400); // clashing group
  await post('/api/conflict-requests', sara, body({ session_date: dateOn('TUESDAY') })).expect(400);
  await post('/api/conflict-requests', sara, body({ slot_id: S.labP2._id })).expect(400);
  assert.equal(await ConflictRequest.countDocuments(), 0);
});

test('a normal student submits with proof; Coordinators are notified; the proof is stored and only the right people can read it', async () => {
  const res = await post('/api/conflict-requests', sara, body()).expect(201);
  assert.equal(res.body.status, 'Pending');
  assert.equal(res.body.student_type, 'NORMAL');
  assert.equal(res.body.alternative.group_number, 'P2');
  assert.equal(res.body.alternative.date, dateOn('TUESDAY'));
  assert.equal(res.body.evidence.file_name, 'quiz-announcement.pdf');
  assert.equal(res.body.evidence_data, undefined); // the file itself is never in the JSON

  assert.ok(await Notification.exists({ user_id: coordinator._id, message: /Sara Normal .* CSEN 401 lab P1/ }));
  assert.ok(!(await Notification.exists({ user_id: advisor._id }))); // a normal student has no Advisor

  const file = await get(`/api/conflict-requests/${res.body._id}/evidence`, sara).expect(200);
  assert.equal(file.headers['content-type'], 'application/pdf');
  assert.equal(Buffer.from(file.body).toString('latin1').slice(0, 4), '%PDF');
  await get(`/api/conflict-requests/${res.body._id}/evidence`, coordinator).expect(200);
  await get(`/api/conflict-requests/${res.body._id}/evidence`, advisor).expect(404); // not their student
  await get(`/api/conflict-requests/${res.body._id}/evidence`, adam).expect(404); //    another student

  await post('/api/conflict-requests', sara, body()).expect(409); // same class, same date, still pending
});

test('Advisors see only their own students\' requests; a Coordinator sees all and decides', async () => {
  const adamReq = (await post('/api/conflict-requests', adam, body({ requested_action: 'MAKEUP_SESSION', alternative_slot_id: undefined,
    reason_type: 'EXAM', session_date: dateOn('MONDAY', 2) })).expect(201)).body;
  assert.equal(adamReq.alternative, null);
  assert.ok(await Notification.exists({ user_id: advisor._id, message: /Adam Advising/ }));

  const mine = await get('/api/conflict-requests', advisor).expect(200);
  assert.deepEqual(mine.body.map((r) => r.student.full_name), ['Adam Advising']);
  assert.equal((await get('/api/conflict-requests', otherAdvisor).expect(200)).body.length, 0);
  assert.equal((await get('/api/conflict-requests', coordinator).expect(200)).body.length, 2);

  await post(`/api/conflict-requests/${adamReq._id}/decision`, otherAdvisor, { decision: 'APPROVE' }).expect(404);
  await post(`/api/conflict-requests/${adamReq._id}/decision`, advisor, { decision: 'REJECT' }).expect(400); // a rejection needs a reason
  const decided = await post(`/api/conflict-requests/${adamReq._id}/decision`, advisor, { decision: 'APPROVE', note: 'Make-up on Thursday.' }).expect(200);
  assert.equal(decided.body.status, 'Approved');
  assert.equal(decided.body.reviewer.full_name, 'Amr Advisor');
  assert.ok(await Notification.exists({ user_id: adam._id, message: /was approved\. Note: Make-up on Thursday\./ }));

  await post(`/api/conflict-requests/${adamReq._id}/decision`, coordinator, { decision: 'REJECT', note: 'late' }).expect(409); // already decided
  await post(`/api/conflict-requests/${adamReq._id}/withdraw`, adam).expect(409);
});

test('a Coordinator rejects with a reason, and the student sees it in their list', async () => {
  const [saraReq] = (await get('/api/conflict-requests', coordinator).expect(200)).body.filter((r) => r.student.full_name === 'Sara Normal');
  await post(`/api/conflict-requests/${saraReq._id}/decision`, coordinator, { decision: 'REJECT', note: 'The quiz has a make-up slot.' }).expect(200);
  const mine = (await get('/api/conflict-requests/mine', sara).expect(200)).body;
  assert.equal(mine[0].status, 'Rejected');
  assert.equal(mine[0].decision_note, 'The quiz has a make-up slot.');
  assert.ok(await Notification.exists({ user_id: sara._id, message: /was rejected/ }));
});

test('a student can withdraw a pending request, but not someone else\'s', async () => {
  const r = (await post('/api/conflict-requests', sara, body({ session_date: dateOn('MONDAY', 3), requested_action: 'EXCUSED_ABSENCE' })).expect(201)).body;
  await post(`/api/conflict-requests/${r._id}/withdraw`, adam).expect(404);
  const res = await post(`/api/conflict-requests/${r._id}/withdraw`, sara).expect(200);
  assert.equal(res.body.status, 'Withdrawn');
  assert.equal((await ConflictRequest.findById(r._id).lean()).status, 'Withdrawn');
  // The regular schedule never changes.
  const schedule = await get('/api/schedule/me', sara).expect(200);
  assert.ok(schedule.body.slots.some((s) => s.slot_id === S.labP1._id));
});

test('status filter on the review list', async () => {
  await get('/api/conflict-requests?status=nope', coordinator).expect(400);
  const all = (await get('/api/conflict-requests?status=all', coordinator).expect(200)).body;
  assert.deepEqual(all.map((r) => r.status).sort(), ['Approved', 'Rejected', 'Withdrawn']);
  assert.equal((await get('/api/conflict-requests', coordinator).expect(200)).body.length, 0); // default: Pending only
});
