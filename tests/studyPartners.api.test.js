// Sprint 3, Feature 4: Study-Partner Finder, end to end against an in-memory MongoDB through the real app.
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
const AdvisingSchedule = require('../models/AdvisingSchedule');
const WorkflowAction = require('../models/WorkflowAction');
const StudyPartnerSetting = require('../models/StudyPartnerSetting');
const { createSessions } = require('./helpers/session');

const secret = 'study-partner-test-secret-32-characters-min';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const get = (url, user) => request(app).get(url).set(auth(user));
const put = (url, user, body) => request(app).put(url).set(auth(user)).send(body);

let mongo; let term; let offerings;
let mona; let karim; let laila; let yara; let hidden; let draftOnly; let deactivated; let normal; let advisor;

const id = () => require('crypto').randomUUID();
let n = 0;
async function makeStudent(name, type, extra = {}) {
  n += 1;
  const user = await User.create({ full_name: name, guc_email: `${name.toLowerCase().replace(/\s/g, '.')}@student.guc.edu.eg`,
    password_hash: 'x', role: type ? 'STUDENT' : 'ADVISOR', ...extra });
  if (type) await StudentProfile.create({ _id: user._id, guc_student_id: `55-${1000 + n}`, student_type: type, major: 'CS', current_semester: 5 });
  await signIn(user);
  return user;
}

// Gives an advising student a schedule with these courses, visible to them (processed) unless `processed` is false.
async function scheduleFor(student, codes, processed = true) {
  await AdvisingSchedule.create({ student_id: student._id, term_id: term._id,
    entries: codes.map((code) => ({ offering_id: offerings[code]._id, course_code: code, course_name: offerings[code].course_name,
      slot_ids: [offerings[code].groups[0]._id] })) });
  if (processed) await WorkflowAction.create({ student_id: student._id, action_type: 'SCHEDULE_PROCESSED' });
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const day = 86400e3; const now = Date.now();
  term = await AcademicTerm.create({ academic_year: '2026/2027', season: 'WINTER', name: 'Winter 2026/2027',
    term_start: new Date(now - 10 * day), term_end: new Date(now + 90 * day), teaching_start: new Date(now - 5 * day),
    teaching_end: new Date(now + 80 * day), advising_deadline: new Date(now + 5 * day), swap_deadline: new Date(now + 10 * day) });

  offerings = {};
  const days = ['SATURDAY', 'SUNDAY', 'MONDAY', 'TUESDAY'];
  for (const [i, code] of ['CSEN 401', 'CSEN 402', 'MATH 203', 'DMET 501'].entries()) {
    const course = await Course.create({ course_code: code, course_name: `Course ${code}`, credit_hours: 3, course_type: 'CORE', majors: ['CS'] });
    offerings[code] = await CourseOffering.create({ term_id: term._id, academic_year: '2026/2027', season: 'WINTER', course_id: course._id,
      course_code: code, course_name: course.course_name, is_published: true,
      groups: [{ _id: id(), type: 'LECTURE', group_number: '1', day: days[i], start_time: '08:15', end_time: '09:45', room: 'C1', max_capacity: 50 }] });
  }

  mona = await makeStudent('Mona Advising', 'ADVISING');
  karim = await makeStudent('Karim Advising', 'ADVISING');
  laila = await makeStudent('Laila Advising', 'ADVISING');
  yara = await makeStudent('Yara Advising', 'ADVISING');
  hidden = await makeStudent('Hidden Advising', 'ADVISING');
  draftOnly = await makeStudent('Draft Advising', 'ADVISING');
  deactivated = await makeStudent('Gone Advising', 'ADVISING', { account_status: 'DEACTIVATED' });
  normal = await makeStudent('Nadia Normal', 'NORMAL');
  advisor = await makeStudent('Amr Advisor', null);

  await scheduleFor(mona, ['CSEN 401', 'CSEN 402', 'MATH 203']);
  await scheduleFor(karim, ['CSEN 401', 'CSEN 402']); // shares two courses with Mona
  await scheduleFor(laila, ['DMET 501', 'MATH 203']); // shares one
  await scheduleFor(yara, ['CSEN 401', 'DMET 501']); // shares CSEN 401, but her project is in DMET 501, which Mona does not take
  await scheduleFor(hidden, ['CSEN 401']);
  await scheduleFor(draftOnly, ['CSEN 401'], false); // draft not visible to the student yet: no courses shown
  await scheduleFor(deactivated, ['CSEN 401']);

  const listings = [[karim, 'CSEN 402'], [laila, 'MATH 203'], [yara, 'DMET 501'], [draftOnly, 'CSEN 401'], [deactivated, 'CSEN 401']];
  for (const [s, code] of listings) await StudyPartnerSetting.create({ _id: s._id, visible: true, course_code: code });
  await StudyPartnerSetting.create({ _id: hidden._id, visible: false, course_code: 'CSEN 401' });
});

test.after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test('only advising students can use the finder', async () => {
  await request(app).get('/api/study-partners/me').expect(401);
  await get('/api/study-partners/me', advisor).expect(403);
  await get('/api/study-partners/me', normal).expect(403);
  await put('/api/study-partners/me', normal, { visible: true }).expect(403);
});

