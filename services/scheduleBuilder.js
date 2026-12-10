// Sprint 3, Feature 1: the AI Schedule Builder for an advising student's draft schedule (Advisor / Coordinator).
//
//   1. The student's wishes in plain language ("No 8:30 classes, keep Thursday free, I prefer morning labs")
//      -> the AI (Gemma 4, running locally) turns them into exact rules (parseWishes).
//      Without the AI, the same rules come from checkboxes or the student's saved preferences (Req 57).
//   2. OUR code builds the schedule (preview): the courses already in the draft, the missing mandatory courses and,
//      if asked, eligible courses up to the credit limit, each with one lecture / tutorial / lab slot that has a
//      seat and clashes with nothing (services/scheduleBuilderRules.js). The AI never picks a slot.
//   3. The AI explains the result from the facts our code found (explain); a plain explanation is always there too.
//   4. The Advisor reviews it and applies it to the draft (apply): one scheduling transaction, checked again
//      against the database (eligibility, credit hours, clashes, seats, version). The draft stays a Draft, so the
//      Advisor can still edit everything and keeps the final say (Req 80 is still their click).
//
// Privacy: the AI only ever sees the wishes text, course codes and names, and slot times. Never a name, an e-mail
// address, a GUC ID or a grade.
const AdvisingSchedule = require('../models/AdvisingSchedule');
const CourseOffering = require('../models/CourseOffering');
const { HttpError } = require('./httpError');
const { withSchedulingTransaction } = require('./schedulingTransaction');
const { changeSeats } = require('../controllers/templateController');
const { slotLabel, TYPE_LABEL, byWeek, remainingOf, GUC_SLOTS } = require('./offeringRules');
const { timetableClashes } = require('./templateRules');
const { semesterFor } = require('./academicHistory');
const drafts = require('./draftSchedules');
const draftRules = require('./draftScheduleRules');
const b = require('./scheduleBuilderRules');
const ai = require('./aiClient');

const MAX_OPTIONAL = 12; // eligible courses the search may try to add
const MAX_TEXT = 1000;

// ------------------------------------------------------------------------------------------------------ 1. wishes

const DAY_ENUM = ['SATURDAY', 'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'];
const strings = { type: 'array', items: { type: 'string' } };
const days = { type: 'array', items: { type: 'string', enum: DAY_ENUM } };
const time = { type: ['string', 'null'] };
const ranges = { type: 'array', items: { type: 'object', properties: { start: { type: 'string' }, end: { type: 'string' } }, required: ['start', 'end'] } };
const RULES_SCHEMA = {
  type: 'object',
  properties: {
    days_off: days, avoid_days: days, preferred_days: days,
    avoid_slots: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 5 } },
    earliest_start: time, latest_end: time, labs_before: time,
    avoid_ranges: ranges, preferred_ranges: ranges,
    compact: { type: 'boolean' },
    include_courses: strings, exclude_courses: strings, notes: strings,
  },
  required: ['days_off', 'avoid_days', 'preferred_days', 'avoid_slots', 'earliest_start', 'latest_end', 'labs_before',
    'avoid_ranges', 'preferred_ranges', 'compact', 'include_courses', 'exclude_courses', 'notes'],
};

const PARSE_PROMPT = `You convert a university student's timetable wishes into exact scheduling rules (JSON).
The university teaches Saturday to Thursday (no classes on Friday), in five slots:
${GUC_SLOTS.map((s) => `slot ${s.slot} = ${s.start_time}-${s.end_time}`).join(', ')}.
Fields:
- days_off: days with no classes at all ("keep Thursday free", "Thursday off", "I work on Mondays").
- avoid_days: days with as few classes as possible ("I'd rather not come on Saturday").
- preferred_days: days the student would like classes on.
- avoid_slots: slot numbers to avoid. "No 8:30 classes" / "no early classes" / "nothing first slot" = [1]. "No last slot" = [5].
- earliest_start / latest_end: "HH:MM" (24-hour) limits, e.g. "nothing after 3pm" = latest_end "15:00"; else null.
- labs_before: "HH:MM" when labs should be early: "morning labs" = "12:00"; else null.
- avoid_ranges / preferred_ranges: other time windows on any day, as {"start":"HH:MM","end":"HH:MM"}.
- compact: true if the student wants few days on campus ("as few days as possible", "squeeze my week").
- include_courses / exclude_courses: course codes the student explicitly wants or does not want, like "CSEN 401".
- notes: wishes that none of the fields can express, in a few words each (e.g. "wants the same group as a friend").
Only use what the student wrote. Leave a field empty ([] / null / false) when the student said nothing about it.`;

