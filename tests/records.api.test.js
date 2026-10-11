// Person 8, Req 50-56 end to end against an in-memory MongoDB: advisor directory, academic history, transcript.
// Run: node --test tests/records.api.test.js
const test = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { createApp } = require('../app');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const AcademicRecord = require('../models/AcademicRecord');
const Course = require('../models/Course');
const { hashCode } = require('../services/authSecurity');
const { recordWorkflowAction } = require('../services/workflowStatus');
const { courses, records } = require('./helpers/academicFixtures');

const secret = 'records-test-secret-32-characters-minimum';
const app = createApp({ secret, sendResetEmail: async () => {}, sendAdvisorEmail: async () => ({ sent: true }) });

// Mint a token the same way POST /api/auth/login does, so `protect` accepts it.
const tokens = new Map();
const signIn = async (user) => {
  const session = await AuthSession.create({ user_id: user._id,
    credential_hash: hashCode(user._id, user.password_hash, secret), expires_at: new Date(Date.now() + 3600e3) });
  tokens.set(user._id, jwt.sign({ id: user._id }, secret,
    { algorithm: 'HS256', jwtid: session._id, expiresIn: '1h', issuer: 'guc-scheduling', audience: 'guc-scheduling' }));
};
const auth = (user) => ({ Authorization: `Bearer ${tokens.get(user._id)}` });

let mongo, advisorA, advisorB, coordinator, admin, omar, nour, hana, laila;

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const base = { password_hash: 'x' };
  advisorA = await User.create({ ...base, full_name: 'Amr Hassan', guc_email: 'amr.hassan@guc.edu.eg', role: 'ADVISOR' });
  advisorB = await User.create({ ...base, full_name: 'Salma Fathy', guc_email: 'salma.fathy@guc.edu.eg', role: 'ADVISOR' });
  coordinator = await User.create({ ...base, full_name: 'Rania Lotfy', guc_email: 'coordinator@guc.edu.eg', role: 'COORDINATOR' });
  admin = await User.create({ ...base, full_name: 'Ahmed Saeed', guc_email: 'admin@guc.edu.eg', role: 'ADMIN' });

  const student = async (full_name, profile) => {
    const u = await User.create({ ...base, full_name, guc_email: `${full_name.toLowerCase().replace(' ', '.')}@student.guc.edu.eg`, role: 'STUDENT' });
    await StudentProfile.create({ _id: u._id, ...profile });
    return u;
  };
  omar = await student('Omar Khaled', { guc_student_id: '52-1001', student_type: 'ADVISING', major: 'CS', current_semester: 5,
    academic_standing: 'Probation', assigned_advisor_id: advisorA._id, advising_reasons: ['PROBATION'], pending_request_types: ['SLOT_CHANGE'] });
  nour = await student('Nour Ahmed', { guc_student_id: '52-1002', student_type: 'ADVISING', major: 'DMET', current_semester: 3,
    assigned_advisor_id: advisorB._id, advising_reasons: ['FAILED_COURSES'] });
  hana = await student('Hana Mostafa', { guc_student_id: '53-1003', student_type: 'ADVISING', major: 'CS', current_semester: 3 });
  laila = await student('Laila Mahmoud', { guc_student_id: '56-2001', student_type: 'NORMAL', major: 'CS', current_semester: 3 });
  await Promise.all([advisorA, advisorB, coordinator, admin, omar, nour, hana, laila].map(signIn));

  await recordWorkflowAction(nour._id, 'DRAFT_CREATED', advisorB._id); // nour -> "Draft"
  await Course.insertMany(courses);
  await AcademicRecord.insertMany(records.map((r) => ({ ...r, student_id: omar._id })));
});

test.after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

const dir = (user, query = '') => request(app).get(`/api/advisor/students${query}`).set(auth(user));
const ids = (res) => res.body.students.map((s) => s.id).sort();
const sorted = (...users) => users.map((u) => u._id).sort();

// ---------------------------------------------------------------- access
test('every Person 8 route needs a login', async () => {
  for (const url of [
    '/api/advisor/students', '/api/advisor/students/filter-options', '/api/advisor/students/52-1001',
    '/api/records/me/academic-history', '/api/records/me/transcript/years',
    '/api/records/me/transcript?academicYear=2024-2025', '/api/records/me/transcript/pdf?academicYear=2024-2025',
  ]) await request(app).get(url).expect(401);
});

