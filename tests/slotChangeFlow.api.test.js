// The slot-change workflow end to end, across the student's side (Req 40-42) and the staff side (Req 43-48),
// with the Advisor notifications of Req 119. Both sides use the same ScheduleRequest documents.
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const { recordWorkflowAction } = require('../services/workflowStatus');
const { createSessions } = require('./helpers/session');

const secret = 'slot-change-flow-test-secret-32-chars-min';
const app = createApp({ secret, sendResetEmail: async () => {}, sendAdvisorEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const u = {};
let mongo;
const DAY = 24 * 60 * 60 * 1000;

const get = (user, path) => request(app).get(path).set(auth(user));
const post = (user, path, body) => request(app).post(path).set(auth(user)).send(body);
const inbox = async (user) => (await get(user, '/api/notifications').expect(200)).body.notifications.map((n) => n.message);
const seats = async () => Object.fromEntries((await CourseOffering.findById('off-1').lean()).groups.map((g) => [g._id, g.assigned_count]));

async function make(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@${role === 'STUDENT' ? 'student.' : ''}guc.edu.eg`, password_hash: 'x', role });
  if (profile) await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 3, ...profile });
  await signIn(user);
  u[key] = user;
}

test.before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await make('coord', 'Rania Lotfy', 'COORDINATOR');
  await make('salma', 'Salma Fathy', 'ADVISOR');
  await make('karim', 'Karim Nabil', 'ADVISOR');
  await make('hana', 'Hana Mostafa', 'STUDENT', { guc_student_id: '53-1003', student_type: 'ADVISING', assigned_advisor_id: u.salma._id });
  const now = Date.now();
  const term = await AcademicTerm.create({ name: 'Winter 2026/2027', academic_year: '2026/2027', season: 'WINTER',
    term_start: new Date(now - DAY), teaching_start: new Date(now), teaching_end: new Date(now + 30 * DAY), term_end: new Date(now + 31 * DAY),
    advising_deadline: new Date(now + DAY), swap_deadline: new Date(now + DAY) });
  const group = (_id, type, group_number, day, assigned_count) => ({ _id, type, group_number, day, start_time: '10:00', end_time: '11:30', room: 'C6.01', max_capacity: 30, assigned_count });
  await CourseOffering.create({ _id: 'off-1', term_id: term._id, academic_year: term.academic_year, season: term.season, course_id: 'course-1',
    course_code: 'CSEN 301', course_name: 'Data Structures', is_published: true,
    groups: [group('lec', 'LECTURE', '1', 'SATURDAY', 40), group('t1', 'TUTORIAL', 'T1', 'SUNDAY', 5), group('t2', 'TUTORIAL', 'T2', 'MONDAY', 4)] });
  await AdvisingSchedule.create({ student_id: u.hana._id, term_id: term._id,
    entries: [{ offering_id: 'off-1', course_code: 'CSEN 301', course_name: 'Data Structures', slot_ids: ['lec', 't1'] }] });
  await recordWorkflowAction(u.hana._id, 'DRAFT_CREATED', u.salma._id);
  await recordWorkflowAction(u.hana._id, 'SENT_FOR_STUDENT_REVIEW', u.salma._id);
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

let requestId;

test('a student\'s submitted request notifies the Advisor (Req 119) and appears in the staff list (Req 43)', async () => {
  const sent = await post(u.hana, '/api/schedule/slot-changes', { slot_id: 't1', preference: 'Monday suits me better.' }).expect(201);
  requestId = sent.body._id;

  assert.deepStrictEqual(await inbox(u.salma), ['Hana Mostafa (53-1003) submitted a slot-change request for the CSEN 301 tutorial. Open Slot changes to review it.']);
  assert.deepStrictEqual(await inbox(u.karim), [], 'only the assigned Advisor');

  const list = (await get(u.salma, '/api/slot-change-requests').expect(200)).body;
  assert.strictEqual(list.total, 1);
  const [row] = list.requests;
  assert.strictEqual(row.id, requestId);
  assert.strictEqual(row.status, 'PENDING');
  assert.strictEqual(row.student.fullName, 'Hana Mostafa');
  assert.deepStrictEqual(row.course, { code: 'CSEN 301', name: 'Data Structures' });
  assert.strictEqual(row.componentLabel, 'Tutorial');
  assert.deepStrictEqual(row.currentSlot, { groupNumber: 'T1', day: 'SUNDAY', startTime: '10:00', endTime: '11:30', room: 'C6.01' });
  assert.strictEqual(row.preferenceNote, 'Monday suits me better.');
  assert.strictEqual((await get(u.karim, '/api/slot-change-requests')).body.total, 0);
  assert.strictEqual((await get(u.coord, '/api/slot-change-requests?q=53-1003&status=PENDING&course=CSEN%20301')).body.total, 1, 'search and filters (Req 44, 45)');
});

test('the Advisor compares and approves (Req 47, 48); the student sees the response and the new slot (Req 41)', async () => {
  const compare = (await get(u.salma, `/api/slot-change-requests/${requestId}/alternatives`).expect(200)).body;
  assert.strictEqual(compare.currentSlot.slotId, 't1');
  assert.deepStrictEqual(compare.alternatives.map((a) => [a.slotId, a.remainingSeats, a.available]), [['t2', 26, true]]);

  const res = await post(u.salma, `/api/slot-change-requests/${requestId}/decision`, { decision: 'APPROVE', replacementSlotId: 't2', note: 'Moved you to Monday.' }).expect(200);
  assert.strictEqual(res.body.request.status, 'APPROVED');
  assert.deepStrictEqual(await seats(), { lec: 40, t1: 4, t2: 5 });

  const [mine] = (await get(u.hana, '/api/schedule/slot-changes').expect(200)).body;
  assert.strictEqual(mine.status, 'Approved');
  assert.strictEqual(mine.response, 'Moved you to Monday.');
  assert.strictEqual(mine.replacement_slot.slot_id, 't2');
  assert.deepStrictEqual([mine.replacement_slot.course_code, mine.replacement_slot.type_label, mine.replacement_slot.group_number, mine.replacement_slot.day, mine.replacement_slot.room],
    ['CSEN 301', 'Tutorial', 'T2', 'MONDAY', 'C6.01'], 'the slot view the student page prints');

  const schedule = (await get(u.hana, '/api/schedule/me').expect(200)).body;
  assert.deepStrictEqual(schedule.slots.map((s) => s.slot_id).sort(), ['lec', 't2']);
  assert.strictEqual(schedule.workflow_status, 'Ready for Student Review', 'still with the student for review');
  assert.deepStrictEqual((await StudentProfile.findById(u.hana._id).lean()).pending_request_types, []);
  assert.match((await inbox(u.hana))[0], /was approved: your CSEN 301 tutorial is now group T2 \(Monday 10:00-11:30\)\. Note: Moved you to Monday\./);
});

test('a withdrawn request notifies the Advisor (Req 119) and cannot be decided (Req 48)', async () => {
  const sent = await post(u.hana, '/api/schedule/slot-changes', { slot_id: 'lec' }).expect(201);
  await post(u.hana, `/api/schedule/slot-changes/${sent.body._id}/withdraw`).expect(200);

  const [withdrew, submitted] = await inbox(u.salma);
  assert.strictEqual(submitted, 'Hana Mostafa (53-1003) submitted a slot-change request for the CSEN 301 lecture. Open Slot changes to review it.');
  assert.strictEqual(withdrew, 'Hana Mostafa (53-1003) withdrew their slot-change request for the CSEN 301 lecture. No action is needed.');

  const list = (await get(u.coord, '/api/slot-change-requests').expect(200)).body;
  assert.deepStrictEqual(list.counts, { PENDING: 0, APPROVED: 1, REJECTED: 0, WITHDRAWN: 1 });
  const details = (await get(u.coord, `/api/slot-change-requests/${sent.body._id}`).expect(200)).body.request;
  assert.strictEqual(details.status, 'WITHDRAWN');
  assert.ok(details.withdrawnAt);
  await post(u.coord, `/api/slot-change-requests/${sent.body._id}/decision`, { decision: 'REJECT' }).expect(409);
});

test('a rejection reaches the student with the note and leaves the schedule alone', async () => {
  const sent = await post(u.hana, '/api/schedule/slot-changes', { slot_id: 't2' }).expect(201);
  await post(u.coord, `/api/slot-change-requests/${sent.body._id}/decision`, { decision: 'REJECT', note: 'T1 is the only other group and you just left it.' }).expect(200);
  const [mine] = (await get(u.hana, '/api/schedule/slot-changes')).body;
  assert.deepStrictEqual([mine.status, mine.response, mine.replacement_slot ?? null], ['Rejected', 'T1 is the only other group and you just left it.', null]);
  assert.deepStrictEqual(await seats(), { lec: 40, t1: 4, t2: 5 });
  assert.strictEqual((await get(u.hana, '/api/schedule/me')).body.workflow_status, 'Ready for Student Review');
});