/** Step 1: plain-language wishes -> rules, by the AI. Throws AiUnavailableError (503) when the AI cannot answer. */
async function parseWishes({ text }) {
  const wishes = String(text ?? '').trim();
  if (!wishes) throw new HttpError(400, 'Write the student\'s wishes first.', { errors: { text: 'Required.' } });
  if (wishes.length > MAX_TEXT) throw new HttpError(400, `The wishes can be at most ${MAX_TEXT} characters.`, { errors: { text: 'Too long.' } });
  const raw = await ai.chatJson({ system: PARSE_PROMPT, user: wishes, schema: RULES_SCHEMA, maxTokens: 500 });
  const rules = b.sanitizeRules(raw);
  return { rules, wishes: b.wishesOf(rules).map((w) => w.label), source: 'AI' };
}

/** What the builder panel needs before anything is built: AI status, the student's own words, saved preferences. */
async function builderInfo({ studentRef, termId }) {
  const ctx = await drafts.loadContext(studentRef, termId);
  const note = ctx.preferences.find((p) => p.preference_type === 'NOTE')?.value ?? '';
  const fromPreferences = b.preferencesToRules(ctx.preferences);
  return {
    ai: await ai.status(),
    student_note: note,
    rules_from_preferences: fromPreferences,
    has_saved_preferences: b.hasAnyRule(fromPreferences),
    slots: GUC_SLOTS,
  };
}

// ------------------------------------------------------------------------------------------------------ 2. build

const slotView = (g) => ({
  slot_id: g._id, type: g.type, type_label: TYPE_LABEL[g.type], group_number: g.group_number, day: g.day,
  start_time: g.start_time, end_time: g.end_time, room: g.room, remaining_capacity: remainingOf(g), label: slotLabel(g),
});
const hoursOf = (ctx, code) => Number(ctx.catalogue.get(code)?.credit_hours) || 0;

/** The courses the search works with, in priority order, plus the requests it could not take (asked-for courses). */
function candidates(ctx, rules, { keepAssigned, addCourses }) {
  const entries = ctx.schedule?.entries || [];
  const inDraft = new Set(entries.map((e) => e.course_code));
  const out = [];
  const unusable = [];

  for (const e of [...entries].sort(draftRules.byCode)) {
    const offering = ctx.offeringsById.get(e.offering_id);
    const groups = offering?.is_published ? offering.groups || [] : [];
    const byId = new Map(groups.map((g) => [g._id, g]));
    const keep = {};
    if (keepAssigned) for (const id of e.slot_ids || []) if (byId.has(id)) keep[byId.get(id).type] = id;
    out.push({ code: e.course_code, name: e.course_name ?? ctx.catalogue.get(e.course_code)?.course_name ?? null, credit_hours: hoursOf(ctx, e.course_code),
      required: true, origin: 'IN_DRAFT', offering_id: e.offering_id, groups, keep, own: new Set(e.slot_ids || []), current: e.slot_ids || [],
      unpublished: !offering?.is_published });
  }

  // Missing mandatory courses (Req 61): they must be in the schedule anyway, so the builder adds them.
  for (const code of [...ctx.position.mandatory].sort()) {
    const offering = ctx.offeringsByCode.get(code);
    if (inDraft.has(code) || !offering?.is_published) continue;
    out.push({ code, name: offering.course_name, credit_hours: hoursOf(ctx, code), required: true, origin: 'MANDATORY',
      offering_id: offering._id, groups: offering.groups || [], keep: {}, own: new Set(), current: [] });
  }

  if (addCourses || rules.include_courses.length) {
    const student = { major: ctx.profile.major, semester: ctx.profile.current_semester };
    const taken = new Set(out.map((c) => c.code));
    const eligible = [];
    for (const offering of ctx.offeringsByCode.values()) {
      const course = ctx.catalogue.get(offering.course_code);
      if (!course || taken.has(course.course_code) || rules.exclude_courses.includes(course.course_code)) continue;
      const reason = draftRules.ineligibleReason({ course, offering, student, passed: ctx.position.passed, inProgress: ctx.position.inProgress,
        inDraft: taken, mandatory: ctx.position.mandatory, remainingHours: null });
      const asked = rules.include_courses.includes(course.course_code);
      if (reason) { if (asked) unusable.push({ course_code: course.course_code, reason }); continue; }
      if (!addCourses && !asked) continue;
      eligible.push({ course, offering, asked });
    }
    for (const code of rules.include_courses) {
      if (!ctx.offeringsByCode.get(code) && !taken.has(code)) unusable.push({ course_code: code, reason: 'Not offered in this term.' });
    }
    eligible.sort((x, y) => Number(y.asked) - Number(x.asked)
      || (semesterFor(x.course, student.major) ?? 99) - (semesterFor(y.course, student.major) ?? 99)
      || draftRules.byCode(x.course, y.course));
    for (const { course, offering, asked } of eligible.slice(0, MAX_OPTIONAL)) {
      out.push({ code: course.course_code, name: course.course_name, credit_hours: Number(course.credit_hours) || 0, required: false,
        origin: asked ? 'ASKED' : 'ELIGIBLE', offering_id: offering._id, groups: offering.groups || [], keep: {}, own: new Set(), current: [] });
    }
  }
  return { list: out, unusable };
}

