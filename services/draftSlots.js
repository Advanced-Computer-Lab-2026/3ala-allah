// Person 5 (Sprint 2): the lecture, tutorial and lab slots of a course in an advising student's draft schedule.
//   Req 75  view a chosen course's lecture, tutorial and lab slots with their remaining capacities
//   Req 76  assign the student's slots for that course
//   Req 77  change an assigned slot
//   Req 78  remove an assigned slot
// Same advising_schedules document as Person 4's draft (services/draftSchedules.js, INTEGRATION-DRAFTS.md): a slot is
// assigned by putting its id in entries[].slot_ids, and the seat is counted in course_offerings.groups[].assigned_count.
//
// Every change runs in ONE scheduling transaction (services/schedulingTransaction.js): the draft is written only if
// nobody changed it since it was loaded (`version`), the student's timetable is checked again for overlaps, and the
// seat counts move with the shared moveSeats/changeSeats check, which refuses a full slot. Scheduling transactions all
// write the same lock document, so two users taking the same last seat (for two different students) conflict: the
// first commits, the second retries on fresh data, finds the slot full and gets a 409. Nothing is written on any error.
const CourseOffering = require('../models/CourseOffering');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const { HttpError } = require('./httpError');
const { withSchedulingTransaction } = require('./schedulingTransaction');
const { changeSeats } = require('../controllers/templateController');
const { groupsOverlap, slotLabel, remainingOf, byWeek, TYPE_LABEL } = require('./offeringRules');
const drafts = require('./draftSchedules');
const { EDITABLE_STATUSES, SLOT_TYPES } = require('./draftScheduleRules');

const lower = (type) => (TYPE_LABEL[type] ?? type).toLowerCase();

/** The draft's entry for `courseCode`, or 404. */
function entryOf(ctx, courseCode) {
  const code = String(courseCode ?? '').trim();
  const entry = (ctx.schedule?.entries || []).find((e) => e.course_code === code);
  if (!entry) throw new HttpError(404, `${code || 'That course'} is not in the draft schedule. Add the course first.`);
  return entry;
}

/**
 * Every slot the student attends in the draft, except those of `skip` (the course being edited), each tagged with
 * its course code. `offeringsById` is a Map of the term's offerings.
 */
function otherSlots(entries, offeringsById, skip) {
  const out = [];
  for (const e of entries) {
    if (e.course_code === skip) continue;
    const groups = new Map((offeringsById.get(e.offering_id)?.groups || []).map((g) => [g._id, g]));
    for (const id of e.slot_ids || []) {
      const g = groups.get(id);
      if (g) out.push({ ...g, course_code: e.course_code });
    }
  }
  return out;
}

const clashView = (s) => ({ course_code: s.course_code, type: s.type, type_label: TYPE_LABEL[s.type], group_number: s.group_number,
  day: s.day, start_time: s.start_time, end_time: s.end_time, label: slotLabel(s) });

// ------------------------------------------------------------------------------------------------------------ Req 75

/**
 * The course's slots grouped into lecture, tutorial and lab, with the remaining capacity of each (calculated:
 * max_capacity - assigned_count). For each slot: whether the student has it, the student's other classes it would
 * overlap, and whether it can be chosen now. The student's other slots of the SAME course and type are left out of
 * the overlap check, because choosing a new one replaces them.
 */
