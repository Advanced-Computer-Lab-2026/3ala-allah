// Person 8 (Sprint 2): how the Advising Student settles an APPROVED extra-hours request.
//   Req 90  choose to pay now or add the amount to the next university installment (request stays "Awaiting Payment Choice")
//   Req 91  pay now with the wallet (balance must cover it, no split payments) or the sandbox payment gateway
//   Req 92  confirm "add it to my next installment": creates the deferred charge and activates the hours at once
//   Req 93  retry a failed or cancelled gateway payment
//
// Safety rules this file keeps:
//   * The hours and courses are applied ONLY after a successful payment (or a confirmed deferral), in activate().
//   * A payment is claimed with ONE conditional update (the payment lock), so a double click, two tabs or a wallet payment
//     racing a gateway callback can never charge twice. A lock that is older than LOCK_SECONDS is treated as dead.
//   * A deferred amount is never also charged to the wallet or the gateway: the request closes (is_open = false) the moment
//     it is settled, and every pay / defer entry point requires it to be open.
//   * Nothing here ever receives, stores or logs a card number, CVV or gateway password. The sandbox gateway page has no card
//     fields at all: a real gateway would collect them on ITS page and only report the outcome and a reference back to us.
//   * The wallet is only changed through services/walletService.js; financial records only through services/extraHoursFinance.js
//     (Person 9), called after each settlement event as their notes ask.
const { randomBytes, randomUUID } = require('node:crypto');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const StudentProfile = require('../models/StudentProfile');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const AcademicTerm = require('../models/AcademicTerm');
const Wallet = require('../models/Wallet');
const FinancialRecord = require('../models/ExtraHoursFinancialRecord');
const { HttpError } = require('./httpError');
const { debitWallet, getWalletView } = require('./walletService');
const finance = require('./extraHoursFinance');
const rules = require('./extraHoursRules');
const core = require('./extraHours');

// Workflow actions that mean the completed schedule was already with the student (Ready for Student Review or later).
const REVIEWED_ACTIONS = new Set(['SENT_FOR_STUDENT_REVIEW', 'CHANGE_REQUESTED', 'STUDENT_ACCEPTED', 'SCHEDULE_APPROVED', 'PAYMENT_DEFERRED', 'PAYMENT_CHOSEN']);

const { egp } = rules;
const { SETTLEABLE } = rules;
const { SETTLEMENT_OPTIONS, PAYMENT_METHODS } = ExtraHoursRequest;

// ------------------------------------------------------------------------------------------------------------ loading

async function loadOwned(studentId, requestId) {
  const profile = await StudentProfile.findById(studentId).lean();
  if (!profile || profile.student_type !== 'ADVISING') throw new HttpError(403, 'Extra hours are only available to Advising Students.');
  const request = await ExtraHoursRequest.findOne({ _id: String(requestId), student_id: studentId }).lean();
  if (!request) throw new HttpError(404, 'Extra-hours request not found.');
  return request;
}

const isSettleable = (r) => Boolean(r && r.is_open && SETTLEABLE.includes(r.status));

/** The 409 that explains why this request cannot be settled right now. */
function whyNot(r) {
  if (!r) return new HttpError(404, 'Extra-hours request not found.');
  const reasons = {
    PENDING_APPROVAL: 'This request is still waiting for the Coordinator\'s decision.',
    REJECTED: 'This request was rejected, so there is nothing to pay.',
    WITHDRAWN: 'This request was withdrawn, so there is nothing to pay.',
    PAID: 'This request has already been paid.',
    DEFERRED: 'This request has already been added to your next installment.',
    REFUNDED: 'This request was refunded and is closed.',
    CANCELLED: 'This request was cancelled and is closed.',
    FAILED: 'This request is closed.',
  };
  if (isSettleable(r) && r.payment_lock && Date.now() - new Date(r.payment_lock.at).getTime() < rules.LOCK_SECONDS * 1000) {
    return new HttpError(409, 'A payment for this request is being processed. Please wait a moment and refresh.');
  }
  return new HttpError(409, reasons[r.status] ?? 'This request cannot be settled.');
}

