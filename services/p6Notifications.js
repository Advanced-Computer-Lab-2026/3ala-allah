// P6 integration contract for new producer modules. Existing producers retain their notifications.
const { notifyOnce } = require('./inAppNotifications');
const { HttpError } = require('./httpError');
const STUDENT_EVENTS = {
  SWAP_OPEN: 'NORMAL', SWAP_COMPLETED: 'NORMAL', SCHEDULE_REVIEW: 'ADVISING',
  SLOT_CHANGE_DECISION: 'ADVISING', SCHEDULE_PROCESSED: 'ADVISING', SCHEDULE_REOPENED: 'ADVISING',
  EXTRA_HOURS_DECISION: 'ADVISING', PAYMENT: 'ADVISING', DEFERRED_CHARGE: 'ADVISING', REFUND: 'ADVISING',
  GRADUATION_DECISION: 'ADVISING', EXIT_EXAM_DECISION: 'ADVISING',
};
const COORDINATOR_EVENTS = ['GRADUATION_SUBMITTED','EXIT_EXAM_REQUESTED','REMOVAL_REQUESTED','EXTRA_HOURS_REQUESTED','FINANCIAL_REVERSAL_REQUESTED'];
async function notifyStudentEvent({ type, studentId, eventId, message }) {
  if (!STUDENT_EVENTS[type] || !eventId || !message?.trim() || message.length > 1000) throw new HttpError(400, 'A supported event, stable event ID and message are required.');
  const p = await require('../models/StudentProfile').findById(studentId).lean();
  if (p?.student_type !== STUDENT_EVENTS[type]) return null;
  if (!await require('../models/User').exists({ _id: studentId, role:'STUDENT', account_status:'ACTIVE' })) return null;
  return notifyOnce(studentId, message, `${type}:${eventId}`);
}
async function notifyCoordinatorEvent({ type, eventId, message }) {
  if (!COORDINATOR_EVENTS.includes(type) || !eventId || !message?.trim() || message.length > 1000) throw new HttpError(400, 'A supported coordinator event, stable event ID and message are required.');
  const users = await require('../models/User').find({ role:'COORDINATOR', account_status:'ACTIVE' }).lean();
  for (const u of users) await notifyOnce(u._id, message, `${type}:${eventId}`);
}
module.exports = { notifyStudentEvent, notifyCoordinatorEvent };