const sameSet = (a, c) => a.length === c.length && a.every((x) => c.includes(x));

/** Step 2: build the schedule from `rules` without saving anything. */
async function buildPlan(ctx, body = {}) {
  if (!ctx.schedule) throw new HttpError(404, `There is no draft schedule for ${ctx.term.name} yet. Create one first.`);
  const rules = b.sanitizeRules(body.rules);
  const options = { keepAssigned: body.keepAssigned !== false, addCourses: body.addCourses !== false };
  const { list, unusable } = candidates(ctx, rules, options);

  const requiredHours = list.filter((c) => c.required).reduce((s, c) => s + c.credit_hours, 0);
  const hoursLeft = ctx.credits.limit - requiredHours;
  const searchable = list.filter((c) => !c.unpublished);
  const result = b.planSchedule({ courses: searchable, rules, hoursLeft });

  const courses = list.map((c) => {
    const slots = (result.placed.get(c.code) || []).sort(byWeek);
    const ids = slots.map((s) => s._id);
    let status;
    if (c.origin === 'IN_DRAFT') status = slots.length ? 'IN_DRAFT' : 'NOT_PLACED';
    else if (!slots.length) status = 'SKIPPED';
    else status = c.origin === 'MANDATORY' ? 'MANDATORY_ADDED' : 'ADDED';
    return {
      course_code: c.code, course_name: c.name, credit_hours: c.credit_hours, status, origin: c.origin,
      slots: slots.map(slotView),
      changed: c.origin !== 'IN_DRAFT' ? slots.length > 0 : slots.length > 0 && !sameSet(ids, c.current),
      reason: c.unpublished ? 'The offering is not published, so no slot can be assigned.' : (result.skipped.get(c.code) ?? null),
    };
  });
  // Optional eligible courses that were simply not needed are not news; asked-for and required ones are.
  const shown = courses.filter((c) => c.status !== 'SKIPPED' || c.origin !== 'ELIGIBLE');
  const selected = courses.filter((c) => c.status !== 'SKIPPED').reduce((s, c) => s + c.credit_hours, 0);
  const credits = { selected, limit: ctx.credits.limit, allowed: ctx.credits.allowed, extra: ctx.credits.extra, remaining: ctx.credits.limit - selected };
  const report = b.wishReport(rules, searchable, result.placed);
  for (const u of unusable) shown.push({ course_code: u.course_code, course_name: ctx.catalogue.get(u.course_code)?.course_name ?? null,
    credit_hours: hoursOf(ctx, u.course_code), status: 'SKIPPED', origin: 'ASKED', slots: [], changed: false, reason: u.reason });

  return {
    term: { id: ctx.term._id, name: ctx.term.name },
    version: ctx.schedule.version ?? 0,
    options,
    rules,
    wishes: report,
    notes: rules.notes,
    courses: shown,
    credit_hours: credits,
    clashes: timetableClashes(courses.flatMap((c) => c.slots.map((s) => ({ ...s, _id: s.slot_id, course_code: c.course_code })))),
    complete_search: result.complete,
    explanation: b.plainExplanation({ report, courses: shown, credits }),
    explanation_source: 'BUILT_IN',
    // What apply() needs: only the courses that change.
    plan: courses.filter((c) => c.changed).map((c) => ({ course_code: c.course_code, slot_ids: c.slots.map((s) => s.slot_id) })),
  };
}

