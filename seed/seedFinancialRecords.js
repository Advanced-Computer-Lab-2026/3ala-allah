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
const FinancialRecord = require('../models/ExtraHoursFinancialRecord');
const finance = require('../services/extraHoursFinance');
const { creditWallet, debitWallet } = require('../services/walletService');

const NEW = 80000; //       EGP 800 per new-course hour (piastres)
const REPEATED = 100000; // EGP 1,000 per repeated-course hour
const course = (code, name, hours, repeated, addition) => ({
  course_code: code, course_name: name, credit_hours: hours, repeated,
  price_per_hour: repeated ? REPEATED : NEW, subtotal: hours * (repeated ? REPEATED : NEW), schedule_addition: addition,
});
const day = (s) => new Date(`${s}+02:00`);

// [request number, student ID, courses, what happened]
const DEMO = [
  ['EH-2026-0001', '55-1008', [course('CSEN401', 'Computer Programming Lab', 2, true, 'PENDING')],
    [['PAY', 'WALLET', 'PAID', '2026-10-18T11:20']]],
  ['EH-2026-0002', '51-1009', [course('CSEN702', 'Microprocessors', 3, false, 'APPLIED'), course('CSEN703', 'Analysis and Design of Algorithms', 1, true, 'APPLIED')],
    [['PAY', 'GATEWAY', 'FAILED', '2026-10-20T09:05', 'Card declined by the issuer'], ['PAY', 'GATEWAY', 'PAID', '2026-10-20T09:12']]],
  ['EH-2026-0003', '55-1007', [course('DMET502', 'Computer Graphics', 3, false, 'PENDING')],
    [['DEFER', 'Spring 2027 installment', '2027-02-01', '2026-10-25T14:40']]],
  ['EH-2026-0004', '53-1004', [course('MATH203', 'Mathematics III', 2, true, 'PENDING')],
    [['PAY', 'GATEWAY', 'CANCELLED', '2026-11-01T18:30', 'Payment cancelled on the gateway page'], ['PAY', 'GATEWAY', 'PAID', '2026-11-01T18:41']]],
  ['EH-2026-0005', '52-1001', [course('CSEN501', 'Databases I', 2, false, 'PENDING'), course('CSEN503', 'Theory of Computation', 1, false, 'PENDING')],
    [['DEFER', 'Spring 2027 installment', '2027-02-01', '2026-11-04T10:15']]],
];

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  const numbers = DEMO.map((d) => d[0]);
  const old = await ExtraHoursRequest.find({ request_number: { $in: numbers } }).select('_id').lean();
  await FinancialRecord.deleteMany({ request_id: { $in: old.map((o) => o._id) } });
  await ExtraHoursRequest.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  // Records of users that no longer exist (seedStudents.js gives users new ids on every run).
  const userIds = (await User.find({}).select('_id').lean()).map((x) => x._id);
  await FinancialRecord.deleteMany({ student_id: { $nin: userIds } });
  await ExtraHoursRequest.deleteMany({ student_id: { $nin: userIds } });

  let made = 0;
  for (const [number, gucId, courses, events] of DEMO) {
    const profile = await StudentProfile.findOne({ guc_student_id: gucId }).lean();
    if (!profile) { console.warn(`Skipping ${number}: no student ${gucId} (run seed/seedStudents.js first).`); continue; }
    const last = events[events.length - 1];
    const status = last[0] === 'DEFER' ? 'DEFERRED' : last[2];
    const request = await ExtraHoursRequest.create({
      request_number: number, student_id: profile._id, advisor_id: profile.assigned_advisor_id, courses,
      total_hours: courses.reduce((s, c) => s + c.credit_hours, 0),
      total_amount: courses.reduce((s, c) => s + c.subtotal, 0),
      status, extra_hours_active: status === 'PAID' || status === 'DEFERRED',
      settlement_option: last[0] === 'DEFER' ? 'NEXT_INSTALLMENT' : 'PAY_NOW', // Person 8's Req 86 filter reads this
      history: [{ status: 'PENDING_APPROVAL', by: profile.assigned_advisor_id, at: day('2026-10-10T10:00') },
        { status: 'AWAITING_PAYMENT_CHOICE', at: day('2026-10-12T10:00'), note: 'Approved by the Coordinator' },
        { status, by: profile._id, at: day(last[3]) }], // every event keeps its date at index 3
    });

    for (const [i, event] of events.entries()) {
      if (event[0] === 'DEFER') {
        const [, label, due, at] = event;
        await finance.recordDeferredCharge({ requestId: request._id, installment: { label, due_date: new Date(due) }, by: profile._id, at: day(at) });
      } else {
        const [, method, result, at, failureReason] = event;
        let reference = `gw_sandbox_${number.slice(-4)}_${i + 1}`;
        if (method === 'WALLET') {
          const already = await Wallet.findOne({ student_id: profile._id, 'transactions.related_id': number }).lean();
          if (!already) await creditWallet(profile._id, request.total_amount, { related_type: 'TOP_UP', related_id: `${number}-TOPUP`, description: 'Wallet top-up' });
          const wallet = already ?? await debitWallet(profile._id, request.total_amount, { related_type: 'EXTRA_HOURS_PAYMENT', related_id: number, description: `Extra hours ${number}` });
          reference = wallet.transactions.find((t) => t.related_id === number)._id;
        }
        await finance.recordPayment({ requestId: request._id, method, transactionReference: reference, status: result, failureReason, by: profile._id, at: day(at) });
      }
      made += 1;
    }
  }
  console.log(`Extra-hours finance: ${DEMO.length} demo requests, ${made} financial records.`);
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e); process.exit(1); });
