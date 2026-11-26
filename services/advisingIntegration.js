'use strict';
// Hooks into other people's modules, using the team's real services/models.
const AdvisingSchedule = require('../models/AdvisingSchedule');
const AcademicRecord = require('../models/AcademicRecord');
const StudentProfile = require('../models/StudentProfile');
const { createNotification } = require('./inAppNotifications');

/** In-app notification (req 5). Never lets a notification failure break the main action. */
const tryNotify = (userId, message) => (userId ? createNotification(userId, message).catch(() => null) : Promise.resolve(null));

/** Req 69: take the course out of the student's UNPROCESSED draft schedule and mark the failed/unattended records. */
async function applyApprovedRemoval(student, courseCode) {
  await AcademicRecord.updateMany(
    { student_id: student.profileId, course_code: courseCode, status: { $in: ['FAILED', 'UNATTENDED'] } },
    { $set: { removal_approved: true } }, // the team's Req 61 endpoint reads this flag
  );
  if (student.workflowStatus === 'Processed') return { draftChanged: false };
  const res = await AdvisingSchedule.updateMany({ student_id: student.profileId }, { $pull: { entries: { course_code: courseCode } } });
  return { draftChanged: (res.modifiedCount || 0) > 0 };
}

/** Keeps the Req 52 "pending request type" filter in sync. */
const setPendingRemovalFlag = (profileId, pending) => StudentProfile.updateOne(
  { _id: profileId },
  pending ? { $addToSet: { pending_request_types: 'MANDATORY_COURSE_REMOVAL' } } : { $pull: { pending_request_types: 'MANDATORY_COURSE_REMOVAL' } },
);

module.exports = { tryNotify, applyApprovedRemoval, setPendingRemovalFlag };
