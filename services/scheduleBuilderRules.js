// Sprint 3, Feature 1 (AI Schedule Builder): the rules and the search, as pure functions (no database, no AI).
// Unit tested in tests/scheduleBuilderRules.unit.test.js. The database side is services/scheduleBuilder.js.
//
// The AI only turns the student's words into `rules` (the shape below) and explains the result. Everything that
// decides the schedule is here: which slots are allowed (seats, clashes, credit hours) and which allowed combination
// fits the wishes best. Wishes are SOFT: they are never guaranteed (Req 57), so a wish that cannot be met is reported
// with the reason instead of making the schedule fail. Clashes, full slots and the credit limit are HARD.
const { DAYS } = require('../models/CourseOffering');
const { GUC_SLOTS, DAY_LABEL, TYPE_LABEL, groupsOverlap, toMinutes, slotLabel, byWeek, remainingOf } = require('./offeringRules');

const SLOT_TYPES = ['LECTURE', 'TUTORIAL', 'LAB'];
const TIME_RX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const CODE_RX = /^[A-Z]{2,5}\s?\d{3}[A-Z]?$/;

// --------------------------------------------------------------------------------------------------- the rules shape

const EMPTY_RULES = Object.freeze({
  days_off: [], //          no classes at all on these days
  avoid_days: [], //        as few classes as possible on these days
  preferred_days: [], //    classes preferably on these days
  avoid_slots: [], //       GUC slot numbers 1-5 to avoid (1 = 08:15-09:45 ... 5 = 15:15-16:45)
  earliest_start: null, //  "HH:MM": nothing starts earlier
  latest_end: null, //      "HH:MM": nothing ends later
  labs_before: null, //     "HH:MM": labs start before this time ("morning labs" = 12:00)
  avoid_ranges: [], //      [{ start, end }] on any day
  preferred_ranges: [], //  [{ start, end }] on any day
  compact: false, //        as few days on campus as possible
  include_courses: [], //   courses the student asked for (only added when eligible)
  exclude_courses: [], //   courses the student does not want added (never removes one already in the draft)
  notes: [], //             wishes that none of the above can express (shown to the Advisor, not used)
});

const asTime = (v) => (TIME_RX.test(String(v ?? '').trim()) ? String(v).trim() : null);
const asDay = (v) => DAYS.find((d) => d === String(v ?? '').trim().toUpperCase()) ?? null;
const uniq = (list) => [...new Set(list)];
const asCode = (v) => {
  const raw = String(v ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!CODE_RX.test(raw)) return null;
  return raw.includes(' ') ? raw : raw.replace(/^([A-Z]+)(\d)/, '$1 $2');
};
const asRange = (r) => {
  const [start, end] = typeof r === 'string' ? r.split('-') : [r?.start, r?.end];
  const s = asTime(start);
  const e = asTime(end);
  return s && e && toMinutes(s) < toMinutes(e) ? { start: s, end: e } : null;
};
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * Cleans rules that came from the AI or the browser: unknown keys are dropped, every value is checked, and a day off
 * wins over the same day being "preferred". Never throws: anything unusable is simply left out.
 */
function sanitizeRules(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const days = (v) => uniq(list(v).map(asDay).filter(Boolean));
  const out = {
    days_off: days(r.days_off),
    avoid_days: days(r.avoid_days),
    preferred_days: days(r.preferred_days),
    avoid_slots: uniq(list(r.avoid_slots).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= GUC_SLOTS.length)).sort(),
    earliest_start: asTime(r.earliest_start),
    latest_end: asTime(r.latest_end),
    labs_before: asTime(r.labs_before),
    avoid_ranges: list(r.avoid_ranges).map(asRange).filter(Boolean).slice(0, 6),
    preferred_ranges: list(r.preferred_ranges).map(asRange).filter(Boolean).slice(0, 6),
    compact: r.compact === true,
    include_courses: uniq(list(r.include_courses).map(asCode).filter(Boolean)).slice(0, 10),
    exclude_courses: uniq(list(r.exclude_courses).map(asCode).filter(Boolean)).slice(0, 10),
    notes: list(r.notes).map((n) => String(n ?? '').trim().slice(0, 200)).filter(Boolean).slice(0, 5),
  };
  out.avoid_days = out.avoid_days.filter((d) => !out.days_off.includes(d));
  out.preferred_days = out.preferred_days.filter((d) => !out.days_off.includes(d) && !out.avoid_days.includes(d));
  out.include_courses = out.include_courses.filter((c) => !out.exclude_courses.includes(c));
  return out;
}

