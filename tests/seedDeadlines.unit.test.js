// The demo seed keeps term deadlines usable on the day it runs (seed/seedCatalogue.js demoDeadline).
const test = require('node:test');
const assert = require('node:assert/strict');
const { TERMS, demoDeadline } = require('../seed/seedCatalogue');
const { validateTerm } = require('../services/termRules');

const [winter, spring] = TERMS;
const now = new Date('2026-11-27T12:00:00Z');

test('a passed deadline of a running term moves to two weeks from now', () => {
  assert.equal(demoDeadline(winter.advising_deadline, winter, now), '2026-12-11T12:00:00.000Z');
  assert.equal(demoDeadline(winter.swap_deadline, winter, now), '2026-12-11T12:00:00.000Z');
});

test('a future deadline and a finished term keep their official dates', () => {
  assert.equal(demoDeadline(spring.advising_deadline, spring, now), spring.advising_deadline);
  assert.equal(demoDeadline(winter.advising_deadline, winter, new Date('2027-03-01')), winter.advising_deadline);
});

test('a moved deadline stays inside the term and the term still validates', () => {
  const late = new Date(demoDeadline(winter.advising_deadline, winter, new Date('2027-01-25')));
  assert.ok(late < new Date(winter.term_end));
  const moved = { ...winter, advising_deadline: demoDeadline(winter.advising_deadline, winter, now), swap_deadline: demoDeadline(winter.swap_deadline, winter, now) };
  assert.equal(validateTerm(moved).ok, true);
});
