// Shared constants for the advisor directory and academic history features (Person 8, Req 50-56).
// No mongoose in here: the models import these lists, so tests of the pure logic run without a database.
const { ADVISING_STATUSES } = require('./workflowStatus');

const SEASONS = ['WINTER', 'SPRING', 'SUMMER'];
const SITTINGS = ['REGULAR', 'FIRST_MAKEUP', 'SECOND_MAKEUP']; // Req 55
// Req 59 reasons an advising student needs advising; Req 52 filters by them.
const ADVISING_REASONS = ['PROBATION', 'FAILED_COURSES', 'UNATTENDED_COURSES', 'UNDECLARED_MAJOR', 'TRANSFER'];
// Request types an Advisor can have waiting on a student (Sprint 2 features keep this up to date).
const PENDING_REQUEST_TYPES = ['SLOT_CHANGE', 'EXTRA_HOURS', 'MANDATORY_COURSE_REMOVAL'];
// Catalogue courses and student profiles use CS / DMET (see data/curriculum.js). UNDECLARED = no major yet.
const MAJORS = ['CS', 'DMET', 'UNDECLARED'];

// The spec says "XX-XXXX, for example 64-12345" and the example has 5 digits, so accept 4 or 5.
const GUC_STUDENT_ID_REGEX = /^\d{2}-\d{4,5}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = {
  SEASONS, SITTINGS, MAJORS, ADVISING_STATUSES, ADVISING_REASONS, PENDING_REQUEST_TYPES,
  GUC_STUDENT_ID_REGEX, UUID_REGEX,
};
