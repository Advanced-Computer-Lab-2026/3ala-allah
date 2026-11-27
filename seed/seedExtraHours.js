// Person 8 (Sprint 2, Req 83-96): demo extra-hours requests in every state, for the Advisor, Coordinator and student pages.
//   npm run seed:extra-hours        (needs seed:all's students, catalogue, academic records and terms; seed:all runs it)
// Safe to run again: the demo requests (EH-DEMO-xxx) and their financial records are replaced.
//   Nour Ahmed   52-1002  one REJECTED (with the Coordinator's note); her schedule is still a Draft
//   Malak Sherif 54-1005  one WITHDRAWN and one PENDING for the Coordinator to decide   (status Pending Approval)
//   Ziad Hossam  54-1006  an APPROVED request whose gateway payment FAILED, so he can retry, pay from the wallet or
//                         defer (Req 90-93)                                            (status Awaiting Payment Choice)
// Settled requests (paid / deferred) are in seedFinancialRecords.js. Every course is a real catalogue course the student
// has not passed, and the hours stay within the Req 83 limit (at most 3 above the standard allowance).
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const FinancialRecord = require('../models/ExtraHoursFinancialRecord');
const finance = require('../services/extraHoursFinance');
const rules = require('../services/extraHoursRules');
const { TRANSITIONS } = require('../services/extraHours');
const { recordWorkflowAction } = require('../services/workflowStatus');
const WorkflowAction = require('../models/WorkflowAction');

const day = (offset, hour = 10) => { const d = new Date(Date.now() + offset * 864e5); d.setHours(hour, 0, 0, 0); return d; };

