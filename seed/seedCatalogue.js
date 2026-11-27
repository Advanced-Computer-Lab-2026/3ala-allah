// Seeds Person 5's data for the evaluation:
//   - every MET (CS) and DMET course + 10 electives  (MET and DMET Curriculum sheet)
//   - two academic terms: Winter 2026/2027 (running) and Spring 2026/2027 (upcoming). A deadline that has already
//     passed while its term is running is moved two weeks ahead at seed time (demoDeadline), so the demo stays usable.
// Safe to run again: courses and terms are matched by code / (year, season) and reset to these values.
//   npm run seed:catalogue
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const { catalogueDocs } = require('../data/curriculum');
const { validateTerm } = require('../services/termRules');

const TERMS = [
  {
    academic_year: '2026/2027', season: 'WINTER',
    term_start: '2026-09-12', teaching_start: '2026-09-19', teaching_end: '2026-12-31', term_end: '2027-01-31',
    advising_deadline: '2026-10-31T23:59:00', swap_deadline: '2026-09-30T23:59:00',
  },
  {
    academic_year: '2026/2027', season: 'SPRING',
    term_start: '2027-02-06', teaching_start: '2027-02-13', teaching_end: '2027-05-27', term_end: '2027-06-30',
    advising_deadline: '2027-02-28T23:59:00', swap_deadline: '2027-02-20T23:59:00',
  },
];

// Demo data must stay usable on the day it is seeded. A deadline that has already passed while its term is still
// running would block swaps (Req 35-39), slot changes (Req 40-42) and advising work, so it is moved to two weeks
// from now, kept inside the term. Deadlines still in the future, and terms that have ended, keep their dates.
const DAY = 86400000;
function demoDeadline(fixed, term, now = new Date()) {
  const deadline = new Date(fixed);
  const start = new Date(term.term_start);
  const end = new Date(term.term_end);
  if (deadline > now || now > end) return fixed;
  const moved = new Date(Math.min(now.getTime() + 14 * DAY, end.getTime() - DAY));
  return (moved < start ? start : moved).toISOString();
}
const withDemoDeadlines = (t, now) => ({
  ...t,
  advising_deadline: demoDeadline(t.advising_deadline, t, now),
  swap_deadline: demoDeadline(t.swap_deadline, t, now),
});

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');

  const docs = catalogueDocs();
  const c = await Course.bulkWrite(docs.map((d) => ({
    updateOne: { filter: { course_code: d.course_code }, update: { $set: d, $setOnInsert: { _id: randomUUID() } }, upsert: true },
  })));
  const electives = docs.filter((d) => d.course_type === 'ELECTIVE').length;
  console.log(`Course catalogue: ${docs.length} courses (${docs.length - electives} CS/DMET + ${electives} electives), ${c.upsertedCount} new.`);

  for (const official of TERMS) {
    const t = withDemoDeadlines(official);
    const { value } = validateTerm(t);
    if (t.advising_deadline !== official.advising_deadline || t.swap_deadline !== official.swap_deadline) {
      console.log(`Term: ${official.academic_year} ${official.season} deadlines had passed; moved to two weeks from today for the demo.`);
    }
    await AcademicTerm.updateOne(
      { academic_year: value.academic_year, season: value.season },
      { $set: value, $setOnInsert: { _id: randomUUID() } },
      { upsert: true }
    );
    console.log(`Term: ${value.name} (advising deadline ${value.advising_deadline.toISOString().slice(0, 10)})`);
  }
  await mongoose.disconnect();
}

if (require.main === module) run().catch((e) => { console.error(e); process.exit(1); });
module.exports = { TERMS, demoDeadline };
