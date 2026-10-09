const mongoose = require('mongoose');
const { buildDirectoryPipeline, escapeRegex } = require('../src/services/studentQuery');
const ApiError = require('../src/utils/ApiError');

const me = new mongoose.Types.ObjectId().toString();
const matchStage = (p) => p.pipeline[0].$match;

describe('Req 50-52 - directory query', () => {
  test('always restricts to advising students and paginates', () => {
    const p = buildDirectoryPipeline({}, me);
    expect(matchStage(p)).toEqual({ student_type: 'ADVISING' });
    expect(p.page).toBe(1);
    expect(p.limit).toBe(20);
  });

  test('limit is capped at 100 and page is at least 1', () => {
    const p = buildDirectoryPipeline({ limit: '9999', page: '-4' }, me);
    expect(p.limit).toBe(100);
    expect(p.page).toBe(1);
  });

  test('filters combine', () => {
    const p = buildDirectoryPipeline(
      { major: 'dmet', scheduleStatus: 'Draft,Reopened', advisingReason: 'probation', pendingRequestType: 'SLOT_CHANGE' }, me);
    expect(matchStage(p)).toMatchObject({
      major: { $in: ['DMET'] },
      workflow_status: { $in: ['Draft', 'Reopened'] },
      advising_reasons: { $in: ['PROBATION'] },
      pending_request_types: { $in: ['SLOT_CHANGE'] },
    });
  });

  test('advisor filter "me" resolves to the logged-in advisor ("My assigned students")', () => {
    const p = buildDirectoryPipeline({ advisorId: 'me' }, me);
    expect(String(matchStage(p).assigned_advisor_id.$in[0])).toBe(me);
  });

  test('advisor filter "unassigned" matches null', () => {
    expect(matchStage(buildDirectoryPipeline({ advisorId: 'unassigned' }, me)).assigned_advisor_id).toEqual({ $in: [null] });
  });

  test('search covers student ID, full name and email', () => {
    const stage = buildDirectoryPipeline({ q: '64-123' }, me).pipeline.find((s) => s.$match && s.$match.$or);
    expect(stage.$match.$or).toHaveLength(3);
    expect(stage.$match.$or[0].guc_student_id.test('64-12345')).toBe(true);
    expect(stage.$match.$or[1]['user.full_name'].test('Ahmed')).toBe(false);
  });

  test('search text is escaped so it cannot inject a regex', () => {
    expect(escapeRegex('a.*b(')).toBe('a\\.\\*b\\(');
    const stage = buildDirectoryPipeline({ q: '.*' }, me).pipeline.find((s) => s.$match && s.$match.$or);
    expect(stage.$match.$or[0].guc_student_id.test('64-12345')).toBe(false);
  });

  test('unknown filter values are rejected with 400', () => {
    expect(() => buildDirectoryPipeline({ scheduleStatus: 'Nonsense' }, me)).toThrow(ApiError);
    expect(() => buildDirectoryPipeline({ advisorId: 'abc' }, me)).toThrow(/Invalid advisor id/);
  });
});