// [request number, student ID, course codes, final status, days ago it was submitted]
const DEMO = [
  ['EH-DEMO-001', '52-1002', ['MNGT 601'], 'REJECTED', 9],
  ['EH-DEMO-002', '54-1005', ['HUMA 1002'], 'PENDING_APPROVAL', 1],
  ['EH-DEMO-003', '54-1005', ['HUMA 1002'], 'WITHDRAWN', 8],
  ['EH-DEMO-004', '54-1006', ['HUMA 1002'], 'FAILED', 4],
];
const NOTE = { REJECTED: 'Please place this course in a later term; the schedule is already heavy.', AWAITING_PAYMENT_CHOICE: 'Approved. Please settle before the schedule is processed.' };

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  const terms = await AcademicTerm.find({}).lean();
  const term = rules.advisingTerm(terms);
  if (!term) { console.warn('Extra hours: no academic term (run npm run seed:catalogue). Skipping.'); return mongoose.disconnect(); }
  const coordinator = await User.findOne({ role: 'COORDINATOR' }).lean();

  const old = await ExtraHoursRequest.find({ request_number: /^EH-DEMO-/ }).select('_id').lean();
  await FinancialRecord.deleteMany({ request_id: { $in: old.map((o) => o._id) } });
  await ExtraHoursRequest.deleteMany({ _id: { $in: old.map((o) => o._id) } });

  let made = 0;
  for (const [number, gucId, codes, status, ago] of DEMO) {
    const profile = await StudentProfile.findOne({ guc_student_id: gucId }).lean();
    const found = await Course.find({ course_code: { $in: codes } }).lean();
    if (!profile || found.length !== codes.length) { console.warn(`Skipping ${number}: missing student ${gucId} or a course (run seed:all first).`); continue; }
    const costed = rules.costCourses(found.map((c) => ({ course_code: c.course_code, course_name: c.course_name, credit_hours: c.credit_hours, repeated: false, offering_id: null })));
    const eligibility = rules.evaluateEligibility({ semester: profile.current_semester, standing: profile.academic_standing, requestedHours: costed.total_hours });
    const open = ['PENDING_APPROVAL', 'AWAITING_PAYMENT_CHOICE', 'FAILED'].includes(status);
    // Open requests take their dates from the student's workflow history (Pending Approval / Awaiting Payment Choice),
    // so the request and the status agree; closed ones happened before the student's current request.
    const acts = new Map((await WorkflowAction.find({ student_id: profile._id }).lean()).map((a) => [a.action_type, new Date(a.created_at)]));
    const anchor = acts.get('STUDENT_ACCEPTED');
    // A closed request of a student with a current one was requested and withdrawn a few hours before it.
    const submitted = open && anchor ? anchor : anchor ? new Date(anchor.getTime() - 4 * 60 * 60e3) : day(-ago);
    const decidedAt = open && acts.get('SCHEDULE_APPROVED') ? acts.get('SCHEDULE_APPROVED')
      : new Date(submitted.getTime() + (anchor ? 60 * 60e3 : 864e5));
    const failedAt = new Date(decidedAt.getTime() + 60 * 60e3); // the declined payment, an hour after approval
    const history = [{ status: 'PENDING_APPROVAL', by: profile.assigned_advisor_id, at: submitted, note: 'Extra hours requested' }];
    const decided = ['REJECTED', 'AWAITING_PAYMENT_CHOICE', 'FAILED'].includes(status);
    if (status === 'WITHDRAWN') history.push({ status, by: profile.assigned_advisor_id, at: decidedAt, note: 'Withdrawn by the Advisor' });
    if (status === 'REJECTED') history.push({ status, by: coordinator._id, at: decidedAt, note: NOTE.REJECTED });
    if (status === 'AWAITING_PAYMENT_CHOICE' || status === 'FAILED') history.push({ status: 'AWAITING_PAYMENT_CHOICE', by: coordinator._id, at: decidedAt, note: NOTE.AWAITING_PAYMENT_CHOICE });

    const request = await ExtraHoursRequest.create({
      request_number: number, student_id: profile._id, advisor_id: profile.assigned_advisor_id, term_id: term._id,
      courses: costed.courses, total_hours: costed.total_hours, total_amount: costed.total_amount, status, is_open: open, eligibility,
      reason: 'Demo request', history, created_at: submitted,
      // Where a rejection / withdrawal puts the student back, and (after settling) whether the schedule moves on: the
      // completed schedule was already with the student (Ready for Student Review) when these were requested.
      workflow_restore: open ? 'SENT_FOR_STUDENT_REVIEW' : null,
      decision: decided ? { result: status === 'REJECTED' ? 'REJECTED' : 'APPROVED', note: NOTE[status] ?? NOTE.AWAITING_PAYMENT_CHOICE, by: coordinator._id, at: decidedAt } : undefined,
    });
    if (status === 'FAILED') {
      const reference = 'gw_sbx_demo000005';
      await finance.recordPayment({ requestId: request._id, method: 'GATEWAY', transactionReference: reference, status: 'FAILED', failureReason: 'The payment was declined by the gateway.', by: profile._id, at: failedAt });
      await ExtraHoursRequest.updateOne({ _id: request._id }, {
        $set: { settlement_option: 'PAY_NOW', payment_method: 'GATEWAY', payment_choice: 'PAY_NOW', gateway_sessions: [{ session_id: 'demo-session-5', reference, status: 'DECLINED', created_at: failedAt, completed_at: failedAt, failure_reason: 'The payment was declined by the gateway.' }] },
        $push: { history: { status: 'FAILED', by: profile._id, at: failedAt, note: `The payment was declined by the gateway. (${reference})` } },
      });
    }
    // Keep the student's workflow status and the "pending request" filter (Req 52) in step with the open request.
    if (open) {
      const target = status === 'PENDING_APPROVAL' ? 'STUDENT_ACCEPTED' : 'SCHEDULE_APPROVED';
      if (profile.workflow_status !== TRANSITIONS[target]) await recordWorkflowAction(profile._id, target, profile.assigned_advisor_id, `Demo ${number}`);
      await StudentProfile.updateOne({ _id: profile._id }, { $addToSet: { pending_request_types: 'EXTRA_HOURS' } });
    }
    made += 1;
  }
  console.log(`Extra hours: ${made} demo requests for ${term.name} (pending, rejected, withdrawn, approved with a failed payment).`);
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e); process.exit(1); });
