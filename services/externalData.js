// Reads collections that OTHER team members own (terms, Sprint 2 requests) without
// importing their models, so this code works before and after their branches are merged.
// If an owner names a collection/field differently, change it HERE only.
const mongoose = require('mongoose');

const COLLECTIONS = {
  terms: 'academic_terms', //                       Req 16-17 (academic terms)
  slotChange: 'slot_change_requests', //            Req 40-48
  extraHours: 'extra_hours_requests', //            Req 83-96
  mandatoryRemoval: 'mandatory_course_removal_requests', // Req 64-69
  exitExam: 'exit_exam_requests', //                Req 108-109
};

// Pending-request types offered in the Req 52 filter -> collection that holds them.
const PENDING_REQUEST_TYPES = {
  SLOT_CHANGE: { label: 'Slot-change request', collection: COLLECTIONS.slotChange },
  EXTRA_HOURS: { label: 'Extra-hours request', collection: COLLECTIONS.extraHours },
  MANDATORY_REMOVAL: { label: 'Mandatory-course removal', collection: COLLECTIONS.mandatoryRemoval },
  EXIT_EXAM: { label: 'Exit-exam request', collection: COLLECTIONS.exitExam },
};
const PENDING_VALUES = ['PENDING', 'Pending', 'pending'];
const APPROVED_VALUES = ['APPROVED', 'Approved', 'approved'];

const db = () => (mongoose.connection.readyState === 1 ? mongoose.connection.db : null);
const first = (doc, ...keys) => keys.map((k) => doc?.[k]).find((v) => v != null);

/** Map studentId -> [pending request types]. Missing collections simply return nothing. */
async function pendingRequestsByStudent(studentIds) {
  const result = new Map();
  if (!db()) return result;
  await Promise.all(
    Object.entries(PENDING_REQUEST_TYPES).map(async ([type, { collection }]) => {
      const ids = await db().collection(collection)
        .distinct('student_id', { student_id: { $in: studentIds }, status: { $in: PENDING_VALUES } });
      for (const id of ids) {
        const key = String(id);
        if (!result.has(key)) result.set(key, []);
        result.get(key).push(type);
      }
    })
  );
  return result;
}

/** Course codes whose mandatory status a Coordinator removed for this student (Req 69). */
async function approvedRemovalCodes(studentId) {
  if (!db()) return [];
  return db().collection(COLLECTIONS.mandatoryRemoval)
    .distinct('course_code', { student_id: studentId, status: { $in: APPROVED_VALUES } });
}

/**
 * The term advising is happening for: the term running today, else the next one to start.
 * Returns { name, advisingDeadline } or null when no term exists yet (then nothing is blocked).
 */
async function currentAdvisingTerm(now = new Date()) {
  if (!db()) return null;
  const terms = await db().collection(COLLECTIONS.terms).find({}).toArray();
  const norm = terms
    .map((t) => ({
      name: first(t, 'name', 'term_name', 'title') ||
        [first(t, 'season', 'term_season'), first(t, 'academic_year', 'year')].filter(Boolean).join(' '),
      start: new Date(first(t, 'term_start', 'start_date', 'term_start_date')),
      end: new Date(first(t, 'term_end', 'end_date', 'term_end_date')),
      advisingDeadline: first(t, 'advising_deadline', 'advisingDeadline')
        ? new Date(first(t, 'advising_deadline', 'advisingDeadline')) : null,
    }))
    .filter((t) => !Number.isNaN(t.start.getTime()));
  const running = norm.find((t) => t.start <= now && (Number.isNaN(t.end.getTime()) || now <= t.end));
  const upcoming = norm.filter((t) => t.start > now).sort((a, b) => a.start - b.start)[0];
  const term = running || upcoming;
  return term ? { name: term.name || null, advisingDeadline: term.advisingDeadline } : null;
}

module.exports = {
  COLLECTIONS,
  PENDING_REQUEST_TYPES,
  pendingRequestsByStudent,
  approvedRemovalCodes,
  currentAdvisingTerm,
};
