// Seeds what Person 5's pages need on top of the student seed:
//   1. course_catalogue  — all CS and DMET courses + 10 electives (Evaluation DB sheet).
//      Uses $setOnInsert, so courses the catalogue person already created are NOT overwritten.
//   2. academic_records  — a realistic history for every ADVISING student, matching their
//      semester and standing (probation students get GPA >= 3.70), with failed, unattended,
//      summer, first-makeup and second-makeup cases so every page has something to show.
//   3. scheduling_preferences — sample preferences for the first three advising students.
//
// Run AFTER the student seed:
//   npm run seed            (creates users / student_profiles)
//   npm run seed:academic   (this file)
// WARNING: replaces academic_records and scheduling_preferences of the advising students.
try { require('dotenv').config(); } catch {}
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const Course = require('../models/Course');
const StudentProfile = require('../models/StudentProfile');
const AcademicRecord = require('../models/AcademicRecord');
const SchedulingPreference = require('../models/SchedulingPreference');
const { catalogueDocs } = require('../data/curriculum');
const { normalizeCourse } = require('../services/courseCatalog');
const { curriculumFor, advisingReasons } = require('../services/academicService');
const { GRADE_POINTS, letterFor } = require('../services/gradeScale');

// Current term when the seed runs: Winter 2026/2027.
const CURRENT_START_YEAR = 2026;

/** Semester s of a student now in semester `current` -> { academic_year, season } */
function termOf(s, current) {
  const k = current - s; // terms ago
  const startYear = CURRENT_START_YEAR - Math.ceil(k / 2);
  return { academic_year: `${startYear}/${startYear + 1}`, season: k % 2 === 0 ? 'WINTER' : 'SPRING' };
}

