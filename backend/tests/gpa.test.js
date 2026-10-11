const { computeGpa, latestAttempts, attemptRank } = require('../src/services/gpa');
const { catalogue, records, rec } = require('./fixtures');

describe('GPA (GUC scale, lower is better)', () => {
  test('a makeup replaces the earlier failed attempt', () => {
    const latest = latestAttempts(records);
    const math = latest.find((r) => r.course_code === 'MATH 103');
    expect(math.grade).toBe('C');
    expect(math.sitting).toBe('FIRST_MAKEUP');
  });

  test('in-progress courses are ignored', () => {
    expect(latestAttempts(records).some((r) => r.course_code === 'CSEN 301')).toBe(false);
  });

  test('credit-hour weighted GPA and completed hours', () => {
    // CSEN102 A(1.0)*6 + MATH103 C(3.0)*8 + CSEN202 B(2.0)*6 = 6+24+12 = 42 over 20 hours = 2.10
    const { gpa, completedHours } = computeGpa(latestAttempts(records), catalogue);
    expect(gpa).toBe(2.1);
    expect(completedHours).toBe(20);
  });

  test('a still-failed course counts in GPA but not in completed hours', () => {
    const only = [rec('CSEN 102', 'F', 'WINTER', '2024-2025', 'FAILED')];
    const { gpa, completedHours } = computeGpa(latestAttempts(only), catalogue);
    expect(gpa).toBe(5);
    expect(completedHours).toBe(0);
  });

  test('no graded courses gives a null GPA', () => {
    expect(computeGpa([], catalogue).gpa).toBeNull();
  });

  test('attempts are ordered by year, season, then sitting', () => {
    const a = rec('X', 'A', 'SUMMER', '2023-2024', 'COMPLETED');
    const b = rec('X', 'A', 'WINTER', '2024-2025', 'COMPLETED');
    const c = rec('X', 'A', 'WINTER', '2024-2025', 'COMPLETED', 'SECOND_MAKEUP');
    expect(attemptRank(a)).toBeLessThan(attemptRank(b));
    expect(attemptRank(b)).toBeLessThan(attemptRank(c));
  });
});
