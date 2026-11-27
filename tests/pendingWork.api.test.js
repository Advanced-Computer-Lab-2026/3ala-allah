// Req 122: the Coordinator's pending-work dashboard.
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const WorkflowAction = require('../models/WorkflowAction');
const ScheduleRequest = require('../models/ScheduleRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const { createSessions } = require('./helpers/session');

const secret = 'pending-work-test-secret-32-characters-min';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const u = {};
let mongo;
const DAY = 24 * 60 * 60 * 1000;

const dashboard = (user) => request(app).get('/api/dashboard/pending-work').set(user ? auth(user) : {});
const load = async () => (await dashboard(u.coord).expect(200)).body;
const names = (body, ids) => ids.map((id) => body.students.find((s) => s.id === id).fullName);
const student = (body, key) => body.students.find((s) => s.id === u[key]._id);

async function make(key, name, role, profile, actions = []) {
  const user = await User.create({ full_name: name, guc_email: `${key}@${role === 'STUDENT' ? 'student.' : ''}guc.edu.eg`, password_hash: 'x', role });
  if (profile) await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 3, ...profile });
  // Raw inserts so the actions keep their order in time.
  if (actions.length) {
    await WorkflowAction.collection.insertMany(actions.map((action_type, i) => ({ student_id: user._id, action_type, created_at: new Date(Date.now() - (actions.length - i) * DAY) })));
  }
  await signIn(user);
  u[key] = user;
}
const advising = (advisorKey, id, extra = {}) => ({ guc_student_id: id, student_type: 'ADVISING', assigned_advisor_id: advisorKey ? u[advisorKey]._id : null, ...extra });
const normal = (id) => ({ guc_student_id: id, student_type: 'NORMAL' });

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await make('coord', 'Rania Lotfy', 'COORDINATOR');
  await make('admin', 'Ahmed Saeed', 'ADMIN');
  await make('amr', 'Amr Hassan', 'ADVISOR');
  await make('salma', 'Salma Fathy', 'ADVISOR');
  await make('idle', 'Mona Adel', 'ADVISOR');
  await make('omar', 'Omar Khaled', 'STUDENT', advising('amr', '52-1001'));
  await make('nour', 'Nour Ahmed', 'STUDENT', advising('amr', '52-1002'), ['DRAFT_CREATED']);
  await make('ali', 'Ali Tarek', 'STUDENT', advising('salma', '53-1004'), ['DRAFT_CREATED', 'SENT_FOR_STUDENT_REVIEW', 'CHANGE_REQUESTED']);
  await make('malak', 'Malak Sherif', 'STUDENT', advising('salma', '54-1005', { pending_request_types: ['MANDATORY_COURSE_REMOVAL'] }),
    ['DRAFT_CREATED', 'SENT_FOR_STUDENT_REVIEW', 'STUDENT_ACCEPTED']);
  await make('farida', 'Farida Wael', 'STUDENT', advising(null, '55-1007'),
    ['DRAFT_CREATED', 'SENT_FOR_STUDENT_REVIEW', 'STUDENT_ACCEPTED', 'SCHEDULE_APPROVED']);
  await make('jana', 'Jana Hesham', 'STUDENT', advising('amr', '51-1009'),
    ['DRAFT_CREATED', 'SENT_FOR_STUDENT_REVIEW', 'STUDENT_ACCEPTED', 'SCHEDULE_APPROVED', 'PAYMENT_CHOSEN', 'SCHEDULE_PROCESSED']);
  await make('laila', 'Laila Mahmoud', 'STUDENT', normal('56-2001'), ['SCHEDULE_ASSIGNED']);
  await make('adham', 'Adham Fouad', 'STUDENT', normal('56-2002'), ['SCHEDULE_ASSIGNED', 'SWAP_REQUESTED']);
  await make('rana', 'Rana Yasser', 'STUDENT', normal('57-2003'), ['SCHEDULE_ASSIGNED', 'SWAP_REQUESTED', 'SWAP_COMPLETED']);

  const at = (daysAgo) => new Date(Date.now() - daysAgo * DAY);
  await ScheduleRequest.collection.insertMany([
    { _id: 'aaaa1111-slot', kind: 'SLOT_CHANGE', student_id: u.ali._id, term_id: 't', status: 'Pending', course_code: 'CSEN 301', component_type: 'TUTORIAL', created_at: at(2) },
    { _id: 'aaaa2222-slot', kind: 'SLOT_CHANGE', student_id: u.ali._id, term_id: 't', status: 'Pending', course_code: 'CSEN 301', component_type: 'LAB', created_at: at(1) },
    { _id: 'aaaa3333-slot', kind: 'SLOT_CHANGE', student_id: u.ali._id, term_id: 't', status: 'Rejected', course_code: 'MATH 301', component_type: 'LECTURE', created_at: at(9) },
    { _id: 'bbbb1111-swap', kind: 'SWAP', student_id: u.adham._id, term_id: 't', status: 'Open', desired_groups: ['2', '3'], created_at: at(3) },
    { _id: 'bbbb2222-swap', kind: 'SWAP', student_id: u.rana._id, term_id: 't', status: 'Completed', created_at: at(8) },
    { _id: 'bbbb3333-swap', kind: 'SWAP', student_id: u.laila._id, term_id: 't', status: 'Withdrawn', created_at: at(8) },
  ]);
  await ExtraHoursRequest.collection.insertMany([
    { _id: 'eh-1', request_number: 'EH-2026-0001', student_id: u.malak._id, status: 'PENDING_APPROVAL', total_hours: 4, total_amount: 0, created_at: at(4) },
    { _id: 'eh-2', request_number: 'EH-2026-0002', student_id: u.farida._id, status: 'AWAITING_PAYMENT_CHOICE', total_hours: 1, total_amount: 0, created_at: at(5) },
    { _id: 'eh-3', request_number: 'EH-2026-0003', student_id: u.jana._id, status: 'PAID', total_hours: 2, total_amount: 0, created_at: at(20) },
  ]);
  await ExitExamRequest.collection.insertMany([
    { _id: 'ex-1', request_number: 'EX-2026-AAAAAA', student_id: u.jana._id, course_code: 'CSEN 701', status: 'PENDING', created_at: at(1) },
    { _id: 'ex-2', request_number: 'EX-2026-BBBBBB', student_id: u.nour._id, course_code: 'CSEN 601', status: 'REJECTED', created_at: at(6) },
  ]);
  await GraduationPlan.collection.insertMany([
    { _id: 'gp-1', student_id: u.jana._id, advisor_id: u.amr._id, status: 'SUBMITTED', submitted_at: at(2) },
    { _id: 'gp-2', student_id: u.nour._id, advisor_id: u.amr._id, status: 'DRAFT' },
  ]);
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('Req 122: only a Coordinator may open the dashboard', async () => {
  assert.strictEqual((await dashboard(null)).status, 401);
  for (const who of ['admin', 'amr', 'omar', 'laila']) assert.strictEqual((await dashboard(u[who])).status, 403, who);
  assert.strictEqual((await dashboard(u.coord)).status, 200);
});

