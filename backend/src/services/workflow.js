// The "blocking step" is DERIVED from the workflow status (Req 6/50: status is calculated, never typed in).
// Person 3 (coordinator directory) needs the same mapping - import this file instead of copying it.
const BLOCKING_STEPS = {
  'Not Started': 'Advisor must start the draft schedule',
  'Draft': 'Advisor must finish the draft and mark it ready for review',
  'Ready for Student Review': 'Waiting for the student to review the schedule',
  'Change Request Pending': 'Advisor or Coordinator must answer the slot-change request',
  'Pending Approval': 'Coordinator must approve or reject the extra-hours request',
  'Awaiting Payment Choice': 'Waiting for the student to choose how to pay',
  'Deferred to Next Installment': 'Payment deferred - schedule can be processed once confirmed',
  'Ready to Process': 'Advisor or Coordinator must process the schedule',
  'Processed': null,
  'Reopened': 'Advisor must revise the reopened schedule',
};

const blockingStepFor = (status) =>
  Object.prototype.hasOwnProperty.call(BLOCKING_STEPS, status) ? BLOCKING_STEPS[status] : null;

module.exports = { BLOCKING_STEPS, blockingStepFor };
