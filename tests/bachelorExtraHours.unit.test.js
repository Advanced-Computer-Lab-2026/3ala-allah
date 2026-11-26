// Person 3, Req 60: the humanities courses of a bachelor project become a Person 8 extra-hours request.
// No database: the models and Person 8's service are replaced by small fakes, so this checks only what Person 3 sends and when.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const resolve = (p) => require.resolve(path.join('..', p));
const lean = (value) => ({ lean: async () => value });
const calls = { create: [], withdraw: [] };
const data = {
  term: { _id: 'term-spring', academic_year: '2026/2027', season: 'SPRING' },
  profile: { _id: 's1', assigned_advisor_id: 'adv-1' },
  users: { s1: { _id: 's1', full_name: 'Student One' }, 'adv-1': { _id: 'adv-1', full_name: 'Dr. Assigned', role: 'ADVISOR' } },
  createFails: null,
};
const fake = (file, exports) => { require.cache[resolve(file)] = { id: resolve(file), filename: resolve(file), loaded: true, exports }; };
fake('models/AcademicTerm.js', { findOne: (q) => lean(q.academic_year === data.term.academic_year && q.season === data.term.season ? data.term : null) });
fake('models/StudentProfile.js', { findById: (id) => lean(id === 's1' ? data.profile : null) });
fake('models/User.js', { findById: (id) => lean(data.users[id] ?? null) });
fake('services/extraHours.js', {
  createRequest: async (args) => {
    calls.create.push(args);
    if (data.createFails) throw data.createFails;
    return { id: 'req-1', request_number: 'EH-1', status: 'PENDING_APPROVAL', total_hours: 4 };
  },
  withdraw: async (id, opts) => { calls.withdraw.push({ id, ...opts }); },
});
const { requestHumanities, undo } = require('../services/bachelorExtraHours');

const huma = (code) => ({ displayCode: code, code: code.replace(' ', ''), extraHours: true });
const core = (code) => ({ displayCode: code, code: code.replace(' ', ''), extraHours: false });
const base = { studentProfileId: 's1', academicYear: '2026-2027', season: 'SPRING' };
test.beforeEach(() => { calls.create.length = 0; calls.withdraw.length = 0; data.createFails = null; data.profile.assigned_advisor_id = 'adv-1'; });

test('Req 60: a placement with only core courses makes no extra-hours request', async () => {
  const out = await requestHumanities({ ...base, actor: { role: 'ADVISOR', _id: 'a' }, courses: [core('CSEN 701')] });
  assert.strictEqual(out, null);
  assert.strictEqual(calls.create.length, 0);
});

test('Req 60: only the humanities courses are requested, in the placement\'s term, in the Advisor\'s name', async () => {
  const advisor = { role: 'ADVISOR', _id: 'adv-2', full_name: 'Dr. Acting' };
  const out = await requestHumanities({ ...base, actor: advisor, courses: [core('CSEN 701'), huma('MNGT 601'), huma('SEM 101')] });
  assert.strictEqual(calls.create.length, 1);
  const sent = calls.create[0];
  assert.deepStrictEqual(sent.body.courseCodes, ['MNGT 601', 'SEM 101']);
  assert.strictEqual(sent.body.termId, 'term-spring'); // "2026-2027" matches the stored "2026/2027"
  assert.strictEqual(sent.advisor, advisor);
  assert.deepStrictEqual(out, { requestId: 'req-1', requestNumber: 'EH-1', advisorId: 'adv-2', totalHours: 4, status: 'PENDING_APPROVAL' });
});

test('Req 60: when a Coordinator adds the placement, the request is made in the assigned Advisor\'s name', async () => {
  const out = await requestHumanities({ ...base, actor: { role: 'COORDINATOR', _id: 'c1' }, courses: [huma('MNGT 601')] });
  assert.strictEqual(calls.create[0].advisor._id, 'adv-1');
  assert.strictEqual(out.advisorId, 'adv-1');
});

test('Req 60: a Coordinator cannot add humanities courses for a student without an assigned Advisor', async () => {
  data.profile.assigned_advisor_id = null;
  await assert.rejects(() => requestHumanities({ ...base, actor: { role: 'COORDINATOR', _id: 'c1' }, courses: [huma('MNGT 601')] }), (e) => e.status === 409 || e.statusCode === 409);
  assert.strictEqual(calls.create.length, 0);
});

test('Req 60: a term that does not exist is a clear 409 and nothing is requested', async () => {
  await assert.rejects(() => requestHumanities({ ...base, season: 'WINTER', actor: { role: 'ADVISOR', _id: 'a' }, courses: [huma('MNGT 601')] }), (e) => e.status === 409 || e.statusCode === 409);
  assert.strictEqual(calls.create.length, 0);
});

test('Req 60: Person 8\'s refusal (probation, hour limit, ...) is passed on unchanged', async () => {
  data.createFails = Object.assign(new Error('Students on probation cannot receive extra hours.'), { status: 409 });
  await assert.rejects(() => requestHumanities({ ...base, actor: { role: 'ADVISOR', _id: 'a' }, courses: [huma('MNGT 601')] }), /probation/);
});

test('Req 60: if the placement cannot be saved, the pending request is withdrawn again', async () => {
  await undo({ requestId: 'req-1', advisorId: 'adv-1' });
  assert.strictEqual(calls.withdraw.length, 1);
  assert.strictEqual(calls.withdraw[0].id, 'req-1');
  assert.strictEqual(calls.withdraw[0].advisorId, 'adv-1');
  await undo(null); // nothing to undo, no error
  assert.strictEqual(calls.withdraw.length, 1);
});
