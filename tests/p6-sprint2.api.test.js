const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { createApp } = require('../app');
const User = require('../models/User');
const Profile = require('../models/StudentProfile');
const Schedule = require('../models/AdvisingSchedule');
const Term = require('../models/AcademicTerm');
const Activity = require('../models/ScheduleActivity');
const Notification = require('../models/Notification');
const { recordWorkflowAction } = require('../services/workflowStatus');
const { activityFilter, activityCsv, commitScheduleTransition } = require('../services/scheduleActivity');
const { sendAdvisingReminders } = require('../services/advisingReminders');
const { notifyOnce } = require('../services/inAppNotifications');
const { createSessions } = require('./helpers/session');
const secret = 'p6-sprint2-test-secret-with-32-characters';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
let mongo, advisor, coordinator, admin, student, outsider, term, schedule;
test.before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await require('../services/schedulingTransaction').initializeScheduling();
  for (const [name,role] of [['Advisor','ADVISOR'],['Coordinator','COORDINATOR'],['Admin','ADMIN'],['Student','STUDENT'],['Outsider','STUDENT']]) {
    const u = await User.create({ full_name: name, guc_email: `${name.toLowerCase()}@${role === 'STUDENT' ? 'student.' : ''}guc.edu.eg`, password_hash: 'x', role });
    await signIn(u);
    if (name === 'Advisor') advisor=u; if (name === 'Coordinator') coordinator=u;
    if (name === 'Admin') admin=u; if (name === 'Student') student=u; if (name === 'Outsider') outsider=u;
  }
  await Profile.create({ _id: student._id, guc_student_id:'58-6588', student_type:'ADVISING', assigned_advisor_id:advisor._id });
  await Profile.create({ _id: outsider._id, guc_student_id:'58-9999', student_type:'NORMAL' });
  term = await Term.create({ academic_year:'2026/2027', season:'WINTER', name:'Winter test', term_start:'2026-09-01', term_end:'2027-01-31', teaching_start:'2026-09-01', teaching_end:'2027-01-20', advising_deadline:'2026-11-30T18:00:00Z', swap_deadline:'2026-12-01' });
  schedule = await Schedule.create({ student_id:student._id, term_id:term._id, entries:[], version:7 });
});
test.after(async () => { await mongoose.disconnect(); await mongo?.stop(); });
test.beforeEach(async () => { await Activity.deleteMany({}); await Notification.deleteMany({}); await require('../models/WorkflowAction').deleteMany({}); });
test('history requires authentication; student and advisor cannot view or export', async () => {
  await request(app).get('/api/schedule-activity').expect(401);
  for(const u of [student,advisor]) for(const suffix of ['', '/export']) await request(app).get('/api/schedule-activity'+suffix).set(auth(u)).expect(403);
});
test('processing automatically snapshots staff, student number, version, term and sends only own notification', async () => {
  await recordWorkflowAction(student._id,'SCHEDULE_PROCESSED',advisor._id,'', {scheduleId:schedule._id});
  const row = await Activity.findOne().lean();
  assert.equal(row.schedule_version,7); assert.equal(row.student_number,'58-6588'); assert.equal(row.staff_email,advisor.guc_email); assert.equal(row.term_id,term._id);
  assert.equal(await Notification.countDocuments({user_id:student._id}),1); assert.equal(await Notification.countDocuments({user_id:outsider._id}),0);
  await User.updateOne({_id:advisor._id},{$set:{full_name:'Changed Name'}});
  assert.equal((await Activity.findOne().lean()).staff_name,'Advisor');
  await User.updateOne({_id:advisor._id},{$set:{full_name:'Advisor'}});
});
test('reopen requires a reason; invalid record leaves no history or workflow', async () => {
  await assert.rejects(recordWorkflowAction(student._id,'SCHEDULE_REOPENED',advisor._id,''), /reason/);
  assert.equal(await Activity.countDocuments(),0); assert.equal(await require('../models/WorkflowAction').countDocuments(),0);
  await recordWorkflowAction(student._id,'SCHEDULE_REOPENED',coordinator._id,'Correct timetable');
  assert.equal((await Activity.findOne().lean()).reason,'Correct timetable');
});
test('failed transition rolls back schedule, history, notification and workflow together', async () => {
  await assert.rejects(commitScheduleTransition({studentId:student._id,actionType:'SCHEDULE_REOPENED',performedBy:advisor._id,note:'',scheduleId:schedule._id},async()=>{
    await Schedule.updateOne({_id:schedule._id},{$set:{version:99}});
  }));
  assert.equal((await Schedule.findById(schedule._id)).version,7); assert.equal(await Activity.countDocuments(),0); assert.equal(await Notification.countDocuments(),0);
});
test('search, action, student scope, pagination and export use the same filters', async () => {
  await recordWorkflowAction(student._id,'SCHEDULE_REOPENED',advisor._id,'Fix, "room"\nsecond line');
  for(const u of [coordinator,admin]) {
    const response=await request(app).get('/api/schedule-activity').query({search:'58-6588',action:'SCHEDULE_REOPENED',student_id:student._id}).set(auth(u)).expect(200);
    assert.equal(response.body.total,1); assert.equal(response.body.rows[0].staff_role,'ADVISOR');
    const csv=await request(app).get('/api/schedule-activity/export').query({search:advisor.guc_email}).set(auth(u)).expect(200);
    assert.match(csv.text,/58-6588/); assert.match(csv.text,/""room""/);
    assert.match(csv.headers['content-disposition'],/attachment/);
  }
  const none=await request(app).get('/api/schedule-activity').query({student_id:outsider._id}).set(auth(admin)).expect(200);assert.equal(none.body.total,0);
  const literal=await request(app).get('/api/schedule-activity').query({search:'.*'}).set(auth(admin)).expect(200);assert.equal(literal.body.total,0);
});
test('validates date/action filters and uses Cairo midnight, including summer offset', () => {
  assert.throws(()=>activityFilter({from:'2026-02-30'})); assert.throws(()=>activityFilter({action:'DELETE'}));
  assert.throws(()=>activityFilter({from:'2026-12-01',to:'2026-11-01'}));
  assert.equal(activityFilter({from:'2026-11-26'}).created_at.$gte.toISOString(),'2026-11-25T22:00:00.000Z');
  assert.equal(activityFilter({to:'2026-07-10'}).created_at.$lt.toISOString(),'2026-07-10T21:00:00.000Z');
  assert.match(activityCsv([{staff_name:'=EVIL()'}]), /'=EVIL/);
});
test('concurrent idempotent delivery creates exactly one notification', async()=>{
  await Promise.all(Array.from({length:8},()=>notifyOnce(student._id,'Test','same-event')));
  assert.equal(await Notification.countDocuments(),1);
});
test('reminders go only to assigned active advisor and coordinators, once per Cairo day',async()=>{
  await Promise.all([sendAdvisingReminders(new Date('2026-11-29T10:00:00Z')),sendAdvisingReminders(new Date('2026-11-29T10:00:00Z'))]);
  assert.equal(await Notification.countDocuments(),2);
  assert.equal(await Notification.countDocuments({user_id:advisor._id}),1);assert.equal(await Notification.countDocuments({user_id:coordinator._id}),1);
  await sendAdvisingReminders(new Date('2026-11-29T18:00:00Z'));assert.equal(await Notification.countDocuments(),2);
  await sendAdvisingReminders(new Date('2026-11-30T10:00:00Z'));assert.equal(await Notification.countDocuments(),4);
});
test('no reminders for processed schedules, after deadline, or outside reminder window',async()=>{
  await sendAdvisingReminders(new Date('2026-11-01'));assert.equal(await Notification.countDocuments(),0);
  await recordWorkflowAction(student._id,'SCHEDULE_PROCESSED',advisor._id,'');await Notification.deleteMany({});
  await sendAdvisingReminders(new Date('2026-11-29'));assert.equal(await Notification.countDocuments(),0);
  await sendAdvisingReminders(new Date('2026-12-01'));assert.equal(await Notification.countDocuments(),0);
});

test('typed notification contract enforces student type and targets active coordinators only',async()=>{
  const { notifyStudentEvent, notifyCoordinatorEvent } = require('../services/p6Notifications');
  await notifyStudentEvent({type:'PAYMENT',studentId:outsider._id,eventId:'paid-1',message:'Payment'});
  assert.equal(await Notification.countDocuments(),0);
  await notifyStudentEvent({type:'PAYMENT',studentId:student._id,eventId:'paid-1',message:'Payment'});
  await notifyStudentEvent({type:'PAYMENT',studentId:student._id,eventId:'paid-1',message:'Payment'});
  assert.equal(await Notification.countDocuments({user_id:student._id}),1);
  await notifyCoordinatorEvent({type:'FINANCIAL_REVERSAL_REQUESTED',eventId:'reverse-1',message:'A reversal needs action'});
  assert.equal(await Notification.countDocuments({user_id:coordinator._id}),1);
  assert.equal(await Notification.countDocuments({user_id:admin._id}),0);
  await assert.rejects(notifyCoordinatorEvent({type:'ANY',eventId:'bad',message:'Invalid'}));
});
test('reopened schedules receive reminders again and deactivated advisors do not',async()=>{
  await recordWorkflowAction(student._id,'SCHEDULE_PROCESSED',advisor._id,'');
  await recordWorkflowAction(student._id,'SCHEDULE_REOPENED',advisor._id,'Correct slots');
  await Notification.deleteMany({});
  await User.updateOne({_id:advisor._id},{$set:{account_status:'DEACTIVATED'}});
  await sendAdvisingReminders(new Date('2026-11-29'));
  assert.equal(await Notification.countDocuments(),1);
  assert.equal(await Notification.countDocuments({user_id:coordinator._id}),1);
  await User.updateOne({_id:advisor._id},{$set:{account_status:'ACTIVE'}});
});