/** The student's saved structured preferences (Req 57) as rules: the builder's no-AI starting point. */
function preferencesToRules(rows = []) {
  const r = { days_off: [], avoid_days: [], preferred_days: [], avoid_ranges: [], preferred_ranges: [] };
  for (const p of rows) {
    const value = p.value ?? '';
    if (p.preference_type === 'DAY_OFF') r.days_off.push(value);
    else if (p.preference_type === 'AVOIDED_DAY') r.avoid_days.push(value);
    else if (p.preference_type === 'PREFERRED_DAY') r.preferred_days.push(value);
    else if (p.preference_type === 'AVOIDED_TIME_RANGE') r.avoid_ranges.push(value);
    else if (p.preference_type === 'PREFERRED_TIME_RANGE') r.preferred_ranges.push(value);
  }
  return sanitizeRules(r);
}

const hasAnyRule = (rules) => Object.entries(rules).some(([k, v]) => k !== 'notes' && (Array.isArray(v) ? v.length > 0 : Boolean(v)));

// ------------------------------------------------------------------------------------------------- scoring one slot

const dayName = (d) => DAY_LABEL[d] ?? d;
const slotTimes = (n) => GUC_SLOTS.find((s) => s.slot === n);
const overlapsTime = (g, start, end) => toMinutes(g.start_time) < toMinutes(end) && toMinutes(start) < toMinutes(g.end_time);

/**
 * Every wish, as { key, label, weight, breaks(group) }. The weights rank the wishes against each other: a day off
 * matters most (more than adding an optional course, so an elective that only meets on that day is left out), a
 * preferred day least. `key` identifies the wish in the met / not met report.
 */
function wishesOf(rules) {
  const w = [];
  for (const d of rules.days_off) w.push({ key: `DAY_OFF:${d}`, label: `Keep ${dayName(d)} free`, weight: 300, breaks: (g) => g.day === d });
  for (const d of rules.avoid_days) w.push({ key: `AVOID_DAY:${d}`, label: `Avoid ${dayName(d)}`, weight: 30, breaks: (g) => g.day === d });
  if (rules.preferred_days.length) {
    const names = rules.preferred_days.map(dayName).join(', ');
    w.push({ key: 'PREFERRED_DAYS', label: `Classes on ${names}`, weight: 10, breaks: (g) => !rules.preferred_days.includes(g.day) });
  }
  for (const n of rules.avoid_slots) {
    const s = slotTimes(n);
    w.push({ key: `AVOID_SLOT:${n}`, label: `No classes in slot ${n} (${s.start_time}-${s.end_time})`, weight: 40, breaks: (g) => overlapsTime(g, s.start_time, s.end_time) });
  }
  if (rules.earliest_start) {
    w.push({ key: 'EARLIEST_START', label: `Nothing before ${rules.earliest_start}`, weight: 40, breaks: (g) => toMinutes(g.start_time) < toMinutes(rules.earliest_start) });
  }
  if (rules.latest_end) {
    w.push({ key: 'LATEST_END', label: `Nothing after ${rules.latest_end}`, weight: 40, breaks: (g) => toMinutes(g.end_time) > toMinutes(rules.latest_end) });
  }
  if (rules.labs_before) {
    w.push({ key: 'LABS_BEFORE', label: `Labs starting before ${rules.labs_before}`, weight: 25, breaks: (g) => g.type === 'LAB' && toMinutes(g.start_time) >= toMinutes(rules.labs_before) });
  }
  for (const r of rules.avoid_ranges) {
    w.push({ key: `AVOID_RANGE:${r.start}-${r.end}`, label: `Nothing between ${r.start} and ${r.end}`, weight: 40, breaks: (g) => overlapsTime(g, r.start, r.end) });
  }
  if (rules.preferred_ranges.length) {
    const text = rules.preferred_ranges.map((r) => `${r.start}-${r.end}`).join(', ');
    w.push({ key: 'PREFERRED_RANGES', label: `Classes within ${text}`, weight: 10,
      breaks: (g) => !rules.preferred_ranges.some((r) => toMinutes(g.start_time) >= toMinutes(r.start) && toMinutes(g.end_time) <= toMinutes(r.end)) });
  }
  return w;
}

const COMPACT_DAY_COST = 25; // each day on campus, when the student asked for a compact week
const DAY_COST = 2; //          each day on campus otherwise: between two equal schedules, the one with fewer days wins

const groupCost = (wishes, g) => wishes.reduce((sum, w) => sum + (w.breaks(g) ? w.weight : 0), 0);

// ----------------------------------------------------------------------------------------------------- the search

/** The kinds of class a course must have one of each: the kinds its offering has (same rule as Req 79). */
const requiredTypes = (groups = []) => SLOT_TYPES.filter((t) => groups.some((g) => g.type === t));

