'use strict';
// Controller smoke test against the TEAM's real pure services (gpa, academicHistory, curriculum data) with in-memory fakes
// for mongoose models, so it runs without MongoDB. Real-DB checks: see docs/person3/PERSON3_GUIDE.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { catalogueDocs } = require('../data/curriculum');

class Store { constructor() { this.docs = []; } }
const getPath = (d, k) => k.split('.').reduce((o, p) => (o == null ? o : o[p]), d);
const match = (d, q) => Object.entries(q || {}).every(([k, v]) => {
  if (k === '$and') return v.every((x) => match(d, x));
  if (k === '$or') return v.some((x) => match(d, x));
  const val = getPath(d, k);
  if (v && v.$in) return v.$in.includes(val);
  if (v && v.$gte) return val >= v.$gte && val <= v.$lte;
  if (v instanceof RegExp) return v.test(String(val ?? ''));
  return String(val) === String(v);
});
let n = 0;
function makeModel() {
  const st = new Store();
  const chain = (arr) => ({ select() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; }, lean: async () => arr });
  return {
    docs: st.docs,
    create: async (o) => { const d = { _id: String(++n), createdAt: new Date(), ...o }; if (!d.status) d.status = 'Pending'; st.docs.push(d); return d; },
    find: (q) => chain(st.docs.filter((d) => match(d, q))),
    findOne: (q) => ({ lean: async () => st.docs.find((d) => match(d, q)) || null }),
    findById: (id) => ({ lean: async () => st.docs.find((d) => d._id === id) || null }),
    exists: async (q) => st.docs.find((d) => match(d, q)) || null,
    countDocuments: async (q) => st.docs.filter((d) => match(d, q)).length,
    aggregate: async () => [],
    findOneAndUpdate: async (q, u, o = {}) => { let d = st.docs.find((x) => match(x, q)); if (d) Object.assign(d, u); else if (o.upsert) { d = { _id: String(++n), ...q, ...u }; st.docs.push(d); } return d || null; },
    updateOne: async (q, u) => { const d = st.docs.find((x) => match(x, q)); if (d) { if (u.$set) Object.assign(d, u.$set); else if (u.$addToSet) Object.entries(u.$addToSet).forEach(([k, v]) => { d[k] = [...new Set([...(d[k] || []), v])]; }); else if (u.$pull) Object.entries(u.$pull).forEach(([k, v]) => { d[k] = (d[k] || []).filter((x) => x !== v); }); else Object.assign(d, u); } return {}; },
    updateMany: async (q, u) => { let c = 0; st.docs.filter((d) => match(d, q)).forEach((d) => { c++; if (u.$set) Object.assign(d, u.$set); if (u.$pull && u.$pull.entries) d.entries = (d.entries || []).filter((e) => e.course_code !== u.$pull.entries.course_code); }); return { modifiedCount: c }; },
  };
}
const M = {};
['StudentProfile', 'User', 'Course', 'CourseOffering', 'AcademicRecord', 'AdvisingSchedule', 'Notification',
  'MandatoryRemovalRequest', 'MandatorySelection', 'BachelorPlacement'].forEach((k) => { M[k] = makeModel(); });
const notifications = [];
const stubs = {
  '/models/StudentProfile': M.StudentProfile, '/models/User': M.User, '/models/Course': M.Course, '/models/CourseOffering': M.CourseOffering,
  '/models/AcademicRecord': M.AcademicRecord, '/models/AdvisingSchedule': M.AdvisingSchedule,
  '/inAppNotifications': { createNotification: async (id, msg) => notifications.push({ id, msg }) },
  '/middleware/auth': { protect: (q, r, next) => next(), requireRole: (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : res.status(403).json({ message: 'no' })) },
  '/models/MandatoryRemovalRequest': M.MandatoryRemovalRequest, '/models/MandatorySelection': M.MandatorySelection, '/models/BachelorPlacement': M.BachelorPlacement,
};
const orig = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'mongoose') return { Schema: function () { this.index = () => {}; }, model: () => ({}), models: {} };
  const key = Object.keys(stubs).find((k) => request.endsWith(k));
  return key ? stubs[key] : orig.call(this, request, ...rest);
};

