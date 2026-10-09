const { buildAcademicHistory } = require('../src/services/academicHistory');
const { catalogue, records } = require('./fixtures');

describe('Req 54 - academic history', () => {
  const csen = buildAcademicHistory({ records, catalogue, major: 'CSEN' });

  test('completed courses carry grades', () => {
    expect(csen.completedCourses.map((c) => [c.courseCode, c.grade])).toEqual([
      ['CSEN 102', 'A'], ['CSEN 202', 'B'], ['MATH 103', 'C'],
    ]);
  });

  test('current courses are the in-progress ones', () => {
    expect(csen.currentCourses.map((c) => c.courseCode)).toEqual(['CSEN 301']);
  });

  test('remaining courses show hours, prerequisites and season, exclude electives and other majors', () => {
    const codes = csen.remainingCourses.map((c) => c.courseCode);
    expect(codes).toEqual(['CSEN 502']);
    expect(csen.remainingCourses[0]).toMatchObject({ creditHours: 6, offeringSeason: 'WINTER', prerequisites: [] });
    expect(codes).not.toContain('DMET 502');
    expect(codes).not.toContain('ELEC 001');
  });

  test('DMET students see the DMET course instead', () => {
    const dmet = buildAcademicHistory({ records, catalogue, major: 'DMET' });
    expect(dmet.remainingCourses.map((c) => c.courseCode)).toEqual(['DMET 502']);
  });

  test('a failed course that was never retaken stays in remaining with a FAILED flag', () => {
    const r = [{ course_code: 'CSEN 102', grade: 'F', semester_taken: 'WINTER', academic_year: '2024-2025', status: 'FAILED', sitting: 'REGULAR' }];
    const h = buildAcademicHistory({ records: r, catalogue, major: 'CSEN' });
    expect(h.remainingCourses.find((c) => c.courseCode === 'CSEN 102').reason).toBe('FAILED');
    expect(h.completedCourses).toHaveLength(0);
  });

  test('summary values', () => {
    expect(csen.gpa).toBe(2.1);
    expect(csen.completedHours).toBe(20);
  });
});
