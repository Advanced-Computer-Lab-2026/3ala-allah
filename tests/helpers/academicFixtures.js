// Shared test data for Person 8 (Req 54-56). Courses use the Course model's field names (CS / DMET curriculum).
const both = (semester) => [{ major: 'CS', semester }, { major: 'DMET', semester }];
const course = (code, name, hours, extra = {}) => ({
  course_code: code, course_name: name, credit_hours: hours, course_type: 'CORE',
  curriculum: both(1), recommended_semester: 1, offering_season: 'WINTER', prerequisites: [], ...extra,
});

const courses = [
  course('CSEN 102', 'Intro to CS', 6),
  course('MATH 103', 'Maths', 8),
  course('CSEN 202', 'Programming', 6, { curriculum: both(2), recommended_semester: 2, offering_season: 'SPRING', prerequisites: ['CSEN 102'] }),
  course('CSEN 502', 'Theory of Computation', 6, { curriculum: [{ major: 'CS', semester: 5 }], recommended_semester: 5 }),
  course('DMET 502', 'Computer Graphics', 6, { curriculum: [{ major: 'DMET', semester: 5 }], recommended_semester: 5 }),
  course('ELEC 001', 'Some elective', 4, { course_type: 'ELECTIVE', curriculum: [] }),
  course('CSEN 301', 'Data Structures', 6, { curriculum: both(3), recommended_semester: 3 }),
];
const catalogue = new Map(courses.map((c) => [c.course_code, c]));

const rec = (code, grade, season, year, status, sitting = 'REGULAR') => ({
  course_code: code, grade, semester_taken: season, academic_year: year, status, sitting,
});

const records = [
  rec('CSEN 102', 'A', 'WINTER', '2024-2025', 'COMPLETED'),
  rec('MATH 103', 'F', 'WINTER', '2024-2025', 'FAILED'),
  rec('MATH 103', 'C', 'WINTER', '2024-2025', 'COMPLETED', 'FIRST_MAKEUP'),
  rec('CSEN 202', null, 'SPRING', '2024-2025', 'UNATTENDED'),
  rec('CSEN 202', 'B', 'SUMMER', '2024-2025', 'COMPLETED'),
  rec('CSEN 301', null, 'WINTER', '2025-2026', 'IN_PROGRESS'),
];

module.exports = { courses, catalogue, records, rec };
