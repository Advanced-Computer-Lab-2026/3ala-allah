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
const { getAdvisingReasons } = require('../services/advisingAllowance');
const { latestAttempts, computeGpa } = require('../services/gpa');

// GUC scale, lower is better; probation is a GPA of 3.70 or above (Req 59). "weak" is for Probation students, so their
// grades (D = 4.0, D+ = 3.7) keep the GPA the app calculates at 3.70 or more and the two always agree.
const GRADES = {
  strong: ['A', 'A-', 'B+', 'A', 'B'],
  average: ['B', 'B-', 'C+', 'B+', 'C'],
  weak: ['D', 'D+', 'D', 'D', 'D+'],
};
// Ali Tarek fails three courses in one season, so one student really has the "more than two failed courses in a
// season" advising reason. None of them is a prerequisite of his semester-3 courses.
const FAIL_IN_ONE_SEASON = { '53-1004': ['ELCT 201', 'ENGD 301', 'SM 101'] };
// Req 59 reason codes -> the codes stored on the profile (the Req 52 filter).
const REASON_CODE = { PROBATION: 'PROBATION', FAILED_MORE_THAN_TWO: 'FAILED_COURSES', UNATTENDED: 'UNATTENDED_COURSES', UNDECLARED_MAJOR: 'UNDECLARED_MAJOR', TRANSFER: 'TRANSFER' };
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
    const forcedFails = new Set(FAIL_IN_ONE_SEASON[st.guc_student_id] ?? []);
    const notPassed = new Set(); // failed or unattended (latest attempt), or never taken because a prerequisite was missing

    courses
      .map((c) => ({ c, sem: (c.curriculum || []).find((x) => x.major === st.major)?.semester ?? null }))
      .filter(({ sem }) => sem !== null && sem <= semester)
      .sort((a, b) => a.sem - b.sem || a.c.course_code.localeCompare(b.c.course_code))
      .forEach(({ c, sem }) => {
        n += 1;
        const { academic_year, season } = termFor(sem, semester);
        const row = { student_id: st._id, course_code: c.course_code, semester_taken: season, academic_year, sitting: 'REGULAR' };
        // A course whose prerequisite was never passed cannot have been taken: it stays a remaining course.
        if ((c.prerequisites || []).some((p) => notPassed.has(p))) { notPassed.add(c.course_code); return; }
        if (sem === semester) { rows.push({ ...row, grade: null, status: 'IN_PROGRESS' }); return; }
        if (forcedFails.has(c.course_code)) { rows.push({ ...row, grade: 'F', status: 'FAILED' }); notPassed.add(c.course_code); return; }
        if (kind !== 'strong' && !forcedFails.size && n % 11 === 0) { // failed; every other one is retaken in the first makeup
          rows.push({ ...row, grade: 'F', status: 'FAILED' });
          if (n % 22 === 0) rows.push({ ...row, grade: kind === 'weak' ? 'D' : 'C-', status: 'COMPLETED', sitting: 'FIRST_MAKEUP' });
          else notPassed.add(c.course_code);
          return;
        }
        if (wantsUnattended && n % 13 === 0) { rows.push({ ...row, grade: null, status: 'UNATTENDED' }); notPassed.add(c.course_code); return; }
        rows.push({ ...row, grade: pick(GRADES[kind], n + s), status: 'COMPLETED' });
      });

    if (rows.length) await AcademicRecord.insertMany(rows);
    total += rows.length;

    // The advising reasons, with exactly the Req 59 rules the advising summary uses (services/advisingAllowance.js), so
    // the directory filter (Req 52) and the summary always agree. A student with none of them is a transfer student:
    // every Advising Student is one for a reason.
    const latest = latestAttempts(rows.filter((r) => r.status !== 'IN_PROGRESS'));
    const { gpa } = computeGpa(latest, new Map(courses.map((c) => [c.course_code, c])));
    const transcript = latest.map((r) => ({
      code: r.course_code, season: r.semester_taken,
      status: r.status === 'FAILED' ? 'failed' : r.status === 'UNATTENDED' ? 'unattended' : 'passed',
    }));
    const reasons = getAdvisingReasons({ gpa, academicStanding: st.academic_standing, major: st.major, transcript }).map((r) => REASON_CODE[r]);
    await StudentProfile.updateOne({ _id: st._id }, { $set: { advising_reasons: reasons.length ? reasons : ['TRANSFER'] } });
  }

  console.log(`Seeded ${total} academic records for ${students.length} advising students.`);
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e.message); process.exit(1); });
