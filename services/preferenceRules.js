// Validation for Req 57 (submit/update scheduling preferences). Pure function -> unit tested.
// Preferences are wishes only: they never override mandatory courses, prerequisites,
// published offerings, capacity, clash rules or credit-hour limits (Req 57/58).
const { PREFERENCE_TYPES, DAYS } = require('../models/SchedulingPreference');

const TIME_RX = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_ITEMS = 20;
const MAX_DAYS_OFF = 2;
const NEEDS_DAY = ['PREFERRED_DAY', 'AVOIDED_DAY', 'DAY_OFF'];
const NEEDS_TIME = ['PREFERRED_TIME', 'AVOIDED_TIME'];
const LABELS = {
  PREFERRED_DAY: 'Preferred day',
  AVOIDED_DAY: 'Avoided day',
  PREFERRED_TIME: 'Preferred time range',
  AVOIDED_TIME: 'Avoided time range',
  PREFERRED_GROUP: 'Preferred group',
  DAY_OFF: 'Desired day off',
};

/**
 * @param {{items?: any[], note?: string}} body  items are sent in priority order (first = priority 1)
 * @returns {{ok: true, value: {items, note}} | {ok: false, errors: string[]}}
 */
function validatePreferences(body = {}) {
  const errors = [];
  const raw = Array.isArray(body.items) ? body.items : null;
  if (!raw) return { ok: false, errors: ['items must be a list (it may be empty)'] };
  if (raw.length > MAX_ITEMS) errors.push(`You can submit at most ${MAX_ITEMS} preferences`);

  const items = raw.map((it, i) => {
    const n = i + 1;
    const type = String(it?.type || '').toUpperCase();
    const item = { type, priority: n };
    if (!PREFERENCE_TYPES.includes(type)) {
      errors.push(`Preference ${n}: unknown type "${it?.type}"`);
      return item;
    }
    if (NEEDS_DAY.includes(type)) {
      item.day = String(it.day || '').toUpperCase();
      if (!DAYS.includes(item.day)) errors.push(`Preference ${n}: choose a day from Saturday to Thursday`);
    } else if (NEEDS_TIME.includes(type)) {
      item.from = String(it.from || '');
      item.to = String(it.to || '');
      if (!TIME_RX.test(item.from) || !TIME_RX.test(item.to)) errors.push(`Preference ${n}: times must be HH:MM`);
      else if (item.from >= item.to) errors.push(`Preference ${n}: "from" must be before "to"`);
      if (it.day) {
        item.day = String(it.day).toUpperCase();
        if (!DAYS.includes(item.day)) errors.push(`Preference ${n}: choose a day from Saturday to Thursday`);
      }
    } else if (type === 'PREFERRED_GROUP') {
      item.group = String(it.group || '').trim();
      if (!item.group || item.group.length > 20) errors.push(`Preference ${n}: enter a group (max 20 characters)`);
    }
    return item;
  });

  // Contradictions and duplicates
  const daysOf = (t) => items.filter((x) => x.type === t).map((x) => x.day);
  const preferred = new Set(daysOf('PREFERRED_DAY'));
  const avoided = new Set([...daysOf('AVOIDED_DAY'), ...daysOf('DAY_OFF')]);
  for (const d of preferred) if (avoided.has(d)) errors.push(`${cap(d)} cannot be both preferred and avoided/day off`);
  if (daysOf('DAY_OFF').length > MAX_DAYS_OFF) errors.push(`You can ask for at most ${MAX_DAYS_OFF} days off`);
  const seen = new Set();
  for (const it of items) {
    const key = JSON.stringify(it, ['type', 'day', 'from', 'to', 'group']);
    if (seen.has(key)) errors.push(`${LABELS[it.type] || it.type} is repeated`);
    seen.add(key);
  }

  const note = String(body.note ?? '').trim();
  if (note.length > 500) errors.push('Note must be at most 500 characters');

  return errors.length ? { ok: false, errors: [...new Set(errors)] } : { ok: true, value: { items, note } };
}

const cap = (s) => s.charAt(0) + s.slice(1).toLowerCase();

function describeItem(it) {
  const day = it.day ? cap(it.day) : '';
  switch (it.type) {
    case 'PREFERRED_TIME':
    case 'AVOIDED_TIME':
      return `${LABELS[it.type]}: ${day ? day + ' ' : ''}${it.from}–${it.to}`;
    case 'PREFERRED_GROUP':
      return `${LABELS[it.type]}: ${it.group}`;
    default:
      return `${LABELS[it.type]}: ${day}`;
  }
}

module.exports = { validatePreferences, describeItem, LABELS, MAX_ITEMS, MAX_DAYS_OFF };
