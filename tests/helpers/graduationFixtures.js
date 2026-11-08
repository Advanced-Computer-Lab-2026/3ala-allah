// Shared data for Person 7's Sprint 2 tests (exit exams and graduation plans, Req 103-115).
// A small CS catalogue so every student's "remaining courses" are known exactly:
//   CSEN 701 (W, 4h)   CSEN 702 (W, 4h, needs CSEN 601)   CSEN 801 (S, 4h, needs CSEN 702)
//   CSEN 802 (BOTH, 4h)  CSEN 601 (S, 6h)  CSEN 901 (SUMMER, 2h)  MATH 101 (W, 6h, done by everyone)
const User = require('../../models/User');
const StudentProfile = require('../../models/StudentProfile');
const Course = require('../../models/Course');
const AcademicRecord = require('../../models/AcademicRecord');

const cs = (semester) => [{ major: 'CS', semester }];
const COURSES = [
  { course_code: 'MATH 101', course_name: 'Maths', credit_hours: 6, offering_season: 'WINTER', semester: 1 },
  { course_code: 'CSEN 601', course_name: 'Architecture', credit_hours: 6, offering_season: 'SPRING', semester: 6 },
  { course_code: 'CSEN 701', course_name: 'Embedded Systems', credit_hours: 4, offering_season: 'WINTER', semester: 7 },
  { course_code: 'CSEN 702', course_name: 'Microprocessors', credit_hours: 4, offering_season: 'WINTER', semester: 7, prerequisites: ['CSEN 601'] },
  { course_code: 'CSEN 801', course_name: 'Advanced Topics', credit_hours: 4, offering_season: 'SPRING', semester: 8, prerequisites: ['CSEN 702'] },
  { course_code: 'CSEN 802', course_name: 'Seminar', credit_hours: 4, offering_season: 'BOTH', semester: 8 },
  { course_code: 'CSEN 901', course_name: 'Summer Lab', credit_hours: 2, offering_season: 'SUMMER', semester: 9 },
].map(({ semester, prerequisites = [], ...c }) => ({
  ...c, course_type: 'CORE', majors: ['CS'], curriculum: cs(semester), recommended_semester: semester, prerequisites,
}));

const rec = (student_id, course_code, status, grade, extra = {}) => ({
  student_id, course_code, status, grade, semester_taken: 'WINTER', academic_year: '2025-2026', ...extra,
});

/**
 * Creates the users. `signIn` (from helpers/session) is called for each, `u` receives them by key.
 *   single  one failed remaining course (CSEN 701) -> exit-exam eligible
 *   double  two failed remaining courses           -> not eligible
 *   clean   no failed course                       -> not eligible
 *   normal  a Normal Student
 */
async function seedGraduationWorld({ signIn, u }) {
  await Course.insertMany(COURSES);
  const make = async (key, name, role, profile) => {
    const user = await User.create({ full_name: name, guc_email: `${key}@${role === 'STUDENT' ? 'student.' : ''}guc.edu.eg`, password_hash: 'x', role });
    if (profile) await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 9, academic_standing: 'Good Academic Standing', ...profile });
    await signIn(user);
    u[key] = user;
  };
  await make('coord', 'Rania Lotfy', 'COORDINATOR');
  await make('coord2', 'Second Coordinator', 'COORDINATOR');
  await make('admin', 'Ahmed Saeed', 'ADMIN');
  await make('advisor', 'Amr Hassan', 'ADVISOR');
  await make('advisor2', 'Salma Fathy', 'ADVISOR');
  await make('single', 'Sara Single', 'STUDENT', { guc_student_id: '51-1001', student_type: 'ADVISING' });
  await make('double', 'Dina Double', 'STUDENT', { guc_student_id: '51-1002', student_type: 'ADVISING' });
  await make('clean', 'Karim Clean', 'STUDENT', { guc_student_id: '51-1003', student_type: 'ADVISING', academic_standing: 'Probation' });
  await make('normal', 'Nora Normal', 'STUDENT', { guc_student_id: '51-1004', student_type: 'NORMAL' });

  await AcademicRecord.insertMany([
    // single: passed MATH 101 and CSEN 601, failed CSEN 701. Remaining: 701 (failed), 702, 801, 802, 901.
    rec(u.single._id, 'MATH 101', 'COMPLETED', 'B'),
    rec(u.single._id, 'CSEN 601', 'COMPLETED', 'B', { semester_taken: 'SPRING' }),
    rec(u.single._id, 'CSEN 701', 'FAILED', 'F'),
    // double: failed CSEN 701 and CSEN 601.
    rec(u.double._id, 'MATH 101', 'COMPLETED', 'A'),
    rec(u.double._id, 'CSEN 601', 'FAILED', 'F', { semester_taken: 'SPRING' }),
    rec(u.double._id, 'CSEN 701', 'FAILED', 'F'),
    // clean: passed everything but CSEN 801, 802, 901 (CSEN 702 in progress).
    rec(u.clean._id, 'MATH 101', 'COMPLETED', 'A'),
    rec(u.clean._id, 'CSEN 601', 'COMPLETED', 'A', { semester_taken: 'SPRING' }),
    rec(u.clean._id, 'CSEN 701', 'COMPLETED', 'A'),
    rec(u.clean._id, 'CSEN 702', 'IN_PROGRESS', null, { academic_year: '2026-2027' }),
  ]);
}

module.exports = { COURSES, seedGraduationWorld };
