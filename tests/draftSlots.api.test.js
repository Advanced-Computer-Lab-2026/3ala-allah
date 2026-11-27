// Person 5 (Sprint 2): Req 75-78, the lecture, tutorial and lab slots of a course in an advising student's draft.
// Uses a one-node replica set because every slot change moves seats inside a scheduling transaction.
const test = require('node:test');
const assert = require('node:assert');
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
const { recordWorkflowAction } = require('../services/workflowStatus');
const { createSessions } = require('./helpers/session');

const secret = 'draft-slots-test-secret-32-characters';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const API = '/api/draft-schedules';
const get = (who, path) => request(app).get(API + path).set(who ? auth(who) : {});
const put = (who, path, body) => request(app).put(API + path).set(auth(who)).send(body ?? {});
const del = (who, path, query) => request(app).delete(API + path).query(query ?? {}).set(auth(who));

let mongo;
let spring;
const u = {};
const o = {};
const day = (n) => new Date(Date.now() + n * 864e5);
const g = (_id, type, group_number, dayName, start, end, max_capacity = 2, assigned_count = 0) =>
  ({ _id, type, group_number, day: dayName, start_time: start, end_time: end, room: `R-${_id}`, max_capacity, assigned_count });
const seats = async (code) => Object.fromEntries((await CourseOffering.findById(o[code]._id).lean()).groups.map((x) => [x._id, x.assigned_count]));
const slotsOf = async (key, code) => (await AdvisingSchedule.findOne({ student_id: u[key]._id, term_id: spring._id }).lean()).entries.find((e) => e.course_code === code).slot_ids;
const versionOf = async (key) => (await AdvisingSchedule.findOne({ student_id: u[key]._id, term_id: spring._id }).lean()).version;