async function courseSlots({ studentRef, termId, courseCode }) {
  const ctx = await drafts.loadContext(studentRef, termId);
  if (!ctx.schedule) throw new HttpError(404, `There is no draft schedule for ${ctx.term.name} yet.`);
  const entry = entryOf(ctx, courseCode);
  const offering = ctx.offeringsById.get(entry.offering_id);
  if (!offering) throw new HttpError(404, `${entry.course_code} is no longer offered in ${ctx.term.name}.`);

  const editable = EDITABLE_STATUSES.includes(ctx.status);
  const mine = new Set(entry.slot_ids || []);
  const others = otherSlots(ctx.schedule.entries, ctx.offeringsById, entry.course_code);
  const ownOtherTypes = (type) => (offering.groups || []).filter((g) => mine.has(g._id) && g.type !== type).map((g) => ({ ...g, course_code: entry.course_code }));

  const types = SLOT_TYPES.filter((t) => (offering.groups || []).some((g) => g.type === t)).map((type) => {
    const against = [...others, ...ownOtherTypes(type)];
    const slots = (offering.groups || []).filter((g) => g.type === type).sort(byWeek).map((g) => {
      const remaining = remainingOf(g);
      const assigned = mine.has(g._id);
      const clashes = against.filter((s) => groupsOverlap(g, s)).sort(byWeek).map(clashView);
      const blocked = assigned ? null
        : !offering.is_published ? 'The offering is not published.'
          : remaining <= 0 ? 'No seats left.'
            : clashes.length ? `Overlaps ${clashes.map((c) => `${c.course_code} ${c.type_label.toLowerCase()}`).join(', ')}.` : null;
      return {
        slot_id: g._id, type: g.type, type_label: TYPE_LABEL[g.type], group_number: g.group_number, day: g.day,
        start_time: g.start_time, end_time: g.end_time, room: g.room, label: slotLabel(g),
        max_capacity: g.max_capacity, assigned_count: Number(g.assigned_count || 0), remaining_capacity: remaining, is_full: remaining <= 0,
        assigned, clashes, can_assign: editable && !assigned && !blocked, blocked_reason: blocked,
      };
    });
    return { type, type_label: TYPE_LABEL[type], assigned_slot_id: slots.find((s) => s.assigned)?.slot_id ?? null, slots };
  });

  const course = ctx.catalogue.get(entry.course_code);
  return {
    term: { id: ctx.term._id, name: ctx.term.name },
    workflow_status: ctx.status,
    editable,
    version: ctx.schedule.version ?? 0,
    course: { code: entry.course_code, name: entry.course_name ?? course?.course_name ?? null, credit_hours: course?.credit_hours ?? null },
    offering_id: offering._id,
    is_published: Boolean(offering.is_published),
    required_slot_types: types.map((t) => t.type),
    missing_slot_types: types.filter((t) => !t.assigned_slot_id).map((t) => t.type),
    types,
  };
}

// ------------------------------------------------------------------------------------------------- Req 76, 77, 78

/**
 * Sets the student's slots for one course to `nextIds`, in one transaction. Checks, then writes:
 *   the draft is editable and unchanged since it was loaded (version), every id is a slot of this course's offering,
 *   at most one slot of each kind, no two of the student's classes overlap, and every newly taken slot has a seat.
 * Only the slots that really change move a seat: a kept slot keeps its seat.
 */
async function setSlots({ ctx, entry, nextIds, viewer, version }) {
  drafts.requireDraft(ctx);
  drafts.checkVersion(ctx.schedule, version);
  const current = new Set(entry.slot_ids || []);
  const next = [...new Set(nextIds)];
  const added = next.filter((id) => !current.has(id));
  const removed = [...current].filter((id) => !next.includes(id));
  if (!added.length && !removed.length) return; // nothing to do

  await withSchedulingTransaction(async () => {
    // Read again inside the transaction: the offerings' times and seats, and the draft as it is now.
    const schedule = await AdvisingSchedule.findOne({ _id: ctx.schedule._id }).lean();
    if (!schedule || (schedule.version ?? 0) !== (ctx.schedule.version ?? 0)) {
      throw new HttpError(409, 'The draft was changed by someone else while you were editing. Reload it and try again.');
    }
    const offerings = new Map((await CourseOffering.find({ _id: { $in: schedule.entries.map((e) => e.offering_id) } }).lean()).map((o) => [o._id, o]));
    const offering = offerings.get(entry.offering_id);
    if (!offering) throw new HttpError(409, `${entry.course_code} is no longer offered in this term.`);
    if (added.length && !offering.is_published) throw new HttpError(409, `The ${entry.course_code} offering is not published, so its slots cannot be assigned.`);

    const groups = new Map((offering.groups || []).map((g) => [g._id, g]));
    const unknown = added.find((id) => !groups.has(id));
    if (unknown) throw new HttpError(400, `That slot is not a lecture, tutorial or lab slot of ${entry.course_code}.`, { errors: { slotId: 'Not a slot of this course.' } });
    const chosen = next.map((id) => groups.get(id)).filter(Boolean).map((g) => ({ ...g, course_code: entry.course_code }));

    for (const type of SLOT_TYPES) {
      const ofType = chosen.filter((g) => g.type === type);
      if (ofType.length > 1) throw new HttpError(400, `${entry.course_code} can have only one ${lower(type)} slot.`);
    }
    // No overlapping slots: the course's own slots with each other, and with the rest of the student's timetable.
    const others = otherSlots(schedule.entries, offerings, entry.course_code);
    for (const g of chosen.filter((x) => added.includes(x._id))) {
      const hit = [...chosen.filter((x) => x._id !== g._id), ...others].find((s) => groupsOverlap(g, s));
      if (hit) {
        throw new HttpError(409, `${entry.course_code} ${slotLabel(g)} overlaps ${hit.course_code} ${slotLabel(hit)}. Choose a slot at another time.`);
      }
    }

    await drafts.writeDraft(schedule, { $set: { 'entries.$.slot_ids': next } }, viewer._id, { 'entries.course_code': entry.course_code });
    // Seats: the removed slots give theirs back, the added slots take one each (refused when full). A slot that was
    // deleted from the offering has no seat to give back.
    const freed = removed.filter((id) => groups.has(id));
    if (freed.length) await changeSeats([{ offering_id: entry.offering_id, slot_ids: freed }], -1);
    if (added.length) await changeSeats([{ offering_id: entry.offering_id, slot_ids: added }], 1);
  });
}