/**
 * Every allowed way to take one course: one group of each required kind, with a seat (or the student's own seat
 * already), and the course's own classes not overlapping each other. Cheapest first.
 * @param {object} course  { code, groups, keep: { TYPE: groupId }, own: Set<groupId> }
 */
function combosFor(course, wishes, cap = 250) {
  const types = requiredTypes(course.groups);
  const options = types.map((type) => {
    const fixed = course.keep?.[type];
    return course.groups
      .filter((g) => g.type === type && (fixed ? g._id === fixed : remainingOf(g) > 0 || course.own?.has(g._id)))
      .sort(byWeek);
  });
  if (!types.length || options.some((o) => !o.length)) return [];
  let combos = [[]];
  for (const opts of options) {
    const next = [];
    for (const combo of combos) {
      for (const g of opts) if (!combo.some((x) => groupsOverlap(x, g))) next.push([...combo, g]);
    }
    combos = next;
    if (combos.length > 5000) break; // a pathological offering; the cheapest ones below are still kept
  }
  return combos
    .map((groups) => ({ groups, cost: groups.reduce((s, g) => s + groupCost(wishes, g), 0) }))
    .sort((a, b) => a.cost - b.cost)
    .slice(0, cap);
}

/**
 * Chooses the courses' slots. Branch and bound over the courses: each is placed with one of its combinations or
 * left out. Leaving out a required course (already in the draft, or mandatory) costs far more than any wish, so it
 * only happens when it cannot be placed at all; an optional course is left out when it does not fit the credit
 * limit, clashes with everything left, or would break the student's wishes badly.
 * @param {object} p
 * @param {object[]} p.courses   { code, credit_hours, required, groups, keep, own } in priority order
 * @param {object} p.rules       sanitizeRules()
 * @param {number} p.hoursLeft   credit hours the optional courses may still use
 * @returns {{ placed: Map<string, object[]>, skipped: Map<string, string>, cost: number, complete: boolean }}
 */
function planSchedule({ courses, rules, hoursLeft, nodeLimit = 200000 }) {
  const wishes = wishesOf(rules);
  const prepared = courses.map((c, i) => {
    const combos = combosFor(c, wishes);
    const skipCost = c.required ? 100000 : 150 + 10 * Number(c.credit_hours || 0) + Math.max(0, 20 - i);
    return { ...c, combos, skipCost, best: combos.length ? Math.min(combos[0].cost, skipCost) : skipCost };
  });
  // Required courses first, the hardest to place first; optional courses keep their priority order.
  const order = [
    ...prepared.filter((c) => c.required).sort((a, b) => a.combos.length - b.combos.length),
    ...prepared.filter((c) => !c.required),
  ];
  const restBound = order.map((_, i) => order.slice(i).reduce((s, c) => s + c.best, 0));

  let best = { cost: Infinity, picks: null };
  let nodes = 0;
  const picks = new Array(order.length).fill(null);
  const taken = [];

  const leafCost = () => {
    const days = new Set(taken.map((g) => g.day)).size;
    return days * (rules.compact ? COMPACT_DAY_COST : DAY_COST);
  };
  const visit = (i, cost, hours) => {
    nodes += 1;
    if (nodes > nodeLimit) return;
    if (cost + (restBound[i] ?? 0) >= best.cost) return;
    if (i === order.length) {
      const total = cost + leafCost();
      if (total < best.cost) best = { cost: total, picks: [...picks] };
      return;
    }
    const c = order[i];
    const fits = c.required || Number(c.credit_hours || 0) <= hours;
    if (fits) {
      for (const combo of c.combos) {
        if (combo.groups.some((g) => taken.some((t) => groupsOverlap(g, t)))) continue;
        picks[i] = combo;
        taken.push(...combo.groups);
        visit(i + 1, cost + combo.cost, c.required ? hours : hours - Number(c.credit_hours || 0));
        taken.splice(taken.length - combo.groups.length);
        picks[i] = null;
        if (nodes > nodeLimit) return;
      }
    }
    visit(i + 1, cost + c.skipCost, hours);
  };
  visit(0, 0, Math.max(0, Number(hoursLeft) || 0));

  const placed = new Map();
  const skipped = new Map();
  order.forEach((c, i) => {
    const pick = best.picks?.[i];
    if (pick) { placed.set(c.code, pick.groups.map((g) => ({ ...g, course_code: c.code }))); return; }
    skipped.set(c.code, skipReason(c, hoursLeft, order, best.picks));
  });
  return { placed, skipped, cost: best.cost, complete: nodes <= nodeLimit };
}