async function preview({ studentRef, termId, body, viewer }) {
  const ctx = await drafts.loadContext(studentRef, termId);
  drafts.assertCanEdit(viewer, ctx.profile);
  drafts.requireDraft(ctx);
  return buildPlan(ctx, body);
}

// ------------------------------------------------------------------------------------------------------ 3. explain

const EXPLAIN_PROMPT = `You explain an automatically built university timetable to the student's academic advisor.
You get the facts as JSON: the student's wishes and whether each was met (with the reasons), the courses with
their status and slots, and the credit hours. Write 3 to 6 short bullet points ("- ") in plain English:
what was built, which wishes were met, which were not and exactly why (use the reasons given), and anything the
advisor should check (courses not placed, notes the rules could not express). Use only the facts given: never
invent a course, time, room or reason, and never suggest that the schedule has a clash (it cannot).`;

/** Step 3: the AI's explanation of a built plan. Falls back to the plain explanation if the AI is unavailable. */
async function explain({ studentRef, termId, body, viewer }) {
  const plan = await preview({ studentRef, termId, body, viewer });
  const facts = {
    wishes: plan.wishes.map((w) => ({ wish: w.label, met: w.met, reasons: w.reasons })),
    notes_not_used_by_the_builder: plan.notes,
    courses: plan.courses.map((c) => ({ code: c.course_code, name: c.course_name, credit_hours: c.credit_hours,
      status: c.status, slots: c.slots.map((s) => s.label), reason_not_placed: c.reason })),
    credit_hours: plan.credit_hours,
  };
  try {
    const text = await ai.chat({ system: EXPLAIN_PROMPT, user: JSON.stringify(facts), maxTokens: 450, temperature: 0.2 });
    return { explanation: text, explanation_source: 'AI', model: (await ai.status()).model };
  } catch (error) {
    if (!(error instanceof ai.AiUnavailableError)) throw error;
    return { explanation: plan.explanation, explanation_source: 'BUILT_IN', ai_error: error.message };
  }
}

// ------------------------------------------------------------------------------------------------------ 4. apply

/**
 * Step 4: writes a plan into the draft. body = { courses: [{ course_code, slot_ids }], version }
 * Everything is checked again here, against the database inside the transaction, exactly like the manual
 * add-course (Req 71) and assign-slot (Req 76-77) actions: the plan from the browser is never trusted.
 */
