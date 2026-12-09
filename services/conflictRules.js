// Sprint 3, Feature 5: the pure rules of a one-time conflict request (unit tested in tests/conflictRules.unit.test.js).
// Dates are plain "YYYY-MM-DD" strings for the one class session, so no time zone can move them to another day.

// The GUC teaching week starts on Saturday. JavaScript's getUTCDay(): 0 = Sunday ... 6 = Saturday.
const WEEK = ['SATURDAY', 'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'];
const JS_DAY = { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, SATURDAY: 6 };

const MAX_EVIDENCE_BYTES = 2 * 1024 * 1024; // 2 MB
const EVIDENCE_TYPES = {
  'application/pdf': (b) => b.subarray(0, 4).toString('latin1') === '%PDF',
  'image/png': (b) => b.length > 8 && b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG',
  'image/jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
};

/** "2026-03-15" -> a Date at UTC midnight, or null when it is not a real calendar date. */
function parseDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : d;
}
const toDay = (date) => date.toISOString().slice(0, 10);
/** Today as "YYYY-MM-DD" in Cairo, where the university is. */
const todayInCairo = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now);

const weekdayOf = (day) => Object.keys(JS_DAY).find((k) => JS_DAY[k] === parseDay(day)?.getUTCDay()) ?? 'FRIDAY';

/** The date of `targetDay` in the same Saturday-to-Thursday teaching week as `date`. */
function sameWeekDate(date, targetDay) {
  const d = parseDay(date);
  const from = WEEK.indexOf(weekdayOf(date));
  const to = WEEK.indexOf(targetDay);
  if (!d || from < 0 || to < 0) return null;
  return toDay(new Date(d.getTime() + (to - from) * 86400e3));
}

const minutes = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const overlaps = (a, b) => a.day === b.day && minutes(a.start_time) < minutes(b.end_time) && minutes(b.start_time) < minutes(a.end_time);

/**
 * Checks the session date: a real date, on the class's weekday, during the term's teaching period, not in the past.
 * Returns an error message or null.
 */
function checkSessionDate(date, slot, term, today = todayInCairo()) {
  const d = parseDay(date);
  if (!d) return 'Choose a valid date.';
  if (weekdayOf(date) !== slot.day) {
    return `This class is on ${slot.day.charAt(0)}${slot.day.slice(1).toLowerCase()}s. Choose a date on that day.`;
  }
  if (date < today) return 'The date has already passed.';
  if (term) {
    if (date < toDay(new Date(term.teaching_start)) || date > toDay(new Date(term.teaching_end))) {
      return 'The date must be within this term\'s teaching period.';
    }
  }
  return null;
}

/**
 * The other groups of the same course and class type the student could attend instead, in the same week:
 * not the student's own group, not at the same time as the missed class, not clashing with any of the student's
 * other classes, not in the past.
 */
function alternativeGroups({ offering, slot, date, mySlots, today = todayInCairo() }) {
  const others = mySlots.filter((s) => s.slot_id !== slot.slot_id);
  return (offering.groups || [])
    .filter((g) => g.type === slot.type && g._id !== slot.slot_id)
    .map((g) => ({
      slot_id: g._id, type: g.type, group_number: g.group_number, day: g.day, start_time: g.start_time,
      end_time: g.end_time, room: g.room, date: sameWeekDate(date, g.day),
      seats_left: Math.max(0, (g.max_capacity ?? 0) - (g.assigned_count ?? 0)),
    }))
    // A group at the same time as the missed class would clash with the same conflict, so it is no help.
    .filter((g) => g.date && g.date >= today && !overlaps(slot, g) && !others.some((s) => overlaps(s, g)))
    .sort((a, b) => a.date.localeCompare(b.date) || minutes(a.start_time) - minutes(b.start_time));
}

/** Decodes and checks an uploaded proof file. Returns { file } or { error }. */
function readEvidence(evidence) {
  if (!evidence || typeof evidence !== 'object') return { error: 'Attach proof of the conflict (a PDF, PNG or JPG file).' };
  const { file_name: name, mime_type: mime, data_base64: data } = evidence;
  if (!EVIDENCE_TYPES[mime]) return { error: 'The proof must be a PDF, PNG or JPG file.' };
  if (typeof data !== 'string' || !data.length) return { error: 'The proof file is empty.' };
  if (data.length > Math.ceil(MAX_EVIDENCE_BYTES / 3) * 4 + 4) return { error: 'The proof file must be 2 MB or smaller.' };
  const buffer = Buffer.from(data, 'base64');
  if (!buffer.length) return { error: 'The proof file is empty.' };
  if (buffer.length > MAX_EVIDENCE_BYTES) return { error: 'The proof file must be 2 MB or smaller.' };
  if (!EVIDENCE_TYPES[mime](buffer)) return { error: 'The file does not look like the type it claims to be.' };
  const safeName = String(name || 'proof').replace(/[^\w.\- ]+/g, '_').slice(0, 100) || 'proof';
  return { file: { file_name: safeName, mime_type: mime, size_bytes: buffer.length, buffer } };
}

module.exports = {
  WEEK, MAX_EVIDENCE_BYTES, EVIDENCE_TYPES, parseDay, todayInCairo, weekdayOf, sameWeekDate, overlaps,
  checkSessionDate, alternativeGroups, readEvidence,
};
