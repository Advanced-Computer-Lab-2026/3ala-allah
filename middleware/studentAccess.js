// Who may open which student's advising / academic data (Req 53-56), for routes that have `:studentRef`.
//   ADVISOR, COORDINATOR -> any ADVISING student
//   STUDENT              -> only themselves, and only an Advising Student (use "me" or their own id)
//   everybody else       -> 403
// `:studentRef` may be the student's id (UUID), their GUC student ID (64-12345) or "me".
// Attaches req.target = { profile, user, advisor } for the controllers. Run it after `protect`.
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const { HttpError } = require('../services/httpError');
const { GUC_STUDENT_ID_REGEX, UUID_REGEX } = require('../services/academicConfig');

async function findProfile(ref, currentUserId) {
  if (ref === 'me') return StudentProfile.findById(currentUserId).lean();
  if (UUID_REGEX.test(ref)) return StudentProfile.findById(ref).lean();
  if (GUC_STUDENT_ID_REGEX.test(ref)) return StudentProfile.findOne({ guc_student_id: ref }).lean();
  throw new HttpError(400, 'Use a student id, a GUC student ID such as 64-12345, or "me".');
}

async function resolveStudent(req, res, next) {
  const { role, _id: userId } = req.user;
  const ref = req.params.studentRef;

  if (role === 'STUDENT') {
    const own = await StudentProfile.findById(userId).lean();
    if (!own || own.student_type !== 'ADVISING') {
      throw new HttpError(403, 'Only advising students can view an academic record.');
    }
    const isOwn = ref === 'me' || ref === own._id || ref === own.guc_student_id;
    if (!isOwn) throw new HttpError(403, 'You can only view your own academic record.');
  } else if (!['ADVISOR', 'COORDINATOR'].includes(role)) {
    throw new HttpError(403, 'You do not have permission to view student academic records.');
  }

  const profile = await findProfile(ref, userId);
  if (!profile || profile.student_type !== 'ADVISING') {
    throw new HttpError(404, 'No advising student was found with that reference.');
  }
  const [user, advisor] = await Promise.all([
    User.findById(profile._id).lean(),
    profile.assigned_advisor_id ? User.findById(profile.assigned_advisor_id).lean() : null,
  ]);
  if (!user) throw new HttpError(404, 'No advising student was found with that reference.');

  req.target = { profile, user, advisor };
  next();
}

module.exports = { resolveStudent, findProfile };