test('visibility is off by default and the list is hidden until the student opts in', async () => {
  const me = await get('/api/study-partners/me', mona).expect(200);
  assert.equal(me.body.visible, false);
  assert.deepEqual(me.body.my_courses.map((c) => c.course_code), ['CSEN 401', 'CSEN 402', 'MATH 203']);
  const res = await get('/api/study-partners', mona).expect(403);
  assert.match(res.body.message, /Show me to study partners/);
});

test('settings are validated', async () => {
  await put('/api/study-partners/me', mona, {}).expect(400);
  await put('/api/study-partners/me', mona, { visible: 'yes' }).expect(400);
  await put('/api/study-partners/me', mona, { visible: true, course_code: 'CSEN 401', note: 'x'.repeat(201) }).expect(400);
  assert.equal(await StudyPartnerSetting.countDocuments({ _id: mona._id }), 0); // nothing was saved
});

test('turning visibility on needs the course the project is in, from the student\'s own current courses', async () => {
  let res = await put('/api/study-partners/me', mona, { visible: true }).expect(400);
  assert.match(res.body.errors.course_code, /Choose the course/);
  res = await put('/api/study-partners/me', mona, { visible: true, course_code: 'DMET 501' }).expect(400); // not in her schedule
  assert.match(res.body.errors.course_code, /courses you are taking/);
  await put('/api/study-partners/me', mona, { visible: true, course_code: 'NOPE 999' }).expect(400);
  await put('/api/study-partners/me', mona, { visible: true, course_code: 401 }).expect(400);
  // A student whose schedule is not visible yet has no course to choose.
  await put('/api/study-partners/me', draftOnly, { visible: true, course_code: 'CSEN 401' }).expect(400);
  assert.equal(await StudyPartnerSetting.countDocuments({ _id: mona._id }), 0);
  // Hiding needs no course.
  await put('/api/study-partners/me', hidden, { visible: false }).expect(200);
});

test('after opting in, the student sees visible, active advising students, most shared courses first', async () => {
  const saved = await put('/api/study-partners/me', mona, { visible: true, course_code: ' csen 401 ', note: '  Looking for a CSEN 401 group  ' }).expect(200);
  assert.deepEqual(saved.body, { visible: true, course_code: 'CSEN 401', note: 'Looking for a CSEN 401 group' });
  const stored = await StudyPartnerSetting.findById(mona._id).lean(); // stored in the database
  assert.equal(stored.visible, true);
  assert.equal(stored.course_code, 'CSEN 401');

  const res = await get('/api/study-partners', mona).expect(200);
  const names = res.body.partners.map((p) => p.full_name);
  // Karim (2 shared) before Laila (1 shared). Yara's project is in DMET 501, which Mona does not take, so she is not
  // listed even though they share CSEN 401. Draft's schedule is not visible yet, so his CSEN 401 listing is not shown.
  // Hidden, deactivated, normal and Mona herself never appear.
  assert.deepEqual(names, ['Karim Advising', 'Laila Advising']);
  const karimRow = res.body.partners[0];
  assert.deepEqual(karimRow.project_course, { course_code: 'CSEN 402', course_name: 'Course CSEN 402' });
  assert.deepEqual(karimRow.shared_courses.sort(), ['CSEN 401', 'CSEN 402']);
  assert.equal(karimRow.guc_email, 'karim.advising@student.guc.edu.eg');
  assert.match(karimRow.guc_student_id, /^55-/);
  assert.equal(res.body.partners[1].project_course.course_code, 'MATH 203');
});

test('a listing is shown only to students taking its course', async () => {
  // Yara takes CSEN 401, so she sees Mona's CSEN 401 listing, but not Karim's (CSEN 402) or Laila's (MATH 203).
  const res = await get('/api/study-partners', yara).expect(200);
  assert.deepEqual(res.body.partners.map((p) => p.full_name), ['Mona Advising']);
  assert.equal(res.body.partners[0].project_course.course_code, 'CSEN 401');
  // Filtering by a course the student does not take shows nobody.
  const other = await get('/api/study-partners?course=CSEN%20402', yara).expect(200);
  assert.deepEqual(other.body.partners, []);
});

test('the list can be filtered by one project course', async () => {
  const res = await get('/api/study-partners?course=math%20203', mona).expect(200);
  assert.equal(res.body.course, 'MATH 203');
  assert.deepEqual(res.body.partners.map((p) => p.full_name), ['Laila Advising']);
  // Karim takes CSEN 401 too, but his project is in CSEN 402.
  const csen401 = await get('/api/study-partners?course=CSEN%20401', mona).expect(200);
  assert.deepEqual(csen401.body.partners, []);
});

test('a student who hides themselves disappears from the list and loses access to it', async () => {
  await put('/api/study-partners/me', karim, { visible: false }).expect(200);
  const res = await get('/api/study-partners', mona).expect(200);
  assert.ok(!res.body.partners.some((p) => p.full_name === 'Karim Advising'));
  await get('/api/study-partners', karim).expect(403);
});
