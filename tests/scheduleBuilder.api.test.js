// Sprint 3, Feature 1: the AI Schedule Builder API (/api/draft-schedules/:studentRef/ai-builder...).
// The model is replaced by a tiny local HTTP server that speaks the OpenAI-compatible chat API, so no real model
// is needed; AI_ENABLED=false checks the fallback. One-node replica set: apply() moves seats in a transaction.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const SchedulingPreference = require('../models/SchedulingPreference');
const { recordWorkflowAction } = require('../services/workflowStatus');
const { createSessions } = require('./helpers/session');

const secret = 'schedule-builder-test-secret-32-chars!';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const API = '/api/draft-schedules/56-2001/ai-builder';

let mongo;
let spring;
let fakeAi;
const seen = []; // what the fake model was sent
const u = {};
const o = {};
const day = (n) => new Date(Date.now() + n * 864e5);
const g = (_id, type, dayName, start, end, max_capacity = 30, assigned_count = 0) =>
  ({ _id, type, group_number: _id, day: dayName, start_time: start, end_time: end, room: `R-${_id}`, max_capacity, assigned_count });
const seatsOf = async (code) => Object.fromEntries((await CourseOffering.findById(o[code]._id).lean()).groups.map((x) => [x._id, x.assigned_count]));
const draft = () => AdvisingSchedule.findOne({ student_id: u.sara._id, term_id: spring._id }).lean();

function startFakeAi() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        res.setHeader('content-type', 'application/json');
        if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'google/gemma-4-12b' }] }));
        const parsed = JSON.parse(body);
        seen.push(parsed);
        const content = parsed.response_format
          // Structured answer with a few things our code must clean: an invalid day, a bad slot, an unknown key.
          ? '```json\n{"days_off":["THURSDAY","FRIDAY"],"avoid_days":[],"preferred_days":[],"avoid_slots":[1,9],"earliest_start":null,'
            + '"latest_end":null,"labs_before":"12:00","avoid_ranges":[],"preferred_ranges":[],"compact":false,"include_courses":[],'
            + '"exclude_courses":["BLD 203"],"notes":[],"drop_table":true}\n```'
          : '- Built a clash-free schedule.\n- Thursday is free.';
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function makeUser(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@guc.edu.eg`, password_hash: 'x', role });
  if (profile) {
    await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 5, academic_standing: 'Good Academic Standing',
      student_type: 'ADVISING', assigned_advisor_id: u.adv._id, ...profile });
  }
  await signIn(user);
  u[key] = user;
}

test.before(async () => {
  fakeAi = await startFakeAi();
  process.env.AI_BASE_URL = `http://127.0.0.1:${fakeAi.address().port}/v1`;
  process.env.AI_MODEL = 'google/gemma-4-12b';
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([AdvisingSchedule.init(), CourseOffering.init()]);
  spring = await AcademicTerm.create({ academic_year: '2026/2027', season: 'SPRING', name: 'Spring 2026/2027', term_start: day(40), term_end: day(160),
    teaching_start: day(50), teaching_end: day(150), advising_deadline: day(35), swap_deadline: day(55) });
  const course = (code, prerequisites = []) => ({ course_code: code, course_name: `${code} name`, credit_hours: 4, course_type: 'CORE',
    majors: ['CS'], curriculum: [{ major: 'CS', semester: 5 }], prerequisites });
  const courses = await Course.create([course('BLD 201'), course('BLD 202'), course('BLD 203'), course('BLD 204', ['BLD 100'])]);
  const groups = {
    // In the draft. Thursday lab is the only morning lab with seats; L1 is first slot; P3 (Sunday morning) is full.
    'BLD 201': [g('L1', 'LECTURE', 'SATURDAY', '08:15', '09:45'), g('L2', 'LECTURE', 'SUNDAY', '13:30', '15:00'),
      g('T1', 'TUTORIAL', 'MONDAY', '10:00', '11:30'), g('T2', 'TUTORIAL', 'THURSDAY', '10:00', '11:30'),
      g('P1', 'LAB', 'THURSDAY', '08:15', '09:45'), g('P2', 'LAB', 'TUESDAY', '13:30', '15:00'), g('P3', 'LAB', 'SUNDAY', '10:00', '11:30', 20, 20)],
    // Eligible: one lecture clashes with BLD 201's T1, the other is free.
    'BLD 202': [g('M1', 'LECTURE', 'MONDAY', '10:00', '11:30'), g('M2', 'LECTURE', 'WEDNESDAY', '10:00', '11:30')],
    'BLD 203': [g('N1', 'LECTURE', 'WEDNESDAY', '13:30', '15:00')],
    'BLD 204': [g('Q1', 'LECTURE', 'WEDNESDAY', '15:15', '16:45')], // needs BLD 100: never eligible
  };
  for (const c of courses) {
    o[c.course_code] = await CourseOffering.create({ term_id: spring._id, academic_year: '2026/2027', season: 'SPRING', course_id: c._id,
      course_code: c.course_code, course_name: c.course_name, is_published: true, groups: groups[c.course_code] });
  }
  await makeUser('adv', 'Dr. Amr', 'ADVISOR');
  await makeUser('adv2', 'Dr. Salma', 'ADVISOR');
  await makeUser('sara', 'Sara Builder', 'STUDENT', { guc_student_id: '56-2001' });
  await SchedulingPreference.create([
    { student_id: u.sara._id, preference_type: 'DAY_OFF', value: 'Thursday', priority: 1 },
    { student_id: u.sara._id, preference_type: 'NOTE', value: 'No 8:30 classes, keep Thursday free, I prefer morning labs.', priority: 2 },
  ]);
  await AdvisingSchedule.create({ student_id: u.sara._id, term_id: spring._id, version: 0,
    entries: [{ offering_id: o['BLD 201']._id, course_code: 'BLD 201', course_name: 'BLD 201 name', slot_ids: [] }] });
  await recordWorkflowAction(u.sara._id, 'DRAFT_CREATED', u.adv._id);
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); fakeAi.close(); });

