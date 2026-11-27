// Person 5 (Sprint 2): Req 81 (process a valid advising schedule) and Req 82 (reopen it with a reason).
// A one-node replica set: both actions run in a scheduling transaction.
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
const ScheduleRequest = require('../models/ScheduleRequest');
const ScheduleActivity = require('../models/ScheduleActivity');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const MandatoryRemovalRequest = require('../models/MandatoryRemovalRequest');
const Notification = require('../models/Notification');
const { recordWorkflowAction } = require('../services/workflowStatus');
const { initializeScheduling } = require('../services/schedulingTransaction');
const { createSessions } = require('./helpers/session');

const secret = 'draft-processing-test-secret-32-chars';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const API = '/api/draft-schedules';
const get = (who, path) => request(app).get(path).set(who ? auth(who) : {});
const post = (who, path, body) => request(app).post(path).set(auth(who)).send(body ?? {});

let mongo;
let term;
const u = {};
let offering;
const day = (n) => new Date(Date.now() + n * 864e5);
const REVIEW = ['DRAFT_CREATED', 'SENT_FOR_STUDENT_REVIEW'];
const status = async (key) => (await StudentProfile.findById(u[key]._id).lean()).workflow_status;
const q = () => `?termId=${term._id}`;
const processIt = (who, ref, body) => post(who, `${API}/${ref}/process${q()}`, body);
const reopenIt = (who, ref, body) => post(who, `${API}/${ref}/reopen${q()}`, body);

