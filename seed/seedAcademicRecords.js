// Person 8: fills `academic_records` (completed / failed / unattended / in-progress courses with grades and makeups)
// for every ADVISING student already in the database, from the course catalogue. It does NOT create users.
//   1. npm run seed             (students, advisors, coordinator, administrator)
//   2. npm run seed:catalogue   (the MET / DMET courses)
//   3. npm run seed:records     (this file; safe to re-run, it replaces these students' records)
// It also sets each student's advising_reasons (Req 52 filter) from what the generated history shows.
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const AcademicRecord = require('../models/AcademicRecord');
const Course = require('../models/Course');

const GRADES = {
  strong: ['A', 'A-', 'B+', 'A', 'B'],
  average: ['B', 'B-', 'C+', 'B+', 'C'],
  weak: ['C', 'C-', 'D+', 'D', 'C+'],
};
const pick = (list, i) => list[i % list.length]; // deterministic, so re-seeding gives identical transcripts

// The current term is Winter 2026-2027 = the student's current semester. Going back one semester alternates Spring / Winter.
const termFor = (courseSemester, studentSemester) => {
  const ago = studentSemester - courseSemester;
  if (ago === 0) return { academic_year: '2026-2027', season: 'WINTER' };
  const start = 2026 - Math.ceil(ago / 2);
  return { academic_year: `${start}-${start + 1}`, season: ago % 2 === 0 ? 'WINTER' : 'SPRING' };
};

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  const courses = await Course.find({ course_type: { $ne: 'ELECTIVE' } }).lean();
  if (!courses.length) throw new Error('The course catalogue is empty. Run: npm run seed:catalogue');
  const students = await StudentProfile.find({ student_type: 'ADVISING' }).sort('guc_student_id').lean();
  if (!students.length) throw new Error('There are no advising students. Run: npm run seed');

  // seedStudents.js re-creates its users with new ids, so also drop records of students that no longer exist.
  await AcademicRecord.deleteMany({ student_id: { $nin: students.map((s) => s._id) } });
  await AcademicRecord.deleteMany({ student_id: { $in: students.map((s) => s._id) } });

  let total = 0;
  for (let s = 0; s < students.length; s += 1) {
    const st = students[s];
    const kind = st.academic_standing === 'Probation' ? 'weak' : s % 3 === 0 ? 'strong' : 'average';
    const wantsUnattended = s % 4 === 1;
    const semester = st.current_semester || 1;
    const rows = [];
    let n = 0;

    courses
      .map((c) => ({ c, sem: (c.curriculum || []).find((x) => x.major === st.major)?.semester ?? null }))
      .filter(({ sem }) => sem !== null && sem <= semester)
      .sort((a, b) => a.sem - b.sem || a.c.course_code.localeCompare(b.c.course_code))
      .forEach(({ c, sem }) => {
        n += 1;
        const { academic_year, season } = termFor(sem, semester);
        const row = { student_id: st._id, course_code: c.course_code, semester_taken: season, academic_year, sitting: 'REGULAR' };
        if (sem === semester) { rows.push({ ...row, grade: null, status: 'IN_PROGRESS' }); return; }
        if (kind !== 'strong' && n % 11 === 0) { // failed; every other one is retaken in the first makeup
          rows.push({ ...row, grade: 'F', status: 'FAILED' });
          if (n % 22 === 0) rows.push({ ...row, grade: 'C-', status: 'COMPLETED', sitting: 'FIRST_MAKEUP' });
          return;
        }
        if (wantsUnattended && n % 13 === 0) { rows.push({ ...row, grade: null, status: 'UNATTENDED' }); return; }
        rows.push({ ...row, grade: pick(GRADES[kind], n + s), status: 'COMPLETED' });
      });

    if (rows.length) await AcademicRecord.insertMany(rows);
    total += rows.length;

    // Req 59-style reasons, derived from the history just written (the latest attempt of a course decides).
    const latest = new Map();
    rows.filter((r) => r.status !== 'IN_PROGRESS').forEach((r) => latest.set(r.course_code, r));
    const states = [...latest.values()].map((r) => r.status);
    const reasons = new Set(st.advising_reasons || []);
    if (st.academic_standing === 'Probation') reasons.add('PROBATION');
    if (states.includes('FAILED')) reasons.add('FAILED_COURSES');
    if (states.includes('UNATTENDED')) reasons.add('UNATTENDED_COURSES');
    await StudentProfile.updateOne({ _id: st._id }, { $set: { advising_reasons: [...reasons] } });
  }

  console.log(`Seeded ${total} academic records for ${students.length} advising students.`);
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e.message); process.exit(1); });
