// Feature 3 Grade Calculator: schedule loading, persistence, validation and access control.
const test = require('node:test');
const assert = require('node:assert/strict');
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
const ScheduleTemplate = require('../models/ScheduleTemplate');
const GroupAssignment = require('../models/GroupAssignment');
const { createSessions } = require('./helpers/session');

const secret = 'grade-calculator-test-secret-32-characters';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const BASE = '/api/grade-calculator';
let mongo;
let term;
let normalStudent;
let advisingStudent;
let anotherStudent;
let advisor;

async function makeStudent(name, type, id) {
  const user = await User.create({
    full_name: name,
    guc_email: `${id}@student.guc.edu.eg`,
    password_hash: 'test-password-hash',
    role: 'STUDENT',
  });
  await StudentProfile.create({ _id: user._id, guc_student_id: id, student_type: type, major: 'CS', current_semester: 3 });
  await signIn(user);
  return user;
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const now = Date.now();
  term = await AcademicTerm.create({
    _id: 'term-grade-calculator-test', academic_year: '2026/2027', season: 'WINTER', name: 'Winter 2026/2027',
    term_start: new Date(now - 30 * 86400000), term_end: new Date(now + 120 * 86400000),
    teaching_start: new Date(now - 20 * 86400000), teaching_end: new Date(now + 100 * 86400000),
    advising_deadline: new Date(now + 90 * 86400000), swap_deadline: new Date(now + 90 * 86400000),
  });
  const course = await Course.create({ course_code: 'CSEN 999', course_name: 'Grade Test Course', credit_hours: 3, course_type: 'CORE', majors: ['CS'] });
  const offering = await CourseOffering.create({
    _id: 'offering-grade-calculator-test', term_id: term._id, academic_year: term.academic_year, season: term.season,
    course_id: course._id, course_code: course.course_code, course_name: course.course_name, is_published: true, groups: [],
  });
  normalStudent = await makeStudent('Normal Student', 'NORMAL', '55-1001');
  advisingStudent = await makeStudent('Advising Student', 'ADVISING', '55-1002');
  anotherStudent = await makeStudent('Other Student', 'NORMAL', '55-1003');
  advisor = await User.create({ full_name: 'Advisor', guc_email: 'advisor@guc.edu.eg', password_hash: 'test-password-hash', role: 'ADVISOR' });
  await signIn(advisor);

  const template = await ScheduleTemplate.create({
    _id: 'template-grade-calculator-test', term_id: term._id, major: 'CS', semester: 3, study_group: '1', is_published: true,
    entries: [{ offering_id: offering._id, course_code: course.course_code, course_name: course.course_name, slot_ids: [] }],
  });
  for (const student of [normalStudent, anotherStudent]) {
    await GroupAssignment.create({ student_id: student._id, term_id: term._id, template_id: template._id, major: 'CS', semester: 3, study_group: '1' });
  }
  await AdvisingSchedule.create({
    student_id: advisingStudent._id, term_id: term._id,
    entries: [{ offering_id: offering._id, course_code: course.course_code, course_name: course.course_name, slot_ids: [] }],
  });
});

test.after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

const get = (user) => request(app).get(BASE).set(user ? auth(user) : {});
const put = (user, code, body) => request(app).put(`${BASE}/${encodeURIComponent(code)}`).set(auth(user)).send(body);
const defaultComponents = () => ({
  final: { weight: 40, earned: null, total: null },
  midterm: { weight: 30, earned: null, total: null },
  quizzes: { weight: 15, earned: null, total: null },
  assignments: { weight: 15, earned: null, total: null },
});

test('access is limited to signed-in students', async () => {
  await get(null).expect(401);
  await get(advisor).expect(403);
});

test('normal and advising students automatically see their own current scheduled courses with default weights', async () => {
  for (const student of [normalStudent, advisingStudent]) {
    const { body } = await get(student).expect(200);
    assert.equal(body.term.name, term.name);
    assert.equal(body.courses.length, 1);
    assert.equal(body.courses[0].course_code, 'CSEN 999');
    assert.deepEqual(Object.fromEntries(Object.entries(body.courses[0].components).map(([k, v]) => [k, v.weight])), {
      final: 40, midterm: 30, quizzes: 15, assignments: 15,
    });
    assert.equal(body.courses[0].maximum_percent, 100);
  }
});

test('grades and target are validated, calculated and persist for only that student', async () => {
  const components = defaultComponents();
  components.final.total = 50;
  components.midterm = { weight: 30, earned: 25, total: 50 };
  components.quizzes = { weight: 15, earned: 12, total: 15 };
  components.assignments = { weight: 15, earned: 10, total: 10 };
  const { body: saved } = await put(normalStudent, 'CSEN 999', { components, target_percent: 60 }).expect(200);
  assert.equal(saved.earned_percent, 42);
  assert.equal(saved.maximum_percent, 82);
  assert.equal(saved.final_paper_percent_needed, 45);
  assert.equal(saved.final_paper_mark_needed, 22.5);

  const { body: loaded } = await get(normalStudent).expect(200);
  assert.equal(loaded.courses[0].components.assignments.earned, 10);
  assert.equal(loaded.courses[0].target_percent, 60);
  const { body: other } = await get(anotherStudent).expect(200);
  assert.equal(other.courses[0].components.assignments.earned, null);
});

test('invalid weights, marks and courses are rejected with a useful message', async () => {
  const wrongWeights = defaultComponents();
  wrongWeights.final.weight = 50;
  await put(normalStudent, 'CSEN 999', { components: wrongWeights, target_percent: 60 }).expect(400);

  const markOverPaperTotal = defaultComponents();
  markOverPaperTotal.midterm = { weight: 30, earned: 51, total: 50 };
  await put(normalStudent, 'CSEN 999', { components: markOverPaperTotal, target_percent: 60 }).expect(400);

  const incompleteMarkPair = defaultComponents();
  incompleteMarkPair.quizzes = { weight: 15, earned: 5, total: null };
  await put(normalStudent, 'CSEN 999', { components: incompleteMarkPair, target_percent: 60 }).expect(400);
  await put(normalStudent, 'NO-SUCH-COURSE', { components: defaultComponents(), target_percent: 60 }).expect(404);
});
