// Person 5 (Sprint 2): finalising an advising student's schedule.
//   Req 81  process a valid advising schedule
//   Req 82  reopen a processed advising schedule, with a reason
// Same advising_schedules document as the draft (services/draftSchedules.js, INTEGRATION-DRAFTS.md). The workflow status
// moves only through recordWorkflowAction, which also writes the schedule-activity history row (Req 123, P6) and tells
// the student (in-app). Both actions run inside ONE scheduling transaction together with a version bump of the schedule,
// so the action, its history row and its notification are all saved, or none are; and an edit of the draft at the same
// moment conflicts instead of slipping past the checks.
const AdvisingSchedule = require('../models/AdvisingSchedule');
const ScheduleRequest = require('../models/ScheduleRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const MandatoryRemovalRequest = require('../models/MandatoryRemovalRequest');
const { HttpError } = require('./httpError');
const { withSchedulingTransaction } = require('./schedulingTransaction');
const { recordWorkflowAction } = require('./workflowStatus');
const drafts = require('./draftSchedules');

// Req 81: a schedule can be processed once the student has it (Ready for Student Review) and nothing is waiting:
//   Ready for Student Review       no extra hours were asked for
//   Ready to Process               extra hours approved and paid
//   Deferred to Next Installment   extra hours approved, payment deferred (a settled choice)
const PROCESSABLE = ['Ready for Student Review', 'Ready to Process', 'Deferred to Next Installment'];
const WHY_NOT = {
  'Not Started': 'There is no completed schedule yet.',
  Draft: 'The schedule is still a draft. Mark it Ready for Student Review first.',
  Reopened: 'The schedule was reopened. Complete it and mark it Ready for Student Review first.',
  'Change Request Pending': 'A slot-change request is waiting for a decision.',
  'Pending Approval': 'An extra-hours request is waiting for the Coordinator\'s approval.',
  'Awaiting Payment Choice': 'The student has not chosen how to pay for approved extra hours yet.',
  Processed: 'The schedule is already processed.',
};
const MAX_REASON = 500;

/** Everything that stops processing right now, as plain sentences. Empty = it can be processed. */
async function processBlockers(ctx) {
  const blockers = [];
  if (!ctx.schedule) return [`There is no schedule for ${ctx.term.name}.`];
  if (!PROCESSABLE.includes(ctx.status)) blockers.push(WHY_NOT[ctx.status] ?? `The schedule is "${ctx.status}".`);

  // The data, not only the status: a request can be waiting even when the status moved on.
  const studentId = ctx.profile._id;
  const [slotChanges, extraHours, removals] = await Promise.all([
    ScheduleRequest.countDocuments({ kind: 'SLOT_CHANGE', student_id: studentId, status: 'Pending' }),
    ExtraHoursRequest.find({ student_id: studentId, term_id: ctx.term._id, status: { $in: ['PENDING_APPROVAL', 'AWAITING_PAYMENT_CHOICE'] } })
      .select('status request_number').lean(),
    MandatoryRemovalRequest.countDocuments({ studentId, status: 'Pending' }),
  ]);
  if (slotChanges) blockers.push(`${slotChanges} slot-change request${slotChanges === 1 ? ' is' : 's are'} Pending. Approve or reject ${slotChanges === 1 ? 'it' : 'them'} first.`);
  for (const r of extraHours) {
    blockers.push(r.status === 'PENDING_APPROVAL'
      ? `Extra-hours request ${r.request_number ?? ''} is waiting for the Coordinator's approval.`.replace('  ', ' ')
      : `Extra-hours request ${r.request_number ?? ''} is approved but the student has not chosen how to pay.`.replace('  ', ' '));
  }
  if (removals) blockers.push(`${removals} mandatory-course removal request${removals === 1 ? ' is' : 's are'} waiting for a decision.`);

  const issues = drafts.issuesOf(ctx).filter((i) => i.blocking);
  if (issues.length) blockers.push(`${issues.length} blocking validation issue${issues.length === 1 ? '' : 's'}: ${issues.map((i) => i.message).join(' ')}`);
  return [...new Set(blockers)];
}

/** What the Draft schedule tab needs to show the Process / Reopen actions. */
async function finalState({ studentRef, termId, viewer }) {
  const ctx = await drafts.loadContext(studentRef, termId);
  const blockers = await processBlockers(ctx);
  const canChange = viewer ? drafts.canEdit(viewer, ctx.profile) : true; // a non-assigned Advisor only looks
  return {
    workflow_status: ctx.status,
    has_schedule: Boolean(ctx.schedule),
    can_change: canChange,
    can_process: canChange && Boolean(ctx.schedule) && blockers.length === 0,
    process_blockers: blockers,
    can_reopen: canChange && Boolean(ctx.schedule) && ctx.status === 'Processed',
  };
}

/**
 * Inside the transaction: the schedule must be the version that was checked, then its version goes up (so a draft
 * edit at the same moment fails with 409), then the workflow action is recorded with its history row.
 */
async function transition(ctx, viewer, actionType, note, version) {
  drafts.checkVersion(ctx.schedule, version);
  await withSchedulingTransaction(async () => {
    const current = await AdvisingSchedule.findById(ctx.schedule._id).lean();
    if (!current || (current.version ?? 0) !== (ctx.schedule.version ?? 0)) {
      throw new HttpError(409, 'The schedule was changed by someone else a moment ago. Reload it and try again.');
    }
    await drafts.writeDraft(current, { $set: {} }, viewer._id);
    await recordWorkflowAction(ctx.profile._id, actionType, viewer._id, note, { scheduleId: ctx.schedule._id });
  });
}

/**
 * Req 81: process a valid advising schedule. Blocked while a slot-change request is Pending, an extra-hours approval
 * or payment choice (or a mandatory-course removal) is unresolved, or any blocking validation issue remains.
 * Afterwards the student can view and download the final schedule, and can no longer send a slot-change request
 * (that needs Ready for Student Review).
 */
async function processSchedule({ studentRef, termId, body = {}, viewer }) {
  const ctx = await drafts.loadContext(studentRef, termId);
  drafts.assertCanEdit(viewer, ctx.profile);
  if (!ctx.schedule) throw new HttpError(404, `There is no schedule for ${ctx.term.name} yet.`);
  const blockers = await processBlockers(ctx);
  if (blockers.length) throw new HttpError(409, `The schedule cannot be processed yet. ${blockers[0]}`, { errors: { blockers } });

  // No note: the history's Reason column is for reopening only (Req 123).
  await transition(ctx, viewer, 'SCHEDULE_PROCESSED', '', body.version);
  return drafts.getDraft({ studentRef: ctx.profile._id, termId: ctx.term._id });
}

/**
 * Req 82: reopen a processed schedule. A reason is required. The status becomes Reopened (a draft again): the
 * schedule can be edited, the student cannot see it until it is completed, validated and marked Ready for Student
 * Review again, and it has to be processed again afterwards.
 */
async function reopenSchedule({ studentRef, termId, body = {}, viewer }) {
  const reason = String(body.reason ?? '').trim();
  if (!reason) throw new HttpError(400, 'Give a reason for reopening the schedule.', { errors: { reason: 'A reason is required.' } });
  if (reason.length > MAX_REASON) throw new HttpError(400, `The reason can be at most ${MAX_REASON} characters.`, { errors: { reason: 'Too long.' } });

  const ctx = await drafts.loadContext(studentRef, termId);
  drafts.assertCanEdit(viewer, ctx.profile);
  if (!ctx.schedule) throw new HttpError(404, `There is no schedule for ${ctx.term.name} yet.`);
  if (ctx.status !== 'Processed') throw new HttpError(409, `Only a processed schedule can be reopened. This one is "${ctx.status}".`);

  await transition(ctx, viewer, 'SCHEDULE_REOPENED', reason, body.version);
  return drafts.getDraft({ studentRef: ctx.profile._id, termId: ctx.term._id });
}

module.exports = { PROCESSABLE, processBlockers, finalState, processSchedule, reopenSchedule };
