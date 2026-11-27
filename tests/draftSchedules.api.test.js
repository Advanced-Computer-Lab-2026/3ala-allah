// Person 4 (Sprint 2): end-to-end API tests for Req 62, 71-74, 79 and 80 (building an advising student's draft schedule).
// Uses a one-node replica set because removing a course with slots gives its seats back inside a transaction.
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
const AcademicRecord = require('../models/AcademicRecord');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const SchedulingPreference = require('../models/SchedulingPreference');
const Notification = require('../models/Notification');
const WorkflowAction = require('../models/WorkflowAction');
const { recordWorkflowAction } = require('../services/workflowStatus');
const { createSessions } = require('./helpers/session');

const secret = 'draft-schedule-test-secret-32-chars';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const API = '/api/draft-schedules';
const get = (u, path, query) => request(app).get(API + path).query(query ?? {}).set(u ? auth(u) : {});
const post = (u, path, body) => request(app).post(API + path).set(auth(u)).send(body ?? {});
const put = (u, path, body) => request(app).put(API + path).set(auth(u)).send(body ?? {});
const del = (u, path, query) => request(app).delete(API + path).query(query ?? {}).set(auth(u));

let mongo;
let spring;
const u = {};
const o = {}; // offerings by course code
const day = (n) => new Date(Date.now() + n * 864e5);

