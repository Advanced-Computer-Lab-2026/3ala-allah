// Loads a student and enforces who may see their academic/advising data.
//   Advising Student : only their own records
//   Advisor/Coordinator : any ADVISING student
//   Administrator : only where a requirement says so (Req 59 advising information)
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `idParam` is student_profiles.student_id (= users.user_id) or "me". */
async function loadStudent(idParam, viewer) {
  const id = idParam === 'me' ? viewer._id : idParam;
  if (!UUID_RX.test(String(id))) throw new HttpError(400, 'Invalid student id');
  const [profile, user] = await Promise.all([
    StudentProfile.findById(id).lean(),
    User.findById(id).lean(),
  ]);
  if (!profile || !user || user.role !== 'STUDENT') throw new HttpError(404, 'Student not found');
  return { profile, user };
}

function assertCanView(viewer, profile, { allowAdmin = false } = {}) {
  switch (viewer.role) {
    case 'STUDENT':
      if (String(profile._id) !== String(viewer._id)) {
        throw new HttpError(403, 'You can only view your own academic information');
      }
      if (profile.student_type !== 'ADVISING') {
        throw new HttpError(403, 'This page is only available to advising students');
      }
      return;
    case 'ADVISOR':
    case 'COORDINATOR':
      if (profile.student_type !== 'ADVISING') throw new HttpError(403, 'This student is not an advising student');
      return;
    case 'ADMIN':
      if (!allowAdmin) throw new HttpError(403, 'You are not allowed to access this page');
      if (profile.student_type !== 'ADVISING') throw new HttpError(403, 'This student is not an advising student');
      return;
    default:
      throw new HttpError(403, 'You are not allowed to access this page');
  }
}

async function loadAdvisor(profile) {
  if (!profile.assigned_advisor_id) return null;
  return User.findById(profile.assigned_advisor_id).lean();
}

// Express error handler for these routes (keeps HttpError status codes).
// eslint-disable-next-line no-unused-vars
function handleErrors(err, req, res, next) {
  if (err instanceof HttpError) return res.status(err.status).json({ message: err.message });
  console.error(err);
  res.status(500).json({ message: 'Something went wrong. Please try again.' });
}

module.exports = { HttpError, UUID_RX, loadStudent, assertCanView, loadAdvisor, handleErrors };