async function apply({ studentRef, termId, body = {}, viewer }) {
  const ctx = await drafts.loadContext(studentRef, termId);
  drafts.assertCanEdit(viewer, ctx.profile);
  drafts.requireDraft(ctx);
  drafts.checkVersion(ctx.schedule, body.version);
  const items = Array.isArray(body.courses) ? body.courses : [];
  if (!items.length) throw new HttpError(400, 'There is nothing to apply: the draft already matches the built schedule.');
  if (items.length > 30) throw new HttpError(400, 'Too many courses in one plan.');

  const student = { major: ctx.profile.major, semester: ctx.profile.current_semester };
  const seen = new Set();
  const planned = [];
  let remaining = ctx.credits.remaining;
  const inDraft = new Set(ctx.schedule.entries.map((e) => e.course_code));
  for (const item of items) {
    const code = String(item?.course_code ?? '').trim();
    if (!code || seen.has(code)) throw new HttpError(400, 'Each course can appear once in the plan.');
    seen.add(code);
    const entry = ctx.schedule.entries.find((e) => e.course_code === code);
    const offering = entry ? ctx.offeringsById.get(entry.offering_id) : ctx.offeringsByCode.get(code);
    if (!offering) throw new HttpError(409, `${code} is not offered in ${ctx.term.name}.`);
    if (!offering.is_published) throw new HttpError(409, `The ${code} offering is not published, so its slots cannot be assigned.`);
    let mandatory = false;
    if (!entry) {
      mandatory = ctx.position.mandatory.has(code);
      if (!mandatory) {
        const course = ctx.catalogue.get(code);
        if (!course) throw new HttpError(409, `${code} is not in the course catalogue.`);
        const reason = draftRules.ineligibleReason({ course, offering, student, passed: ctx.position.passed, inProgress: ctx.position.inProgress,
          inDraft, mandatory: ctx.position.mandatory, remainingHours: remaining });
        if (reason) throw new HttpError(409, `${code} cannot be added: ${reason}`);
      }
      remaining -= hoursOf(ctx, code);
      inDraft.add(code);
    }
    const ids = [...new Set((Array.isArray(item.slot_ids) ? item.slot_ids : []).map((x) => String(x ?? '').trim()).filter(Boolean))];
    const groups = new Map((offering.groups || []).map((g) => [g._id, g]));
    if (ids.some((id) => !groups.has(id))) throw new HttpError(400, `A slot in the plan is not a slot of ${code}. Build the schedule again.`);
    const types = ids.map((id) => groups.get(id).type);
    const required = draftRules.requiredSlotTypes(offering);
    if (types.length !== new Set(types).size || !required.every((t) => types.includes(t))) {
      throw new HttpError(400, `${code} needs exactly one ${required.map((t) => TYPE_LABEL[t].toLowerCase()).join(', ')} slot.`);
    }
    planned.push({ code, entry, offering, ids, mandatory });
  }

  await withSchedulingTransaction(async () => {
    // Read again inside the transaction: the draft as it is now, and the offerings' current seats and times.
    const schedule = await AdvisingSchedule.findOne({ _id: ctx.schedule._id }).lean();
    if (!schedule || (schedule.version ?? 0) !== (ctx.schedule.version ?? 0)) {
      throw new HttpError(409, 'The draft was changed by someone else while you were reviewing. Build the schedule again.');
    }
    const offeringIds = [...new Set([...schedule.entries.map((e) => e.offering_id), ...planned.map((p) => p.offering._id)])];
    const offerings = new Map((await CourseOffering.find({ _id: { $in: offeringIds } }).lean()).map((o) => [o._id, o]));

    const byCode = new Map(planned.map((p) => [p.code, p]));
    const entries = schedule.entries.map((e) => (byCode.has(e.course_code) ? { ...e, slot_ids: byCode.get(e.course_code).ids } : e));
    for (const p of planned.filter((x) => !x.entry)) {
      entries.push({ offering_id: p.offering._id, course_code: p.code, course_name: p.offering.course_name, slot_ids: p.ids,
        mandatory: p.mandatory, added_by: viewer._id, added_at: new Date() });
    }

    // No clash anywhere in the final timetable.
    const all = entries.flatMap((e) => {
      const groups = new Map((offerings.get(e.offering_id)?.groups || []).map((g) => [g._id, g]));
      return (e.slot_ids || []).map((id) => groups.get(id)).filter(Boolean).map((g) => ({ ...g, course_code: e.course_code }));
    });
    const clashes = timetableClashes(all);
    if (clashes.length) throw new HttpError(409, `${clashes[0]}. Build the schedule again.`);

    // Seats: only the slots that really change move a seat; changeSeats refuses a full slot.
    const freed = [];
    const takenNow = [];
    for (const p of planned) {
      const before = p.entry?.slot_ids || [];
      const groups = new Map((offerings.get(p.offering._id)?.groups || []).map((g) => [g._id, g]));
      const out = before.filter((id) => !p.ids.includes(id) && groups.has(id));
      const inn = p.ids.filter((id) => !before.includes(id));
      if (out.length) freed.push({ offering_id: p.offering._id, slot_ids: out });
      if (inn.length) takenNow.push({ offering_id: p.offering._id, slot_ids: inn });
    }
    await drafts.writeDraft(schedule, { $set: { entries } }, viewer._id);
    if (freed.length) await changeSeats(freed, -1);
    if (takenNow.length) await changeSeats(takenNow, 1);
  });
  return drafts.getDraft({ studentRef: ctx.profile._id, termId: ctx.term._id, viewer });
}

module.exports = { builderInfo, parseWishes, preview, explain, apply, RULES_SCHEMA };
