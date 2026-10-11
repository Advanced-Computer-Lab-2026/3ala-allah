const { listAttendedYears, buildTranscript } = require('../src/services/transcript');
const { catalogue, records } = require('./fixtures');

describe('Req 55 - transcript', () => {
  test('lists only years with finished results', () => {
    expect(listAttendedYears(records)).toEqual(['2024-2025']); // 2025-2026 only has an in-progress course
  });

  test('groups results by season and orders regular before makeups', () => {
    const t = buildTranscript({ records, catalogue, academicYear: '2024-2025' });
    expect(t.seasons.map((s) => s.season)).toEqual(['WINTER', 'SPRING', 'SUMMER']);
    const winter = t.seasons[0].results;
    expect(winter.map((r) => [r.courseCode, r.sitting])).toEqual([
      ['CSEN 102', 'REGULAR'], ['MATH 103', 'REGULAR'], ['MATH 103', 'FIRST_MAKEUP'],
    ]);
    expect(winter[1]).toMatchObject({ grade: 'F', passed: false });
    expect(t.seasons[1].results[0]).toMatchObject({ status: 'UNATTENDED', grade: null });
  });

  test('summary uses the latest attempt of each course', () => {
    const t = buildTranscript({ records, catalogue, academicYear: '2024-2025' });
    expect(t.summary).toEqual({ yearGpa: 2.1, cumulativeGpa: 2.1, cumulativeCompletedHours: 20 });
  });

  test('returns null for a year the student did not attend', () => {
    expect(buildTranscript({ records, catalogue, academicYear: '2019-2020' })).toBeNull();
  });
});