test('the panel gets the AI status, the student\'s own words and their saved preferences as rules', async () => {
  const { body } = await request(app).get(API).set(auth(u.adv2)).expect(200); // any Advisor may look
  assert.deepStrictEqual(body.ai, { available: true, model: 'google/gemma-4-12b', reason: null });
  assert.strictEqual(body.student_note, 'No 8:30 classes, keep Thursday free, I prefer morning labs.');
  assert.strictEqual(body.has_saved_preferences, true);
  assert.deepStrictEqual(body.rules_from_preferences.days_off, ['THURSDAY']);
});

test('parse: the AI turns the wishes into rules, and our code cleans what it returns', async () => {
  const { body } = await request(app).post(`${API}/parse`).set(auth(u.adv)).send({ text: 'No 8:30 classes, keep Thursday free, morning labs' }).expect(200);
  assert.strictEqual(body.source, 'AI');
  assert.deepStrictEqual(body.rules.days_off, ['THURSDAY']);
  assert.deepStrictEqual(body.rules.avoid_slots, [1]);
  assert.strictEqual(body.rules.labs_before, '12:00');
  assert.strictEqual(body.rules.drop_table, undefined);
  const sent = seen.at(-1);
  assert.strictEqual(sent.reasoning_effort, 'none');
  assert.ok(!JSON.stringify(sent).includes('Sara') && !JSON.stringify(sent).includes('56-2001'), 'no personal data goes to the AI');
  await request(app).post(`${API}/parse`).set(auth(u.adv)).send({ text: '' }).expect(400);
});

test('parse: with the AI switched off the request fails cleanly (503) so the page falls back to checkboxes', async () => {
  process.env.AI_ENABLED = 'false';
  try {
    const res = await request(app).post(`${API}/parse`).set(auth(u.adv)).send({ text: 'keep Thursday free' }).expect(503);
    assert.match(res.body.message, /checkboxes/);
    assert.strictEqual((await request(app).get(API).set(auth(u.adv)).expect(200)).body.ai.available, false);
  } finally { delete process.env.AI_ENABLED; }
});

const RULES = { days_off: ['THURSDAY'], avoid_slots: [1], labs_before: '12:00', exclude_courses: ['BLD 203'] };

test('preview: our code builds a valid schedule from the rules and reports every wish', async () => {
  const before = await draft();
  const { body } = await request(app).post(`${API}/preview`).set(auth(u.adv)).send({ rules: RULES }).expect(200);
  const byCode = Object.fromEntries(body.courses.map((c) => [c.course_code, c]));
  // BLD 201: L2 (not first slot), T1 (not Thursday), P2 (P1 is Thursday, P3 is full).
  assert.deepStrictEqual(byCode['BLD 201'].slots.map((s) => s.slot_id).sort(), ['L2', 'P2', 'T1']);
  assert.strictEqual(byCode['BLD 201'].status, 'IN_DRAFT');
  // BLD 202 added with the lecture that does not clash; BLD 203 excluded by the student; BLD 204 not eligible.
  assert.deepStrictEqual(byCode['BLD 202'].slots.map((s) => s.slot_id), ['M2']);
  assert.strictEqual(byCode['BLD 202'].status, 'ADDED');
  assert.strictEqual(byCode['BLD 203'], undefined);
  assert.strictEqual(byCode['BLD 204'], undefined);
  assert.deepStrictEqual(body.clashes, []);
  const wish = Object.fromEntries(body.wishes.map((w) => [w.key, w]));
  assert.strictEqual(wish['DAY_OFF:THURSDAY'].met, true);
  assert.strictEqual(wish['AVOID_SLOT:1'].met, true);
  assert.strictEqual(wish.LABS_BEFORE.met, false);
  assert.ok(wish.LABS_BEFORE.reasons.length > 0);
  assert.match(body.explanation, /Not met: labs starting before 12:00/);
  assert.deepStrictEqual(body.plan.map((p) => p.course_code).sort(), ['BLD 201', 'BLD 202']);
  assert.deepStrictEqual(await draft(), before, 'a preview saves nothing');
  await request(app).post(`${API}/preview`).set(auth(u.adv2)).send({ rules: RULES }).expect(403); // not the assigned Advisor
});

