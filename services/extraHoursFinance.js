// Person 9 (Req 94, 97-102, 127): extra-hours financial records, receipts and payment history.
//
// Person 8's payment flow creates the records by calling ONE of these after each settlement event:
//   const finance = require('../services/extraHoursFinance');
//   await finance.recordPayment({ requestId, method: 'WALLET', transactionReference: walletTxnId, by: studentId });           // Req 91 paid
//   await finance.recordPayment({ requestId, method: 'GATEWAY', transactionReference: 'gw_123', status: 'FAILED',
//                                 failureReason: 'Card declined', by: studentId });                                           // Req 93 failed/cancelled
//   await finance.recordDeferredCharge({ requestId, installment: { label: 'Spring 2027 installment', due_date }, by }); // Req 92
// These only write the financial record. Changing the request's status and activating the hours stays in Person 8's code.
//
// Everything else here is read by the routes in routes/extraHoursFinanceRoutes.js. An Advisor asks for a paid or
// deferred request to be cancelled with requestReversal (Req 120 notifies every Coordinator); the Coordinator then
// refunds it or cancels the deferred charge with reverseRecord (Req 102).
const crypto = require('node:crypto');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const FinancialRecord = require('../models/ExtraHoursFinancialRecord');
const { SETTLEMENT_OPTIONS, RECORD_STATUSES } = FinancialRecord;
const AdvisingSchedule = require('../models/AdvisingSchedule');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { HttpError } = require('./httpError');
const { creditWallet, egp } = require('./walletService');
const { createNotification } = require('./inAppNotifications');

const STATUS_LABEL = {
  PAID: 'Paid',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  DEFERRED: 'Deferred to Next Installment',
  REFUNDED: 'Refunded',
  CHARGE_CANCELLED: 'Deferred Charge Cancelled',
};
const OPTION_LABEL = { PAY_NOW: 'Pay now', NEXT_INSTALLMENT: 'Next installment' };
const METHOD_LABEL = { WALLET: 'Wallet', GATEWAY: 'Payment gateway' };

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ------------------------------------------------------------------------------------------------ creating records

async function loadRequestAndStudent(requestId) {
  const request = await ExtraHoursRequest.findById(requestId).lean();
  if (!request) throw new HttpError(404, 'Extra-hours request not found.');
  const [profile, user] = await Promise.all([
    StudentProfile.findById(request.student_id).lean(),
    User.findById(request.student_id).lean(),
  ]);
  if (!profile || !user) throw new HttpError(404, 'The student of this request no longer exists.');
  return { request, profile, user };
}

const baseRecord = ({ request, profile, user }) => ({
  request_id: request._id,
  request_number: request.request_number ?? null,
  student_id: request.student_id,
  guc_student_id: profile.guc_student_id,
  student_name: user.full_name,
  amount: request.total_amount,
});

/** Req 91 / 93: one pay-now attempt. status is PAID, FAILED or CANCELLED. */
async function recordPayment({ requestId, method, transactionReference, status = 'PAID', failureReason = null, by = null, at = new Date() }) {
  if (!['WALLET', 'GATEWAY'].includes(method)) throw new HttpError(400, 'Payment method must be WALLET or GATEWAY.');
  if (!['PAID', 'FAILED', 'CANCELLED'].includes(status)) throw new HttpError(400, 'A payment is PAID, FAILED or CANCELLED.');
  if (status === 'PAID' && !transactionReference) throw new HttpError(400, 'A paid record needs a transaction reference.');
  const loaded = await loadRequestAndStudent(requestId);
  return FinancialRecord.create({
    ...baseRecord(loaded),
    settlement_option: 'PAY_NOW',
    payment_method: method,
    transaction_reference: transactionReference || null,
    failure_reason: status === 'PAID' ? null : failureReason,
    status,
    record_date: at,
    history: [{ status, at, by, note: status === 'PAID' ? `Paid by ${METHOD_LABEL[method].toLowerCase()}` : failureReason ?? undefined }],
  });
}