/** Req 90-93 all start here: the request must be the student's own, approved and not yet settled. */
async function loadSettleable(studentId, requestId) {
  const request = await loadOwned(studentId, requestId);
  if (!isSettleable(request)) throw whyNot(request);
  return request;
}

// ------------------------------------------------------------------------------------------------------ the payment lock

/** Takes the payment lock with one conditional update. Throws a 409 when the request is not payable or is being paid. */
async function claim(request, by, method) {
  const stale = new Date(Date.now() - rules.LOCK_SECONDS * 1000);
  const claimed = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id, student_id: request.student_id, is_open: true, status: { $in: SETTLEABLE },
      $or: [{ payment_lock: null }, { 'payment_lock.at': { $lt: stale } }],
    },
    { $set: { payment_lock: { at: new Date(), by, method } } },
    { returnDocument: 'after' },
  ).lean();
  if (!claimed) throw whyNot(await ExtraHoursRequest.findById(request._id).lean());
  return claimed;
}
const release = (id) => ExtraHoursRequest.updateOne({ _id: id }, { $set: { payment_lock: null } }).catch(() => {});

/** Creates a financial record once: a retry after a crash finds the one that already exists (unique reference). */
async function recordOnce(create, existingFilter) {
  try {
    return await create();
  } catch (error) {
    if (error.code !== 11000) throw error;
    const found = await FinancialRecord.findOne(existingFilter).lean();
    if (found) return found;
    throw error;
  }
}

// ------------------------------------------------------------------------------------------------------------ activate

/** The courses join the student's schedule for the term (when that schedule exists; Person 4 reads the rest from the request). */
async function addToSchedule(request) {
  for (const c of request.courses) {
    if (!c.offering_id || !request.term_id) continue;
    await AdvisingSchedule.updateOne(
      { student_id: request.student_id, term_id: request.term_id, 'entries.course_code': { $ne: c.course_code } },
      { $push: { entries: { offering_id: c.offering_id, course_code: c.course_code, course_name: c.course_name, slot_ids: [] } } },
    );
  }
}

/**
 * The moment the extra hours become real: status Paid / Deferred, extra_hours_active, courses marked PENDING (added,
 * not processed yet: Person 9's refund removes exactly these), the request closed, the workflow moved on.
 * One conditional update: only the first caller wins.
 */
