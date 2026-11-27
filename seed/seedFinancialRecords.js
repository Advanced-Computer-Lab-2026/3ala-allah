// Person 9 (Req 94, 97-102, 127): demo extra-hours requests and their financial records for the seeded
// Advising Students, so the "Extra-hours payments" and "Financial records" pages have something to show
// before Person 8's payment flow is merged. Needs seedStudents.js first (npm run seed:all runs everything).
//   npm run seed:finance
// Safe to run again: the demo requests (EH-2026-00xx) and their records are replaced.
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Wallet = require('../models/Wallet');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const rules = require('../services/extraHoursRules');
const WorkflowAction = require('../models/WorkflowAction');
const FinancialRecord = require('../models/ExtraHoursFinancialRecord');
const finance = require('../services/extraHoursFinance');
const { creditWallet, debitWallet } = require('../services/walletService');

// Dates are days before today, in order: requested, approved, then each payment event. A course's hours are its catalogue
// credit hours, priced by the app's own rules (new EGP 800 / repeated EGP 1,000 per hour).
const daysAgo = (days, hour = 10) => { const d = new Date(Date.now() - days * 864e5); d.setHours(hour, 0, 0, 0); return d; };

// [request number, student ID, course codes, schedule addition, requested (days ago), events [kind, method, result, days ago, reason]]
// Each student's workflow status (seedStudents.js) is the one these settled requests lead to.
const DEMO = [
  //  Youssef Ehab (Ready to Process): the gateway attempt was cancelled, then he paid from his wallet
  ['EH-2026-0001', '55-1008', ['SM 101'], 'PENDING', 12,
    [['PAY', 'GATEWAY', 'CANCELLED', 9, 'Payment cancelled on the gateway page'], ['PAY', 'WALLET', 'PAID', 8]]],
  //  Jana Hesham (Processed): the card was declined, the retry was paid, then her schedule was processed
  ['EH-2026-0002', '51-1009', ['HUMA 1002'], 'APPLIED', 20,
    [['PAY', 'GATEWAY', 'FAILED', 17, 'Card declined by the issuer'], ['PAY', 'GATEWAY', 'PAID', 17]]],
  //  Farida Wael (Deferred to Next Installment)
  ['EH-2026-0003', '55-1007', ['ENGD 301'], 'PENDING', 15, [['DEFER', null, null, 13]]],
];

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  // Every earlier demo request (EH-2026-00xx), including numbers an older version of this seed used.
  const old = await ExtraHoursRequest.find({ request_number: /^EH-2026-00\d\d$/ }).select('_id').lean();
  await FinancialRecord.deleteMany({ request_id: { $in: old.map((o) => o._id) } });
  await ExtraHoursRequest.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  // Records of users that no longer exist (seedStudents.js gives users new ids on every run).
  const userIds = (await User.find({}).select('_id').lean()).map((x) => x._id);
  await FinancialRecord.deleteMany({ student_id: { $nin: userIds } });
  await ExtraHoursRequest.deleteMany({ student_id: { $nin: userIds } });

  const terms = await AcademicTerm.find({}).lean();
  const term = rules.advisingTerm(terms);
  const installment = rules.nextInstallment(terms, new Date(), term); // the same installment the app would use
  const coordinator = await User.findOne({ role: 'COORDINATOR' }).lean();

  let made = 0;
  for (const [number, gucId, codes, addition, requested, events] of DEMO) {
    const profile = await StudentProfile.findOne({ guc_student_id: gucId }).lean();
    const found = await Course.find({ course_code: { $in: codes } }).lean();
    if (!profile || found.length !== codes.length) { console.warn(`Skipping ${number}: no student ${gucId} or a course (run seed:all first).`); continue; }
    const costed = rules.costCourses(found.map((c) => ({ course_code: c.course_code, course_name: c.course_name, credit_hours: c.credit_hours, repeated: false })));
    const courses = costed.courses.map((c) => ({ ...c, schedule_addition: addition }));
    const last = events[events.length - 1];
    const status = last[0] === 'DEFER' ? 'DEFERRED' : last[2];
    // The dates follow the student's workflow history (seedStudents.js): requested when the status became Pending
    // Approval, approved at Awaiting Payment Choice, settled at Ready to Process / Deferred, so they never contradict it.
    const acts = new Map((await WorkflowAction.find({ student_id: profile._id }).lean()).map((a) => [a.action_type, new Date(a.created_at)]));
    const requestedAt = acts.get('STUDENT_ACCEPTED') ?? daysAgo(requested);
    const approvedAt = acts.get('SCHEDULE_APPROVED') ?? daysAgo(requested - 1);
    const settledAt = acts.get('PAYMENT_CHOSEN') ?? acts.get('PAYMENT_DEFERRED') ?? daysAgo(last[3], 12);
    const eventAt = (i) => new Date(settledAt.getTime() - (events.length - 1 - i) * 30 * 60e3); // earlier attempts 30 min apart
    const request = await ExtraHoursRequest.create({
      request_number: number, student_id: profile._id, advisor_id: profile.assigned_advisor_id, term_id: term?._id,
      courses, total_hours: costed.total_hours, total_amount: costed.total_amount,
      status, is_open: false, extra_hours_active: status === 'PAID' || status === 'DEFERRED',
      settlement_option: last[0] === 'DEFER' ? 'NEXT_INSTALLMENT' : 'PAY_NOW', // Person 8's Req 86 filter reads this
      payment_method: last[0] === 'DEFER' ? null : last[1],
      ...(last[0] === 'DEFER' && installment ? { installment: { label: installment.label, due_date: installment.due_date } } : {}),
      eligibility: rules.evaluateEligibility({ semester: profile.current_semester, standing: profile.academic_standing, requestedHours: costed.total_hours }),
      reason: 'Demo request', created_at: requestedAt,
      decision: { result: 'APPROVED', note: 'Approved.', by: coordinator?._id, at: approvedAt },
      history: [{ status: 'PENDING_APPROVAL', by: profile.assigned_advisor_id, at: requestedAt, note: 'Extra hours requested' },
        { status: 'AWAITING_PAYMENT_CHOICE', by: coordinator?._id, at: approvedAt, note: 'Approved by the Coordinator' },
        ...events.map((e, i) => ({ status: e[0] === 'DEFER' ? 'DEFERRED' : e[2], by: profile._id, at: eventAt(i) }))],
    });

    for (const [i, event] of events.entries()) {
      if (event[0] === 'DEFER') {
        await finance.recordDeferredCharge({ requestId: request._id, installment: { label: installment.label, due_date: installment.due_date }, by: profile._id, at: eventAt(i) });
      } else {
        const [, method, result, , failureReason] = event;
        const at = eventAt(i);
        let reference = `gw_sandbox_${number.slice(-4)}_${i + 1}`;
        if (method === 'WALLET') {
          const already = await Wallet.findOne({ student_id: profile._id, 'transactions.related_id': number }).lean();
          if (!already) await creditWallet(profile._id, request.total_amount, { related_type: 'TOP_UP', related_id: `${number}-TOPUP`, description: 'Wallet top-up' });
          const wallet = already ?? await debitWallet(profile._id, request.total_amount, { related_type: 'EXTRA_HOURS_PAYMENT', related_id: number, description: `Extra hours ${number}` });
          reference = wallet.transactions.find((t) => t.related_id === number)._id;
        }
        await finance.recordPayment({ requestId: request._id, method, transactionReference: reference, status: result, failureReason, by: profile._id, at });
      }
      made += 1;
    }
  }
  console.log(`Extra-hours finance: ${DEMO.length} demo requests, ${made} financial records.`);
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e); process.exit(1); });