const newDeferredReference = (at) => `DC-${at.toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

/** Req 92: the student confirmed "add it to my next installment". Creates the outstanding deferred charge. */
async function recordDeferredCharge({ requestId, installment, by = null, at = new Date() }) {
  if (!installment?.label) throw new HttpError(400, 'A deferred charge needs the installment it is added to.');
  const loaded = await loadRequestAndStudent(requestId);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await FinancialRecord.create({
        ...baseRecord(loaded),
        settlement_option: 'NEXT_INSTALLMENT',
        deferred_charge_reference: newDeferredReference(at),
        installment: { label: installment.label, due_date: installment.due_date ?? undefined },
        status: 'DEFERRED',
        record_date: at,
        history: [{ status: 'DEFERRED', at, by, note: `Added to ${installment.label}` }],
      });
    } catch (e) {
      if (e.code !== 11000) throw e; // reference collision (1 in 16 million): try another
    }
  }
  throw new HttpError(503, 'Could not create a deferred-charge reference. Please try again.');
}

// ------------------------------------------------------------------------------------------------ presenting

function present(r) {
  return {
    id: r._id,
    request_id: r.request_id,
    request_number: r.request_number,
    student: { id: r.student_id, student_id: r.guc_student_id, name: r.student_name },
    amount: r.amount,
    amount_egp: egp(r.amount),
    settlement_option: r.settlement_option,
    settlement_option_label: OPTION_LABEL[r.settlement_option],
    payment_method: r.payment_method,
    payment_method_label: r.payment_method ? METHOD_LABEL[r.payment_method] : null,
    transaction_reference: r.transaction_reference,
    deferred_charge_reference: r.deferred_charge_reference,
    reference: r.transaction_reference ?? r.deferred_charge_reference ?? null,
    installment: r.installment?.label ? { label: r.installment.label, due_date: r.installment.due_date ?? null } : null,
    failure_reason: r.failure_reason,
    status: r.status,
    status_label: STATUS_LABEL[r.status],
    date: r.record_date,
    has_receipt: ['PAID', 'REFUNDED', 'DEFERRED', 'CHARGE_CANCELLED'].includes(r.status),
    reversal_request: r.reversal_request ? { at: r.reversal_request.at, reason: r.reversal_request.reason, by: r.reversal_request.by } : null,
    reversal_requested: Boolean(r.reversal_request && !r.reversal), // waiting for the Coordinator
    reversal: r.reversal ? {
      type: r.reversal.type,
      type_label: r.reversal.type === 'REFUND' ? 'Refunded to wallet' : 'Removed from installment',
      amount_egp: egp(r.reversal.amount),
      reason: r.reversal.reason,
      at: r.reversal.at,
      wallet_transaction_id: r.reversal.wallet_transaction_id,
      revoked_hours: r.reversal.revoked_hours,
      revoked_courses: r.reversal.revoked_courses,
      kept_courses: r.reversal.kept_courses,
    } : null,
  };
}

const presentRequest = (q) => q && ({
  id: q._id,
  request_number: q.request_number ?? null,
  status: q.status,
  total_hours: q.total_hours,
  total_amount_egp: egp(q.total_amount),
  extra_hours_active: q.extra_hours_active,
  courses: q.courses.map((c) => ({
    course_code: c.course_code, course_name: c.course_name, credit_hours: c.credit_hours, repeated: c.repeated,
    price_per_hour_egp: egp(c.price_per_hour), subtotal_egp: egp(c.subtotal), schedule_addition: c.schedule_addition,
  })),
});

// ------------------------------------------------------------------------------------------------ Req 97 (student)

async function studentHistory(studentId) {
  const records = await FinancialRecord.find({ student_id: String(studentId) }).sort({ record_date: -1, created_at: -1 }).lean();
  const requests = new Map((await ExtraHoursRequest.find({ _id: { $in: [...new Set(records.map((r) => r.request_id))] } }).lean())
    .map((q) => [q._id, q]));
  return records.map((r) => ({ ...present(r), request: presentRequest(requests.get(r.request_id)) }));
}

// ------------------------------------------------------------------------------------------------ Req 94 (receipt)

/** The receipt or deferred-payment confirmation of one record, as data. Failed/cancelled attempts have none. */
function receiptOf(record, request, student) {
  const r = present(record);
  if (!r.has_receipt) throw new HttpError(409, `A ${r.status_label.toLowerCase()} payment attempt has no receipt.`);
  const common = {
    record_id: r.id,
    request_number: r.request_number ?? r.request_id,
    student: { name: student.name, student_id: student.student_id },
    courses: presentRequest(request)?.courses ?? [],
    total_hours: request?.total_hours ?? null,
    status: r.status,
    status_label: r.status_label,
    reversal: r.reversal,
  };
  if (r.settlement_option === 'PAY_NOW') {
    return {
      ...common,
      kind: 'PAYMENT_RECEIPT',
      title: 'Payment receipt',
      amount_paid_egp: r.amount_egp,
      payment_method: r.payment_method_label,
      transaction_reference: r.transaction_reference,
      paid_at: r.date,
    };
  }
  return {
    ...common,
    kind: 'DEFERRED_PAYMENT_CONFIRMATION',
    title: 'Deferred-payment confirmation', // never called a receipt: nothing has been paid (Req 94)
    note: 'This is not a payment receipt. The amount below is due with the installment shown.',
    installment: r.installment,
    amount_due_egp: r.status === 'CHARGE_CANCELLED' ? '0.00' : r.amount_egp,
    original_amount_egp: r.amount_egp,
    deferred_charge_reference: r.deferred_charge_reference,
    confirmed_at: r.date,
  };
}

async function studentReceipt(studentId, recordId) {
  const record = await FinancialRecord.findOne({ _id: String(recordId), student_id: String(studentId) }).lean();
  if (!record) throw new HttpError(404, 'Financial record not found.');
  const request = await ExtraHoursRequest.findById(record.request_id).lean();
  return receiptOf(record, request, { name: record.student_name, student_id: record.guc_student_id });
}

// ------------------------------------------------------------------------------------------------ Req 98-100 (staff list)

const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;
function parseDay(value, label, endOfDay) {
  if (!DATE_RX.test(value)) throw new HttpError(400, `${label} must be a date like 2026-11-07.`);
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${label} is not a real date.`);
  if (endOfDay) d.setUTCDate(d.getUTCDate() + 1); // "to" includes the whole day
  return d;
}

