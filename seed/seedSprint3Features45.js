// Demo data for Sprint 3, Features 4 and 5. Run after `npm run seed:all`:   npm run seed:sprint3-4-5
//   Feature 4: every seeded advising student with visible courses, except one, opts in to the Study-Partner Finder
//              (one stays hidden to show that it is opt-in) for a project in one of their current courses (the one
//              most of them share, so listings overlap), some with a short note.
//   Feature 5: one pending one-time conflict request from a normal student, with a small PDF as proof, so the
//              Coordinator's "Class conflicts" page has something to review.
// Safe to run again: it replaces only its own data.
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const StudyPartnerSetting = require('../models/StudyPartnerSetting');
const ConflictRequest = require('../models/ConflictRequest');
const { loadSchedule } = require('../services/scheduleService');
const { currentCourses } = require('../controllers/studyPartnerController');
const { checkSessionDate, todayInCairo } = require('../services/conflictRules');

const NOTES = ['Looking for a project group', 'Happy to study together before the midterms', '', 'Need a partner for the lab project', ''];

// A tiny valid one-page PDF that says what it is.
function demoPdf(text) {
  const stream = `BT /F1 18 Tf 50 750 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** The next date on the class's weekday that passes the request's own date rules, or null. */
function nextSessionDate(slot, term) {
  const d = new Date(`${todayInCairo()}T00:00:00Z`);
  for (let i = 1; i < 200; i += 1) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.toISOString().slice(0, 10);
    if (!checkSessionDate(day, slot, term)) return day;
  }
  return null;
}

async function seedStudyPartners() {
  const advising = await StudentProfile.find({ student_type: 'ADVISING' }).sort({ guc_student_id: 1 }).lean();
  const codesOf = new Map();
  const popularity = new Map();
  for (const p of advising) {
    const codes = (await currentCourses(p._id)).map((c) => c.course_code);
    codesOf.set(p._id, codes);
    for (const code of codes) popularity.set(code, (popularity.get(code) || 0) + 1);
  }
  await StudyPartnerSetting.deleteMany({});
  await StudyPartnerSetting.insertMany(advising.map((p, i) => {
    const codes = [...codesOf.get(p._id)].sort((a, b) => popularity.get(b) - popularity.get(a) || a.localeCompare(b));
    // The first one (a final-year student) stays hidden, to show that it is opt-in. A student whose schedule is
    // not visible yet has no course to look for partners in, so stays hidden too.
    return { _id: p._id, visible: i !== 0 && codes.length > 0, course_code: codes[0] ?? null, note: NOTES[i % NOTES.length] };
  }));
  const visible = advising.filter((p, i) => i !== 0 && codesOf.get(p._id).length > 0).length;
  console.log(`Study partners: ${visible} of ${advising.length} advising students are looking for a project partner.`);
}

async function seedConflictRequest() {
  await ConflictRequest.deleteMany({});
  for (const profile of await StudentProfile.find({ student_type: 'NORMAL' }).sort({ guc_student_id: 1 }).lean()) {
    const schedule = await loadSchedule(profile._id);
    const slot = schedule?.slots.find((s) => s.type === 'LAB' || s.type === 'TUTORIAL');
    const term = schedule && await AcademicTerm.findById(schedule.term.term_id).lean();
    const date = slot && term && nextSessionDate(slot, term);
    if (!date) continue;
    const user = await User.findById(profile._id).lean();
    const proof = demoPdf(`Course announcement: Quiz 2 on ${date} at ${slot.start_time}`);
    await ConflictRequest.create({
      student_id: profile._id, student_type: 'NORMAL', term_id: term._id, offering_id: slot.offering_id,
      course_code: slot.course_code, course_name: slot.course_name,
      slot: { slot_id: slot.slot_id, type: slot.type, group_number: slot.group_number, day: slot.day,
        start_time: slot.start_time, end_time: slot.end_time, room: slot.room },
      session_date: date, reason_type: 'EVALUATION',
      reason_details: 'I have a quiz in a course from a higher semester at the same time. The announcement is attached.',
      requested_action: 'EXCUSED_ABSENCE',
      evidence: { file_name: 'quiz-announcement.pdf', mime_type: 'application/pdf', size_bytes: proof.length }, evidence_data: proof,
    });
    console.log(`Conflict request: ${user.full_name} (${profile.guc_student_id}), ${slot.course_code} on ${date}, pending.`);
    return;
  }
  console.log('Conflict request: no normal student has a class left this term, so none was created.');
}

(async () => {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  try {
    await seedStudyPartners();
    await seedConflictRequest();
  } finally {
    await mongoose.disconnect();
  }
})().catch((error) => { console.error(error); process.exit(1); });