async function activate(request, { status, option, method = null, by, installment = null, note }) {
  const at = new Date();
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    { _id: request._id, is_open: true, status: { $in: SETTLEABLE } },
    {
      $set: {
        status, settlement_option: option, payment_choice: option, payment_method: method, extra_hours_active: true, is_open: false,
        payment_lock: null, 'courses.$[].schedule_addition': 'PENDING',
        ...(installment ? { installment: { label: installment.label, due_date: installment.due_date } } : {}),
      },
      $push: { history: { status, at, by, note } },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw new HttpError(409, 'This request has already been settled.');

  await core.safely('schedule update', () => addToSchedule(updated));
  // The schedule moves on to Ready to Process / Deferred only if it had already reached the student before the extra
  // hours were requested. Otherwise (still a draft, reopened or processed) it goes back to where it was: paying for
  // extra hours must not skip the review step or turn a draft into a processable schedule.
  const settledAction = status === 'PAID' ? 'PAYMENT_CHOSEN' : 'PAYMENT_DEFERRED';
  const workflowNote = `${updated.request_number}: ${rules.STATUS_LABEL[status]}`;
  if (!updated.workflow_restore || REVIEWED_ACTIONS.has(updated.workflow_restore)) await core.moveWorkflow(updated.student_id, settledAction, by, workflowNote);
  else await core.moveWorkflow(updated.student_id, updated.workflow_restore, by, workflowNote, { restore: true });
  await core.clearPending(updated.student_id);
  const label = updated.request_number ?? 'your extra-hours request';
  await core.notify(updated.student_id, status === 'PAID'
    ? `Payment of EGP ${egp(updated.total_amount)} for ${label} succeeded. Your ${updated.total_hours} extra hours and courses are now active.`
    : `EGP ${egp(updated.total_amount)} for ${label} will be added to your ${installment?.label ?? 'next installment'}. Your ${updated.total_hours} extra hours and courses are now active.`);
  await core.notify(updated.advisor_id, `Extra-hours request ${label}: ${rules.STATUS_LABEL[status].toLowerCase()}. The extra hours are now active.`);
  return updated;
}

// ------------------------------------------------------------------------------------------------------ view (Req 88)

/** The request as the student sees it, plus what the pay panel needs (wallet balance). */
async function viewFor(studentId, requestId) {
  const request = await core.details(requestId, { role: 'STUDENT', _id: studentId });
  const [wallet, terms, ownTerm] = await Promise.all([
    getWalletView(studentId), AcademicTerm.find({}).lean(), request.term?.id ? AcademicTerm.findById(request.term.id).lean() : null,
  ]);
  const next = rules.nextInstallment(terms, new Date(), ownTerm); // shown BEFORE the student confirms (Req 92)
  return {
    ...request,
    wallet: { balance: wallet.balance, balance_egp: wallet.balance_egp, sufficient: wallet.balance >= request.total_amount },
    next_installment: next ? { label: next.label, due_date: next.due_date } : null,
  };
}

// ----------------------------------------------------------------------------------------------------- choose (Req 90)

/**
 * Req 90: the student picks Pay now or Next installment. Picking is not confirming: the request stays
 * "Awaiting Payment Choice" until a payment (Req 91) or a deferral (Req 92) is confirmed, and the pick can be changed.
 */
async function choose(studentId, requestId, option) {
  const o = String(option ?? '').toUpperCase();
  if (!SETTLEMENT_OPTIONS.includes(o)) throw new HttpError(400, 'Choose "pay now" or "add to my next installment".', { errors: { allowed: SETTLEMENT_OPTIONS } });
  const request = await loadSettleable(studentId, requestId);
  const updated = await ExtraHoursRequest.updateOne({ _id: request._id, is_open: true, status: { $in: SETTLEABLE } }, { $set: { payment_choice: o } });
  if (!updated.matchedCount) throw whyNot(await ExtraHoursRequest.findById(request._id).lean());
  return viewFor(studentId, request._id);
}

// ------------------------------------------------------------------------------------------------------- wallet (Req 91)

const findWalletDebit = (studentId, requestId) => Wallet.findOne({
  student_id: studentId, transactions: { $elemMatch: { type: 'DEBIT', related_type: 'EXTRA_HOURS_PAYMENT', related_id: requestId } },
}).lean().then((w) => w?.transactions.find((t) => t.type === 'DEBIT' && t.related_type === 'EXTRA_HOURS_PAYMENT' && t.related_id === requestId) ?? null);

/**
 * Req 91, wallet: the whole amount comes out of the wallet or nothing happens (split payments are not required).
 * If an earlier attempt already took the money but crashed before finishing, that debit is reused, never repeated.
 */
async function payWithWallet(studentId, requestId) {
  const request = await loadSettleable(studentId, requestId);
  const locked = await claim(request, studentId, 'WALLET');
  try {
    let transactionId = (await findWalletDebit(studentId, locked._id))?._id;
    if (!transactionId) {
      const wallet = await getWalletView(studentId);
      if (wallet.balance < locked.total_amount) {
        throw new HttpError(409, `Your wallet balance (EGP ${wallet.balance_egp}) is lower than the amount due (EGP ${egp(locked.total_amount)}). Pay through the payment gateway or add the amount to your next installment instead.`,
          { errors: { balance_egp: wallet.balance_egp, due_egp: egp(locked.total_amount) } });
      }
      const after = await debitWallet(studentId, locked.total_amount, {
        related_type: 'EXTRA_HOURS_PAYMENT', related_id: locked._id, description: `Extra hours ${locked.request_number}`,
      });
      transactionId = after.transactions[after.transactions.length - 1]._id;
    }
    await recordOnce(
      () => finance.recordPayment({ requestId: locked._id, method: 'WALLET', transactionReference: transactionId, by: studentId }),
      { transaction_reference: transactionId },
    );
    await activate(locked, { status: 'PAID', option: 'PAY_NOW', method: 'WALLET', by: studentId, note: `Paid from the wallet (${transactionId})` });
  } catch (error) {
    await release(locked._id);
    throw error;
  }
  return viewFor(studentId, requestId);
}

// ---------------------------------------------------------------------------------------------- sandbox gateway (Req 91, 93)

const sessionView = (request, s) => ({
  session_id: s.session_id, reference: s.reference, amount_egp: egp(request.total_amount), request_number: request.request_number,
  checkout_path: `/gateway/${request._id}/${s.session_id}`,
  expires_at: new Date(new Date(s.created_at).getTime() + rules.GATEWAY_SESSION_MINUTES * 60_000),
});
const isLive = (s) => s.status === 'OPEN' && Date.now() - new Date(s.created_at).getTime() < rules.GATEWAY_SESSION_MINUTES * 60_000;

/**
 * Req 91 (gateway) and Req 93 (retry): opens a payment session at the sandbox gateway and returns where to send the student.
 * A live session is reused, so double clicks do not pile up sessions. `retry` only works after a failed / cancelled attempt.
 */
async function startGateway(studentId, requestId, { retry = false } = {}) {
  const request = await loadSettleable(studentId, requestId);
  if (retry && !['FAILED', 'CANCELLED'].includes(request.status)) {
    throw new HttpError(409, 'Only a failed or cancelled gateway payment can be retried.');
  }
  const live = (request.gateway_sessions || []).find(isLive);
  if (live) return sessionView(request, live);

  const session = { session_id: randomUUID(), reference: `gw_sbx_${randomBytes(6).toString('hex')}`, status: 'OPEN', created_at: new Date() };
  const cutoff = new Date(Date.now() - rules.GATEWAY_SESSION_MINUTES * 60_000);
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id, student_id: studentId, is_open: true, status: { $in: SETTLEABLE },
      gateway_sessions: { $not: { $elemMatch: { status: 'OPEN', created_at: { $gt: cutoff } } } },
    },
    { $push: { gateway_sessions: session }, $set: { payment_choice: 'PAY_NOW' } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) { // another click opened one a moment ago, or the request was settled meanwhile
    const fresh = await ExtraHoursRequest.findById(request._id).lean();
    const other = (fresh?.gateway_sessions || []).find(isLive);
    if (isSettleable(fresh) && other) return sessionView(fresh, other);
    throw whyNot(fresh);
  }
  return sessionView(updated, session);
}

