// Command-prompt test of Person 5's endpoints against the REAL server and database.
// 1) window 1:  npm run dev
// 2) window 2:  npm run smoke
// It finds seeded users in MongoDB, makes login tokens for them (same secret as server.js),
// calls every Req 50-59/61 endpoint, prints PASS/FAIL for each check and saves a transcript PDF.
const fs = require('fs');
const path = require('path');

const BASE = process.env.API_URL || `http://localhost:${process.env.PORT || 5050}`;

async function runSmoke({ tokens, ids, log = console.log, pdfPath }) {
  let passed = 0;
  let failed = 0;
  const check = (name, ok, detail = '') => {
    if (ok) passed += 1; else failed += 1;
    log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  -> ${detail}` : ''}`);
  };
  const call = async (method, url, token, body) => {
    const res = await fetch(BASE + url, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, type, data };
  };
  const is = (r, status) => r.status === status;
  const why = (r) => `status ${r.status}${r.data?.message ? `: ${r.data.message}` : ''}`;
  const enc = encodeURIComponent;

  log(`\nTesting ${BASE}\n`);
  log('--- Req 50-53: advising student list (Advisor) ---');
  let r = await call('GET', '/api/advising/students?limit=100', tokens.advisor);
  check('Req 50  list all advising students', is(r, 200) && r.data.total > 0, why(r));
  const rows = r.data.students || [];
  check('Req 50  rows show advisor, workflow status, blocking step, last update',
    rows.length > 0 && rows.every((s) => 'assignedAdvisor' in s && s.workflowStatus && s.blockingStep && 'lastUpdated' in s));
  check('Req 50  includes students assigned to other advisors',
    rows.some((s) => s.assignedAdvisor && s.assignedAdvisor.id !== ids.advisor) || rows.length === 0);
  check('Req 50  only advising students are listed', !rows.some((s) => s.id === ids.normalStudent));

  const target = rows.find((s) => s.id === ids.advisingStudent) || rows[0];
  if (target) {
    r = await call('GET', `/api/advising/students?search=${enc(target.studentId.slice(0, 5))}`, tokens.advisor);
    check(`Req 51  search by student ID "${target.studentId.slice(0, 5)}"`, is(r, 200) && r.data.students.some((s) => s.id === target.id), why(r));
    r = await call('GET', `/api/advising/students?search=${enc(target.fullName.split(' ')[0].toLowerCase())}`, tokens.advisor);
    check('Req 51  search by name (case-insensitive)', is(r, 200) && r.data.students.some((s) => s.id === target.id), why(r));
    r = await call('GET', `/api/advising/students?search=${enc(target.email.split('@')[0])}`, tokens.advisor);
    check('Req 51  search by GUC email', is(r, 200) && r.data.students.some((s) => s.id === target.id), why(r));
  }
  r = await call('GET', '/api/advising/students?advisor=me&limit=100', tokens.advisor);
  check('Req 52  filter "My assigned students"', is(r, 200) && r.data.students.every((s) => s.assignedAdvisor?.id === ids.advisor), why(r));
  r = await call('GET', '/api/advising/students?reason=PROBATION&limit=100', tokens.advisor);
  check('Req 52  filter by advising reason (Probation)', is(r, 200) && r.data.students.every((s) => s.advisingReasons.includes('PROBATION')), why(r));
  r = await call('GET', '/api/advising/students?major=CS&reason=PROBATION&limit=100', tokens.advisor);
  check('Req 52  filters combine (CS + Probation)', is(r, 200) && r.data.students.every((s) => s.major === 'CS' && s.advisingReasons.includes('PROBATION')), why(r));
  r = await call('GET', '/api/advising/students/filter-options', tokens.advisor);
  check('Req 52  filter dropdown values', is(r, 200) && r.data.advisors?.[0]?.value === 'me', why(r));
  r = await call('GET', `/api/advising/students/${ids.advisingStudent}`, tokens.advisor);
  check('Req 53  open a selected student', is(r, 200) && r.data.student?.id === ids.advisingStudent, why(r));
  r = await call('GET', `/api/advising/students/${ids.normalStudent}`, tokens.advisor);
  check('Req 53  normal student cannot be opened (403)', is(r, 403), why(r));

  log('\n--- Req 54-56: academic history and transcript ---');
  r = await call('GET', `/api/academic/${ids.advisingStudent}/history`, tokens.advisor);
  check('Req 54  advisor views history', is(r, 200) && Array.isArray(r.data.completed) && Array.isArray(r.data.current) && Array.isArray(r.data.remaining), why(r));
  if (is(r, 200)) {
    const h = r.data;
    log(`        GPA ${h.summary.gpa ?? '-'} | completed ${h.summary.completedHours} h | ${h.completed.length} completed, ${h.current.length} current, ${h.remaining.length} remaining`);
    check('Req 54  remaining courses show hours, prerequisites, offering season',
      h.remaining.every((c) => c.creditHours != null && Array.isArray(c.prerequisites) && c.offeringSeason));
  }
  r = await call('GET', '/api/academic/me/history', tokens.student);
  check('Req 54  advising student views own history ("me")', is(r, 200), why(r));
  r = await call('GET', `/api/academic/${ids.otherAdvisingStudent}/history`, tokens.student);
  check("Req 54  student cannot view another student's history (403)", is(r, 403), why(r));
  r = await call('GET', '/api/academic/me/history', tokens.normalStudent);
  check('Req 54  normal student is refused (403)', is(r, 403), why(r));

  r = await call('GET', '/api/academic/me/transcript/years', tokens.student);
  const years = r.data.years || [];
  check('Req 55  list attended years', is(r, 200) && years.length > 0, why(r));
  const year = years[1] || years[0];
  if (year) {
    r = await call('GET', `/api/academic/me/transcript?year=${enc(year)}`, tokens.student);
    check(`Req 55  transcript of ${year}`, is(r, 200) && r.data.sections?.length > 0, why(r));
    if (is(r, 200)) log(`        sections: ${r.data.sections.map((s) => s.title).join(', ')} | year GPA ${r.data.yearGpa ?? '-'}`);
    r = await call('GET', `/api/academic/me/transcript/pdf?year=${enc(year)}`, tokens.student);
    const isPdf = is(r, 200) && r.type.includes('application/pdf') && Buffer.isBuffer(r.data) && r.data.subarray(0, 4).toString() === '%PDF';
    check('Req 56  download transcript PDF', isPdf, why(r));
    if (isPdf && pdfPath) { fs.writeFileSync(pdfPath, r.data); log(`        saved to ${pdfPath}`); }
    r = await call('GET', `/api/academic/${ids.otherAdvisingStudent}/transcript/pdf?year=${enc(year)}`, tokens.student);
    check("Req 56  student cannot download another student's transcript (403)", is(r, 403), why(r));
  }
  r = await call('GET', '/api/academic/me/transcript?year=1990/1991', tokens.student);
  check('Req 55  year never attended (404)', is(r, 404), why(r));

  log('\n--- Req 57-58: scheduling preferences ---');
  r = await call('GET', '/api/preferences/me', tokens.student);
  check('Req 57  student loads own preferences', is(r, 200), why(r));
  const before = r.data;
  const newPrefs = {
    items: [{ type: 'DAY_OFF', day: 'THURSDAY' }, { type: 'AVOIDED_TIME', from: '08:15', to: '10:00' }, { type: 'PREFERRED_GROUP', group: 'T12' }],
    note: 'smoke test',
  };
  r = await call('PUT', '/api/preferences/me', tokens.student, newPrefs);
  if (before?.deadlinePassed) {
    check('Req 57  saving is blocked after the advising deadline (403)', is(r, 403), why(r));
  } else {
    check('Req 57  submit ranked preferences', is(r, 200) && r.data.items.map((i) => i.priority).join() === '1,2,3', why(r));
    r = await call('PUT', '/api/preferences/me', tokens.student, { items: [{ type: 'PREFERRED_DAY', day: 'FRIDAY' }] });
    check('Req 57  invalid preference rejected (400)', is(r, 400), why(r));
    r = await call('GET', `/api/preferences/${ids.advisingStudent}`, tokens.advisor);
    check('Req 58  advisor sees priority order and last update',
      is(r, 200) && r.data.items[0]?.label === 'Desired day off: Thursday' && Boolean(r.data.updatedAt), why(r));
    if (before?.submitted) {
      await call('PUT', '/api/preferences/me', tokens.student, { items: before.items.map(({ label, priority, ...it }) => it), note: before.note });
      log('        (your previous preferences were restored)');
    }
  }
  r = await call('PUT', '/api/preferences/me', tokens.normalStudent, { items: [] });
  check('Req 57  normal student cannot submit (403)', is(r, 403), why(r));
  r = await call('GET', `/api/preferences/${ids.advisingStudent}`, tokens.student);
  check('Req 58  students cannot use the advisor view (403)', is(r, 403), why(r));

  log('\n--- Req 61 and 59: eligibility and advising information ---');
  r = await call('GET', `/api/academic/${ids.advisingStudent}/mandatory-courses`, tokens.advisor);
  check('Req 61  mandatory-course candidates', is(r, 200) && Array.isArray(r.data.courses), why(r));
  if (is(r, 200)) log(`        ${r.data.courses.map((c) => `${c.code} (${c.reasonLabel})`).join(', ') || 'none for this student'}`);
  r = await call('GET', '/api/academic/me/mandatory-courses', tokens.student);
  check('Req 61  students cannot open it (403)', is(r, 403), why(r));
  r = await call('GET', `/api/academic/${ids.advisingStudent}/advising-info`, tokens.admin || tokens.advisor);
  check('Req 59  advising info (reasons, allowance, status, bachelor eligibility)',
    is(r, 200) && r.data.creditHourAllowance?.allowed > 0 && typeof r.data.bachelorProject?.eligible === 'boolean', why(r));
  if (is(r, 200)) log(`        reasons: ${r.data.advisingReasonLabels.join(', ') || '-'} | allowed ${r.data.creditHourAllowance.allowed} h | bachelor: ${r.data.bachelorProject.eligible ? 'eligible' : 'not eligible'}`);

  log('\n--- Security ---');
  r = await call('GET', '/api/advising/students');
  check('no token is refused (401)', is(r, 401), why(r));
  r = await call('GET', '/api/advising/students', tokens.student);
  check('students cannot open the advisor list (403)', is(r, 403), why(r));

  log(`\n${passed} passed, ${failed} failed`);
  return { passed, failed };
}