test('the advisor directory is for Advisors only', async () => {
  await dir(coordinator).expect(403);
  await dir(admin).expect(403);
  await dir(omar).expect(403);
});

// ---------------------------------------------------------------- Req 50
test('Req 50: lists every advising student of every advisor, never normal students', async () => {
  const res = await dir(advisorA).expect(200);
  assert.equal(res.body.total, 3);
  assert.deepEqual(ids(res), sorted(omar, nour, hana));
  const nourRow = res.body.students.find((s) => s.id === nour._id); // belongs to the OTHER advisor
  assert.equal(nourRow.workflowStatus, 'Draft');
  assert.equal(nourRow.blockingStep, 'Advisor sending draft to student');
  assert.equal(nourRow.assignedAdvisor.fullName, 'Salma Fathy');
  assert.ok(nourRow.lastUpdated);
  const omarRow = res.body.students.find((s) => s.id === omar._id);
  assert.equal(omarRow.workflowStatus, 'Not Started');
  assert.deepEqual(omarRow.advisingReasons, ['PROBATION']);
  assert.deepEqual(omarRow.pendingRequestTypes, ['SLOT_CHANGE']);
  assert.equal(res.body.students.find((s) => s.id === hana._id).assignedAdvisor, null);
  assert.ok(!('password_hash' in omarRow));
});

// ---------------------------------------------------------------- Req 51
test('Req 51: search by student ID, full name or GUC email, over all advising students', async () => {
  assert.deepEqual(ids(await dir(advisorA, '?search=khaled')), [omar._id]);
  assert.deepEqual(ids(await dir(advisorA, '?search=nour.ahmed@student')), [nour._id]);
  assert.deepEqual(ids(await dir(advisorA, '?search=53-')), [hana._id]);
  assert.equal((await dir(advisorA, '?search=laila')).body.total, 0); // a normal student is not an advising student
  await dir(advisorA, '?search=a.b(*').expect(200); // regex characters are escaped, not executed
});

// ---------------------------------------------------------------- Req 52
test('Req 52: filter by advisor, including "me" = My assigned students', async () => {
  assert.deepEqual(ids(await dir(advisorA, '?advisor=me')), [omar._id]);
  assert.deepEqual(ids(await dir(advisorB, '?advisor=me')), [nour._id]);
  assert.deepEqual(ids(await dir(advisorA, `?advisor=${advisorB._id}`)), [nour._id]); // may still look at others
  assert.deepEqual(ids(await dir(advisorA, '?advisor=none')), [hana._id]);
});

test('Req 52: filter by major, advising reason, schedule status and pending-request type', async () => {
  assert.deepEqual(ids(await dir(advisorA, '?major=DMET')), [nour._id]);
  assert.deepEqual(ids(await dir(advisorA, '?major=cs')), sorted(omar, hana));
  assert.deepEqual(ids(await dir(advisorA, '?advisingReason=PROBATION')), [omar._id]);
  assert.deepEqual(ids(await dir(advisorA, '?scheduleStatus=Draft')), [nour._id]);
  assert.deepEqual(ids(await dir(advisorA, '?pendingRequestType=SLOT_CHANGE')), [omar._id]);
});

test('Req 52: filters combine and can be cleared; unknown values are rejected', async () => {
  assert.deepEqual(ids(await dir(advisorA, '?major=CS&advisor=none')), [hana._id]);
  assert.equal((await dir(advisorA, '?major=DMET&advisingReason=PROBATION')).body.total, 0);
  assert.equal((await dir(advisorA, '?major=&advisor=')).body.total, 3); // empty = cleared
  await dir(advisorA, '?major=XX').expect(400);
  await dir(advisorA, '?scheduleStatus=Bogus').expect(400);
  await dir(advisorA, '?advisor=garbage').expect(400);
  const { body } = await dir(advisorA, '?advisingReason=NOPE').expect(400);
  assert.ok(body.errors.allowed.includes('PROBATION'));
});