async function makeUser(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@guc.edu.eg`, password_hash: 'x', role });
  if (profile) {
    await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 5, academic_standing: 'Good Academic Standing',
      student_type: 'ADVISING', assigned_advisor_id: u.adv?._id ?? null, ...profile });
  }
  await signIn(user);
  u[key] = user;
}
const course = (code, hours, semester, extra = {}) => ({ course_code: code, course_name: `${code} name`, credit_hours: hours,
  course_type: 'CORE', majors: ['CS'], curriculum: [{ major: 'CS', semester }], prerequisites: [], ...extra });
const g = (type, number, dayName, start, end, extra = {}) => ({ type, group_number: number, day: dayName, start_time: start, end_time: end,
  room: `R-${type}-${number}`, max_capacity: 2, assigned_count: 0, ...extra });
const slotId = (code, type, number = null) => o[code].groups.find((x) => x.type === type && (!number || x.group_number === number))._id;
const draftOf = async (key) => AdvisingSchedule.findOne({ student_id: u[key]._id, term_id: spring._id }).lean();
const statusOf = async (key) => (await StudentProfile.findById(u[key]._id).lean()).workflow_status;

test.before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([AdvisingSchedule.init(), CourseOffering.init()]);

  await AcademicTerm.create([
    { academic_year: '2026/2027', season: 'WINTER', name: 'Winter 2026/2027', term_start: day(-60), term_end: day(30), teaching_start: day(-50), teaching_end: day(20), advising_deadline: day(-20), swap_deadline: day(-40) },
    { academic_year: '2026/2027', season: 'SPRING', name: 'Spring 2026/2027', term_start: day(40), term_end: day(160), teaching_start: day(50), teaching_end: day(150), advising_deadline: day(35), swap_deadline: day(55) },
  ]);
  spring = await AcademicTerm.findOne({ season: 'SPRING' }).lean();

  const courses = await Course.create([
    course('DRF 101', 4, 1), //                                     passed
    course('DRF 102', 4, 2), //                                     failed -> mandatory
    course('DRF 201', 6, 4, { prerequisites: ['DRF 101'] }), //    eligible: lecture + tutorial + lab
    course('DRF 202', 4, 4, { prerequisites: ['DRF 102'] }), //    prerequisite not passed
    course('DRF 301', 2, 5), //                                     eligible: lecture only
    course('DRF 303', 2, 5), //                                     offering not published
    course('DRF 304', 4, 5), //                                     in progress
    course('DRF 701', 4, 7), //                                     semester 7: too late
  ]);
  const groups = {
    'DRF 102': [g('LECTURE', '1', 'SUNDAY', '13:30', '15:00'), g('TUTORIAL', 'T1', 'MONDAY', '13:30', '15:00')],
    'DRF 201': [g('LECTURE', '1', 'SATURDAY', '08:15', '09:45'), g('TUTORIAL', 'T1', 'SUNDAY', '08:15', '09:45'),
      g('TUTORIAL', 'T2', 'SUNDAY', '10:00', '11:30'), g('LAB', 'P1', 'TUESDAY', '08:15', '09:45')],
    'DRF 301': [g('LECTURE', '1', 'SATURDAY', '08:15', '09:45'), g('LECTURE', '2', 'WEDNESDAY', '10:00', '11:30')],
  };
  for (const c of courses) {
    o[c.course_code] = await CourseOffering.create({
      term_id: spring._id, academic_year: '2026/2027', season: 'SPRING', course_id: c._id, course_code: c.course_code,
      course_name: c.course_name, is_published: c.course_code !== 'DRF 303', groups: groups[c.course_code] ?? [g('LECTURE', '1', 'THURSDAY', '15:15', '16:45')],
    });
  }

  await makeUser('coord', 'Rania Coordinator', 'COORDINATOR');
  await makeUser('admin', 'Ahmed Admin', 'ADMIN');
  await makeUser('adv', 'Dr. Amr', 'ADVISOR');
  await makeUser('adv2', 'Dr. Salma', 'ADVISOR');
  await makeUser('sara', 'Sara Draft', 'STUDENT', { guc_student_id: '55-1001' });
  await makeUser('mona', 'Mona Probation', 'STUDENT', { guc_student_id: '55-1002', academic_standing: 'Probation' });
  await makeUser('done', 'Dalia Done', 'STUDENT', { guc_student_id: '55-1003' });
  await makeUser('nora', 'Nora Normal', 'STUDENT', { guc_student_id: '55-1004', student_type: 'NORMAL' });

  await AcademicRecord.create([
    { student_id: u.sara._id, course_code: 'DRF 101', grade: 'B', status: 'COMPLETED', semester_taken: 'WINTER', academic_year: '2025-2026' },
    { student_id: u.sara._id, course_code: 'DRF 102', grade: 'F', status: 'FAILED', semester_taken: 'WINTER', academic_year: '2025-2026' },
    { student_id: u.sara._id, course_code: 'DRF 304', status: 'IN_PROGRESS', semester_taken: 'WINTER', academic_year: '2026-2027' },
  ]);
  await SchedulingPreference.create([
    { student_id: u.sara._id, preference_type: 'DAY_OFF', value: 'Saturday', priority: 1 },
    { student_id: u.sara._id, preference_type: 'NOTE', value: 'I work on Thursdays.', priority: 2 },
  ]);
  // A processed action now snapshots a concrete schedule for P6 audit history.
  await AdvisingSchedule.create({ student_id: u.done._id, term_id: (await AcademicTerm.findOne({ season: 'WINTER' }))._id, entries: [], version: 1 });
  // Dalia's schedule is already processed: no new draft for her.
  for (const a of ['DRAFT_CREATED', 'SENT_FOR_STUDENT_REVIEW', 'STUDENT_ACCEPTED', 'SCHEDULE_APPROVED', 'PAYMENT_CHOSEN', 'SCHEDULE_PROCESSED']) {
    await recordWorkflowAction(u.done._id, a, u.adv._id);
  }
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('access: Advisor and Coordinator only; advising students only', async () => {
  await get(null, '/55-1001').expect(401);
  await get(u.sara, '/55-1001').expect(403);
  await get(u.admin, '/55-1001').expect(403);
  await get(u.adv, '/55-1004').expect(400); // a Normal Student has a standard schedule, not a draft
  await get(u.adv, '/99-9999').expect(404);
});

test('Req 62: create an open draft; preferences are shown while it is created', async () => {
  let { body } = await get(u.adv, '/55-1001').expect(200);
  assert.strictEqual(body.draft, null);
  assert.strictEqual(body.can_create, true);
  assert.strictEqual(body.term.name, 'Spring 2026/2027'); // the term whose advising is open
  assert.deepStrictEqual(body.preferences.map((p) => p.type), ['DAY_OFF', 'NOTE']);

  await post(u.adv2, '/55-1001').expect(403); // not her assigned Advisor
  ({ body } = await post(u.adv, `/${u.sara._id}`).expect(201));
  assert.ok(body.draft.id);
  assert.strictEqual(body.workflow_status, 'Draft');
  assert.strictEqual(await statusOf('sara'), 'Draft');
  assert.strictEqual(await WorkflowAction.countDocuments({ student_id: u.sara._id, action_type: 'DRAFT_CREATED' }), 1);
  assert.deepStrictEqual(body.draft.courses, []);
  assert.strictEqual(body.draft.editable, true);
  assert.strictEqual(body.preferences.length, 2);

  await post(u.adv, '/55-1001').expect(409); // one schedule per student per term

  // No preferences never blocks creation; a Coordinator may create one for any advising student.
  ({ body } = await post(u.coord, '/55-1002').expect(201));
  assert.deepStrictEqual(body.preferences, []);
  // A processed schedule cannot get a fresh draft.
  ({ body } = await post(u.adv, '/55-1003').expect(409));
  assert.match(body.message, /Processed/);
});

test('Req 71: the eligible courses, and adding one', async () => {
  let { body } = await get(u.adv2, '/55-1001/eligible-courses').expect(200); // any Advisor may look
  assert.deepStrictEqual(body.eligible.map((c) => c.course_code), ['DRF 201', 'DRF 301']);
  const why = Object.fromEntries(body.not_eligible.map((c) => [c.course_code, c.reason]));
  assert.match(why['DRF 101'], /Already passed/);
  assert.match(why['DRF 102'], /mandatory/);
  assert.match(why['DRF 202'], /Needs DRF 102/);
  assert.match(why['DRF 303'], /not published/);
  assert.match(why['DRF 304'], /right now/);
  assert.match(why['DRF 701'], /semester 7/);
  assert.deepStrictEqual(body.mandatory_courses, ['DRF 102']);

  await post(u.adv2, '/55-1001/courses', { courseCode: 'DRF 201' }).expect(403);
  ({ body } = await post(u.adv, '/55-1001/courses', { courseCode: 'DRF 201', version: 0 }).expect(200));
  assert.deepStrictEqual(body.draft.courses.map((c) => c.course_code), ['DRF 201']);
  assert.deepStrictEqual(body.draft.courses[0].missing_slot_types, ['LECTURE', 'TUTORIAL', 'LAB']);
  assert.strictEqual(body.draft.version, 1);

  ({ body } = await post(u.adv, '/55-1001/courses', { courseCode: 'DRF 301', version: 0 }).expect(409)); // stale version
  assert.match(body.message, /changed by someone else/);
  ({ body } = await post(u.adv, '/55-1001/courses', { courseCode: 'DRF 201' }).expect(409));
  assert.match(body.message, /Already in the draft/);
  ({ body } = await post(u.adv, '/55-1001/courses', { courseCode: 'DRF 102' }).expect(409));
  assert.match(body.message, /mandatory/);
  await post(u.adv, '/55-1001/courses', { courseCode: 'DRF 202' }).expect(409);
  await post(u.adv, '/55-1001/courses', { courseCode: 'NOPE 1' }).expect(404);

  ({ body } = await post(u.coord, '/55-1001/courses', { offeringId: o['DRF 301']._id }).expect(200)); // Coordinator, by offering
  assert.deepStrictEqual(body.draft.courses.map((c) => c.course_code), ['DRF 201', 'DRF 301']);
  assert.strictEqual((await draftOf('sara')).entries.length, 2); // saved in the database
});

test('Req 73: selected, allowed, extra and remaining credit hours', async () => {
  let { body } = await get(u.adv, '/55-1001/credit-hours').expect(200);
  assert.deepStrictEqual([body.selected, body.allowed, body.extra, body.limit, body.remaining], [8, 30, 0, 30, 22]);

  // Approved extra hours that are paid or deferred raise the limit.
  const req = await ExtraHoursRequest.create({ student_id: u.sara._id, term_id: spring._id, total_hours: 3, total_amount: 240000,
    status: 'PAID', extra_hours_active: true, courses: [] });
  ({ body } = await get(u.adv, '/55-1001').expect(200));
  assert.deepStrictEqual([body.draft.credit_hours.extra, body.draft.credit_hours.remaining], [3, 25]);
  await ExtraHoursRequest.deleteOne({ _id: req._id });

  // Probation: 25% less (30 -> 23).
  ({ body } = await get(u.adv, '/55-1002/credit-hours').expect(200));
  assert.deepStrictEqual([body.allowed, body.probation], [23, true]);
});

test('Req 72: remove a non-mandatory course; its seats are given back', async () => {
  // Person 5 assigns slots (Req 76) and Person 3 adds mandatory courses (Req 63); set both up directly.
  const lecture = slotId('DRF 301', 'LECTURE', '2');
  await AdvisingSchedule.updateOne({ student_id: u.sara._id, term_id: spring._id, 'entries.course_code': 'DRF 301' },
    { $set: { 'entries.$.slot_ids': [lecture] } });
  await CourseOffering.updateOne({ _id: o['DRF 301']._id, 'groups._id': lecture }, { $inc: { 'groups.$.assigned_count': 1 } });
  await AdvisingSchedule.updateOne({ student_id: u.sara._id, term_id: spring._id },
    { $push: { entries: { offering_id: o['DRF 102']._id, course_code: 'DRF 102', course_name: 'DRF 102 name', slot_ids: [], mandatory: true } } });

  let { body } = await get(u.adv, '/55-1001').expect(200);
  const byCode = Object.fromEntries(body.draft.courses.map((c) => [c.course_code, c]));
  assert.strictEqual(byCode['DRF 102'].can_remove, false);
  assert.strictEqual(byCode['DRF 301'].can_remove, true);

  ({ body } = await del(u.adv, '/55-1001/courses/DRF%20102').expect(409));
  assert.match(body.message, /mandatory/);
  await del(u.adv2, '/55-1001/courses/DRF%20301').expect(403);
  await del(u.adv, '/55-1001/courses/DRF%20999').expect(404);

  ({ body } = await del(u.adv, '/55-1001/courses/DRF%20301').expect(200));
  assert.deepStrictEqual(body.draft.courses.map((c) => c.course_code), ['DRF 102', 'DRF 201']);
  const offering = await CourseOffering.findById(o['DRF 301']._id).lean();
  assert.strictEqual(offering.groups.find((x) => x._id === lecture).assigned_count, 0); // the seat is free again
  assert.deepStrictEqual((await draftOf('sara')).entries.map((e) => e.course_code).sort(), ['DRF 102', 'DRF 201']);
});

test('Req 74: save the incomplete draft and continue later', async () => {
  const before = await draftOf('sara');
  let { body } = await put(u.adv, '/55-1001', { notes: 'Waiting for the lab slot.', version: before.version }).expect(200);
  assert.strictEqual(body.draft.notes, 'Waiting for the lab slot.');
  assert.strictEqual(body.draft.version, before.version + 1);
  assert.strictEqual(body.draft.last_saved_by, 'Dr. Amr');
  assert.ok(body.draft.blocking_issues > 0); // an incomplete draft is still saved

  await put(u.adv, '/55-1001', { notes: 'x', version: before.version }).expect(409); // stale
  await put(u.adv, '/55-1001', { notes: 'x'.repeat(1001) }).expect(400);
  await put(u.adv2, '/55-1001', { notes: 'x' }).expect(403);

  // Later: the same draft comes back as it was left.
  ({ body } = await get(u.adv, '/55-1001').expect(200));
  assert.strictEqual(body.draft.notes, 'Waiting for the lab slot.');
  assert.deepStrictEqual(body.draft.courses.map((c) => c.course_code), ['DRF 102', 'DRF 201']);
});

test('Req 79: all validation issues before processing', async () => {
  let { body } = await get(u.adv, '/55-1001/validation').expect(200);
  assert.strictEqual(body.valid, false);
  const codes = body.issues.map((i) => i.code);
  assert.ok(codes.includes('MISSING_SLOT'));
  assert.ok(body.issues.some((i) => /DRF 201 has no lab slot/.test(i.message)));

  // Give every course its slots, with a clash (DRF 201 lecture and DRF 301 lecture 1 are both Saturday 08:15).
  await post(u.adv, '/55-1001/courses', { courseCode: 'DRF 301' }).expect(200);
  const set = async (code, ids) => AdvisingSchedule.updateOne({ student_id: u.sara._id, term_id: spring._id, 'entries.course_code': code },
    { $set: { 'entries.$.slot_ids': ids } });
  await set('DRF 102', [slotId('DRF 102', 'LECTURE'), slotId('DRF 102', 'TUTORIAL')]);
  await set('DRF 201', [slotId('DRF 201', 'LECTURE'), slotId('DRF 201', 'TUTORIAL', 'T1'), slotId('DRF 201', 'LAB')]);
  await set('DRF 301', [slotId('DRF 301', 'LECTURE', '1')]);

  ({ body } = await get(u.coord, '/55-1001/validation').expect(200));
  assert.deepStrictEqual(body.issues.filter((i) => i.blocking).map((i) => i.code), ['TIMETABLE_CLASH']);
  assert.match(body.issues[0].message, /DRF 201 Lecture 1 .* clashes with DRF 301 Lecture 1/);
  // Saturday is the student's requested day off: a warning, not a blocker.
  assert.deepStrictEqual(body.issues.filter((i) => !i.blocking).map((i) => i.code), ['PREFERENCE']);

  // An offering unpublished after it was added is reported too.
  await CourseOffering.updateOne({ _id: o['DRF 301']._id }, { $set: { is_published: false } });
  ({ body } = await get(u.adv, '/55-1001/validation').expect(200));
  assert.ok(body.issues.some((i) => i.code === 'UNPUBLISHED_OFFERING' && i.course_code === 'DRF 301'));
  await CourseOffering.updateOne({ _id: o['DRF 301']._id }, { $set: { is_published: true } });
});

test('Req 80: mark a complete and valid schedule Ready for Student Review', async () => {
  // Blocked while a blocking issue remains: the response lists them.
  let { body } = await post(u.adv, '/55-1001/ready-for-review').expect(409);
  assert.match(body.message, /1 blocking validation issue/);
  assert.deepStrictEqual(body.validation.map((i) => i.code), ['TIMETABLE_CLASH']);
  assert.strictEqual(await statusOf('sara'), 'Draft');
  await request(app).get('/api/schedule/me').set(auth(u.sara)).expect(404); // still hidden from the student

  // Move DRF 301 to its Wednesday lecture: no blocking issue is left.
  await AdvisingSchedule.updateOne({ student_id: u.sara._id, term_id: spring._id, 'entries.course_code': 'DRF 301' },
    { $set: { 'entries.$.slot_ids': [slotId('DRF 301', 'LECTURE', '2')] } });
  await post(u.adv2, '/55-1001/ready-for-review').expect(403);
  const { version } = await draftOf('sara');
  ({ body } = await post(u.adv, '/55-1001/ready-for-review', { version }).expect(200));
  assert.strictEqual(body.workflow_status, 'Ready for Student Review');
  assert.strictEqual(body.draft.editable, false);
  assert.strictEqual(await statusOf('sara'), 'Ready for Student Review');
  const notes = await Notification.find({ user_id: u.sara._id }).lean();
  assert.ok(notes.some((n) => /ready for your review/.test(n.message)));

  // The student can now read (not change) the completed schedule.
  ({ body } = await request(app).get('/api/schedule/me').set(auth(u.sara)).expect(200));
  assert.deepStrictEqual(body.courses.map((c) => c.course_code).sort(), ['DRF 102', 'DRF 201', 'DRF 301']);

  // No more draft changes, and it cannot be marked twice.
  ({ body } = await post(u.adv, '/55-1001/ready-for-review').expect(409));
  assert.match(body.message, /not a draft/);
  await post(u.adv, '/55-1001/courses', { courseCode: 'DRF 201' }).expect(409);
  await put(u.adv, '/55-1001', { notes: 'late' }).expect(409);
  await del(u.adv, '/55-1001/courses/DRF%20301').expect(409);
});

test('a course removed from the draft can be added back although the records show it in progress in that same term', async () => {
  // In-progress records of the term the draft is for are that term's own courses; only another term's stop a course.
  await makeUser('rana', 'Rana Readd', 'STUDENT', { guc_student_id: '55-1009' });
  await AcademicRecord.create([
    { student_id: u.rana._id, course_code: 'DRF 301', status: 'IN_PROGRESS', semester_taken: 'SPRING', academic_year: '2026-2027' },
    { student_id: u.rana._id, course_code: 'DRF 304', status: 'IN_PROGRESS', semester_taken: 'WINTER', academic_year: '2026-2027' },
  ]);
  await post(u.adv, '/55-1009', { termId: spring._id }).expect(201);
  const add = () => post(u.adv, '/55-1009/courses', { courseCode: 'DRF 301', termId: spring._id });
  await add().expect(200);
  await del(u.adv, '/55-1009/courses/DRF%20301', { termId: spring._id }).expect(200);

  const list = (await get(u.adv, '/55-1009/eligible-courses', { termId: spring._id }).expect(200)).body;
  assert.ok(list.eligible.some((c) => c.course_code === 'DRF 301'), 'offered again after the removal');
  assert.strictEqual(list.not_eligible.find((c) => c.course_code === 'DRF 304').reason, 'The student is taking it right now.');
  const again = await add().expect(200);
  assert.deepStrictEqual(again.body.draft.courses.map((c) => c.course_code), ['DRF 301']);
});
