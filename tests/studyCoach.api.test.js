// Sprint 3, Feature 2: the AI Study Coach API (/api/study-coach) and its weekly reminders.
// The model is a tiny local HTTP server speaking the OpenAI-compatible chat API; AI_ENABLED=false checks the fallback.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicRecord = require('../models/AcademicRecord');
const Course = require('../models/Course');
const StudyPlan = require('../models/StudyPlan');
const Notification = require('../models/Notification');
const { sendStudyReminders } = require('../services/studyCoach');
const { weekKey } = require('../services/studyCoachRules');
const { createSessions } = require('./helpers/session');

const secret = 'study-coach-test-secret-32-characters!';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);

let mongo;
let fakeAi;
let aiDown = false;
const seen = [];
const u = {};

const PLAN = { summary: 'Start early.', likely_reasons: ['Likely weak circuit basics'],
  weekly_routine: [{ task: 'Solve 3 circuit problems (60 min)' }, { task: 'Redo lecture examples (45 min)' }, { task: 'Ask one TA question (20 min)' }],
  review_topics: ['KVL and KCL'], resources: ['Past papers'] };

function startFakeAi() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        if (aiDown) { res.statusCode = 500; return res.end('{}'); }
        res.setHeader('content-type', 'application/json');
        if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'google/gemma-4-12b' }] }));
        const parsed = JSON.parse(body);
        seen.push(parsed);
        const content = parsed.response_format ? JSON.stringify(PLAN) : 'Start with KVL and KCL.';
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function makeUser(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@guc.edu.eg`, password_hash: 'x', role });
  if (profile) await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 3, academic_standing: 'Good Academic Standing', ...profile });
  await signIn(user);
  u[key] = user;
}

test.before(async () => {
  fakeAi = await startFakeAi();
  process.env.AI_BASE_URL = `http://127.0.0.1:${fakeAi.address().port}/v1`;
  process.env.AI_MODEL = 'google/gemma-4-12b';
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([StudyPlan.init(), Notification.init()]);
  await Course.create([
    { course_code: 'ELCT 201', course_name: 'Circuits', credit_hours: 4, course_type: 'CORE', majors: ['CS'], prerequisites: [] },
    { course_code: 'ELCT 301', course_name: 'Electronics', credit_hours: 4, course_type: 'CORE', majors: ['CS'], prerequisites: ['ELCT 201'] },
    { course_code: 'CSEN 301', course_name: 'Data Structures', credit_hours: 4, course_type: 'CORE', majors: ['CS'], prerequisites: [] },
  ]);
  await makeUser('adv', 'Dr. Amr', 'ADVISOR');
  await makeUser('hana', 'Hana Coach', 'STUDENT', { guc_student_id: '53-3001', student_type: 'ADVISING' });
  await makeUser('norm', 'Normal Student', 'STUDENT', { guc_student_id: '53-3002', student_type: 'NORMAL' });
  const r = (course_code, status, grade = null) => ({ student_id: u.hana._id, course_code, status, grade, semester_taken: 'SPRING', academic_year: '2025-2026' });
  await AcademicRecord.create([r('ELCT 201', 'FAILED', 'F'), r('CSEN 202', 'COMPLETED', 'A'), r('ELCT 301', 'IN_PROGRESS'), r('CSEN 301', 'IN_PROGRESS')]);
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); fakeAi.close(); });

const API = '/api/study-coach';

test('overview: weak areas and the current course that builds on them (no AI needed)', async () => {
  const { body } = await request(app).get(`${API}/me`).set(auth(u.hana)).expect(200);
  assert.deepStrictEqual(body.weak_areas.map((a) => a.area), ['ELCT']);
  assert.deepStrictEqual(body.risky_courses.map((c) => [c.course_code, c.level, c.plan]), [['ELCT 301', 'HIGH', null]]);
  assert.strictEqual(body.risky_courses[0].warning, 'You failed ELCT 201, and you\'re taking ELCT 301 now.');
  assert.strictEqual(body.ai.available, true);
  await request(app).get(`${API}/me`).set(auth(u.norm)).expect(400); // normal students have no coach
  await request(app).get(`${API}/me`).set(auth(u.adv)).expect(403);
  await request(app).get(`${API}/me`).expect(401);
});

