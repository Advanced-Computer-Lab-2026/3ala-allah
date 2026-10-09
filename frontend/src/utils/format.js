export const SEASON = { WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer' };
export const SITTING = { REGULAR: 'Regular', FIRST_MAKEUP: 'First makeup', SECOND_MAKEUP: 'Second makeup' };
export const REASON = {
  PROBATION: 'Probation',
  FAILED_COURSES: 'More than two failed courses',
  UNATTENDED_COURSES: 'Unattended courses',
  UNDECLARED_MAJOR: 'Undeclared major',
  TRANSFER: 'Transfer',
};
export const REQUEST_TYPE = {
  SLOT_CHANGE: 'Slot change',
  EXTRA_HOURS: 'Extra hours',
  MANDATORY_COURSE_REMOVAL: 'Mandatory-course removal',
};
export const REMAINING_REASON = { NOT_TAKEN: 'Not taken yet', FAILED: 'Failed', UNATTENDED: 'Unattended' };

export const formatDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
