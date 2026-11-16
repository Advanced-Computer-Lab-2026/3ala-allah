// Req 119: in-app notifications (Req 5) for an Advisor.
//   notifyAdvisorAssigned      an advising student was assigned (or reassigned) to them        <- Req 14
//   notifyAdvisorOfSlotChange  one of their assigned students submitted or withdrew a          <- Req 40, 42
//                              slot-change request
// The Advisor reads them on the Notifications page (GET /api/notifications).
//
// Both helpers only report: they never throw, so a notification problem cannot undo the assignment or the
// student's request. They return the created notification, or null when nobody had to be told.
//
// Use from the slot-change submit and withdraw handlers, after the request is saved:
//   const { notifyAdvisorOfSlotChange } = require('../services/advisorNotifications');
//   await notifyAdvisorOfSlotChange({ studentId, event: 'SUBMITTED', courseCode: 'CSEN 301', componentType: 'TUTORIAL' });
//   await notifyAdvisorOfSlotChange({ studentId, event: 'WITHDRAWN', courseCode: 'CSEN 301', componentType: 'TUTORIAL' });
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const { createNotification } = require('./inAppNotifications');

const SLOT_CHANGE_EVENTS = ['SUBMITTED', 'WITHDRAWN'];
const COMPONENT_WORD = { LECTURE: 'lecture', TUTORIAL: 'tutorial', LAB: 'lab' };

async function studentLabel(profile) {
  const user = await User.findById(profile._id).select('full_name').lean();
  return `${user?.full_name ?? 'A student'} (${profile.guc_student_id})`;
}

const report = (what) => (error) => { console.error(`Advisor notification failed (${what}):`, error.message); return null; };

/**
 * Tells `advisorId` that the advising student `studentId` is now assigned to them.
 * `reassigned` = the student had another Advisor before.
 */
async function notifyAdvisorAssigned({ advisorId, studentId, reassigned = false }) {
  try {
    const profile = await StudentProfile.findById(String(studentId)).select('guc_student_id major current_semester student_type').lean();
    if (!advisorId || !profile || profile.student_type !== 'ADVISING') return null;
    const cohort = [profile.major, profile.current_semester && `semester ${profile.current_semester}`].filter(Boolean).join(', ');
    return await createNotification(String(advisorId),
      `You were assigned a new advising student: ${await studentLabel(profile)}${cohort ? `, ${cohort}` : ''}.`
      + (reassigned ? ' The student was reassigned to you from another Advisor.' : ''));
  } catch (error) { return report('student assigned')(error); }
}

/**
 * Tells the student's CURRENT Advisor that the student submitted or withdrew a slot-change request.
 * Nobody is notified when the student has no Advisor or is not an Advising Student.
 * `courseCode`, `componentType` (LECTURE | TUTORIAL | LAB) and `requestNumber` are optional details.
 */
async function notifyAdvisorOfSlotChange({ studentId, event, courseCode, componentType, requestNumber } = {}) {
  try {
    const kind = String(event ?? '').toUpperCase();
    if (!SLOT_CHANGE_EVENTS.includes(kind)) throw new Error(`Unknown slot-change event "${event}"`);
    const profile = await StudentProfile.findById(String(studentId)).select('guc_student_id student_type assigned_advisor_id').lean();
    if (!profile || profile.student_type !== 'ADVISING' || !profile.assigned_advisor_id) return null;
    const lesson = [courseCode, COMPONENT_WORD[String(componentType ?? '').toUpperCase()]].filter(Boolean).join(' ');
    const about = `${lesson ? ` for the ${lesson}` : ''}${requestNumber ? ` (${requestNumber})` : ''}`;
    const who = await studentLabel(profile);
    return await createNotification(profile.assigned_advisor_id, kind === 'SUBMITTED'
      ? `${who} submitted a slot-change request${about}. Open Slot changes to review it.`
      : `${who} withdrew their slot-change request${about}. No action is needed.`);
  } catch (error) { return report('slot change')(error); }
}

module.exports = { SLOT_CHANGE_EVENTS, notifyAdvisorAssigned, notifyAdvisorOfSlotChange };