async function makeUser(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@guc.edu.eg`, password_hash: 'x', role });
  if (profile) {
    await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 5, academic_standing: 'Good Academic Standing',
      student_type: 'ADVISING', assigned_advisor_id: u.adv._id, ...profile });
  }
  await signIn(user);
  u[key] = user;
}
/** A student whose draft for Spring holds `codes` with no slots yet, in `status`. */
async function draftFor(key, codes, actions = ['DRAFT_CREATED']) {
  await AdvisingSchedule.create({ student_id: u[key]._id, term_id: spring._id, version: 0,
    entries: codes.map((code) => ({ offering_id: o[code]._id, course_code: code, course_name: `${code} name`, slot_ids: [] })) });
  for (const a of actions) await recordWorkflowAction(u[key]._id, a, u.adv._id);
}

test.before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([AdvisingSchedule.init(), CourseOffering.init()]);
  spring = await AcademicTerm.create({ academic_year: '2026/2027', season: 'SPRING', name: 'Spring 2026/2027', term_start: day(40), term_end: day(160),
    teaching_start: day(50), teaching_end: day(150), advising_deadline: day(35), swap_deadline: day(55) });

  const courses = await Course.create(['SLT 201', 'SLT 202', 'SLT 203', 'SLT 204'].map((code) => ({ course_code: code, course_name: `${code} name`,
    credit_hours: 4, course_type: 'CORE', majors: ['CS'], curriculum: [{ major: 'CS', semester: 5 }], prerequisites: [] })));
  const groups = {
    // Lecture + 3 tutorials + 2 labs. T3 is full, P2 has one seat left (the race).
    'SLT 201': [g('l1', 'LECTURE', '1', 'SATURDAY', '08:15', '09:45', 100, 10),
      g('t1', 'TUTORIAL', 'T1', 'SUNDAY', '08:15', '09:45', 30, 5), g('t2', 'TUTORIAL', 'T2', 'MONDAY', '10:00', '11:30', 30, 0),
      g('t3', 'TUTORIAL', 'T3', 'TUESDAY', '10:00', '11:30', 30, 30), g('t4', 'TUTORIAL', 'T4', 'SATURDAY', '08:15', '09:45', 30, 0),
      g('p1', 'LAB', 'P1', 'WEDNESDAY', '08:15', '09:45', 25, 0), g('p2', 'LAB', 'P2', 'THURSDAY', '08:15', '09:45', 25, 24)],
    // Lecture only, at the same time as SLT 201's T2.
    'SLT 202': [g('m1', 'LECTURE', '1', 'MONDAY', '10:30', '12:00', 100, 0), g('m2', 'LECTURE', '2', 'SUNDAY', '13:30', '15:00', 100, 0)],
    'SLT 203': [g('n1', 'LECTURE', '1', 'THURSDAY', '15:15', '16:45', 100, 0)],
    'SLT 204': [g('q1', 'LECTURE', '1', 'WEDNESDAY', '15:15', '16:45', 100, 0)],
  };
  for (const c of courses) {
    o[c.course_code] = await CourseOffering.create({ term_id: spring._id, academic_year: '2026/2027', season: 'SPRING', course_id: c._id,
      course_code: c.course_code, course_name: c.course_name, is_published: c.course_code !== 'SLT 204', groups: groups[c.course_code] });
  }

  await makeUser('coord', 'Rania Coordinator', 'COORDINATOR');
  await makeUser('admin', 'Ahmed Admin', 'ADMIN');
  await makeUser('adv', 'Dr. Amr', 'ADVISOR');
  await makeUser('adv2', 'Dr. Salma', 'ADVISOR');
  await makeUser('sara', 'Sara Slots', 'STUDENT', { guc_student_id: '56-1001' });
  await makeUser('omar', 'Omar Race', 'STUDENT', { guc_student_id: '56-1002' });
  await makeUser('nour', 'Nour Race', 'STUDENT', { guc_student_id: '56-1003' });
  await makeUser('hana', 'Hana Review', 'STUDENT', { guc_student_id: '56-1004' });
  await draftFor('sara', ['SLT 201', 'SLT 202', 'SLT 204']);
  await draftFor('omar', ['SLT 201']);
  await draftFor('nour', ['SLT 201']);
  await draftFor('hana', ['SLT 203'], ['DRAFT_CREATED', 'SENT_FOR_STUDENT_REVIEW']);
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('Req 75: a chosen course shows its lecture, tutorial and lab slots with remaining capacity', async () => {
  const res = await get(u.adv2, '/56-1001/courses/SLT%20201/slots').expect(200); // any Advisor may look
  const v = res.body;
  assert.deepStrictEqual(v.course, { code: 'SLT 201', name: 'SLT 201 name', credit_hours: 4 });
  assert.deepStrictEqual(v.types.map((t) => t.type), ['LECTURE', 'TUTORIAL', 'LAB']);
  assert.deepStrictEqual(v.missing_slot_types, ['LECTURE', 'TUTORIAL', 'LAB']);
  assert.strictEqual(v.editable, true);
  const tut = v.types.find((t) => t.type === 'TUTORIAL').slots;
  assert.deepStrictEqual(tut.map((s) => s.group_number), ['T4', 'T1', 'T2', 'T3'], 'in timetable order');
  assert.deepStrictEqual(tut.map((s) => [s.group_number, s.max_capacity, s.assigned_count, s.remaining_capacity, s.is_full]),
    [['T4', 30, 0, 30, false], ['T1', 30, 5, 25, false], ['T2', 30, 0, 30, false], ['T3', 30, 30, 0, true]]);
  assert.strictEqual(tut.find((s) => s.group_number === 'T3').blocked_reason, 'No seats left.');
  assert.ok(tut.filter((s) => s.group_number !== 'T3').every((s) => s.can_assign && !s.assigned));
  assert.strictEqual(v.types.find((t) => t.type === 'LAB').slots.find((s) => s.group_number === 'P2').remaining_capacity, 1);

  await get(null, '/56-1001/courses/SLT%20201/slots').expect(401);
  await get(u.admin, '/56-1001/courses/SLT%20201/slots').expect(403);
  await get(u.sara, '/56-1001/courses/SLT%20201/slots').expect(403);
  await get(u.adv, '/56-1001/courses/SLT%20203/slots').expect(404); // not in her draft
});

test('Req 76: assign the lecture, tutorial and lab slots of a course; seats are taken', async () => {
  const before = await seats('SLT 201');
  const v0 = await versionOf('sara');
  const res = await put(u.adv, '/56-1001/courses/SLT%20201/slots', { slotIds: ['l1', 't1', 'p1'], version: v0 }).expect(200);
  const course = res.body.draft.courses.find((c) => c.course_code === 'SLT 201');
  assert.deepStrictEqual(course.slots.map((s) => s.slot_id).sort(), ['l1', 'p1', 't1']);
  assert.deepStrictEqual(course.missing_slot_types, []);
  assert.deepStrictEqual(await slotsOf('sara', 'SLT 201'), ['l1', 't1', 'p1']);
  const after = await seats('SLT 201');
  assert.deepStrictEqual([after.l1 - before.l1, after.t1 - before.t1, after.p1 - before.p1, after.t2 - before.t2], [1, 1, 1, 0]);
  assert.strictEqual(await versionOf('sara'), v0 + 1);

  const view = (await get(u.adv, '/56-1001/courses/SLT%20201/slots').expect(200)).body;
  assert.deepStrictEqual(view.types.map((t) => t.assigned_slot_id), ['l1', 't1', 'p1']);
  assert.strictEqual(view.types[1].slots.find((s) => s.slot_id === 't1').assigned, true);
  // T4 is at the same time as her lecture: shown, but cannot be chosen.
  const t4 = view.types[1].slots.find((s) => s.slot_id === 't4');
  assert.deepStrictEqual([t4.can_assign, t4.clashes.map((c) => `${c.course_code} ${c.type}`)], [false, ['SLT 201 LECTURE']]);
});

test('Req 76: overlapping slots are refused and nothing changes', async () => {
  const before = { seats: await seats('SLT 202'), slots: await slotsOf('sara', 'SLT 202'), version: await versionOf('sara') };
  // m1 (Mon 10:30-12:00) is free now, but would overlap if she took T2 (Mon 10:00-11:30). Take m1 first.
  await put(u.adv, '/56-1001/courses/SLT%20202/slots', { slotIds: ['m1'] }).expect(200);
  const res = await put(u.adv, '/56-1001/courses/SLT%20201/slots', { slotIds: ['t2'] }).expect(409);
  assert.match(res.body.message, /SLT 201 Tutorial T2 .* overlaps SLT 202 Lecture 1/);
  assert.deepStrictEqual(await slotsOf('sara', 'SLT 201'), ['l1', 't1', 'p1']);
  assert.strictEqual((await seats('SLT 201')).t2, 0);

  // Two slots of the same course that overlap each other.
  await put(u.adv, '/56-1001/courses/SLT%20201/slots', { slotIds: ['t4'] }).expect(409);
  // One kind twice, a slot of another course, nothing chosen.
  await put(u.adv, '/56-1001/courses/SLT%20201/slots', { slotIds: ['t1', 't2'] }).expect(400);
  await put(u.adv, '/56-1001/courses/SLT%20201/slots', { slotIds: ['n1'] }).expect(400);
  await put(u.adv, '/56-1001/courses/SLT%20201/slots', { slotIds: [] }).expect(400);
  assert.ok(before.version < await versionOf('sara'));
});

test('Req 77: change one assigned slot; the old seat is given back and the new one taken together', async () => {
  const before = await seats('SLT 201');
  const res = await put(u.coord, '/56-1001/courses/SLT%20201/slots', { slotId: 'p2' }).expect(200); // the lab only
  assert.deepStrictEqual(res.body.draft.courses.find((c) => c.course_code === 'SLT 201').slots.map((s) => s.slot_id).sort(), ['l1', 'p2', 't1']);
  const after = await seats('SLT 201');
  assert.deepStrictEqual([after.p1 - before.p1, after.p2 - before.p2, after.l1 - before.l1, after.t1 - before.t1], [-1, 1, 0, 0], 'the kept slots keep their seat');
  assert.strictEqual(after.p2, 25, 'that was the last lab seat');

  // A full slot is refused.
  const full = await put(u.adv, '/56-1001/courses/SLT%20201/slots', { slotId: 't3' }).expect(409);
  assert.match(full.body.message, /full/);
  assert.deepStrictEqual(await slotsOf('sara', 'SLT 201'), ['l1', 't1', 'p2']);
  assert.strictEqual((await seats('SLT 201')).t1, after.t1);
});

test('Req 78: remove an assigned slot; its seat goes back', async () => {
  const before = await seats('SLT 201');
  const res = await del(u.adv, '/56-1001/courses/SLT%20201/slots/t1', { version: await versionOf('sara') }).expect(200);
  const course = res.body.draft.courses.find((c) => c.course_code === 'SLT 201');
  assert.deepStrictEqual(course.missing_slot_types, ['TUTORIAL']);
  assert.ok(res.body.draft.issues.some((i) => i.code === 'MISSING_SLOT' && i.course_code === 'SLT 201'), 'the draft shows the slot is missing (Req 79)');
  assert.strictEqual((await seats('SLT 201')).t1, before.t1 - 1);
  await del(u.adv, '/56-1001/courses/SLT%20201/slots/t1').expect(404); // not assigned any more
});

test('Req 76-78: who may change, which drafts, unpublished offerings and stale versions', async () => {
  await put(u.adv2, '/56-1001/courses/SLT%20201/slots', { slotId: 't2' }).expect(403); // not her Advisor
  await put(u.admin, '/56-1001/courses/SLT%20201/slots', { slotId: 't2' }).expect(403);
  const unpublished = await put(u.adv, '/56-1001/courses/SLT%20204/slots', { slotId: 'q1' }).expect(409);
  assert.match(unpublished.body.message, /not published/);
  const stale = await put(u.adv, '/56-1001/courses/SLT%20201/slots', { slotId: 't1', version: 0 }).expect(409);
  assert.match(stale.body.message, /changed by someone else/);

  // A schedule that is with the student for review is read-only here (slot changes go through Req 40-48).
  const review = (await get(u.adv, '/56-1004/courses/SLT%20203/slots').expect(200)).body;
  assert.strictEqual(review.editable, false);
  assert.ok(review.types[0].slots.every((s) => !s.can_assign));
  await put(u.adv, '/56-1004/courses/SLT%20203/slots', { slotId: 'n1' }).expect(409);
});

test('Req 76: two users taking the same final seat at the same moment: exactly one gets it', async () => {
  // P2 is full now; free one seat so exactly one is left, then race two students for it.
  await put(u.adv, '/56-1001/courses/SLT%20201/slots', { slotId: 'p1' }).expect(200);
  assert.strictEqual((await seats('SLT 201')).p2, 24);
  const [a, b] = await Promise.all([
    put(u.adv, '/56-1002/courses/SLT%20201/slots', { slotIds: ['l1', 't2', 'p2'] }),
    put(u.coord, '/56-1003/courses/SLT%20201/slots', { slotIds: ['l1', 't2', 'p2'] }),
  ]);
  assert.deepStrictEqual([a.status, b.status].sort(), [200, 409]);
  assert.match((a.status === 409 ? a : b).body.message, /full/);
  const s = await seats('SLT 201');
  assert.strictEqual(s.p2, 25, 'never over capacity');
  const winners = [await slotsOf('omar', 'SLT 201'), await slotsOf('nour', 'SLT 201')];
  assert.deepStrictEqual(winners.map((x) => x.length).sort(), [0, 3], 'the loser keeps nothing: no partial assignment');
});