const OUTCOMES = { SUCCESS: 'SUCCEEDED', DECLINED: 'DECLINED', CANCELLED: 'CANCELLED', CANCEL: 'CANCELLED' };

const flipSession = (requestId, sessionId, status, failureReason = null) => ExtraHoursRequest.findOneAndUpdate(
  { _id: requestId, gateway_sessions: { $elemMatch: { session_id: sessionId, status: 'OPEN' } } },
  { $set: { 'gateway_sessions.$.status': status, 'gateway_sessions.$.completed_at': new Date(), 'gateway_sessions.$.failure_reason': failureReason } },
  { returnDocument: 'after' },
).lean();

/**
 * The gateway reports back: SUCCESS, DECLINED or CANCELLED. Only the first report for a session counts.
 * SUCCESS pays the request (hours applied); DECLINED / CANCELLED leave it payable and allow Req 93's retry.
 * In this SANDBOX the report comes from the student's own browser through the simulated gateway page. A real gateway would
 * call a signed webhook instead; that is the only thing to replace when going live.
 */
async function completeGateway(studentId, requestId, sessionId, outcome) {
  const result = OUTCOMES[String(outcome ?? '').toUpperCase()];
  if (!result) throw new HttpError(400, 'The gateway outcome must be SUCCESS, DECLINED or CANCELLED.', { errors: { allowed: Object.keys(OUTCOMES) } });
  const request = await loadOwned(studentId, requestId);
  const session = (request.gateway_sessions || []).find((s) => s.session_id === sessionId);
  if (!session) throw new HttpError(404, 'Payment session not found.');
  const resume = session.status === 'SUCCEEDED' && result === 'SUCCEEDED' && isSettleable(request); // reported earlier, not applied yet
  if (session.status !== 'OPEN' && !resume) throw new HttpError(409, 'This payment session has already been completed.');
  if (session.status === 'OPEN' && !isLive(session)) throw new HttpError(409, 'This payment session expired. Please start the payment again.');
  if (!isSettleable(request)) throw whyNot(request);

  if (result === 'SUCCEEDED') {
    const locked = await claim(request, studentId, 'GATEWAY');
    try {
      if (!resume && !(await flipSession(request._id, sessionId, 'SUCCEEDED'))) throw new HttpError(409, 'This payment session has already been completed.');
      await recordOnce(
        () => finance.recordPayment({ requestId: request._id, method: 'GATEWAY', transactionReference: session.reference, by: studentId }),
        { transaction_reference: session.reference },
      );
      await activate(locked, { status: 'PAID', option: 'PAY_NOW', method: 'GATEWAY', by: studentId, note: `Paid through the payment gateway (${session.reference})` });
    } catch (error) {
      await release(request._id);
      throw error;
    }
    return viewFor(studentId, requestId);
  }

  // DECLINED or CANCELLED: nothing is charged; the attempt is recorded so the history and the financial records are complete.
  const reason = result === 'DECLINED' ? 'The payment was declined by the gateway.' : 'The payment was cancelled on the gateway page.';
  if (!(await flipSession(request._id, sessionId, result, reason))) throw new HttpError(409, 'This payment session has already been completed.');
  const status = result === 'DECLINED' ? 'FAILED' : 'CANCELLED';
  await finance.recordPayment({ requestId: request._id, method: 'GATEWAY', transactionReference: session.reference, status, failureReason: reason, by: studentId });
  await ExtraHoursRequest.updateOne(
    { _id: request._id, is_open: true, status: { $in: SETTLEABLE } },
    {
      $set: { status, settlement_option: 'PAY_NOW', payment_choice: 'PAY_NOW', payment_method: 'GATEWAY' },
      $push: { history: { status, at: new Date(), by: studentId, note: `${reason} (${session.reference})` } },
    },
  );
  await core.notify(studentId, `The gateway payment for ${request.request_number} ${result === 'DECLINED' ? 'failed' : 'was cancelled'}. Nothing was charged. You can retry, pay with your wallet or add the amount to your next installment.`);
  return viewFor(studentId, requestId);
}