/** Loads the draft for a change by `viewer`: the student exists, the viewer may change it, the course is in it. */
async function forChange({ studentRef, termId, courseCode, viewer }) {
  const ctx = await drafts.loadContext(studentRef, termId);
  drafts.assertCanEdit(viewer, ctx.profile);
  drafts.requireDraft(ctx);
  return { ctx, entry: entryOf(ctx, courseCode) };
}

const after = (ctx) => drafts.getDraft({ studentRef: ctx.profile._id, termId: ctx.term._id });

/**
 * Req 76 / 77: assign or change slots. body = { slotIds: [id, ...] | slotId, version? }
 * Each given slot takes the place of the student's slot of the same kind (lecture, tutorial or lab); kinds that are
 * not mentioned stay as they are. Assigning where nothing was assigned is Req 76; replacing is Req 77.
 */
async function assignSlots({ studentRef, termId, courseCode, body = {}, viewer }) {
  const { ctx, entry } = await forChange({ studentRef, termId, courseCode, viewer });
  const ids = [...new Set([].concat(body.slotIds ?? body.slotId ?? []).map((x) => String(x ?? '').trim()).filter(Boolean))];
  if (!ids.length) throw new HttpError(400, 'Choose at least one slot.', { errors: { slotIds: 'Choose a slot.' } });

  const offering = ctx.offeringsById.get(entry.offering_id);
  const groups = new Map((offering?.groups || []).map((g) => [g._id, g]));
  const picked = ids.map((id) => groups.get(id));
  if (picked.some((g) => !g)) throw new HttpError(400, `That slot is not a lecture, tutorial or lab slot of ${entry.course_code}.`, { errors: { slotIds: 'Not a slot of this course.' } });
  const types = picked.map((g) => g.type);
  const twice = types.find((t, i) => types.indexOf(t) !== i);
  if (twice) throw new HttpError(400, `Choose one ${lower(twice)} slot of ${entry.course_code}, not two.`);

  // Keep the slots of the kinds that are not being changed (and any id that no longer exists drops out).
  const kept = (entry.slot_ids || []).filter((id) => groups.has(id) && !types.includes(groups.get(id).type));
  await setSlots({ ctx, entry, nextIds: [...kept, ...ids], viewer, version: body.version });
  return after(ctx);
}

/** Req 78: remove one assigned slot. Its seat goes back to the offering. */
async function removeSlot({ studentRef, termId, courseCode, slotId, version, viewer }) {
  const { ctx, entry } = await forChange({ studentRef, termId, courseCode, viewer });
  const id = String(slotId ?? '').trim();
  if (!(entry.slot_ids || []).includes(id)) throw new HttpError(404, `That slot is not assigned to the student for ${entry.course_code}.`);
  await setSlots({ ctx, entry, nextIds: entry.slot_ids.filter((x) => x !== id), viewer, version });
  return after(ctx);
}

module.exports = { courseSlots, assignSlots, removeSlot };