/** Why a course was left out, in words an Advisor can act on. */
function skipReason(c, hoursLeft, order, picks) {
  if (!requiredTypes(c.groups).length) return 'The offering has no lecture, tutorial or lab slots.';
  if (!c.combos.length) {
    const types = requiredTypes(c.groups);
    const full = types.find((t) => !c.groups.some((g) => g.type === t && (remainingOf(g) > 0 || c.own?.has(g._id))));
    return full ? `Every ${TYPE_LABEL[full].toLowerCase()} slot is full.` : 'Its own lecture, tutorial and lab slots always overlap.';
  }
  const others = (picks || []).flatMap((p) => p?.groups ?? []);
  const free = c.combos.filter((combo) => !combo.groups.some((g) => others.some((o) => groupsOverlap(g, o))));
  if (!free.length) return 'Every combination of its slots clashes with the other courses.';
  if (!c.required) {
    const used = (picks || []).reduce((s, p, k) => s + (p && !order[k].required ? Number(order[k].credit_hours || 0) : 0), 0);
    if (Number(c.credit_hours || 0) > Math.max(0, Number(hoursLeft) || 0) - used) return 'Not enough credit hours left.';
  }
  return 'Its free slots break too many of the student\'s wishes.';
}

// ------------------------------------------------------------------------------------------------------ the report

/**
 * Met / not met for every wish, with the reason a wish was broken: either the course has no other slot that
 * respects it, or the slots that would are full or clash with the rest of the schedule.
 * @param {object[]} courses  the same course list given to planSchedule (with groups)
 * @param {Map<string, object[]>} placed
 */
function wishReport(rules, courses, placed) {
  const wishes = wishesOf(rules);
  const byCode = new Map(courses.map((c) => [c.code, c]));
  const chosen = [...placed.values()].flat();
  const report = wishes.map((w) => {
    const broken = chosen.filter((g) => w.breaks(g)).sort(byWeek);
    const reasons = broken.map((g) => {
      const course = byCode.get(g.course_code);
      const sameType = (course?.groups || []).filter((x) => x.type === g.type && x._id !== g._id);
      const kept = course?.keep?.[g.type] === g._id;
      const what = `${g.course_code} ${TYPE_LABEL[g.type].toLowerCase()}`;
      if (kept) return `${what} (${slotLabel(g)}) was already assigned and kept.`;
      const respecting = sameType.filter((x) => !w.breaks(x));
      if (!respecting.length) return `${g.course_code} only has ${TYPE_LABEL[g.type].toLowerCase()} slots that break this (${slotLabel(g)} was used).`;
      const withSeats = respecting.filter((x) => remainingOf(x) > 0);
      if (!withSeats.length) return `The ${what} slots that would respect this are full, so ${slotLabel(g)} was used.`;
      return `The ${what} slots that would respect this clash with other courses or a more important wish, so ${slotLabel(g)} was used.`;
    });
    return { key: w.key, label: w.label, met: broken.length === 0, reasons: uniq(reasons) };
  });
  if (rules.compact) {
    const days = uniq(chosen.map((g) => g.day));
    report.push({ key: 'COMPACT', label: 'As few days on campus as possible', met: true,
      reasons: [`Classes on ${days.length} day${days.length === 1 ? '' : 's'}: ${DAYS.filter((d) => days.includes(d)).map(dayName).join(', ') || 'none'}.`] });
  }
  return report;
}

/** The explanation shown when the AI is not available: the same facts, in plain sentences. */
function plainExplanation({ report, courses, credits }) {
  const lines = [];
  const added = courses.filter((c) => c.status === 'ADDED' || c.status === 'MANDATORY_ADDED');
  const skipped = courses.filter((c) => c.status === 'SKIPPED' || c.status === 'NOT_PLACED');
  lines.push(`The builder placed ${courses.filter((c) => c.slots.length).length} course${courses.filter((c) => c.slots.length).length === 1 ? '' : 's'} `
    + `for ${credits.selected} of ${credits.limit} credit hours, with no clashes and only slots that have seats.`);
  if (added.length) lines.push(`Added: ${added.map((c) => c.course_code).join(', ')}.`);
  const met = report.filter((r) => r.met && r.key !== 'COMPACT');
  const notMet = report.filter((r) => !r.met);
  if (met.length) lines.push(`Met: ${met.map((r) => r.label.toLowerCase()).join('; ')}.`);
  for (const r of notMet) lines.push(`Not met: ${r.label.toLowerCase()}. ${r.reasons.join(' ')}`);
  for (const c of skipped) lines.push(`${c.course_code} was not placed: ${c.reason}`);
  return lines.join('\n');
}

module.exports = {
  EMPTY_RULES, sanitizeRules, preferencesToRules, hasAnyRule, wishesOf, requiredTypes, combosFor, planSchedule, wishReport, plainExplanation,
};
