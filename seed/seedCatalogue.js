// Seeds Person 5's data for the evaluation:
//   - every MET (CS) and DMET course + 10 electives  (MET and DMET Curriculum sheet)
//   - two academic terms: Winter 2026/2027 (running) and Spring 2026/2027 (upcoming). If the Winter deadlines have
//     already passed when this runs, they are moved a few weeks ahead so the advising season is open for the demo.
// Safe to run again: courses and terms are matched by code / (year, season) and reset to these values.
//   npm run seed:catalogue
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const { catalogueDocs } = require('../data/curriculum');
const { validateTerm } = require('../services/termRules');

// A deadline that is still open when the database is seeded: the sheet's date, or (if that has already passed while the
// term is still running) `days` from today, never later than `latest`. Without this the evaluation database opens with
// the Winter advising and swap deadlines closed, and swaps, slot changes and preferences are all blocked.
function openDeadline(planned, days, latest) {
  const now = Date.now();
  if (new Date(planned).getTime() > now || now > new Date(latest).getTime()) return planned;
  const d = new Date(Math.min(now + days * 864e5, new Date(latest).getTime()));
  d.setHours(23, 59, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T23:59:00`;
}

const TERMS = [
  {
    academic_year: '2026/2027', season: 'WINTER',
    term_start: '2026-09-12', teaching_start: '2026-09-19', teaching_end: '2026-12-31', term_end: '2027-01-31',
    advising_deadline: openDeadline('2026-10-31T23:59:00', 21, '2027-01-30T23:59:00'),
    swap_deadline: openDeadline('2026-09-30T23:59:00', 14, '2027-01-30T23:59:00'),
  },
  {
    academic_year: '2026/2027', season: 'SPRING',
    term_start: '2027-02-06', teaching_start: '2027-02-13', teaching_end: '2027-05-27', term_end: '2027-06-30',
    advising_deadline: '2027-02-28T23:59:00', swap_deadline: '2027-02-20T23:59:00',
  },
];

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');

  const docs = catalogueDocs();
  const c = await Course.bulkWrite(docs.map((d) => ({
    updateOne: { filter: { course_code: d.course_code }, update: { $set: d, $setOnInsert: { _id: randomUUID() } }, upsert: true },
  })));
  const electives = docs.filter((d) => d.course_type === 'ELECTIVE').length;
  console.log(`Course catalogue: ${docs.length} courses (${docs.length - electives} CS/DMET + ${electives} electives), ${c.upsertedCount} new.`);

  for (const t of TERMS) {
    const { value } = validateTerm(t);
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
module.exports = { TERMS };