async function main() {
  const mongoose = require('mongoose');
  const jwt = require('jsonwebtoken');
  const User = require('../models/User');
  const StudentProfile = require('../models/StudentProfile');
  const secret = process.env.JWT_SECRET || 'dev-secret';

  try {
    await fetch(BASE);
  } catch {
    console.log(`Cannot reach ${BASE}. Start the server first in another window:  npm run dev`);
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  const advisor = await User.findOne({ role: 'ADVISOR', account_status: 'ACTIVE' }).sort('full_name').lean();
  const admin = await User.findOne({ role: 'ADMIN' }).lean();
  const advising = await StudentProfile.find({ student_type: 'ADVISING' }).sort('guc_student_id').lean();
  const activeIds = (await User.find({ _id: { $in: advising.map((p) => p._id) }, account_status: 'ACTIVE' }).lean()).map((u) => u._id);
  const activeAdvising = advising.filter((p) => activeIds.includes(p._id));
  const normal = await StudentProfile.findOne({ student_type: 'NORMAL' }).lean();
  await mongoose.disconnect();

  if (!advisor || activeAdvising.length < 2 || !normal) {
    console.log('Not enough seeded data. Run:  npm run seed   then   npm run seed:academic');
    process.exit(1);
  }
  const sign = (id) => jwt.sign({ id }, secret, { expiresIn: '1h' });
  const { failed } = await runSmoke({
    tokens: { advisor: sign(advisor._id), admin: admin && sign(admin._id), student: sign(activeAdvising[0]._id), normalStudent: sign(normal._id) },
    ids: { advisor: advisor._id, advisingStudent: activeAdvising[0]._id, otherAdvisingStudent: activeAdvising[1]._id, normalStudent: normal._id },
    pdfPath: path.join(process.cwd(), 'transcript-test.pdf'),
  });
  process.exit(failed ? 1 : 0);
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { runSmoke };
