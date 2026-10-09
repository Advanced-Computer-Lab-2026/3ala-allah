// API tests for Req 50-59 and 61 (HTTP + auth + access rules), using an in-memory fake DB.
// Run: node --test tests/advising.api.test.js
const test = require('node:test');
const assert = require('node:assert');
const { randomUUID } = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicRecord = require('../models/AcademicRecord');
const WorkflowAction = require('../models/WorkflowAction');
const Course = require('../models/Course');
const SchedulingPreference = require('../models/SchedulingPreference');
const externalData = require('../services/externalData');
const { catalogueDocs } = require('../data/curriculum');
const { normalizeCourse } = require('../services/courseCatalog');
const { generateRecords } = require('../seed/seedAcademic');
const { fake } = require('./helpers/fakeDb');

process.env.JWT_SECRET = 'test-secret';
const app = express()
  .use(express.json())
  .use('/api/advising', require('../routes/advisingRoutes'))
  .use('/api/academic', require('../routes/academicRoutes'))
  .use('/api/preferences', require('../routes/preferenceRoutes'));
const auth = (u) => ({ Authorization: `Bearer ${jwt.sign({ id: u._id }, process.env.JWT_SECRET)}` });

const mkUser = (full_name, role, email) => ({
  _id: randomUUID(), full_name, role, guc_email: email, account_status: 'ACTIVE', password_hash: 'x',
  created_at: new Date('2026-09-01'),
});
const advisorA = mkUser('Amr Hassan', 'ADVISOR', 'amr.hassan@guc.edu.eg');
const advisorB = mkUser('Salma Fathy', 'ADVISOR', 'salma.fathy@guc.edu.eg');
const coordinator = mkUser('Rania Lotfy', 'COORDINATOR', 'coordinator@guc.edu.eg');
const admin = mkUser('Ahmed Saeed', 'ADMIN', 'admin@guc.edu.eg');
const omar = mkUser('Omar Khaled', 'STUDENT', 'omar.khaled@student.guc.edu.eg');
const ziad = mkUser('Ziad Hossam', 'STUDENT', 'ziad.hossam@student.guc.edu.eg');
const laila = mkUser('Laila Mahmoud', 'STUDENT', 'laila.mahmoud@student.guc.edu.eg');

const profiles = [
  { _id: omar._id, guc_student_id: '52-1001', student_type: 'ADVISING', major: 'CS', current_semester: 5,
    academic_standing: 'Good Academic Standing', assigned_advisor_id: advisorA._id },
  { _id: ziad._id, guc_student_id: '54-1006', student_type: 'ADVISING', major: 'CS', current_semester: 7,
    academic_standing: 'Probation', assigned_advisor_id: advisorB._id, workflow_status: 'Draft' },
  { _id: laila._id, guc_student_id: '56-2001', student_type: 'NORMAL', major: 'CS', current_semester: 3 },
];
const catalogue = new Map(catalogueDocs().map((d) => [d.course_code, normalizeCourse(d)]));
const records = [
  ...generateRecords(profiles[0], catalogue, 'UNATTENDED_SUMMER'),
  ...generateRecords(profiles[1], catalogue, 'PROBATION'),
].map((r) => ({ _id: randomUUID(), ...r }));

fake(User, [advisorA, advisorB, coordinator, admin, omar, ziad, laila]);
fake(StudentProfile, profiles);
fake(AcademicRecord, records);
fake(WorkflowAction, [{ _id: 'w1', student_id: ziad._id, action_type: 'DRAFT_CREATED', created_at: new Date('2026-10-05') }]);
fake(Course, catalogueDocs().map((d) => ({ _id: randomUUID(), ...d })));
fake(SchedulingPreference, []);

const get = (url, who) => request(app).get(url).set(auth(who));

// ---------------- Req 50-53
test('Req 50: an advisor sees ALL advising students, not normal students', async () => {
  const { body } = await get('/api/advising/students', advisorA).expect(200);
  assert.equal(body.total, 2);
  const z = body.students.find((s) => s.studentId === '54-1006');
  assert.equal(z.assignedAdvisor.fullName, 'Salma Fathy');
  assert.equal(z.workflowStatus, 'Draft');
  assert.equal(z.blockingStep, 'Advisor sending draft to student');
  assert.equal(new Date(z.lastUpdated).toISOString().slice(0, 10), '2026-10-05');
  const o = body.students.find((s) => s.studentId === '52-1001');
  assert.equal(o.workflowStatus, 'Not Started');
  assert.ok(!('password_hash' in o));
});

test('Req 51-52: search, "my assigned students", reason and status filters combine', async () => {
  let r = await get('/api/advising/students?search=54-10', advisorA).expect(200);
  assert.deepEqual(r.body.students.map((s) => s.fullName), ['Ziad Hossam']);
  r = await get('/api/advising/students?advisor=me', advisorA).expect(200);
  assert.deepEqual(r.body.students.map((s) => s.fullName), ['Omar Khaled']);
  r = await get('/api/advising/students?reason=PROBATION', advisorA).expect(200);
  assert.deepEqual(r.body.students.map((s) => s.fullName), ['Ziad Hossam']);
  r = await get('/api/advising/students?reason=UNATTENDED&advisor=me', advisorA).expect(200);
  assert.deepEqual(r.body.students.map((s) => s.fullName), ['Omar Khaled']);
  r = await get('/api/advising/students?status=Not%20Started', advisorA).expect(200);
  assert.deepEqual(r.body.students.map((s) => s.fullName), ['Omar Khaled']);
  r = await get('/api/advising/students/filter-options', advisorA).expect(200);
  assert.equal(r.body.advisors[0].value, 'me');
});