/** Req 99 search + Req 100 filters -> a MongoDB filter. Unknown values are rejected, not ignored. */
function buildFilter({ q, from, to, settlementOption, status, reversalRequested } = {}) {
  const filter = {};
  const search = typeof q === 'string' ? q.trim() : '';
  if (search) {
    if (search.length > 100) throw new HttpError(400, 'The search text is too long.');
    const rx = new RegExp(`^${escapeRegex(search)}`, 'i'); // starts-with, so a partial reference still finds it
    filter.$or = [
      { guc_student_id: rx }, //            student ID   e.g. 53-1001
      { request_id: rx }, { request_number: rx }, // request ID
      { transaction_reference: rx }, //     transaction reference
      { deferred_charge_reference: rx }, // deferred-charge reference
    ];
  }
  if (from || to) {
    filter.record_date = {};
    if (from) filter.record_date.$gte = parseDay(String(from), 'From date');
    if (to) filter.record_date.$lt = parseDay(String(to), 'To date', true);
    if (from && to && filter.record_date.$gte >= filter.record_date.$lt) throw new HttpError(400, 'The from date must not be after the to date.');
  }
  if (settlementOption) {
    if (!SETTLEMENT_OPTIONS.includes(settlementOption)) throw new HttpError(400, 'Unknown settlement option.');
    filter.settlement_option = settlementOption;
  }
  if (status) {
    if (!RECORD_STATUSES.includes(status)) throw new HttpError(400, 'Unknown status.');
    filter.status = status;
  }
  if (reversalRequested === 'true' || reversalRequested === true) {
    filter.reversal_request = { $ne: null }; // asked for by an Advisor ...
    filter.reversal = null; //                  ... and not acted on yet
  }
  return filter;
}

