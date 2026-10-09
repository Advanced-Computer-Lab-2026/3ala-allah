// Shared constants for the advisor directory + academic history features.
const SEASONS = ['WINTER', 'SPRING', 'SUMMER'];
const SITTINGS = ['REGULAR', 'FIRST_MAKEUP', 'SECOND_MAKEUP'];

// Req 6 lists the advising-student statuses (calculated, never typed in by an Advisor).
const ADVISING_STATUSES = [
  'Not Started', 'Draft', 'Ready for Student Review', 'Change Request Pending',
  'Pending Approval', 'Awaiting Payment Choice', 'Deferred to Next Installment',
  'Ready to Process', 'Processed', 'Reopened',
];

// Req 59: probation, >2 failed in a season, unattended, undeclared major, transfer.
const ADVISING_REASONS = [
  'PROBATION', 'FAILED_COURSES', 'UNATTENDED_COURSES', 'UNDECLARED_MAJOR', 'TRANSFER',
];

// Request types an Advisor can have waiting on a student (Sprint 2 will populate these).
const PENDING_REQUEST_TYPES = ['SLOT_CHANGE', 'EXTRA_HOURS', 'MANDATORY_COURSE_REMOVAL'];

const MAJORS = ['CSEN', 'DMET', 'UNDECLARED'];

// Spec says "XX-XXXX, for example 64-12345" - the example has 5 digits, so accept 4 or 5.
const GUC_STUDENT_ID_REGEX = /^\d{2}-\d{4,5}$/;

module.exports = {
  SEASONS, SITTINGS, ADVISING_STATUSES, ADVISING_REASONS,
  PENDING_REQUEST_TYPES, MAJORS, GUC_STUDENT_ID_REGEX,
};