test('Req 122: every student is listed with a workflow status and blocking step calculated from their actions', async () => {
  const body = await load();
  assert.strictEqual(body.students.length, 9);
  const row = (key) => { const s = student(body, key); return [s.workflowStatus, s.blockingStep]; };
  assert.deepStrictEqual(row('omar'), ['Not Started', 'Advisor drafting schedule'], 'no action yet');
  assert.deepStrictEqual(row('nour'), ['Draft', 'Advisor sending draft to student']);
  assert.deepStrictEqual(row('ali'), ['Change Request Pending', 'Advisor handling change request']);
  assert.deepStrictEqual(row('malak'), ['Pending Approval', 'Coordinator approval']);
  assert.deepStrictEqual(row('farida'), ['Awaiting Payment Choice', 'Student payment choice'], 'settlement');
  assert.deepStrictEqual(row('jana'), ['Processed', 'None']);
  assert.deepStrictEqual(row('laila'), ['Schedule Assigned', 'None']);
  assert.deepStrictEqual(row('adham'), ['Swap Request Open', 'Swap partner response']);
  assert.deepStrictEqual(row('rana'), ['Swap Completed', 'None']);

  const ali = student(body, 'ali');
  assert.deepStrictEqual([ali.studentId, ali.studentType, ali.major, ali.currentSemester, ali.advisor.fullName], ['53-1004', 'ADVISING', 'CS', 3, 'Salma Fathy']);
  assert.strictEqual(student(body, 'farida').advisor, null);
  assert.deepStrictEqual(body.summary, { students: 9, blocked: 6, awaitingRequests: 8, swaps: { open: 1, completed: 1 } });
});

