// Maps database documents (snake_case, as in the unified schema) to the camelCase JSON the frontend uses.
const presentAdvisor = (a) => (a ? { id: String(a._id), fullName: a.full_name, email: a.guc_email } : null);

const presentStudentCore = ({ profile, user, advisor }) => ({
  id: String(profile._id),
  studentId: profile.guc_student_id,
  fullName: user.full_name,
  email: user.guc_email,
  accountStatus: user.account_status,
  studentType: profile.student_type,
  major: profile.major,
  currentSemester: profile.current_semester,
  academicStanding: profile.academic_standing,
  advisor: presentAdvisor(advisor),
});

module.exports = { presentAdvisor, presentStudentCore };
