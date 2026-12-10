// Sprint 3, Feature 4: Study-Partner Finder (advising students).
// Advising students often take courses with students from other batches whom they do not know. A student who
// opts in names the course the project is in (one of their own current courses) and can see the other opted-in
// advising students (name, GUC ID, GUC email, current courses) to form project groups. A listing is only shown
// to students who are taking its course now. Students who share the most current courses come first.
//
//   GET  /api/study-partners/me     own setting { visible, course_code, note } and own current courses
//   PUT  /api/study-partners/me     { visible, course_code, note } turn the listing on or off; course_code is
//                                   required to turn it on and must be one of the student's current courses
//   GET  /api/study-partners        ?course=CSEN%20401  the other visible listings for the student's courses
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

const settingView = (s) => ({ visible: Boolean(s?.visible), course_code: s?.course_code ?? null, note: s?.note ?? '' });

// GET /api/study-partners/me
async function mySetting(req, res) {
  await requireAdvisingStudent(req.user._id);
  const setting = await StudyPartnerSetting.findById(req.user._id).lean();
  res.json({ ...settingView(setting), my_courses: await currentCourses(req.user._id) });
}

// PUT /api/study-partners/me
async function updateMySetting(req, res) {
  await requireAdvisingStudent(req.user._id);
  const { visible, note, course_code: rawCourse } = req.body ?? {};
  const errors = {};
  if (typeof visible !== 'boolean') errors.visible = 'Choose whether other students can see you.';
  const courseCode = typeof rawCourse === 'string' ? rawCourse.trim().toUpperCase() : '';
  if (rawCourse !== undefined && rawCourse !== null && typeof rawCourse !== 'string') errors.course_code = 'The course must be a course code.';
  else if (visible === true) {
    const myCodes = (await currentCourses(req.user._id)).map((c) => c.course_code);
    if (!courseCode) errors.course_code = 'Choose the course your project is in.';
    else if (!myCodes.includes(courseCode)) errors.course_code = 'Choose one of the courses you are taking this term.';
  }
  if (note !== undefined && typeof note !== 'string') errors.note = 'The note must be text.';
  else if (typeof note === 'string' && note.trim().length > NOTE_MAX) errors.note = `Keep the note under ${NOTE_MAX} characters.`;
  if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', { errors });

  const update = { visible };
  if (typeof note === 'string') update.note = note.trim();
  if (visible) update.course_code = courseCode; // hiding keeps the last course so it is pre-selected next time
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
  // Only listings for a course the viewer is taking now.
  const listings = await StudyPartnerSetting.find({ visible: true, _id: { $ne: req.user._id }, course_code: { $in: [...myCodes] } })
    .select('_id note course_code').lean();
  const byId = new Map(listings.map((s) => [s._id, s]));
  const ids = [...byId.keys()];

  const [profiles, users] = await Promise.all([
    StudentProfile.find({ _id: { $in: ids }, student_type: 'ADVISING' }).lean(),
    User.find({ _id: { $in: ids }, account_status: 'ACTIVE', role: 'STUDENT' }).select('full_name guc_email').lean(),
  ]);
  const userById = new Map(users.map((u) => [u._id, u]));

  const partners = [];
  for (const p of profiles) {
    const user = userById.get(p._id);
    if (!user) continue; // deactivated accounts are never listed
    const listing = byId.get(p._id);
    if (course && listing.course_code !== course) continue;
    const courses = await currentCourses(p._id);
    // A listing for a course its owner no longer takes (dropped, or schedule not visible yet) is not shown.
    const projectCourse = courses.find((c) => c.course_code === listing.course_code);
    if (!projectCourse) continue;
    const shared = courses.filter((c) => myCodes.has(c.course_code)).map((c) => c.course_code);
    partners.push({
      student_id: p._id, full_name: user.full_name, guc_email: user.guc_email, guc_student_id: p.guc_student_id,
      major: p.major ?? null, semester: p.current_semester ?? null, note: listing.note || '',
      project_course: projectCourse, courses, shared_courses: shared,
    });
  }
  partners.sort((a, b) => b.shared_courses.length - a.shared_courses.length || a.full_name.localeCompare(b.full_name));
  res.json({ my_courses: [...myCodes].sort(), course: course || null, partners });
}

module.exports = { mySetting, updateMySetting, listPartners, currentCourses };
