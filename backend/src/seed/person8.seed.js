// DEV SEED for Person 8 testing: 5 advisors, 10 advising students + their academic history, catalogue.
// Person 2 owns the official evaluation seed; this one only ADDS data with the same field names.
// Run:  npm run seed   (safe to re-run: it wipes only the documents it created, marked by emails starting with 'seed.')
require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const CourseCatalogue = require('../models/CourseCatalogue');
const AcademicHistory = require('../models/AcademicHistory');
const curriculum = require('./curriculum');

const PASSWORD = 'Password123!';
const advisors = ['Dr. Laila Hassan', 'Dr. Omar Fathy', 'Dr. Salma Nabil', 'Dr. Tamer Adel', 'Dr. Mona Ezzat'];

// [name, studentId, major, semester, standing, advisorIdx|null, status, reasons, pending, profile]
// profile: 'strong' | 'average' | 'weak' controls the generated grades.
const students = [
  ['Ahmed Mostafa', '64-12345', 'CSEN', 5, 'Good Academic Standing', 0, 'Draft', ['UNATTENDED_COURSES'], [], 'average'],
  ['Nour El-Din Samir', '64-20311', 'DMET', 6, 'Probation', 0, 'Change Request Pending', ['PROBATION'], ['SLOT_CHANGE'], 'weak'],
  ['Mariam Khaled', '65-10477', 'CSEN', 4, 'Good Academic Standing', 1, 'Not Started', ['FAILED_COURSES'], [], 'average'],
  ['Youssef Hany', '63-30912', 'DMET', 7, 'Good Academic Standing', 1, 'Ready for Student Review', ['TRANSFER'], [], 'strong'],
  ['Farah Abdelrahman', '64-55120', 'CSEN', 6, 'Probation', 2, 'Pending Approval', ['PROBATION'], ['EXTRA_HOURS'], 'weak'],
  ['Karim Tarek', '65-22874', 'DMET', 3, 'Good Academic Standing', 2, 'Awaiting Payment Choice', ['FAILED_COURSES'], [], 'average'],
  ['Hana Ibrahim', '64-77003', 'CSEN', 7, 'Good Academic Standing', 3, 'Ready to Process', ['UNATTENDED_COURSES'], [], 'strong'],
  ['Mostafa Gamal', '63-41890', 'DMET', 5, 'Probation', 3, 'Processed', ['PROBATION'], [], 'weak'],
  ['Salma Yasser', '65-90215', 'CSEN', 4, 'Good Academic Standing', 4, 'Reopened', ['UNDECLARED_MAJOR'], ['MANDATORY_COURSE_REMOVAL'], 'average'],
  ['Adam Ehab', '64-30456', 'DMET', 6, 'Good Academic Standing', null, 'Deferred to Next Installment', ['TRANSFER'], [], 'strong'],
];

const GRADES = {
  strong: ['A', 'A-', 'B+', 'A', 'B'],
  average: ['B', 'B-', 'C+', 'B+', 'C'],
  weak: ['C', 'C-', 'D+', 'D', 'C+'],
};
// Deterministic "random" so re-seeding gives identical transcripts.
const pick = (list, i) => list[i % list.length];

// Timeline: the current term is Winter 2026-2027 (semester N). Going back one semester alternates Spring / Winter.
const termFor = (courseSemester, studentSemester) => {
  const d = studentSemester - courseSemester; // semesters ago
  if (d === 0) return { academic_year: '2026-2027', season: 'WINTER' };
  const start = 2026 - Math.ceil(d / 2);
  return { academic_year: `${start}-${start + 1}`, season: d % 2 === 0 ? 'WINTER' : 'SPRING' };
};

(async () => {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_advising');
  const hash = await bcrypt.hash(PASSWORD, 10);

  // wipe only previous seed output
  const old = await User.find({ guc_email: /^seed\./ }).lean();
  const oldIds = old.map((u) => u._id);
  await Promise.all([
    AcademicHistory.deleteMany({ student_id: { $in: oldIds } }),
    StudentProfile.deleteMany({ _id: { $in: oldIds } }),
    User.deleteMany({ _id: { $in: oldIds } }),
  ]);

  // catalogue (upsert so Person 5's real data is never duplicated)
  for (const [code, name, sem, hours, prereq, scope, type, season] of curriculum) {
    await CourseCatalogue.updateOne(
      { course_code: code },
      { $setOnInsert: { course_code: code, course_name: name, credit_hours: hours, course_type: type, faculty: scope, recommended_semester: sem, offering_season: season, prerequisites: prereq } },
      { upsert: true }
    );
  }
  const catalogue = await CourseCatalogue.find().lean();

  const advisorDocs = [];
  for (let i = 0; i < advisors.length; i += 1) {
    advisorDocs.push(await User.create({ guc_email: `seed.advisor${i + 1}@guc.edu.eg`, password_hash: hash, full_name: advisors[i], role: 'ADVISOR' }));
  }

  for (let s = 0; s < students.length; s += 1) {
    const [name, gucId, major, semester, standing, advIdx, status, reasons, pending, profile] = students[s];
    const user = await User.create({ guc_email: `seed.${gucId.replace('-', '')}@student.guc.edu.eg`, password_hash: hash, full_name: name, role: 'STUDENT' });
    await StudentProfile.create({
      _id: user._id, guc_student_id: gucId, student_type: 'ADVISING', major, current_semester: semester,
      academic_standing: standing, assigned_advisor_id: advIdx === null ? null : advisorDocs[advIdx]._id,
      workflow_status: status, advising_reasons: reasons, pending_request_types: pending,
      workflow_updated_at: new Date(Date.now() - (s + 1) * 36e5 * 7),
    });

    const rows = [];
    let n = 0;
    catalogue
      .filter((c) => c.course_type !== 'ELECTIVE' && (c.faculty === 'ALL' || c.faculty === major) && c.recommended_semester <= semester)
      .forEach((c) => {
        n += 1;
        const { academic_year: year, season } = termFor(c.recommended_semester, semester);
        if (c.recommended_semester === semester) {
          rows.push({ student_id: user._id, course_code: c.course_code, grade: null, semester_taken: season, academic_year: year, status: 'IN_PROGRESS', sitting: 'REGULAR' });
          return;
        }
        // a few deliberate failures / unattended / makeups for realistic demos
        if (profile !== 'strong' && n % 11 === 0) {
          rows.push({ student_id: user._id, course_code: c.course_code, grade: 'F', semester_taken: season, academic_year: year, status: 'FAILED', sitting: 'REGULAR' });
          if (n % 22 === 0) {
            rows.push({ student_id: user._id, course_code: c.course_code, grade: 'C-', semester_taken: season, academic_year: year, status: 'COMPLETED', sitting: 'FIRST_MAKEUP' });
          }
          return;
        }
        if (reasons.includes('UNATTENDED_COURSES') && n % 13 === 0) {
          rows.push({ student_id: user._id, course_code: c.course_code, grade: null, semester_taken: season, academic_year: year, status: 'UNATTENDED', sitting: 'REGULAR' });
          return;
        }
        rows.push({ student_id: user._id, course_code: c.course_code, grade: pick(GRADES[profile], n + s), semester_taken: season, academic_year: year, status: 'COMPLETED', sitting: 'REGULAR' });
      });
    await AcademicHistory.insertMany(rows);
  }

  console.log(`Seeded ${advisors.length} advisors, ${students.length} advising students, ${catalogue.length} catalogue courses.`);
  console.log(`Login with seed.advisor1@guc.edu.eg ... seed.advisor5@guc.edu.eg / ${PASSWORD}`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