const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
// Controllers are async and throw HttpError (the router's handleErrors turns that into a response) - mimic that here.
const run = async (h, req) => { const r = res(); try { await h(req, r, () => {}); } catch (e) { r.status(e.status || 500).json({ message: e.message, errors: e.errors }); } return r; };
const advisor = { _id: 'adv-1', guc_email: 'adv@guc.edu.eg', full_name: 'Dr Adv', role: 'ADVISOR' };
const coordinator = { _id: 'co-1', guc_email: 'co@guc.edu.eg', full_name: 'Coord', role: 'COORDINATOR' };
const SID = '64-12345'; const PID = '11111111-1111-4111-8111-111111111111';
const rec = (code, grade, status, sitting = 'REGULAR', year = '2024-2025', season = 'WINTER') => ({ student_id: PID, course_code: code, grade, status, sitting, academic_year: year, semester_taken: season });

test('setup: team curriculum + one advising student', async () => {
  catalogueDocs().forEach((c) => M.Course.docs.push({ _id: c._id || c.course_code, ...c }));
  M.User.docs.push({ _id: PID, full_name: 'Sara Hassan', guc_email: 's@student.guc.edu.eg', role: 'STUDENT' });
  M.StudentProfile.docs.push({ _id: PID, guc_student_id: SID, student_type: 'ADVISING', major: 'CS', current_semester: 5, workflow_status: 'Draft', advising_reasons: ['FAILED_COURSES'], pending_request_types: [] });
  const passed = ['CSEN 102', 'MATH 103', 'CSEN 202', 'AS 102', 'RPW 401', 'MATH 203'].map((c) => rec(c, 'B', 'COMPLETED'));
  M.AcademicRecord.docs.push(...passed, rec('CSEN 301', 'F', 'FAILED'), rec('MATH 301', null, 'UNATTENDED'));
  assert.ok(M.Course.docs.length > 20);
});

test('req 59: summary uses the team GPA service, stored workflow status and computes allowance', async () => {
  const { getSummary } = require('../controllers/advisingSummaryController');
  const r = await run(getSummary, { user: advisor, params: { studentId: SID } });
  assert.equal(r.code, 200);
  assert.equal(r.body.scheduleStatus, 'Draft');
  assert.equal(r.body.allowance.standard, 30); // semester 5
  assert.ok(r.body.advisingReasons.some((x) => x.code === 'UNATTENDED'));
  assert.equal(r.body.bachelorProject.eligible, false); // CSEN 301 / MATH 301 + many sem 3-6 courses missing
  assert.equal((await run(getSummary, { user: advisor, params: { studentId: '99-99999' } })).code, 404);
  assert.equal((await run(getSummary, { user: advisor, params: { studentId: 'bad' } })).code, 400);
});

test('req 61/63: candidates come from latest attempts (failed + unattended) with catalogue hours', async () => {
  const { get, save } = require('../controllers/mandatoryCoursesController');
  const q = { method: 'GET', user: advisor, params: { studentId: SID }, query: { academicYear: '2026-2027', season: 'winter' } };
  const r = await run(get, q);
  assert.deepEqual(r.body.candidates.map((c) => c.code).sort(), ['CSEN 301', 'MATH 301']);
  assert.ok(r.body.candidates.every((c) => c.creditHours > 0));
  const bad = await run(save, { method: 'PUT', user: advisor, params: { studentId: SID }, body: { academicYear: '2026-2027', season: 'WINTER', courseCodes: ['PHYS 101'] } });
  assert.equal(bad.code, 422);
  const ok = await run(save, { method: 'PUT', user: advisor, params: { studentId: SID }, body: { academicYear: '2026-2027', season: 'WINTER', courseCodes: ['CSEN 301'] } });
  assert.equal(ok.code, 200); assert.deepEqual(ok.body.selectedCodes, ['CSEN 301']);
  const again = await run(get, q);
  assert.deepEqual(again.body.selection.selectedCodes, ['CSEN 301']); // display codes round-trip
});