test('explain: the AI explains the result; without the AI the built-in explanation is used', async () => {
  const ai = await request(app).post(`${API}/explain`).set(auth(u.adv)).send({ rules: RULES }).expect(200);
  assert.strictEqual(ai.body.explanation_source, 'AI');
  assert.match(ai.body.explanation, /clash-free/);
  const facts = seen.at(-1).messages[1].content;
  assert.ok(!facts.includes('Sara') && !facts.includes('56-2001'));
  process.env.AI_ENABLED = 'false';
  try {
    const plain = await request(app).post(`${API}/explain`).set(auth(u.adv)).send({ rules: RULES }).expect(200);
    assert.strictEqual(plain.body.explanation_source, 'BUILT_IN');
    assert.match(plain.body.explanation, /no clashes/);
  } finally { delete process.env.AI_ENABLED; }
});

test('apply: checks the plan again and writes it into the draft in one transaction', async () => {
  const { body: built } = await request(app).post(`${API}/preview`).set(auth(u.adv)).send({ rules: RULES }).expect(200);

  // A plan from the browser is never trusted: an ineligible course, a slot from another course, a clash.
  const bad = async (courses) => request(app).post(`${API}/apply`).set(auth(u.adv)).send({ courses, version: built.version });
  assert.strictEqual((await bad([{ course_code: 'BLD 204', slot_ids: ['Q1'] }])).status, 409);
  assert.strictEqual((await bad([{ course_code: 'BLD 201', slot_ids: ['L2', 'T1', 'M2'] }])).status, 400);
  assert.strictEqual((await bad([{ course_code: 'BLD 201', slot_ids: ['L2', 'T1', 'P2'] }, { course_code: 'BLD 202', slot_ids: ['M1'] }])).status, 409);
  assert.strictEqual((await request(app).post(`${API}/apply`).set(auth(u.adv)).send({ courses: built.plan, version: 99 })).status, 409);
  assert.deepStrictEqual((await draft()).entries[0].slot_ids, [], 'nothing was written by the refused plans');

  const { body } = await request(app).post(`${API}/apply`).set(auth(u.adv)).send({ courses: built.plan, version: built.version }).expect(200);
  assert.strictEqual(body.workflow_status, 'Draft', 'still a draft: the Advisor keeps the final say');
  assert.deepStrictEqual(body.draft.courses.map((c) => c.course_code), ['BLD 201', 'BLD 202']);
  assert.ok(body.draft.courses.every((c) => c.missing_slot_types.length === 0));
  assert.strictEqual(body.draft.blocking_issues, 0);
  assert.deepStrictEqual(await seatsOf('BLD 201'), { L1: 0, L2: 1, T1: 1, T2: 0, P1: 0, P2: 1, P3: 20 });
  assert.deepStrictEqual(await seatsOf('BLD 202'), { M1: 0, M2: 1 });

  // Building again now changes nothing, and changing the wishes moves the seats instead of taking new ones.
  const again = await request(app).post(`${API}/preview`).set(auth(u.adv)).send({ rules: RULES }).expect(200);
  assert.deepStrictEqual(again.body.plan, []);
  const moved = await request(app).post(`${API}/preview`).set(auth(u.adv)).send({ rules: { avoid_days: ['TUESDAY'] }, keepAssigned: false, addCourses: false }).expect(200);
  const lab = moved.body.courses.find((c) => c.course_code === 'BLD 201').slots.find((s) => s.type === 'LAB');
  assert.strictEqual(lab.slot_id, 'P1');
  await request(app).post(`${API}/apply`).set(auth(u.adv)).send({ courses: moved.body.plan, version: moved.body.version }).expect(200);
  const seats = await seatsOf('BLD 201');
  assert.strictEqual(seats.P1, 1);
  assert.strictEqual(seats.P2, 0);
});