test('Req 122: a status typed into the profile is ignored; only completed actions count', async () => {
  await StudentProfile.updateOne({ _id: u.nour._id }, { workflow_status: 'Processed' });
  assert.deepStrictEqual([student(await load(), 'nour').workflowStatus, student(await load(), 'nour').blockingStep], ['Draft', 'Advisor sending draft to student']);
  await StudentProfile.updateOne({ _id: u.nour._id }, { workflow_status: 'Draft' });
  const put = await request(app).put('/api/dashboard/pending-work').set(auth(u.amr)).send({ workflowStatus: 'Processed' });
  assert.ok([403, 404].includes(put.status), 'the dashboard has no way to write a status');
});

test('Req 122: each student carries the requests awaiting action, oldest first', async () => {
  const body = await load();
  const requests = (key) => student(body, key).requests.map((r) => [r.type, r.reference, r.detail, r.waitingOn]);
  assert.deepStrictEqual(requests('ali'), [
    ['SLOT_CHANGE', 'SC-AAAA1111', 'CSEN 301 tutorial', 'Advisor or Coordinator'],
    ['SLOT_CHANGE', 'SC-AAAA2222', 'CSEN 301 lab', 'Advisor or Coordinator'],
  ], 'the rejected request is not waiting');
  assert.deepStrictEqual(requests('malak').map((r) => r[0]).sort(), ['EXTRA_HOURS', 'MANDATORY_COURSE_REMOVAL']);
  assert.deepStrictEqual(requests('malak').find((r) => r[0] === 'EXTRA_HOURS'), ['EXTRA_HOURS', 'EH-2026-0001', '4 extra hours', 'Coordinator']);
  assert.deepStrictEqual(requests('farida'), [['EXTRA_HOURS', 'EH-2026-0002', '1 extra hour, approved', 'Student payment choice']]);
  assert.deepStrictEqual(requests('jana'), [['GRADUATION_PLAN', null, null, 'Coordinator'], ['EXIT_EXAM', 'EX-2026-AAAAAA', 'CSEN 701', 'Coordinator']]);
  assert.deepStrictEqual(requests('adham'), [['SWAP', 'SW-BBBB1111', 'wants group 2 or 3', 'Swap partner']]);
  for (const key of ['omar', 'nour', 'laila', 'rana']) assert.deepStrictEqual(requests(key), [], key);

  // Each request names its document, so the page can open it on the screen that handles it.
  const ids = (key) => student(body, key).requests.map((r) => [r.type, r.id]);
  assert.deepStrictEqual(ids('ali'), [['SLOT_CHANGE', 'aaaa1111-slot'], ['SLOT_CHANGE', 'aaaa2222-slot']]);
  assert.deepStrictEqual(ids('jana'), [['GRADUATION_PLAN', 'gp-1'], ['EXIT_EXAM', 'ex-1']]);
  assert.deepStrictEqual(ids('adham'), [['SWAP', 'bbbb1111-swap']]);
  assert.strictEqual(student(body, 'malak').requests.find((r) => r.type === 'MANDATORY_COURSE_REMOVAL').id, null, 'known only through the profile flag');
});

test('Req 122: grouped by student type, with every workflow state of each type', async () => {
  const body = await load();
  const [normalGroup, advisingGroup] = body.groups.studentType;
  assert.deepStrictEqual([normalGroup.key, normalGroup.total, normalGroup.blocked, normalGroup.awaitingRequests], ['NORMAL', 3, 1, 1]);
  assert.deepStrictEqual(normalGroup.statuses.map((s) => [s.status, s.count]),
    [['Schedule Assigned', 1], ['Swap Request Open', 1], ['Swap Completed', 1], ['Swap Withdrawn', 0], ['Swap Expired', 0]], 'open and completed swaps');
  assert.deepStrictEqual(names(body, normalGroup.studentIds), ['Laila Mahmoud', 'Adham Fouad', 'Rana Yasser'], 'in workflow order');

  assert.deepStrictEqual([advisingGroup.key, advisingGroup.total, advisingGroup.blocked, advisingGroup.awaitingRequests], ['ADVISING', 6, 5, 7]);
  assert.deepStrictEqual(Object.fromEntries(advisingGroup.statuses.map((s) => [s.status, s.count])), {
    'Not Started': 1, Draft: 1, 'Ready for Student Review': 0, 'Change Request Pending': 1, 'Pending Approval': 1, 'Awaiting Payment Choice': 1,
    'Deferred to Next Installment': 0, 'Ready to Process': 0, Processed: 1, Reopened: 0,
  }, 'draft, review, change-request, approval, settlement and processing states');
  assert.strictEqual(advisingGroup.statuses.find((s) => s.status === 'Pending Approval').blockingStep, 'Coordinator approval');
});