// Small deterministic random generator so every run produces the same data.
function rng(seedText) {
  let h = 2166136261;
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const GOOD_POOL = [0.7, 1.0, 1.3, 1.7, 2.0, 2.3, 2.7, 3.0];
const PROBATION_POOL = [3.7, 4.0]; // every grade >= 3.70, so the GPA is always on probation
const graded = (points) => ({ grade_points: points, grade_letter: letterFor(points) });
const pass = (points) => ({ ...graded(points), status: 'COMPLETED' });
const FAIL = { ...graded(GRADE_POINTS.F), status: 'FAILED' };
const ABSENT = { grade_letter: 'FA', status: 'UNATTENDED' };

/**
 * Scenarios: CLEAN, PROBATION, MANY_FAILURES, UNATTENDED_SUMMER, SECOND_MAKEUP
 * @returns {object[]} academic_records rows (without _id)
 */
function generateRecords(profile, catalogue, scenario) {
  const random = rng(profile.guc_student_id);
  const pick = (pool) => pool[Math.floor(random() * pool.length)];
  const pool = scenario === 'PROBATION' ? PROBATION_POOL : GOOD_POOL;
  const current = profile.current_semester || 1;
  const plan = curriculumFor(profile.major, catalogue);
  const electives = [...catalogue.values()].filter((c) => c.type === 'ELECTIVE');
  const rows = [];
  const add = (code, s, attempt, result, season) =>
    rows.push({ student_id: profile._id, course_code: code, semester_number: s, attempt, ...termOf(s, current),
      ...(season ? { season } : {}), ...result });

  for (let s = 1; s <= current; s += 1) {
    const courses = plan.filter((c) => c.semester === s).map((c) => c.code);
    if (s === 9 || s === 10) courses.push(...electives.slice((s - 9) * 2, (s - 9) * 2 + 2).map((c) => c.code));
    courses.forEach((code) => {
      if (s === current) return add(code, s, 'REGULAR', { status: 'IN_PROGRESS' });
      add(code, s, 'REGULAR', pass(pick(pool)));
    });
  }

  // Turn some past results into the scenario's special cases.
  const past = rows.filter((r) => r.status === 'COMPLETED');
  const set = (row, result) => Object.assign(row, { grade_letter: undefined, grade_points: undefined }, result);
  const firstOf = (sem) => past.filter((r) => r.semester_number === sem);
  const lastSem = past.length ? Math.max(...past.map((r) => r.semester_number)) : 0;

  if (scenario === 'PROBATION' && past.length >= 4) {
    // Two fails in the latest finished semester: one passed in the first makeup, one still failed.
    const latest = firstOf(lastSem);
    if (latest[0]) {
      set(latest[0], FAIL);
      add(latest[0].course_code, latest[0].semester_number, 'FIRST_MAKEUP', pass(4.0), latest[0].season);
    }
    if (latest[1]) set(latest[1], FAIL);
  }
  if (scenario === 'MANY_FAILURES' && lastSem >= 1) {
    // Three courses failed in the same season, none passed yet -> "more than two failed".
    firstOf(lastSem).slice(0, 3).forEach((r) => set(r, FAIL));
  }
  if (scenario === 'UNATTENDED_SUMMER' && current >= 2) {
    const sem1 = firstOf(1);
    if (sem1[0]) set(sem1[0], ABSENT); // never attended -> mandatory candidate
    if (current >= 3 && sem1[1]) {
      // Failed in Winter, passed in the Summer of the same academic year.
      set(sem1[1], FAIL);
      add(sem1[1].course_code, 1, 'REGULAR', pass(3.0), 'SUMMER');
    }
  }
  if (scenario === 'SECOND_MAKEUP' && lastSem >= 1) {
    const r = firstOf(lastSem)[0];
    if (r) {
      // Failed regular + failed first makeup, passed the second makeup.
      set(r, FAIL);
      add(r.course_code, r.semester_number, 'FIRST_MAKEUP', FAIL, r.season);
      add(r.course_code, r.semester_number, 'SECOND_MAKEUP', pass(3.7), r.season);
    }
  }
  return rows;
}

function scenarioFor(profile, index) {
  if (profile.academic_standing === 'Probation') return 'PROBATION';
  return ['CLEAN', 'MANY_FAILURES', 'UNATTENDED_SUMMER', 'SECOND_MAKEUP'][index % 4];
}

const SAMPLE_PREFERENCES = [
  {
    items: [
      { type: 'DAY_OFF', day: 'THURSDAY' },
      { type: 'AVOIDED_TIME', from: '08:15', to: '10:00' },
      { type: 'PREFERRED_GROUP', group: 'T12' },
    ],
    note: 'I work part-time on Thursdays.',
  },
  {
    items: [
      { type: 'PREFERRED_DAY', day: 'SUNDAY' },
      { type: 'PREFERRED_TIME', from: '10:00', to: '16:00' },
    ],
    note: '',
  },
  {
    items: [{ type: 'AVOIDED_DAY', day: 'SATURDAY' }],
    note: 'Long commute on Saturdays.',
  },
];

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');

  const docs = catalogueDocs();
  const result = await Course.bulkWrite(
    docs.map((d) => ({ updateOne: { filter: { course_code: d.course_code }, update: { $setOnInsert: { _id: randomUUID(), ...d } }, upsert: true } }))
  );
  console.log(`Course catalogue: ${result.upsertedCount} added, ${docs.length - result.upsertedCount} already existed.`);

  const catalogue = new Map((await Course.find({}).lean()).map((c) => [c.course_code, normalizeCourse(c)]));
  const students = await StudentProfile.find({ student_type: 'ADVISING' }).sort({ guc_student_id: 1 }).lean();
  if (!students.length) {
    console.log('No advising students found. Run the student seed first (npm run seed).');
    return mongoose.disconnect();
  }

  const ids = students.map((s) => s._id);
  await AcademicRecord.deleteMany({ student_id: { $in: ids } });
  await SchedulingPreference.deleteMany({ _id: { $in: ids } });

  let total = 0;
  for (const [i, profile] of students.entries()) {
    const scenario = scenarioFor(profile, i);
    const rows = generateRecords(profile, catalogue, scenario);
    await AcademicRecord.insertMany(rows);
    total += rows.length;
    // Every advising student needs a reason. Students whose record shows none (e.g. a clean
    // first-semester student) are marked as transfers. Written with the raw driver because
    // `advising_reasons` is not in the shared StudentProfile schema yet (see INTEGRATION).
    const { reasons } = advisingReasons({ profile, records: rows, catalogue });
    await StudentProfile.collection.updateOne(
      { _id: profile._id },
      { $set: { advising_reasons: reasons.length ? [] : ['TRANSFER'] } }
    );
    console.log(`  ${profile.guc_student_id} (${profile.major}, sem ${profile.current_semester}): ${scenario}, ${rows.length} records`);
  }
  await SchedulingPreference.insertMany(
    SAMPLE_PREFERENCES.slice(0, students.length).map((p, i) => ({
      _id: students[i]._id,
      items: p.items.map((it, n) => ({ ...it, priority: n + 1 })),
      note: p.note,
      submitted_at: new Date(),
    }))
  );
  console.log(`Seeded ${total} academic records for ${students.length} advising students.`);
  await mongoose.disconnect();
}

if (require.main === module) run().catch((e) => { console.error(e); process.exit(1); });

module.exports = { generateRecords, scenarioFor, termOf };