// --------------------------------------------------------------------------------------------------- deferral (Req 92)

/**
 * Req 92: the student confirms that the amount is added to their next university installment. This creates the outstanding
 * deferred charge (Person 9's record, linked to that installment) and activates the hours straight away. The wallet and the
 * gateway are not touched.
 */
async function confirmDeferral(studentId, requestId, { confirm } = {}) {
  if (confirm !== true) throw new HttpError(400, 'Confirm that the amount will be added to your next installment.', { errors: { confirm: 'Confirmation is required.' } });
  const request = await loadSettleable(studentId, requestId);
  const locked = await claim(request, studentId, 'DEFERRAL');
  try {
    const [terms, ownTerm] = await Promise.all([AcademicTerm.find({}).lean(), request.term_id ? AcademicTerm.findById(request.term_id).lean() : null]);
    const installment = rules.nextInstallment(terms, new Date(), ownTerm);
    if (!installment) throw new HttpError(409, 'No university installment is available to add this amount to. Please contact the Coordinator.');
    const record = await FinancialRecord.findOne({ request_id: locked._id, settlement_option: 'NEXT_INSTALLMENT', status: 'DEFERRED' }).lean() // an earlier crashed attempt
      ?? await finance.recordDeferredCharge({ requestId: locked._id, installment: { label: installment.label, due_date: installment.due_date }, by: studentId });
    await activate(locked, {
      status: 'DEFERRED', option: 'NEXT_INSTALLMENT', method: null, by: studentId, installment,
      note: `Added to the ${installment.label} (${record.deferred_charge_reference})`,
    });
  } catch (error) {
    await release(locked._id);
    throw error;
  }
  return viewFor(studentId, requestId);
}

module.exports = { SETTLEMENT_OPTIONS, PAYMENT_METHODS, viewFor, choose, payWithWallet, startGateway, completeGateway, confirmDeferral };
