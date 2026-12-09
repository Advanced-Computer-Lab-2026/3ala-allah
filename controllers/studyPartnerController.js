// Sprint 3, Feature 4: Study-Partner Finder (advising students).
// Advising students often take courses with students from other batches whom they do not know. A student who
// opts in can see the other opted-in advising students (name, GUC ID, GUC email, current courses) to form
// project groups. Students who share the most current courses come first.
//
//   GET  /api/study-partners/me     own setting { visible, note } and own current courses
//   PUT  /api/study-partners/me     { visible, note } turn the listing on or off
//   GET  /api/study-partners        ?course=CSEN%20401  the other visible advising students
//
// Privacy: off by default, and the list is only shown to students who are visible themselves (reciprocal).
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const StudyPartnerSetting = require('../models/StudyPartnerSetting');
const { NOTE_MAX } = require('../models/StudyPartnerSetting');
const { HttpError } = require('../services/httpError');
const { scheduleOf } = require('./scheduleController');

async function requireAdvisingStudent(userId) {
  const profile = await StudentProfile.findById(String(userId)).lean();
  if (!profile || profile.student_type !== 'ADVISING') {
    throw new HttpError(403, 'The study-partner finder is for advising students.');
  }
  return profile;
}

/**
 * The course codes and names a student is taking this term, from the schedule they can see themselves
 * (a draft that is not ready for review yet counts as no courses). Never throws.
 */
async function currentCourses(studentId) {
  try {
    const schedule = await scheduleOf(String(studentId), { asStudent: true });
    return schedule.courses.map((c) => ({ course_code: c.course_code, course_name: c.course_name }));
  } catch {
    return [];
  }
}

const settingView = (s) => ({ visible: Boolean(s?.visible), note: s?.note ?? '' });

// GET /api/study-partners/me
async function mySetting(req, res) {
  await requireAdvisingStudent(req.user._id);
  const setting = await StudyPartnerSetting.findById(req.user._id).lean();
  res.json({ ...settingView(setting), my_courses: await currentCourses(req.user._id) });
}

// PUT /api/study-partners/me
async function updateMySetting(req, res) {
  await requireAdvisingStudent(req.user._id);
  const { visible, note } = req.body ?? {};
  const errors = {};
  if (typeof visible !== 'boolean') errors.visible = 'Choose whether other students can see you.';
  if (note !== undefined && typeof note !== 'string') errors.note = 'The note must be text.';
  else if (typeof note === 'string' && note.trim().length > NOTE_MAX) errors.note = `Keep the note under ${NOTE_MAX} characters.`;
  if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', { errors });

  const update = { visible };
  if (typeof note === 'string') update.note = note.trim();
  const setting = await StudyPartnerSetting.findByIdAndUpdate(req.user._id, { $set: update },
    { upsert: true, returnDocument: 'after', runValidators: true }).lean();
  res.json(settingView(setting));
}

// GET /api/study-partners?course=
async function listPartners(req, res) {
  await requireAdvisingStudent(req.user._id);
  const mine = await StudyPartnerSetting.findById(req.user._id).lean();
  if (!mine?.visible) {
    throw new HttpError(403, 'Turn on "Show me to study partners" to see other students. Only students who share their details can see others.');
  }
  const course = typeof req.query.course === 'string' ? req.query.course.trim().toUpperCase() : '';

  const myCodes = new Set((await currentCourses(req.user._id)).map((c) => c.course_code));
  const visibleIds = (await StudyPartnerSetting.find({ visible: true, _id: { $ne: req.user._id } }).select('_id note').lean());
  const notes = new Map(visibleIds.map((s) => [s._id, s.note]));
  const ids = [...notes.keys()];

  const [profiles, users] = await Promise.all([
    StudentProfile.find({ _id: { $in: ids }, student_type: 'ADVISING' }).lean(),
    User.find({ _id: { $in: ids }, account_status: 'ACTIVE', role: 'STUDENT' }).select('full_name guc_email').lean(),
  ]);
  const userById = new Map(users.map((u) => [u._id, u]));

  const partners = [];
  for (const p of profiles) {
    const user = userById.get(p._id);
    if (!user) continue; // deactivated accounts are never listed
    const courses = await currentCourses(p._id);
    const shared = courses.filter((c) => myCodes.has(c.course_code)).map((c) => c.course_code);
    if (course && !courses.some((c) => c.course_code === course)) continue;
    partners.push({
      student_id: p._id, full_name: user.full_name, guc_email: user.guc_email, guc_student_id: p.guc_student_id,
      major: p.major ?? null, semester: p.current_semester ?? null, note: notes.get(p._id) || '',
      courses, shared_courses: shared,
    });
  }
  partners.sort((a, b) => b.shared_courses.length - a.shared_courses.length || a.full_name.localeCompare(b.full_name));
  res.json({ my_courses: [...myCodes].sort(), course: course || null, partners });
}

module.exports = { mySetting, updateMySetting, listPartners, currentCourses };
