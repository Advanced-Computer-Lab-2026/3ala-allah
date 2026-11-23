// Req 119: an Advisor is notified in-app when an advising student is assigned to them, and when an assigned
// student submits or withdraws a slot-change request.
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Notification = require('../models/Notification');
const { createSessions } = require('./helpers/session');
const { notifyAdvisorAssigned, notifyAdvisorOfSlotChange } = require('../services/advisorNotifications');

const secret = 'advisor-notify-test-secret-32-characters';
const app = createApp({ secret, sendResetEmail: async () => {}, sendAdvisorEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const u = {};
let mongo;

async function make(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@${role === 'STUDENT' ? 'student.' : ''}guc.edu.eg`, password_hash: 'x', role });
  if (profile) await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 3, ...profile });
  await signIn(user);
  u[key] = user;
}
const assign = (body, who = u.coord) => request(app).post('/api/advisors/assign').set(auth(who)).send(body);
/** What the Advisor sees on the Notifications page, newest first. */
const inbox = async (user) => (await request(app).get('/api/notifications').set(auth(user)).expect(200)).body;
const messages = async (user) => (await inbox(user)).notifications.map((n) => n.message);

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await make('coord', 'Rania Lotfy', 'COORDINATOR');
  await make('amr', 'Amr Hassan', 'ADVISOR');
  await make('salma', 'Salma Fathy', 'ADVISOR');
  await make('omar', 'Omar Khaled', 'STUDENT', { guc_student_id: '52-1001', student_type: 'ADVISING', current_semester: 5 });
  await make('hana', 'Hana Mostafa', 'STUDENT', { guc_student_id: '53-1003', student_type: 'ADVISING' });
  await make('laila', 'Laila Mahmoud', 'STUDENT', { guc_student_id: '56-2001', student_type: 'NORMAL' });
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('Req 119: the Advisor is notified when an advising student is assigned to them', async () => {
  assert.deepStrictEqual(await messages(u.amr), []);
  const res = await assign({ studentId: u.omar._id, advisorId: u.amr._id }).expect(200);
  assert.strictEqual(res.body.advisor_notified, true);

  const box = await inbox(u.amr);
  assert.strictEqual(box.unread_count, 1);
  assert.deepStrictEqual(box.notifications.map((n) => [n.message, n.is_read]),
    [['You were assigned a new advising student: Omar Khaled (52-1001), CS, semester 5.', false]]);
  assert.deepStrictEqual(await messages(u.salma), [], 'no other Advisor is told');
  assert.strictEqual(await Notification.countDocuments({ user_id: u.coord._id }), 0);
});

test('Req 119: a reassignment notifies the new Advisor only', async () => {
  await assign({ guc_student_id: '52-1001', advisor_email: u.salma.guc_email }).expect(200);
  assert.deepStrictEqual(await messages(u.salma),
    ['You were assigned a new advising student: Omar Khaled (52-1001), CS, semester 5. The student was reassigned to you from another Advisor.']);
  assert.strictEqual((await messages(u.amr)).length, 1, 'the previous Advisor gets nothing new');
});

test('Req 119: a refused assignment notifies nobody', async () => {
  const before = await Notification.countDocuments({});
  await assign({ studentId: u.omar._id, advisorId: u.salma._id }).expect(409); // already assigned
  await assign({ studentId: u.laila._id, advisorId: u.amr._id }).expect(400); // Normal Student
  await assign({ studentId: u.hana._id, advisorId: u.amr._id }, u.amr).expect(403); // not a Coordinator
  assert.strictEqual(await Notification.countDocuments({}), before);
  assert.strictEqual(await notifyAdvisorAssigned({ advisorId: u.amr._id, studentId: u.laila._id }), null);
});

test('Req 119: the assigned Advisor is notified when their student submits a slot-change request', async () => {
  const created = await notifyAdvisorOfSlotChange({ studentId: u.omar._id, event: 'SUBMITTED', courseCode: 'CSEN 301', componentType: 'TUTORIAL', requestNumber: 'SC-2026-4F7A1C' });
  assert.strictEqual(created.user_id, u.salma._id, 'the student\'s current Advisor');
  assert.strictEqual((await messages(u.salma))[0],
    'Omar Khaled (52-1001) submitted a slot-change request for the CSEN 301 tutorial (SC-2026-4F7A1C). Open Slot changes to review it.');
  assert.strictEqual((await messages(u.amr)).length, 1, 'the former Advisor is not told');
});

test('Req 119: the assigned Advisor is notified when their student withdraws a slot-change request', async () => {
  await notifyAdvisorOfSlotChange({ studentId: u.omar._id, event: 'withdrawn', courseCode: 'CSEN 301', componentType: 'LAB' });
  const box = await inbox(u.salma);
  assert.strictEqual(box.notifications[0].message, 'Omar Khaled (52-1001) withdrew their slot-change request for the CSEN 301 lab. No action is needed.');
  assert.strictEqual(box.unread_count, 3);

  await notifyAdvisorOfSlotChange({ studentId: u.omar._id, event: 'SUBMITTED' });
  assert.strictEqual((await messages(u.salma))[0], 'Omar Khaled (52-1001) submitted a slot-change request. Open Slot changes to review it.', 'the details are optional');
});

test('Req 119: nobody is notified for a student without an Advisor, a normal student or an unknown event', async () => {
  const before = await Notification.countDocuments({});
  assert.strictEqual(await notifyAdvisorOfSlotChange({ studentId: u.hana._id, event: 'SUBMITTED', courseCode: 'CSEN 301' }), null);
  assert.strictEqual(await notifyAdvisorOfSlotChange({ studentId: u.laila._id, event: 'SUBMITTED' }), null);
  assert.strictEqual(await notifyAdvisorOfSlotChange({ studentId: 'no-such-student', event: 'WITHDRAWN' }), null);
  assert.strictEqual(await notifyAdvisorOfSlotChange({ studentId: u.omar._id, event: 'APPROVED' }), null, 'reported, never thrown');
  assert.strictEqual(await Notification.countDocuments({}), before);
});
