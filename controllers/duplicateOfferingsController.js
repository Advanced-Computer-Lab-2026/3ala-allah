const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const { HttpError } = require('../services/httpError');
const { findClashes, withRemaining } = require('../services/offeringRules');

async function duplicateOfferings(req, res) {
  const { source_term_id: sourceId, target_term_id: targetId } = req.body ?? {};
  if (typeof sourceId !== 'string' || typeof targetId !== 'string' || sourceId === targetId) {
    throw new HttpError(400, 'Choose a previous source term and a different target term.');
  }
  const source = await AcademicTerm.findById(sourceId).lean();
  const target = await AcademicTerm.findById(targetId).lean();
  if (!source || !target || source.term_start >= target.term_start) {
    throw new HttpError(400, 'The source term must exist and start before the target term.');
  }
  const originals = await CourseOffering.find({ term_id: sourceId }).sort('course_code').lean();
  const existing = await CourseOffering.find({ term_id: targetId }).lean();
  const codes = new Set(existing.map(row => row.course_code));
  const copied = [];
  const skipped = [];
  for (const original of originals) {
    if (codes.has(original.course_code)) {
      skipped.push(original.course_code);
      continue;
    }
    const { course_id, course_code, course_name, instructors, eligible_groups } = original;
    const groups = original.groups.map(({ type, group_number, day, start_time, end_time, room, max_capacity }) =>
      ({ type, group_number, day, start_time, end_time, room, max_capacity }));
    const draft = await CourseOffering.create({
      course_id, course_code, course_name, instructors, eligible_groups, groups,
      term_id: targetId, academic_year: target.academic_year, season: target.season, is_published: false,
    });
    copied.push(draft.toObject());
  }
  const targetOfferings = [...existing, ...copied];
  res.status(201).json({
    message: `Copied ${copied.length} unpublished offerings. Skipped ${skipped.length} existing courses.`,
    copied: copied.map(draft => ({ ...withRemaining(draft), conflicts: findClashes(draft, targetOfferings) })),
    skipped,
  });
}

module.exports = { duplicateOfferings };