test('Req 52: filter-options lists advisors (flagging me), majors, reasons, statuses and request types', async () => {
  const { body } = await request(app).get('/api/advisor/students/filter-options').set(auth(advisorB)).expect(200);
  assert.deepEqual(body.advisors.map((a) => [a.label, a.isMe]).sort(), [['Amr Hassan', false], ['Salma Fathy', true]]);
  assert.deepEqual(body.majors, ['CS', 'DMET', 'UNDECLARED']);
  assert.ok(body.advisingReasons.includes('TRANSFER'));
  assert.ok(body.scheduleStatuses.includes('Ready to Process'));
  assert.deepEqual(body.pendingRequestTypes, ['SLOT_CHANGE', 'EXTRA_HOURS', 'MANDATORY_COURSE_REMOVAL']);
});

test('Req 52: pagination', async () => {
  const { body } = await dir(advisorA, '?sort=name&limit=2&page=2').expect(200);
  assert.deepEqual([body.total, body.totalPages, body.students.length, body.students[0].fullName], [3, 2, 1, 'Omar Khaled']);
});

// ---------------------------------------------------------------- Req 53
test('Req 53: any advisor opens a selected student by GUC id or id', async () => {
  const byGuc = await request(app).get('/api/advisor/students/52-1001').set(auth(advisorB)).expect(200); // not B's student
  const byId = await request(app).get(`/api/advisor/students/${omar._id}`).set(auth(advisorB)).expect(200);
  assert.deepEqual(byGuc.body, byId.body);
  assert.equal(byGuc.body.student.fullName, 'Omar Khaled');
  assert.equal(byGuc.body.student.advisor.fullName, 'Amr Hassan');
  assert.deepEqual(byGuc.body.advising.reasons, ['PROBATION']);
  assert.equal(byGuc.body.advising.workflowStatus, 'Not Started');
  assert.equal(byGuc.body.advising.blockingStep, 'Advisor drafting schedule');
  assert.equal(byGuc.body.academicSummary.gpa, 2.1);
  assert.equal(byGuc.body.academicSummary.completedHours, 20);
});

test('Req 53: normal students, unknown ids and malformed references are refused', async () => {
  await request(app).get(`/api/advisor/students/${laila._id}`).set(auth(advisorA)).expect(404);
  await request(app).get('/api/advisor/students/99-9999').set(auth(advisorA)).expect(404);
  await request(app).get('/api/advisor/students/garbage').set(auth(advisorA)).expect(400);
});

// ---------------------------------------------------------------- Req 54
test('Req 54: an Advising Student sees completed, current and remaining courses with GPA and advisor', async () => {
  const { body } = await request(app).get('/api/records/me/academic-history').set(auth(omar)).expect(200);
  assert.equal(body.student.advisor.fullName, 'Amr Hassan');
  assert.equal(body.student.major, 'CS');
  assert.equal(body.student.currentSemester, 5);
  assert.equal(body.gpa, 2.1);
  assert.equal(body.completedHours, 20);
  assert.deepEqual(body.completedCourses.map((c) => [c.courseCode, c.grade]), [['CSEN 102', 'A'], ['CSEN 202', 'B'], ['MATH 103', 'C']]);
  assert.deepEqual(body.currentCourses.map((c) => c.courseCode), ['CSEN 301']);
  assert.deepEqual(body.remainingCourses.map((c) => c.courseCode), ['CSEN 502']);
  assert.deepEqual(body.remainingCourses[0].prerequisites, []);
  assert.equal(body.remainingCourses[0].creditHours, 6);
});

test('Req 54: advisors and coordinators may view any advising student', async () => {
  for (const viewer of [advisorA, advisorB, coordinator]) {
    const { body } = await request(app).get(`/api/records/${omar._id}/academic-history`).set(auth(viewer)).expect(200);
    assert.equal(body.student.studentId, '52-1001');
  }
  await request(app).get('/api/records/52-1001/academic-history').set(auth(advisorB)).expect(200);
});

test('Req 54: a student can only view their own record; others are refused', async () => {
  await request(app).get('/api/records/52-1001/academic-history').set(auth(omar)).expect(200); // own GUC id
  await request(app).get(`/api/records/${nour._id}/academic-history`).set(auth(omar)).expect(403);
  await request(app).get('/api/records/53-1003/academic-history').set(auth(omar)).expect(403);
  await request(app).get('/api/records/me/academic-history').set(auth(laila)).expect(403); // normal student
  await request(app).get('/api/records/me/academic-history').set(auth(admin)).expect(403);
  await request(app).get(`/api/records/${laila._id}/academic-history`).set(auth(advisorA)).expect(404); // not an advising student
  await request(app).get('/api/records/garbage/academic-history').set(auth(advisorA)).expect(400);
});