test('reqs 64-69: removal flow, team flags (removal_approved, pending_request_types) and notification', async () => {
  const removal = require('../controllers/removalRequestController');
  const base = { studentId: SID, courseCode: 'CSEN 301', academicYear: '2026-2027', season: 'WINTER' };
  assert.equal((await run(removal.create, { user: advisor, body: { ...base, reasonType: 'DEFERRAL_OVER_157_HOURS', reasonText: 'Completed more than 157 hours' } })).code, 422);
  const ok = await run(removal.create, { user: advisor, body: { ...base, reasonType: 'MAKEUP_ELIGIBILITY', reasonText: 'First makeup is still available' } });
  assert.equal(ok.code, 201); assert.equal(ok.body.courseCode, 'CSEN 301');
  assert.deepEqual(M.StudentProfile.docs[0].pending_request_types, ['MANDATORY_COURSE_REMOVAL']);
  assert.equal((await run(removal.create, { user: advisor, body: { ...base, reasonType: 'MAKEUP_ELIGIBILITY', reasonText: 'First makeup is still available' } })).code, 409);

  const list = await run(removal.list, { user: coordinator, query: { q: '12345', status: 'Pending' } });
  assert.equal(list.body.total, 1);
  assert.equal((await run(removal.list, { user: advisor, query: {} })).body.total, 1); // advisor sees own
  const id = list.body.items[0]._id;
  assert.equal((await run(removal.decide, { user: coordinator, params: { id }, body: { decision: 'Approved', responseNote: ' ' } })).code, 400);

  M.AdvisingSchedule.docs.push({ _id: 's1', student_id: PID, entries: [{ course_code: 'CSEN 301' }, { course_code: 'CSEN 501' }] });
  const done = await run(removal.decide, { user: coordinator, params: { id }, body: { decision: 'Approved', responseNote: 'Makeup allowed' } });
  assert.equal(done.body.request.status, 'Approved');
  assert.equal(done.body.draft.draftChanged, true);
  assert.deepEqual(M.AdvisingSchedule.docs[0].entries.map((e) => e.course_code), ['CSEN 501']);
  assert.equal(M.AcademicRecord.docs.find((r) => r.course_code === 'CSEN 301' && r.status === 'FAILED').removal_approved, true);
  assert.deepEqual(M.StudentProfile.docs[0].pending_request_types, []);
  assert.equal(notifications[0].id, 'adv-1');
  assert.equal((await run(removal.decide, { user: coordinator, params: { id }, body: { decision: 'Rejected', responseNote: 'x' } })).code, 409);
});

test('req 61 consistency: approved course is no longer a candidate; req 70 eligible uses published offerings', async () => {
  const { get, eligible } = require('../controllers/mandatoryCoursesController');
  const q = { method: 'GET', user: advisor, params: { studentId: SID }, query: { academicYear: '2026-2027', season: 'WINTER' } };
  assert.deepEqual((await run(get, q)).body.candidates.map((c) => c.code), ['MATH 301']);
  M.CourseOffering.docs.push({ _id: 'o1', course_code: 'CSEN 501', academic_year: '2026/2027', season: 'WINTER', is_published: true },
    { _id: 'o2', course_code: 'CSEN 503', academic_year: '2026/2027', season: 'WINTER', is_published: false });
  const e = await run(eligible, q);
  const codes = e.body.courses.map((c) => c.code);
  assert.ok(codes.includes('CSEN 501'), codes.join());
  assert.ok(!codes.includes('CSEN 503')); // unpublished
  assert.ok(!codes.includes('MATH 301') && !codes.includes('CSEN 102')); // mandatory / completed
});
