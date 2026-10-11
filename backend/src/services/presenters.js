// Maps snake_case database documents (as agreed in the unified schema) to the camelCase JSON the frontend uses.
const { blockingStepFor } = require('./workflow');

const lastUpdate = (p) => p.workflow_updated_at || p.updated_at || null;

const presentAdvisor = (a) => (a ? { id: String(a._id), fullName: a.full_name, email: a.guc_email } : null);

const presentDirectoryRow = (row) => ({
  id: String(row._id),
  studentId: row.guc_student_id,
  fullName: row.user.full_name,
  email: row.user.guc_email,
  accountStatus: row.user.account_status,
  major: row.major,
  currentSemester: row.current_semester,
  academicStanding: row.academic_standing,
  advisor: presentAdvisor(row.advisor),
  workflowStatus: row.workflow_status,
  blockingStep: blockingStepFor(row.workflow_status),
  advisingReasons: row.advising_reasons || [],
  pendingRequestTypes: row.pending_request_types || [],
  lastUpdate: lastUpdate(row),
});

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

module.exports = { presentDirectoryRow, presentStudentCore, presentAdvisor, lastUpdate };