async function makeUser(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@${role === 'STUDENT' ? 'student.' : ''}guc.edu.eg`, password_hash: 'x', role });
  if (profile) {
    await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 5, academic_standing: 'Good Academic Standing',
      student_type: 'ADVISING', assigned_advisor_id: u.adv._id, ...profile });
  }
  await signIn(user);
  u[key] = user;
}
/** A student with a schedule for the term holding one course; `complete` = its lecture slot is assigned. */
async function student(key, id, actions, { complete = true } = {}) {
  await makeUser(key, `${key} Student`, 'STUDENT', { guc_student_id: id });
  await AdvisingSchedule.create({ student_id: u[key]._id, term_id: term._id, version: 3,
    entries: [{ offering_id: offering._id, course_code: 'PRC 301', course_name: 'Processing', slot_ids: complete ? ['lec'] : [] }] });
  for (const a of actions) await recordWorkflowAction(u[key]._id, a, u.adv._id);
}

test.before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await initializeScheduling();
  await Promise.all([AdvisingSchedule.init(), ScheduleActivity.init(), Notification.init()]);
  term = await AcademicTerm.create({ academic_year: '2026/2027', season: 'SPRING', name: 'Spring 2026/2027', term_start: day(-5), term_end: day(120),
    teaching_start: day(1), teaching_end: day(110), advising_deadline: day(10), swap_deadline: day(20) });
  const course = await Course.create({ course_code: 'PRC 301', course_name: 'Processing', credit_hours: 4, course_type: 'CORE', majors: ['CS'],
    curriculum: [{ major: 'CS', semester: 5 }], prerequisites: [] });
  offering = await CourseOffering.create({ term_id: term._id, academic_year: '2026/2027', season: 'SPRING', course_id: course._id,
    course_code: 'PRC 301', course_name: 'Processing', is_published: true,
    groups: [{ _id: 'lec', type: 'LECTURE', group_number: '1', day: 'SUNDAY', start_time: '08:15', end_time: '09:45', room: 'H1', max_capacity: 50, assigned_count: 10 }] });

  await makeUser('coord', 'Rania Coordinator', 'COORDINATOR');
  await makeUser('admin', 'Ahmed Admin', 'ADMIN');
  await makeUser('adv', 'Amr Advisor', 'ADVISOR');
  await makeUser('adv2', 'Salma Advisor', 'ADVISOR');
  await student('ready', '57-1001', REVIEW);
  await student('draft', '57-1002', ['DRAFT_CREATED']);
  await student('slot', '57-1003', REVIEW);
  await student('extra', '57-1004', REVIEW);
  await student('removal', '57-1005', REVIEW);
  await student('invalid', '57-1006', REVIEW, { complete: false });
  await student('deferred', '57-1007', [...REVIEW, 'STUDENT_ACCEPTED', 'SCHEDULE_APPROVED', 'PAYMENT_DEFERRED']);
  await student('approval', '57-1008', [...REVIEW, 'STUDENT_ACCEPTED']);
  await student('paying', '57-1009', [...REVIEW, 'STUDENT_ACCEPTED', 'SCHEDULE_APPROVED']);

  await ScheduleRequest.create({ kind: 'SLOT_CHANGE', student_id: u.slot._id, term_id: term._id, status: 'Pending', course_code: 'PRC 301' });
  await ExtraHoursRequest.collection.insertOne({ _id: 'eh-1', request_number: 'EH-2026-0042', student_id: u.extra._id, term_id: term._id,
    status: 'PENDING_APPROVAL', total_hours: 2, total_amount: 0, courses: [], created_at: new Date() });
  await MandatoryRemovalRequest.create({ studentId: u.removal._id, courseCode: 'PRC 301', reasonType: Object.values(require('../services/advisingConstants').REMOVAL_REASONS)[0],
    reasonText: 'Deferral' });
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('Req 81: only the assigned Advisor or a Coordinator may process', async () => {
  await request(app).post(`${API}/57-1001/process${q()}`).expect(401);
  await processIt(u.adv2, '57-1001').expect(403);
  await processIt(u.admin, '57-1001').expect(403);
  await processIt(u.ready, '57-1001').expect(403);
  assert.strictEqual(await status('ready'), 'Ready for Student Review');
});

test('Req 81: processing is blocked while anything is unresolved, and the status says why', async () => {
  const blocked = async (ref, pattern) => {
    const st = (await get(u.adv, `${API}/${ref}/process-status${q()}`).expect(200)).body;
    assert.strictEqual(st.can_process, false, ref);
    assert.ok(st.process_blockers.some((b) => pattern.test(b)), `${ref}: ${st.process_blockers.join(' | ')}`);
    const res = await processIt(u.coord, ref).expect(409);
    assert.match(res.body.message, /cannot be processed yet/);
  };
  await blocked('57-1002', /still a draft/);
  await blocked('57-1003', /slot-change request is Pending/);
  await blocked('57-1004', /EH-2026-0042 is waiting for the Coordinator's approval/);
  await blocked('57-1005', /mandatory-course removal request is waiting/);
  await blocked('57-1006', /blocking validation issue.*no lecture slot/);
  await blocked('57-1008', /waiting for the Coordinator's approval/);
  await blocked('57-1009', /not chosen how to pay/);
  for (const key of ['draft', 'slot', 'extra', 'removal', 'invalid', 'approval', 'paying']) {
    assert.strictEqual(await ScheduleActivity.countDocuments({ student_id: u[key]._id }), 0, `${key}: nothing recorded`);
  }
});

test('Req 81: a valid schedule is processed; the student can view and download it and cannot request slot changes', async () => {
  const st = (await get(u.adv, `${API}/57-1001/process-status${q()}`).expect(200)).body;
  assert.deepStrictEqual([st.can_process, st.process_blockers, st.can_reopen], [true, [], false]);

  const res = await processIt(u.adv, '57-1001', { version: 3 }).expect(200);
  assert.strictEqual(res.body.workflow_status, 'Processed');
  assert.strictEqual(res.body.draft.editable, false);
  assert.strictEqual(await status('ready'), 'Processed');
  assert.strictEqual((await AdvisingSchedule.findOne({ student_id: u.ready._id }).lean()).version, 4);

  const [row] = await ScheduleActivity.find({ student_id: u.ready._id }).lean();
  assert.deepStrictEqual([row.action_type, row.student_number, row.staff_name, row.staff_role, row.schedule_version],
    ['SCHEDULE_PROCESSED', '57-1001', 'Amr Advisor', 'ADVISOR', 4], 'the history row (Req 123)');
  assert.match((await Notification.findOne({ user_id: u.ready._id }).sort({ created_at: -1 }).lean()).message, /has been processed/);

  const mine = (await get(u.ready, '/api/schedule/me').expect(200)).body;
  assert.deepStrictEqual([mine.workflow_status, mine.is_final], ['Processed', true]);
  await get(u.ready, '/api/schedule/me/export?format=csv').expect(200);
  const slot = await post(u.ready, '/api/schedule/slot-changes', { slot_id: 'lec' }).expect(409);
  assert.match(slot.body.message, /ready for student review/i);

  await processIt(u.adv, '57-1001').expect(409); // already processed
});

test('Req 81: a deferred payment is a settled choice, so the schedule can be processed', async () => {
  await processIt(u.coord, '57-1007').expect(200);
  assert.strictEqual(await status('deferred'), 'Processed');
});

test('Req 82: reopening needs a reason and a processed schedule', async () => {
  const missing = await reopenIt(u.adv, '57-1001', { reason: '   ' }).expect(400);
  assert.match(missing.body.message, /reason/);
  await reopenIt(u.adv, '57-1001', { reason: 'x'.repeat(501) }).expect(400);
  await reopenIt(u.adv, '57-1002', { reason: 'Fix it' }).expect(409); // a draft
  await reopenIt(u.adv2, '57-1001', { reason: 'Fix it' }).expect(403);
  await reopenIt(u.adv, '57-1001', { reason: 'Fix it', version: 1 }).expect(409); // stale
  assert.strictEqual(await status('ready'), 'Processed');
});

test('Req 82: reopen returns it to a draft, hidden from the student, until it is ready for review again', async () => {
  const res = await reopenIt(u.coord, '57-1001', { reason: 'Wrong lecture group after the room change' }).expect(200);
  assert.deepStrictEqual([res.body.workflow_status, res.body.draft.editable], ['Reopened', true]);
  const row = await ScheduleActivity.findOne({ student_id: u.ready._id, action_type: 'SCHEDULE_REOPENED' }).lean();
  assert.deepStrictEqual([row.reason, row.staff_role, row.schedule_version], ['Wrong lecture group after the room change', 'COORDINATOR', 5]);
  assert.match((await Notification.findOne({ user_id: u.ready._id }).sort({ created_at: -1 }).lean()).message, /reopened: Wrong lecture group/);

  const hidden = await get(u.ready, '/api/schedule/me').expect(404);
  assert.match(hidden.body.message, /not ready yet/);
  assert.match((await get(u.adv, `${API}/57-1001/process-status${q()}`).expect(200)).body.process_blockers[0], /reopened/);

  // Editable again (Req 76-78 work on it), then back to the student and processed again.
  await request(app).delete(`${API}/57-1001/courses/PRC%20301/slots/lec${q()}`).set(auth(u.adv)).expect(200);
  await request(app).put(`${API}/57-1001/courses/PRC%20301/slots${q()}`).set(auth(u.adv)).send({ slotId: 'lec' }).expect(200);
  await post(u.adv, `${API}/57-1001/ready-for-review${q()}`).expect(200);
  assert.strictEqual((await get(u.ready, '/api/schedule/me').expect(200)).body.workflow_status, 'Ready for Student Review');
  await processIt(u.adv, '57-1001').expect(200);
  assert.strictEqual(await status('ready'), 'Processed');
  assert.deepStrictEqual((await ScheduleActivity.find({ student_id: u.ready._id }).sort({ created_at: 1 }).lean()).map((r) => r.action_type),
    ['SCHEDULE_PROCESSED', 'SCHEDULE_REOPENED', 'SCHEDULE_PROCESSED']);
});

test('Req 81: two clicks at the same moment process the schedule once', async () => {
  await makeUser('twice', 'Twice Student', 'STUDENT', { guc_student_id: '57-1010' });
  await AdvisingSchedule.create({ student_id: u.twice._id, term_id: term._id, version: 0,
    entries: [{ offering_id: offering._id, course_code: 'PRC 301', slot_ids: ['lec'] }] });
  for (const a of REVIEW) await recordWorkflowAction(u.twice._id, a, u.adv._id);
  const results = await Promise.all([processIt(u.adv, '57-1010', { version: 0 }), processIt(u.coord, '57-1010', { version: 0 })]);
  assert.deepStrictEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.strictEqual(await ScheduleActivity.countDocuments({ student_id: u.twice._id }), 1);
});
