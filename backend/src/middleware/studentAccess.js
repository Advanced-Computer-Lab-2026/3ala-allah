// Who may see which student's academic data (Req 53/54/55/56):
//   ADVISOR, COORDINATOR  -> any ADVISING student
//   STUDENT (ADVISING)    -> only themselves   (use 'me' or their own id)
//   everybody else        -> 403
// Attaches req.target = { profile, user, advisor } for the controllers.
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { GUC_STUDENT_ID_REGEX } = require('../config/academic');

const OBJECT_ID = /^[a-f\d]{24}$/i;

const findProfile = async (ref, currentUserId) => {
  if (ref === 'me') return StudentProfile.findById(currentUserId).lean();
  if (OBJECT_ID.test(ref)) return StudentProfile.findById(ref).lean();
  if (GUC_STUDENT_ID_REGEX.test(ref)) return StudentProfile.findOne({ guc_student_id: ref }).lean();
  throw new ApiError(400, 'Use a student id, a GUC student ID such as 64-12345, or "me".');
};

const resolveStudent = asyncHandler(async (req, res, next) => {
  const { role, id: userId } = req.user;
  const ref = req.params.studentRef;

  if (role === 'STUDENT') {
    const own = await StudentProfile.findById(userId).lean();
    if (!own || own.student_type !== 'ADVISING') {
      throw new ApiError(403, 'Only advising students can view an academic record.');
    }
    const asked = ref === 'me' ? String(own._id) : OBJECT_ID.test(ref) ? ref : ref === own.guc_student_id ? String(own._id) : null;
    if (asked !== String(own._id)) throw new ApiError(403, 'You can only view your own academic record.');
  } else if (!['ADVISOR', 'COORDINATOR'].includes(role)) {
    throw new ApiError(403, 'You do not have permission to view student academic records.');
  }

  const profile = await findProfile(ref, userId);
  if (!profile || profile.student_type !== 'ADVISING') throw new ApiError(404, 'No advising student was found with that reference.');

  const [user, advisor] = await Promise.all([
    User.findById(profile._id).lean(),
    profile.assigned_advisor_id ? User.findById(profile.assigned_advisor_id).lean() : null,
  ]);
  if (!user) throw new ApiError(404, 'No advising student was found with that reference.');

  req.target = { profile, user, advisor };
  next();
});

module.exports = { resolveStudent, findProfile };