test('Req 122: grouped by request type', async () => {
  const body = await load();
  const groups = Object.fromEntries(body.groups.requestType.map((g) => [g.key, g]));
  assert.deepStrictEqual(body.groups.requestType.map((g) => g.key), ['SLOT_CHANGE', 'EXTRA_HOURS', 'MANDATORY_COURSE_REMOVAL', 'GRADUATION_PLAN', 'EXIT_EXAM', 'FINANCIAL_REVERSAL', 'SWAP']);
  assert.deepStrictEqual([groups.SLOT_CHANGE.count, names(body, groups.SLOT_CHANGE.studentIds)], [2, ['Ali Tarek']], 'two requests, one student');
  assert.deepStrictEqual([groups.EXTRA_HOURS.count, names(body, groups.EXTRA_HOURS.studentIds)], [2, ['Malak Sherif', 'Farida Wael']]);
  assert.deepStrictEqual(names(body, groups.MANDATORY_COURSE_REMOVAL.studentIds), ['Malak Sherif']);
  assert.deepStrictEqual(names(body, groups.GRADUATION_PLAN.studentIds), ['Jana Hesham']);
  assert.deepStrictEqual(names(body, groups.EXIT_EXAM.studentIds), ['Jana Hesham']);
  assert.deepStrictEqual([groups.SWAP.count, groups.SWAP.completed, names(body, groups.SWAP.studentIds)], [1, 1, ['Adham Fouad']]);
  assert.equal(groups.FINANCIAL_REVERSAL.count, 0); // Person 9: Advisor cancellation requests (none in this fixture)
  assert.strictEqual(groups.SLOT_CHANGE.waitingOn, 'Advisor or Coordinator');
});

test('Req 122: grouped by Advisor, including Advisors with nobody and students with no Advisor', async () => {
  const body = await load();
  const groups = body.groups.advisor;
  assert.deepStrictEqual(groups.map((g) => g.label), ['Amr Hassan', 'Mona Adel', 'Salma Fathy', 'No Advisor assigned']);
  const [amr, idle, salma, none] = groups;
  assert.deepStrictEqual([amr.total, amr.blocked, amr.awaitingRequests, names(body, amr.studentIds)], [3, 2, 2, ['Omar Khaled', 'Nour Ahmed', 'Jana Hesham']]);
  assert.deepStrictEqual(amr.statuses.map((s) => [s.status, s.count]), [['Not Started', 1], ['Draft', 1], ['Processed', 1]]);
  assert.deepStrictEqual([idle.total, idle.studentIds, idle.statuses], [0, [], []]);
  assert.deepStrictEqual([salma.total, salma.awaitingRequests, names(body, salma.studentIds)], [2, 4, ['Ali Tarek', 'Malak Sherif']]);
  assert.deepStrictEqual([none.key, names(body, none.studentIds)], ['NONE', ['Farida Wael']]);
  assert.ok(groups.every((g) => g.studentIds.every((id) => body.students.find((s) => s.id === id).studentType === 'ADVISING')), 'normal students have no Advisor group');
});

test('Req 122: the dashboard follows new actions at once', async () => {
  await WorkflowAction.create({ student_id: u.nour._id, action_type: 'SENT_FOR_STUDENT_REVIEW' });
  await ScheduleRequest.updateOne({ _id: 'aaaa1111-slot' }, { status: 'Approved' });
  const body = await load();
  assert.strictEqual(student(body, 'nour').workflowStatus, 'Ready for Student Review');
  assert.strictEqual(student(body, 'ali').requests.length, 1);
  assert.strictEqual(body.summary.awaitingRequests, 7);
});
