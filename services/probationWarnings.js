const SemesterStanding = require('../models/SemesterStanding');
const User = require('../models/User');

async function warnAfterSecondSemester(studentId, semester, sendWarning) {
  const recent = await SemesterStanding.find({
    student_id: studentId, semester: { $gte: semester - 2, $lte: semester },
  }).lean();
  const standing = number => recent.find(row => row.semester === number)?.standing;
  if (standing(semester) !== 'PROBATION' || standing(semester - 1) !== 'PROBATION' ||
      standing(semester - 2) === 'PROBATION' || (semester > 2 && !standing(semester - 2))) return false;
  const user = await User.findById(studentId).lean();
  if (user?.role !== 'STUDENT' || !user.guc_email.endsWith('@student.guc.edu.eg')) return false;
  const now = new Date();
  const claimed = await SemesterStanding.findOneAndUpdate({
    student_id: studentId, semester, standing: 'PROBATION', warning_sent_at: null,
    $or: [{ warning_claimed_at: null }, { warning_claimed_at: { $lt: new Date(now - 300000) } }],
  }, { $set: { warning_claimed_at: now } });
  if (!claimed) return false;
  try {
    await sendWarning({
      email: user.guc_email,
      subject: 'GUC academic probation warning',
      text: `Dear ${user.full_name},\n\nYou have remained on academic probation for two consecutive semesters. If you do not leave academic probation in the following semester, you may be subject to termination from the university. Please contact your advisor to discuss your academic plan.\n`,
    });
  } catch (error) {
    await SemesterStanding.updateOne({ _id: claimed._id, warning_claimed_at: now }, { $unset: { warning_claimed_at: 1 } });
    throw error;
  }
  await SemesterStanding.updateOne({ _id: claimed._id, warning_claimed_at: now },
    { $set: { warning_sent_at: new Date() }, $unset: { warning_claimed_at: 1 } });
  return true;
}

module.exports = { warnAfterSecondSemester };