// ---------------------------------------------------------------- Req 55
test('Req 55: pick an attended year, see its transcript by season with makeup results', async () => {
  const years = await request(app).get('/api/records/me/transcript/years').set(auth(omar)).expect(200);
  assert.deepEqual(years.body.academicYears, ['2024-2025']);

  const { body } = await request(app).get('/api/records/me/transcript?academicYear=2024-2025').set(auth(omar)).expect(200);
  assert.deepEqual(body.transcript.seasons.map((s) => s.season), ['WINTER', 'SPRING', 'SUMMER']);
  assert.deepEqual(body.transcript.seasons[0].results.map((r) => [r.courseCode, r.sitting]),
    [['CSEN 102', 'REGULAR'], ['MATH 103', 'REGULAR'], ['MATH 103', 'FIRST_MAKEUP']]);
  assert.equal(body.transcript.summary.cumulativeGpa, 2.1);
});

test('Req 55: missing or unattended years are refused and the attended years are listed', async () => {
  const none = await request(app).get('/api/records/me/transcript').set(auth(omar)).expect(400);
  assert.deepEqual(none.body.errors.attendedYears, ['2024-2025']);
  await request(app).get('/api/records/me/transcript?academicYear=2019-2020').set(auth(omar)).expect(404);
  await request(app).get('/api/records/me/transcript?academicYear=2025-2026').set(auth(omar)).expect(404); // in progress only
  await request(app).get(`/api/records/${omar._id}/transcript?academicYear=2024-2025`).set(auth(nour)).expect(403);
});

// ---------------------------------------------------------------- Req 56
let hasPdfkit = true;
try { require.resolve('pdfkit'); } catch { hasPdfkit = false; }
const binary = (res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); };

test('Req 56: download the displayed transcript as a PDF', { skip: hasPdfkit ? false : 'run: npm install pdfkit' }, async () => {
  const res = await request(app).get('/api/records/me/transcript/pdf?academicYear=2024-2025').set(auth(omar))
    .buffer(true).parse(binary).expect(200);
  assert.match(res.headers['content-type'], /application\/pdf/);
  assert.match(res.headers['content-disposition'], /transcript-52-1001-2024-2025\.pdf/);
  assert.equal(res.body.subarray(0, 5).toString(), '%PDF-');
});

test('Req 56: a PDF needs a valid year, and a student cannot download another student\'s transcript', async () => {
  await request(app).get('/api/records/me/transcript/pdf').set(auth(omar)).expect(400);
  await request(app).get('/api/records/me/transcript/pdf?academicYear=2019-2020').set(auth(omar)).expect(404);
  await request(app).get(`/api/records/${omar._id}/transcript/pdf?academicYear=2024-2025`).set(auth(nour)).expect(403);
});

// ---------------------------------------------------------------- shared with Person 4 (Req 61)
test('Req 61 and Req 54 share one table: courses in progress are not listed as failed or unattended', async () => {
  await AcademicRecord.create([
    { student_id: hana._id, course_code: 'CSEN 102', grade: 'F', semester_taken: 'WINTER', academic_year: '2024-2025', status: 'FAILED' },
    { student_id: hana._id, course_code: 'CSEN 301', grade: null, semester_taken: 'WINTER', academic_year: '2025-2026', status: 'IN_PROGRESS' },
  ]);
  const hanas = await request(app).get(`/api/academic/failed-unattended/${hana._id}`).set(auth(advisorA)).expect(200);
  assert.deepEqual(hanas.body.courses.map((c) => c.course_code), ['CSEN 102']);
  // Omar failed MATH 103 but passed it in the first makeup, and attended CSEN 202 in the summer: nothing is outstanding.
  const omars = await request(app).get(`/api/academic/failed-unattended/${omar._id}`).set(auth(advisorA)).expect(200);
  assert.deepEqual(omars.body.courses, []);
});