test('Req 50: students and administrators cannot open the advising list', async () => {
  await get('/api/advising/students', omar).expect(403);
  await get('/api/advising/students', admin).expect(403);
  await request(app).get('/api/advising/students').expect(401);
});

test('Req 53: open a selected student (any advisor), normal students are refused', async () => {
  const { body } = await get(`/api/advising/students/${ziad._id}`, advisorA).expect(200);
  assert.equal(body.student.isMine, false);
  assert.equal(body.summary.creditHourAllowance.allowed, 21); // probation, semester 7: ceil(28×0.75)
  await get(`/api/advising/students/${laila._id}`, advisorA).expect(403);
  await get('/api/advising/students/not-a-uuid', advisorA).expect(400);
  await get(`/api/advising/students/${randomUUID()}`, advisorA).expect(404);
});

// ---------------- Req 54-56
test('Req 54: student sees own history ("me"), not other students', async () => {
  const { body } = await get('/api/academic/me/history', omar).expect(200);
  assert.equal(body.student.advisor.fullName, 'Amr Hassan');
  assert.ok(body.completed.length > 0 && body.current.length > 0 && body.remaining.length > 0);
  assert.ok(body.summary.gpa > 0);
  await get(`/api/academic/${ziad._id}/history`, omar).expect(403);
  await get('/api/academic/me/history', laila).expect(403); // normal student
  await get(`/api/academic/${omar._id}/history`, coordinator).expect(200);
});

test('Req 55-56: attended years, transcript and PDF download', async () => {
  const { body: { years } } = await get('/api/academic/me/transcript/years', omar).expect(200);
  assert.equal(years[0], '2026/2027');
  const firstYear = years[years.length - 1];
  const { body: t } = await get(`/api/academic/me/transcript?year=${encodeURIComponent(firstYear)}`, omar).expect(200);
  assert.ok(t.sections.some((s) => s.key === 'SUMMER'), 'summer pass from the seed scenario');
  await get('/api/academic/me/transcript?year=2019/2020', omar).expect(404);
  await get('/api/academic/me/transcript?year=bad', omar).expect(400);

  const pdf = await get(`/api/academic/me/transcript/pdf?year=${encodeURIComponent(firstYear)}`, omar)
    .buffer(true).parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); })
    .expect(200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.match(pdf.headers['content-disposition'], /transcript_52-1001_/);
  assert.equal(pdf.body.subarray(0, 4).toString(), '%PDF');
  await get(`/api/academic/${omar._id}/transcript/pdf?year=${encodeURIComponent(firstYear)}`, ziad).expect(403);
});

// ---------------- Req 61, 59
test('Req 61: mandatory candidates for advisors only', async () => {
  const { body } = await get(`/api/academic/${omar._id}/mandatory-courses`, advisorB).expect(200);
  assert.deepEqual(body.courses.map((c) => c.reason), ['UNATTENDED']);
  assert.equal(body.totalMandatoryHours, body.courses[0].creditHours);
  await get('/api/academic/me/mandatory-courses', omar).expect(403);
});

test('Req 59: advising info (administrator may read it)', async () => {
  const { body } = await get(`/api/academic/${ziad._id}/advising-info`, admin).expect(200);
  assert.ok(body.advisingReasons.includes('PROBATION'));
  assert.deepEqual(body.creditHourAllowance, { standard: 28, allowed: 21, onProbation: true, canIncrease: false });
  assert.equal(body.scheduleStatus, 'Draft');
  assert.equal(typeof body.bachelorProject.eligible, 'boolean');
});

// ---------------- Req 57-58
test('Req 57-58: student saves ranked preferences, advisor reads them', async () => {
  let r = await get('/api/preferences/me', omar).expect(200);
  assert.equal(r.body.submitted, false);

  r = await request(app).put('/api/preferences/me').set(auth(omar)).send({
    items: [{ type: 'DAY_OFF', day: 'THURSDAY' }, { type: 'AVOIDED_TIME', from: '08:15', to: '10:00' }],
    note: 'part-time job',
  }).expect(200);
  assert.deepEqual(r.body.items.map((i) => [i.priority, i.label]), [
    [1, 'Desired day off: Thursday'], [2, 'Avoided time range: 08:15–10:00'],
  ]);

  // update replaces the old submission and keeps the first submission time
  const firstSubmitted = r.body.submittedAt;
  r = await request(app).put('/api/preferences/me').set(auth(omar))
    .send({ items: [{ type: 'PREFERRED_DAY', day: 'SUNDAY' }], note: '' }).expect(200);
  assert.equal(r.body.items.length, 1);
  assert.equal(r.body.submittedAt, firstSubmitted);

  r = await get(`/api/preferences/${omar._id}`, advisorB).expect(200);
  assert.equal(r.body.items[0].label, 'Preferred day: Sunday');
  assert.ok(r.body.updatedAt);

  await get(`/api/preferences/${omar._id}`, ziad).expect(403);
  await request(app).put('/api/preferences/me').set(auth(laila)).send({ items: [] }).expect(403);
  r = await request(app).put('/api/preferences/me').set(auth(omar))
    .send({ items: [{ type: 'PREFERRED_DAY', day: 'FRIDAY' }] }).expect(400);
  assert.equal(r.body.errors.length, 1);
});

test('Req 57: blocked after the advising deadline', async (t) => {
  t.mock.method(externalData, 'currentAdvisingTerm', async () => ({ name: 'Winter 2026', advisingDeadline: new Date('2026-01-01') }));
  const r = await request(app).put('/api/preferences/me').set(auth(omar)).send({ items: [] }).expect(403);
  assert.match(r.body.message, /deadline has passed/);
  const g = await get('/api/preferences/me', omar).expect(200);
  assert.equal(g.body.deadlinePassed, true);
});