async function listRecords(query = {}) {
  const filter = buildFilter(query);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const [rows, total, sums] = await Promise.all([
    FinancialRecord.find(filter).sort({ record_date: -1, created_at: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    FinancialRecord.countDocuments(filter),
    FinancialRecord.aggregate([{ $match: filter }, { $group: { _id: '$status', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
  ]);
  return {
    records: rows.map(present),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
    totals: Object.fromEntries(sums.map((s) => [s._id, { count: s.count, amount_egp: egp(s.amount) }])),
  };
}

const filterOptions = () => ({
  statuses: RECORD_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] })),
  settlementOptions: SETTLEMENT_OPTIONS.map((value) => ({ value, label: OPTION_LABEL[value] })),
});

// ------------------------------------------------------------------------------------------------ Req 127 (export)

function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never let Excel run a cell as a formula
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function exportCsv(query = {}) {
  const rows = await FinancialRecord.find(buildFilter(query)).sort({ record_date: -1, created_at: -1 }).limit(10000).lean();
  const head = ['Record ID', 'Request', 'Student ID', 'Student name', 'Amount (EGP)', 'Settlement option', 'Payment method',
    'Transaction reference', 'Deferred-charge reference', 'Installment', 'Date', 'Status', 'Reversal', 'Reversal date', 'Reversal reason'];
  const body = rows.map(present).map((r) => [
    r.id, r.request_number ?? r.request_id, r.student.student_id, r.student.name, r.amount_egp, r.settlement_option_label,
    r.payment_method_label ?? '', r.transaction_reference ?? '', r.deferred_charge_reference ?? '', r.installment?.label ?? '',
    new Date(r.date).toISOString(), r.status_label, r.reversal?.type_label ?? '', r.reversal ? new Date(r.reversal.at).toISOString() : '',
    r.reversal?.reason ?? '',
  ]);
  return `﻿${[head, ...body].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

// ------------------------------------------------------------------------------------------------ Req 101 (details)

/** Can this record be reversed (Req 102)? Returns { allowed, action, reason }. */
function reversalEligibility(record, request) {
  if (record.status === 'REFUNDED') return { allowed: false, reason: 'This payment has already been refunded.' };
  if (record.status === 'CHARGE_CANCELLED') return { allowed: false, reason: 'This deferred charge has already been cancelled.' };
  if (record.status === 'FAILED' || record.status === 'CANCELLED') return { allowed: false, reason: 'Nothing was charged in this attempt.' };
  if (!request) return { allowed: false, reason: 'The related extra-hours request no longer exists.' };
  if (record.status === 'PAID') {
    if (request.status !== 'PAID') return { allowed: false, reason: `The request is ${request.status.toLowerCase().replace(/_/g, ' ')}, not paid.` };
    return { allowed: true, action: 'REFUND', label: 'Refund to wallet' };
  }
  if (record.status === 'DEFERRED') {
    if (request.status !== 'DEFERRED') return { allowed: false, reason: `The request is ${request.status.toLowerCase().replace(/_/g, ' ')}, not deferred.` };
    return { allowed: true, action: 'CHARGE_CANCELLATION', label: 'Cancel deferred charge' };
  }
  return { allowed: false, reason: 'This record cannot be reversed.' };
}

async function recordDetails(recordId) {
  const record = await FinancialRecord.findById(String(recordId)).lean();
  if (!record) throw new HttpError(404, 'Financial record not found.');
  const request = await ExtraHoursRequest.findById(record.request_id).lean();
  const [advisor, others] = await Promise.all([
    request?.advisor_id ? User.findById(request.advisor_id).select('full_name').lean() : null,
    FinancialRecord.find({ request_id: record.request_id, _id: { $ne: record._id } }).sort({ record_date: -1 }).lean(),
  ]);
  const byIds = [...new Set([...record.history.map((h) => h.by), record.reversal?.by, record.reversal_request?.by].filter(Boolean))];
  const names = new Map((await User.find({ _id: { $in: byIds } }).select('full_name').lean()).map((u) => [u._id, u.full_name]));
  return {
    ...present(record),
    request: request && { ...presentRequest(request), advisor: advisor?.full_name ?? null },
    other_records: others.map(present), // e.g. a failed attempt before the successful payment
    history: record.history.map((h) => ({ status: h.status, status_label: STATUS_LABEL[h.status], at: h.at, by: names.get(h.by) ?? null, note: h.note ?? null })),
    reversal_by: record.reversal ? names.get(record.reversal.by) ?? null : null,
    reversal_requested_by: record.reversal_request ? names.get(record.reversal_request.by) ?? null : null,
    eligibility: reversalEligibility(record, request),
  };
}

// ------------------------------------------------------------------------------------------------ Req 102 / 120
// An Advisor asks for a paid or deferred request to be cancelled. This is the "cancelled request" the Coordinator
// then refunds or whose deferred charge is cancelled (reverseRecord), and it is the "financial-reversal request" every
// Coordinator is notified about (Req 120). The money is not touched here.

/** The settled record of a request that a reversal can apply to, or null. */
async function activeRecordOf(requestId) {
  return FinancialRecord.findOne({ request_id: String(requestId), status: { $in: ['PAID', 'DEFERRED'] }, reversal: null })
    .sort({ record_date: -1 }).lean();
}

async function assertAdvisorOf(request, advisorId) {
  if (request.advisor_id === advisorId) return;
  const profile = await StudentProfile.findById(request.student_id).select('assigned_advisor_id').lean();
  if (profile?.assigned_advisor_id === advisorId) return;
  throw new HttpError(403, 'Only the student\'s Advisor can ask for this request to be cancelled.');
}

/** What the Advisor's request card shows: can a reversal be asked for, and was one asked for already. */
async function reversalRequestState(requestId, advisorId) {
  const request = await ExtraHoursRequest.findById(String(requestId)).lean();
  if (!request) throw new HttpError(404, 'Extra-hours request not found.');
  await assertAdvisorOf(request, advisorId);
  const record = await activeRecordOf(request._id);
  const reversed = await FinancialRecord.findOne({ request_id: request._id, reversal: { $ne: null } }).lean();
  const pending = record?.reversal_request ?? null;
  const done = reversed?.reversal ?? null;
  const by = pending?.by ?? reversed?.reversal_request?.by;
  const name = by ? (await User.findById(by).select('full_name').lean())?.full_name ?? null : null;
  return {
    can_request: Boolean(record && !pending && reversalEligibility(record, request).allowed),
    action: record?.status === 'DEFERRED' ? 'CHARGE_CANCELLATION' : record ? 'REFUND' : null,
    amount_egp: record ? egp(record.amount) : null,
    pending: pending ? { at: pending.at, reason: pending.reason, by: name } : null,
    completed: done ? { type: done.type, at: done.at, reason: done.reason } : null,
  };
}

async function requestReversal(requestId, { reason, by }) {
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (why.length < 3) throw new HttpError(400, 'Give the reason the request should be cancelled.');
  if (why.length > 500) throw new HttpError(400, 'The reason must be at most 500 characters.');
  const request = await ExtraHoursRequest.findById(String(requestId)).lean();
  if (!request) throw new HttpError(404, 'Extra-hours request not found.');
  await assertAdvisorOf(request, by);
  const record = await activeRecordOf(request._id);
  if (!record) throw new HttpError(409, 'Only a paid or deferred request that has not been reversed can be cancelled.');
  const eligibility = reversalEligibility(record, request);
  if (!eligibility.allowed) throw new HttpError(409, eligibility.reason);

  const now = new Date();
  const claimed = await FinancialRecord.findOneAndUpdate(
    { _id: record._id, reversal_request: null, reversal: null },
    { $set: { reversal_request: { by, at: now, reason: why } },
      $push: { history: { status: record.status, at: now, by, note: `Cancellation requested: ${why}` } } },
    { returnDocument: 'after' }
  ).lean();
  if (!claimed) throw new HttpError(409, 'A cancellation has already been requested for this request.');

  const [advisor, label] = [(await User.findById(by).select('full_name').lean())?.full_name ?? 'An Advisor', record.request_number ?? record.request_id];
  const action = record.status === 'DEFERRED' ? 'cancel the deferred charge' : 'refund the payment';
  await require('./p6Notifications').notifyCoordinatorEvent({
    type: 'FINANCIAL_REVERSAL_REQUESTED', eventId: record._id,
    message: `${advisor} asked to cancel extra-hours request ${label} for ${record.student_name} (${record.guc_student_id}). `
      + `Open Financial records to ${action} of EGP ${egp(record.amount)}. Reason: ${why}`,
  }).catch(() => {}); // the request is saved even if a notification fails
  return reversalRequestState(request._id, by);
}

// ------------------------------------------------------------------------------------------------ Req 102 (reverse)

/**
 * Refund a paid charge to the wallet, or cancel an outstanding deferred charge, and revoke the extra hours.
 * Step 1 claims the record with ONE conditional update (status must still be PAID / DEFERRED), so two clicks or two
 * Coordinators can never refund the same payment twice: the second update matches nothing and gets a 409.
 * If the wallet credit then fails, the claim is undone so the record does not say "Refunded" without the money.
 */
async function reverseRecord(recordId, { reason, by }) {
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (why.length < 3) throw new HttpError(400, 'Give the reason for the refund or cancellation.');
  if (why.length > 500) throw new HttpError(400, 'The reason must be at most 500 characters.');

  const record = await FinancialRecord.findById(String(recordId)).lean();
  if (!record) throw new HttpError(404, 'Financial record not found.');
  const request = await ExtraHoursRequest.findById(record.request_id).lean();
  const eligibility = reversalEligibility(record, request);
  if (!eligibility.allowed) throw new HttpError(409, eligibility.reason);

  const refund = eligibility.action === 'REFUND';
  const newStatus = refund ? 'REFUNDED' : 'CHARGE_CANCELLED';
  const now = new Date();
  const claimed = await FinancialRecord.findOneAndUpdate(
    { _id: record._id, status: record.status, reversal: null },
    {
      $set: { status: newStatus, reversal: { type: eligibility.action, amount: record.amount, reason: why, by, at: now } },
      $push: { history: { status: newStatus, at: now, by, note: why } },
    },
    { returnDocument: 'after' }
  ).lean();
  if (!claimed) throw new HttpError(409, refund ? 'This payment has already been refunded.' : 'This deferred charge has already been cancelled.');

  let walletTransactionId = null;
  if (refund) {
    try {
      const wallet = await creditWallet(record.student_id, record.amount, {
        related_type: 'EXTRA_HOURS_REFUND', related_id: record._id,
        description: `Refund of extra hours ${record.request_number ?? record.request_id}`,
      });
      walletTransactionId = wallet.transactions[wallet.transactions.length - 1]._id;
    } catch (error) {
      await FinancialRecord.updateOne({ _id: record._id, status: newStatus },
        { $set: { status: record.status, reversal: null }, $pop: { history: 1 } });
      throw error;
    }
  }

  // Revoke the extra hours and every schedule addition that has not been processed yet.
  const revoked = request.courses.filter((c) => c.schedule_addition === 'PENDING');
  const kept = request.courses.filter((c) => c.schedule_addition === 'APPLIED');
  if (revoked.length && request.term_id) {
    await AdvisingSchedule.updateOne({ student_id: request.student_id, term_id: request.term_id },
      { $pull: { entries: { course_code: { $in: revoked.map((c) => c.course_code) } } } });
  }
  const requestStatus = refund ? 'REFUNDED' : 'CANCELLED';
  await ExtraHoursRequest.updateOne({ _id: request._id }, {
    $set: {
      status: requestStatus,
      extra_hours_active: false,
      courses: request.courses.map((c) => (c.schedule_addition === 'PENDING' ? { ...c, schedule_addition: 'REVOKED' } : c)),
    },
    $push: { history: { status: requestStatus, at: now, by, note: why } },
  });
  await FinancialRecord.updateOne({ _id: record._id }, { $set: {
    'reversal.wallet_transaction_id': walletTransactionId,
    'reversal.revoked_hours': request.total_hours,
    'reversal.revoked_courses': revoked.map((c) => c.course_code),
    'reversal.kept_courses': kept.map((c) => c.course_code),
  } });

  const label = record.request_number ?? 'your extra-hours request';
  await createNotification(record.student_id, refund
    ? `EGP ${egp(record.amount)} for ${label} was refunded to your wallet and the extra hours were revoked. Reason: ${why}`
    : `The deferred charge of EGP ${egp(record.amount)} for ${label} was removed from your next installment and the extra hours were revoked. Reason: ${why}`)
    .catch(() => {}); // a failed notification must not undo a completed refund

  return recordDetails(record._id);
}

module.exports = {
  recordPayment, recordDeferredCharge,
  studentHistory, studentReceipt, receiptOf,
  buildFilter, listRecords, filterOptions, exportCsv,
  recordDetails, reversalEligibility, reverseRecord, requestReversal, reversalRequestState,
  present, STATUS_LABEL, OPTION_LABEL, METHOD_LABEL,
};