test('plan: Gemma writes it from codes and grades only; a course that is not risky is refused', async () => {
  await request(app).post(`${API}/me/plans`).set(auth(u.hana)).send({ course_code: 'CSEN 301' }).expect(409);
  const { body } = await request(app).post(`${API}/me/plans`).set(auth(u.hana)).send({ course_code: 'ELCT 301' }).expect(200);
  const plan = body.risky_courses[0].plan;
  assert.strictEqual(plan.source, 'AI');
  assert.deepStrictEqual(plan.plan.weekly_routine.map((t) => t.task), PLAN.weekly_routine.map((t) => t.task));
  assert.deepStrictEqual(plan.adherence.this_week, { week: weekKey(), done: 0, total: 3 });
  const sent = JSON.stringify(seen.at(-1));
  assert.ok(sent.includes('ELCT 201') && !sent.includes('Hana') && !sent.includes('53-3001') && !sent.includes('hana@'), 'no personal data goes to the AI');
});

test('progress: the student ticks this week\'s tasks; the Advisor sees the progress but not the chat', async () => {
  await request(app).put(`${API}/me/plans/ELCT%20301/progress`).set(auth(u.hana)).send({ task: 0, done: true }).expect(200);
  const { body } = await request(app).put(`${API}/me/plans/ELCT%20301/progress`).set(auth(u.hana)).send({ task: 2, done: true }).expect(200);
  assert.deepStrictEqual(body.this_week_done, [0, 2]);
  assert.strictEqual(body.adherence.this_week.done, 2);
  await request(app).put(`${API}/me/plans/ELCT%20301/progress`).set(auth(u.hana)).send({ task: 9, done: true }).expect(400);

  const chat = await request(app).post(`${API}/me/plans/ELCT%20301/chat`).set(auth(u.hana)).send({ message: 'Where do I start?' }).expect(200);
  assert.strictEqual(chat.body.reply, 'Start with KVL and KCL.');
  assert.deepStrictEqual(chat.body.chat.map((m) => m.role), ['user', 'assistant']);
  assert.ok(!JSON.stringify(seen.at(-1)).includes('Hana'));

  const staff = await request(app).get(`${API}/students/53-3001`).set(auth(u.adv)).expect(200);
  const p = staff.body.risky_courses[0].plan;
  assert.strictEqual(p.adherence.this_week.done, 2);
  assert.strictEqual(p.chat, undefined, 'the chat stays private');
  assert.strictEqual(p.chat_messages, 2);
  await request(app).get(`${API}/students/53-3001`).set(auth(u.hana)).expect(403);
});

test('without the AI: a built-in plan is made, and the chat answers 503', async () => {
  aiDown = true;
  try {
    const { body } = await request(app).post(`${API}/me/plans`).set(auth(u.hana)).send({ course_code: 'ELCT 301' }).expect(200);
    assert.strictEqual(body.risky_courses[0].plan.source, 'BUILT_IN');
    assert.match(body.ai_error, /built-in study plan/);
    assert.deepStrictEqual(body.risky_courses[0].plan.this_week_done, [], 'a new plan starts this week again');
    const chat = await request(app).post(`${API}/me/plans/ELCT%20301/chat`).set(auth(u.hana)).send({ message: 'Hi' }).expect(503);
    assert.match(chat.body.message, /study plan and checklist still work/);
  } finally { aiDown = false; }
});

test('reminders: one per plan per study week, and none when the week is done', async () => {
  const now = new Date();
  assert.strictEqual(await sendStudyReminders(now), 1);
  assert.strictEqual(await sendStudyReminders(now), 1); // runs again within the hour: still one notification
  const notes = await Notification.find({ user_id: u.hana._id }).lean();
  assert.strictEqual(notes.length, 1);
  assert.match(notes[0].message, /4 tasks left in your ELCT 301 study plan this week/);

  const plan = await StudyPlan.findOne({ student_id: u.hana._id });
  plan.progress = [{ week: weekKey(now), done: plan.plan.weekly_routine.map((_, i) => i) }];
  await plan.save();
  await Notification.deleteMany({ user_id: u.hana._id });
  assert.strictEqual(await sendStudyReminders(now), 0, 'everything ticked this week: no reminder');
  assert.strictEqual(await sendStudyReminders(new Date(+now + 7 * 864e5)), 1, 'a new week starts with a new reminder');
});
