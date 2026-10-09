// Pure functions (no database) for Person 5's academic requirements.
// Controllers load the data, these functions turn it into what the pages show.
//   Req 54  buildAcademicHistory     completed / current / remaining courses + GPA + hours
//   Req 55  listAttendedYears, buildTranscript
//   Req 59  creditHourAllowance, advisingReasons, bachelorEligibility
//   Req 61  mandatoryCandidates      failed + unattended courses
const { computeGpa, isProbationGpa, PROBATION_GPA } = require('./gradeScale');
const { ELECTIVE_SLOTS, ENGLISH_CODES } = require('../data/curriculum');

const SEASON_ORDER = { WINTER: 0, SPRING: 1, SUMMER: 2 };
const ATTEMPT_ORDER = { REGULAR: 0, FIRST_MAKEUP: 1, SECOND_MAKEUP: 2 };
const SEASON_LABEL = { WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer', BOTH: 'Winter & Spring' };
const ATTEMPT_LABEL = { REGULAR: 'Regular', FIRST_MAKEUP: 'First makeup', SECOND_MAKEUP: 'Second makeup' };
const MAJORS = ['CS', 'DMET'];

// Chronological order of attempts: year, then season, then regular -> 1st makeup -> 2nd makeup.
function compareAttempts(a, b) {
  return (
    String(a.academic_year).localeCompare(String(b.academic_year)) ||
    (SEASON_ORDER[a.season] ?? 9) - (SEASON_ORDER[b.season] ?? 9) ||
    (ATTEMPT_ORDER[a.attempt || 'REGULAR'] ?? 9) - (ATTEMPT_ORDER[b.attempt || 'REGULAR'] ?? 9)
  );
}

const hoursOf = (catalogue, code) => catalogue.get(code)?.creditHours ?? 0;
const isGraded = (r) => (r.status === 'COMPLETED' || r.status === 'FAILED') && r.grade_points != null;

/**
 * Collapses all attempts of each course into one outcome.
 * passed      : at least one COMPLETED attempt
 * inProgress  : being taken now and not passed yet
 * final       : the attempt whose grade counts (last passing attempt, else last graded attempt)
 * latest      : the most recent attempt of any status
 */
function courseOutcomes(records) {
  const byCourse = new Map();
  for (const r of [...records].sort(compareAttempts)) {
    if (!byCourse.has(r.course_code)) byCourse.set(r.course_code, []);
    byCourse.get(r.course_code).push(r);
  }
  const outcomes = new Map();
  for (const [code, attempts] of byCourse) {
    const passedAttempts = attempts.filter((a) => a.status === 'COMPLETED');
    const graded = attempts.filter(isGraded);
    const passed = passedAttempts.length > 0;
    outcomes.set(code, {
      code,
      attempts,
      passed,
      inProgress: !passed && attempts.some((a) => a.status === 'IN_PROGRESS'),
      final: passed ? passedAttempts[passedAttempts.length - 1] : graded[graded.length - 1] || null,
      latest: attempts[attempts.length - 1],
    });
  }
  return outcomes;
}

/** Cumulative GPA: one grade per course (the `final` attempt), weighted by credit hours. */
function cumulativeGpa(outcomes, catalogue) {
  return computeGpa(
    [...outcomes.values()]
      .filter((o) => o.final && o.final.grade_points != null)
      .map((o) => ({ points: o.final.grade_points, hours: hoursOf(catalogue, o.code) }))
  );
}

const completedHours = (outcomes, catalogue) =>
  [...outcomes.values()].filter((o) => o.passed).reduce((sum, o) => sum + hoursOf(catalogue, o.code), 0);

/** Courses in the major's study plan. An undeclared major only gets the courses common to both. */
function curriculumFor(major, catalogue) {
  const courses = [...catalogue.values()].filter((c) => c.type !== 'ELECTIVE');
  const semesterIn = (c, m) => c.curriculum.find((x) => x.major === m)?.semester;
  if (MAJORS.includes(major)) {
    return courses
      .filter((c) => semesterIn(c, major) != null)
      .map((c) => ({ ...c, semester: semesterIn(c, major) }));
  }
  return courses
    .filter((c) => MAJORS.every((m) => semesterIn(c, m) != null))
    .map((c) => ({ ...c, semester: Math.min(...MAJORS.map((m) => semesterIn(c, m))) }));
}

const describeAttempt = (r) =>
  r && {
    academicYear: r.academic_year,
    season: r.season,
    seasonLabel: SEASON_LABEL[r.season],
    attempt: r.attempt || 'REGULAR',
    attemptLabel: ATTEMPT_LABEL[r.attempt || 'REGULAR'],
    grade: r.grade_letter || null,
    gradePoints: r.grade_points ?? null,
    status: r.status,
  };

const prereqStatus = (codes, outcomes) =>
  codes.map((code) => ({ code, met: Boolean(outcomes.get(code)?.passed) }));

// ---------------------------------------------------------------- Req 54
/**
 * @param {object} p
 * @param {object} p.profile   student_profiles document (lean)
 * @param {object} p.user      users document of the student
 * @param {object|null} p.advisor  users document of the assigned advisor
 * @param {object[]} p.records academic_records of the student
 * @param {Map} p.catalogue    from courseCatalog.loadCatalogue()
 */
function buildAcademicHistory({ profile, user, advisor, records, catalogue }) {
  const outcomes = courseOutcomes(records);
  const course = (code) => catalogue.get(code) || { code, name: code, creditHours: 0, prerequisites: [] };

  const completed = [...outcomes.values()]
    .filter((o) => o.passed)
    .map((o) => ({
      code: o.code,
      name: course(o.code).name,
      creditHours: course(o.code).creditHours,
      type: course(o.code).type || null,
      ...describeAttempt(o.final),
      attemptsCount: o.attempts.filter((a) => a.status !== 'IN_PROGRESS').length,
    }))
    .sort((a, b) => compareAttempts(
      { academic_year: a.academicYear, season: a.season, attempt: a.attempt },
      { academic_year: b.academicYear, season: b.season, attempt: b.attempt }
    ) || a.code.localeCompare(b.code));

  const current = [...outcomes.values()]
    .filter((o) => o.inProgress)
    .map((o) => {
      const now = o.attempts.find((a) => a.status === 'IN_PROGRESS');
      return {
        code: o.code,
        name: course(o.code).name,
        creditHours: course(o.code).creditHours,
        academicYear: now.academic_year,
        season: now.season,
        seasonLabel: SEASON_LABEL[now.season],
        isRetake: o.attempts.some((a) => a.status === 'FAILED' || a.status === 'UNATTENDED'),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  const remaining = curriculumFor(profile.major, catalogue)
    .filter((c) => !outcomes.get(c.code)?.passed && !outcomes.get(c.code)?.inProgress)
    .map((c) => {
      const previous = outcomes.get(c.code)?.latest;
      return {
        code: c.code,
        name: c.name,
        creditHours: c.creditHours,
        type: c.type,
        semester: c.semester,
        offeringSeason: c.offeringSeason,
        offeringSeasonLabel: SEASON_LABEL[c.offeringSeason] || c.offeringSeason,
        prerequisites: prereqStatus(c.prerequisites, outcomes),
        previousResult: previous ? previous.status : null, // FAILED / UNATTENDED / null (never taken)
      };
    })
    .sort((a, b) => a.semester - b.semester || a.code.localeCompare(b.code));

  // Electives: the plan asks for 2 in semester 9 and 2 in semester 10.
  const electivesTaken = [...outcomes.values()].filter(
    (o) => catalogue.get(o.code)?.type === 'ELECTIVE' && (o.passed || o.inProgress)
  ).length;
  let toSkip = electivesTaken;
  for (const slot of ELECTIVE_SLOTS) {
    for (let i = 0; i < slot.count; i += 1) {
      if (toSkip > 0) { toSkip -= 1; continue; }
      remaining.push({
        code: null,
        name: 'Elective (any elective from the course catalogue)',
        creditHours: 4,
        type: 'ELECTIVE',
        semester: slot.semester,
        offeringSeason: 'BOTH',
        offeringSeasonLabel: SEASON_LABEL.BOTH,
        prerequisites: [],
        previousResult: null,
      });
    }
  }

  const gpa = cumulativeGpa(outcomes, catalogue);
  return {
    student: {
      id: profile._id,
      fullName: user?.full_name ?? null,
      email: user?.guc_email ?? null,
      studentId: profile.guc_student_id,
      major: profile.major || 'Undeclared',
      currentSemester: profile.current_semester ?? null,
      academicStanding: profile.academic_standing ?? null,
      advisor: advisor ? { id: advisor._id, fullName: advisor.full_name, email: advisor.guc_email } : null,
    },
    summary: {
      gpa,
      completedHours: completedHours(outcomes, catalogue),
      currentHours: current.reduce((s, c) => s + c.creditHours, 0),
      remainingHours: remaining.reduce((s, c) => s + c.creditHours, 0),
      onProbation: isProbationGpa(gpa),
    },
    completed,
    current,
    remaining,
  };
}

// ---------------------------------------------------------------- Req 55
const listAttendedYears = (records) =>
  [...new Set(records.map((r) => r.academic_year))].sort((a, b) => b.localeCompare(a)); // newest first

const TRANSCRIPT_SECTIONS = [
  { key: 'WINTER', title: 'Winter', match: (r) => r.season === 'WINTER' && (r.attempt || 'REGULAR') === 'REGULAR' },
  { key: 'SPRING', title: 'Spring', match: (r) => r.season === 'SPRING' && (r.attempt || 'REGULAR') === 'REGULAR' },
  { key: 'SUMMER', title: 'Summer', match: (r) => r.season === 'SUMMER' && (r.attempt || 'REGULAR') === 'REGULAR' },
  { key: 'FIRST_MAKEUP', title: 'First Makeup', match: (r) => r.attempt === 'FIRST_MAKEUP' },
  { key: 'SECOND_MAKEUP', title: 'Second Makeup', match: (r) => r.attempt === 'SECOND_MAKEUP' },
];

/** Transcript of one attended academic year, split into Winter/Spring/Summer/1st/2nd makeup. */
function buildTranscript({ records, year, catalogue }) {
  const yearRecords = records.filter((r) => r.academic_year === year).sort(compareAttempts);
  const sections = TRANSCRIPT_SECTIONS.map(({ key, title, match }) => {
    const rows = yearRecords.filter(match).map((r) => ({
      code: r.course_code,
      name: catalogue.get(r.course_code)?.name ?? r.course_code,
      creditHours: hoursOf(catalogue, r.course_code),
      season: r.season,
      seasonLabel: SEASON_LABEL[r.season],
      grade: r.status === 'IN_PROGRESS' ? null : r.grade_letter || null,
      gradePoints: r.status === 'IN_PROGRESS' ? null : r.grade_points ?? null,
      status: r.status,
    }));
    return {
      key,
      title,
      rows,
      termGpa: computeGpa(rows.filter((x) => x.status === 'COMPLETED' || x.status === 'FAILED')
        .map((x) => ({ points: x.gradePoints, hours: x.creditHours }))),
      hoursAttempted: rows.filter((x) => x.status !== 'IN_PROGRESS').reduce((s, x) => s + x.creditHours, 0),
      hoursEarned: rows.filter((x) => x.status === 'COMPLETED').reduce((s, x) => s + x.creditHours, 0),
    };
  }).filter((s) => s.rows.length > 0);

  const upToYear = records.filter((r) => r.academic_year <= year);
  const yearOutcomes = courseOutcomes(yearRecords);
  return {
    academicYear: year,
    sections,
    yearGpa: cumulativeGpa(yearOutcomes, catalogue),
    cumulativeGpa: cumulativeGpa(courseOutcomes(upToYear), catalogue),
    hoursEarnedThisYear: completedHours(yearOutcomes, catalogue),
    cumulativeHoursEarned: completedHours(courseOutcomes(upToYear), catalogue),
  };
}

// ---------------------------------------------------------------- Req 61
/**
 * Failed and unattended courses that were never passed afterwards. They are mandatory
 * for the next schedule unless a Coordinator approved their removal (Req 69, Sprint 2).
 * Courses the student is retaking right now are not listed again.
 */
function mandatoryCandidates({ records, catalogue, removedCodes = [] }) {
  const removed = new Set(removedCodes);
  return [...courseOutcomes(records).values()]
    .filter((o) => !o.passed && !o.inProgress && ['FAILED', 'UNATTENDED'].includes(o.latest.status))
    .map((o) => {
      const c = catalogue.get(o.code) || { name: o.code, creditHours: 0, prerequisites: [], offeringSeason: 'BOTH' };
      return {
        code: o.code,
        name: c.name,
        creditHours: c.creditHours,
        reason: o.latest.status, // FAILED | UNATTENDED
        reasonLabel: o.latest.status === 'FAILED' ? 'Failed' : 'Unattended',
        lastAttempt: describeAttempt(o.latest),
        failedAttempts: o.attempts.filter((a) => a.status === 'FAILED').length,
        offeringSeason: c.offeringSeason,
        offeringSeasonLabel: SEASON_LABEL[c.offeringSeason] || c.offeringSeason,
        prerequisites: c.prerequisites,
        recommendedSemester: c.recommendedSemester ?? null,
        mandatory: !removed.has(o.code),
        removalApproved: removed.has(o.code),
      };
    })
    .sort((a, b) => (a.recommendedSemester ?? 99) - (b.recommendedSemester ?? 99) || a.code.localeCompare(b.code));
}

// ---------------------------------------------------------------- Req 59
/**
 * Standard allowance: 34 h (semesters 1-4), 30 h (5-6), 28 h (7), 24 h (8+).
 * Probation: 25 % less, decimals rounded up, e.g. 34 × 0.75 = 25.5 -> 26.
 * (The sheet only lists semesters 3-4 for 34 h; semesters 1-2 use 34 h too.)
 */
function creditHourAllowance(semester, onProbation) {
  const s = Number(semester) || 1;
  const standard = s <= 4 ? 34 : s <= 6 ? 30 : s === 7 ? 28 : 24;
  return {
    standard,
    allowed: onProbation ? Math.ceil(standard * 0.75) : standard,
    onProbation: Boolean(onProbation),
    canIncrease: !onProbation, // probation students cannot receive extra hours
  };
}

const REASON_LABELS = {
  PROBATION: 'Probation',
  MANY_FAILURES: 'More than two failed courses in a season',
  UNATTENDED: 'Unattended courses',
  UNDECLARED_MAJOR: 'Undeclared CS or DMET major',
  TRANSFER: 'Transfer from another major/university',
};
const ADVISING_REASONS = Object.keys(REASON_LABELS);

/** Advising reasons, calculated from the record (the transfer reason must be stored on the profile). */
function advisingReasons({ profile, records, catalogue }) {
  const outcomes = courseOutcomes(records);
  const gpa = cumulativeGpa(outcomes, catalogue);
  const reasons = new Set((profile.advising_reasons || []).filter((r) => ADVISING_REASONS.includes(r)));
  if (profile.is_transfer) reasons.add('TRANSFER');

  if (gpa != null ? gpa >= PROBATION_GPA : profile.academic_standing === 'Probation') reasons.add('PROBATION');

  // A course counts as failed in a season if its last attempt in that season (incl. makeups) failed.
  const seasons = new Map();
  for (const r of records) {
    if (r.status === 'IN_PROGRESS') continue;
    const key = `${r.academic_year}|${r.season}`;
    if (!seasons.has(key)) seasons.set(key, []);
    seasons.get(key).push(r);
  }
  for (const seasonRecords of seasons.values()) {
    const failed = [...courseOutcomes(seasonRecords).values()].filter((o) => o.latest.status === 'FAILED');
    if (failed.length > 2) { reasons.add('MANY_FAILURES'); break; }
  }

  if ([...outcomes.values()].some((o) => !o.passed && o.latest.status === 'UNATTENDED')) reasons.add('UNATTENDED');
  if (!MAJORS.includes(profile.major)) reasons.add('UNDECLARED_MAJOR');

  const list = ADVISING_REASONS.filter((r) => reasons.has(r));
  return { gpa, reasons: list, labels: list.map((r) => REASON_LABELS[r]) };
}

/**
 * Eligible when every semester 1-6 course and every English course (incl. RPW) is passed.
 * Still eligible with only one or two FAILED semester 1-6 courses, as long as all English
 * courses are passed. Courses never taken make the student not eligible.
 */
function bachelorEligibility({ profile, records, catalogue }) {
  const outcomes = courseOutcomes(records);
  const passed = (code) => Boolean(outcomes.get(code)?.passed);
  const englishMissing = ENGLISH_CODES.filter((c) => !passed(c));
  const missing = curriculumFor(profile.major, catalogue)
    .filter((c) => c.semester <= 6 && !ENGLISH_CODES.includes(c.code) && !passed(c.code))
    .map((c) => ({
      code: c.code,
      name: c.name,
      semester: c.semester,
      status: outcomes.get(c.code)?.latest.status ?? 'NOT_TAKEN',
    }));
  const failedOnly = missing.every((m) => m.status === 'FAILED' || m.status === 'UNATTENDED');

  let eligible = false;
  let explanation;
  if (englishMissing.length) {
    explanation = `Not eligible: English course(s) not completed (${englishMissing.join(', ')}).`;
  } else if (missing.length === 0) {
    eligible = true;
    explanation = 'Eligible: all semester 1-6 courses and all English courses are completed.';
  } else if (missing.length <= 2 && failedOnly) {
    eligible = true;
    explanation = `Eligible with ${missing.length} failed semester 1-6 course(s); all English courses are completed.`;
  } else {
    explanation = `Not eligible: ${missing.length} semester 1-6 course(s) not completed` +
      (failedOnly ? ' (at most two failed courses are allowed).' : ' (some were never taken).');
  }
  return { eligible, explanation, missingCourses: missing, englishMissing };
}

module.exports = {
  SEASON_LABEL,
  ATTEMPT_LABEL,
  REASON_LABELS,
  ADVISING_REASONS,
  compareAttempts,
  courseOutcomes,
  cumulativeGpa,
  curriculumFor,
  buildAcademicHistory,
  listAttendedYears,
  buildTranscript,
  mandatoryCandidates,
  creditHourAllowance,
  advisingReasons,
  bachelorEligibility,
};
