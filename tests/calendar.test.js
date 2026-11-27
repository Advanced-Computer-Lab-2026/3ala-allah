// Req 116: connect a Google account with OAuth and sync the processed schedule as recurring calendar events.
//   1. calendarEvents   which events are built from a schedule (unit)
//   2. syncCalendar     what is sent to the Google Calendar API, with fetch replaced by a fake (unit)
//   3. the routes       GET /api/calendar/google and its callback, through the real app and an in-memory MongoDB
// Nothing here talks to Google: every Google URL is answered by a fake fetch.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { calendarEvents, syncCalendar } = require('../services/googleCalendar');
const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const GroupAssignment = require('../models/GroupAssignment');
const AuthSession = require('../models/AuthSession');
const { createSessions } = require('./helpers/session');

const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

// ---------------------------------------------------------------------------------------------------- fake fetch

/** Replaces global fetch for one test. `handler(url, options)` returns { status, body }. Every call is recorded. */
function fakeFetch(t, handler) {
  const real = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    const call = { url: String(url), method: options.method ?? 'GET', headers: options.headers ?? {}, body: options.body };
    calls.push(call);
    const { status = 200, body = {} } = (await handler(call)) ?? {};
    const empty = [204, 205, 304].includes(status); // these responses cannot carry a body
    return new Response(empty ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { global.fetch = real; });
  return calls;
}

// ---------------------------------------------------------------------------------------------------- fixtures

// Teaching runs from Saturday 19 September to Thursday 31 December 2026 (Cairo dates).
const TERM = { _id: 'term-1', teaching_start: new Date('2026-09-19T10:00:00Z'), teaching_end: new Date('2026-12-31T10:00:00Z') };
const slotOf = (slot_id, offering_id, course_code, course_name, type_label, day, start_time, end_time, room) =>
  ({ slot_id, offering_id, course_code, course_name, type_label, day, start_time, end_time, room });
const SCHEDULE = {
  term: { term_id: 'term-1' },
  courses: [
    { offering_id: 'off-301', course_code: 'CSEN 301', instructors: ['Dr. Hoda Sabry', 'Dr. Tamer Fouad'] },
    { offering_id: 'off-501', course_code: 'MATH 501', instructors: [] },
  ],
  slots: [
    slotOf('s1', 'off-301', 'CSEN 301', 'Data Structures and Algorithms', 'Lecture', 'SATURDAY', '08:15', '09:45', 'H1'),
    slotOf('s2', 'off-301', 'CSEN 301', 'Data Structures and Algorithms', 'Lab', 'MONDAY', '11:45', '13:15', 'C3.L1'),
    slotOf('s3', 'off-501', 'MATH 501', 'Mathematics V (Discrete Math)', 'Tutorial', 'THURSDAY', '15:15', '16:45', 'C6.01'),
  ],
};

// ---------------------------------------------------------------------------------------------------- 1. calendarEvents

test('calendarEvents: one weekly event per slot, from the first matching teaching day, in Cairo time', () => {
  const events = calendarEvents(SCHEDULE, TERM, 'student-1');
  assert.equal(events.length, 3);
  const [sat, mon, thu] = events;

  assert.deepEqual(sat.start, { dateTime: '2026-09-19T08:15:00', timeZone: 'Africa/Cairo' }); // teaching starts on a Saturday
  assert.deepEqual(sat.end, { dateTime: '2026-09-19T09:45:00', timeZone: 'Africa/Cairo' });
  assert.equal(mon.start.dateTime, '2026-09-21T11:45:00'); // the first Monday after the start
  assert.equal(thu.start.dateTime, '2026-09-24T15:15:00');

  // Every week until the end of teaching, the last day included: Sat 26 Dec, Mon 28 Dec and Thu 31 Dec are the last ones.
  for (const e of events) assert.deepEqual(e.recurrence, ['RRULE:FREQ=WEEKLY;COUNT=15']);
});

test('calendarEvents: each event names the course, the class type, the room and the instructors', () => {
  const [lecture, , tutorial] = calendarEvents(SCHEDULE, TERM, 'student-1');
  assert.equal(lecture.summary, 'CSEN 301 Data Structures and Algorithms (Lecture)');
  assert.equal(lecture.location, 'H1');
  assert.equal(lecture.description, 'Instructors: Dr. Hoda Sabry, Dr. Tamer Fouad');
  assert.equal(tutorial.summary, 'MATH 501 Mathematics V (Discrete Math) (Tutorial)');
  assert.equal(tutorial.description, ''); // no instructor known: nothing invented
  assert.deepEqual(lecture.extendedProperties, { private: { gucScheduleOwnerTerm: 'student-1:term-1' } });
});

test('calendarEvents: event ids are valid Google ids, stable for the same slot and different per student and slot', () => {
  const first = calendarEvents(SCHEDULE, TERM, 'student-1');
  const again = calendarEvents(SCHEDULE, TERM, 'student-1');
  const other = calendarEvents(SCHEDULE, TERM, 'student-2');
  for (const e of first) assert.match(e.id, /^[0-9a-v]{5,1024}$/); // Google: base32hex characters, 5 to 1024 long
  assert.deepEqual(first.map((e) => e.id), again.map((e) => e.id)); // syncing again updates instead of duplicating
  assert.equal(new Set(first.map((e) => e.id)).size, 3);
  assert.notEqual(first[0].id, other[0].id);
});

test('calendarEvents: a slot whose first day falls after the end of teaching is left out', () => {
  const short = { ...TERM, teaching_end: new Date('2026-09-20T10:00:00Z') }; // Saturday 19 and Sunday 20 only
  const events = calendarEvents(SCHEDULE, short, 'student-1');
  assert.deepEqual(events.map((e) => e.summary.split(' (')[1]), ['Lecture)']);
  assert.deepEqual(events[0].recurrence, ['RRULE:FREQ=WEEKLY;COUNT=1']);
});

// ---------------------------------------------------------------------------------------------------- 2. syncCalendar

test('syncCalendar: creates new events, updates existing ones and removes events of slots that are gone', async (t) => {
  const [keep, create] = calendarEvents(SCHEDULE, TERM, 'student-1');
  const calls = fakeFetch(t, ({ url, method }) => {
    if (method === 'GET') return { body: { items: [{ id: keep.id }, { id: 'staleevent0001' }] } };
    return { status: method === 'DELETE' ? 204 : 200 };
  });
  await syncCalendar('token-123', SCHEDULE, TERM, 'student-1');

  const list = calls[0];
  assert.equal(list.method, 'GET');
  assert.equal(new URL(list.url).searchParams.get('privateExtendedProperty'), 'gucScheduleOwnerTerm=student-1:term-1'); // only our own events
  for (const call of calls) assert.equal(call.headers.Authorization, 'Bearer token-123');

  const patch = calls.find((c) => c.method === 'PATCH');
  assert.equal(patch.url, `${EVENTS_URL}/${keep.id}`);
  assert.equal(JSON.parse(patch.body).id, undefined); // the id is in the URL, not the body
  const posts = calls.filter((c) => c.method === 'POST');
  assert.equal(posts.length, 2);
  assert.ok(posts.every((c) => c.url === EVENTS_URL));
  assert.equal(JSON.parse(posts[0].body).id, create.id);
  const deletes = calls.filter((c) => c.method === 'DELETE');
  assert.deepEqual(deletes.map((c) => c.url), [`${EVENTS_URL}/staleevent0001`]);
});

test('syncCalendar: reads every page of existing events', async (t) => {
  const events = calendarEvents(SCHEDULE, TERM, 'student-1');
  const calls = fakeFetch(t, ({ url, method }) => {
    if (method !== 'GET') return { status: 200 };
    return new URL(url).searchParams.get('pageToken') === 'page-2'
      ? { body: { items: [{ id: events[2].id }] } }
      : { body: { items: [{ id: events[0].id }], nextPageToken: 'page-2' } };
  });
  await syncCalendar('t', SCHEDULE, TERM, 'student-1');
  assert.equal(calls.filter((c) => c.method === 'GET').length, 2);
  assert.equal(calls.filter((c) => c.method === 'PATCH').length, 2); // found on page 1 and page 2
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
  assert.equal(calls.filter((c) => c.method === 'DELETE').length, 0);
});

test('syncCalendar: an event that already exists outside the listing (409 on create) is updated instead', async (t) => {
  const calls = fakeFetch(t, ({ method }) => {
    if (method === 'GET') return { body: { items: [] } };
    if (method === 'POST') return { status: 409 };
    return { status: 200 };
  });
  await syncCalendar('t', SCHEDULE, TERM, 'student-1');
  assert.equal(calls.filter((c) => c.method === 'POST').length, 3);
  assert.equal(calls.filter((c) => c.method === 'PATCH').length, 3);
});

test('syncCalendar: a removed event that is already gone (404 / 410) is not an error', async (t) => {
  fakeFetch(t, ({ method }) => {
    if (method === 'GET') return { body: { items: [{ id: 'gone00001' }, { id: 'gone00002' }] } };
    if (method === 'DELETE') return { status: 410 };
    return { status: 200 };
  });
  await syncCalendar('t', SCHEDULE, TERM, 'student-1');
});

test('syncCalendar: Google errors stop the sync with a clear message', async (t) => {
  let fail = 'GET';
  fakeFetch(t, ({ method }) => {
    if (method === fail) return { status: 500 };
    return method === 'GET' ? { body: { items: [{ id: 'oldevent001' }] } } : { status: 200 };
  });
  await assert.rejects(syncCalendar('t', SCHEDULE, TERM, 's'), /Could not read synced calendar events/);
  fail = 'POST';
  await assert.rejects(syncCalendar('t', SCHEDULE, TERM, 's'), /Could not write a calendar event/);
  fail = 'DELETE';
  await assert.rejects(syncCalendar('t', SCHEDULE, TERM, 's'), /Could not remove an old calendar event/);
});

// ---------------------------------------------------------------------------------------------------- 3. the routes

const secret = 'calendar-test-secret-32-characters-minimum';
const origin = 'http://localhost:5050';
const app = createApp({ secret, origin, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const COOKIE = 'guc_calendar_oauth';
const CALLBACK = '/api/calendar/google/callback';
let mongo; let sara; let dina; let advisor; let slotCount;

const id = () => require('crypto').randomUUID();
async function makeUser(name, role, type) {
  const user = await User.create({ full_name: name, guc_email: `${name.toLowerCase().replace(/\s/g, '.')}@guc.edu.eg`, password_hash: 'x', role });
  if (type) await StudentProfile.create({ _id: user._id, guc_student_id: `64-${Math.floor(10000 + Math.random() * 89999)}`, student_type: type, major: 'CS', current_semester: 3 });
  await signIn(user);
  return user;
}
const withGoogle = (t) => {
  const before = { id: process.env.GOOGLE_CALENDAR_CLIENT_ID, secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET };
  process.env.GOOGLE_CALENDAR_CLIENT_ID = 'client-123.apps.googleusercontent.com';
  process.env.GOOGLE_CALENDAR_CLIENT_SECRET = 'client-secret-456';
  t.after(() => {
    for (const [key, value] of [['GOOGLE_CALENDAR_CLIENT_ID', before.id], ['GOOGLE_CALENDAR_CLIENT_SECRET', before.secret]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
};
/** Starts the connection like the "Sync to Google Calendar" button: returns Google's URL parameters and the state cookie. */
async function connect(user) {
  const res = await request(app).get('/api/calendar/google').set(auth(user)).set('Accept', 'application/json').expect(200);
  const cookie = res.headers['set-cookie'].find((c) => c.startsWith(`${COOKIE}=`));
  return { res, params: new URL(res.body.url).searchParams, cookie: cookie.split(';')[0] };
}
/**
 * Google's redirect back, as a browser sends it: the login cookie is SameSite=Strict, so it is NOT sent on a redirect
 * coming from accounts.google.com. Only the calendar state cookie (SameSite=Lax) arrives, so no login is sent here.
 */
const callback = (query, cookie) => {
  const req = request(app).get(`${CALLBACK}?${new URLSearchParams(query)}`);
  return cookie ? req.set('Cookie', cookie) : req;
};

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const now = Date.now(); const day = 864e5;
  const term = await AcademicTerm.create({ academic_year: '2026/2027', season: 'WINTER', name: 'Winter 2026/2027',
    term_start: new Date(now - 10 * day), term_end: new Date(now + 90 * day), teaching_start: new Date(now - 5 * day),
    teaching_end: new Date(now + 80 * day), advising_deadline: new Date(now + 5 * day), swap_deadline: new Date(now + 10 * day) });
  const course = await Course.create({ course_code: 'CSEN 301', course_name: 'Algorithms', credit_hours: 6, course_type: 'CORE', majors: ['CS'] });
  const slots = [
    { _id: id(), type: 'LECTURE', group_number: '1', day: 'SATURDAY', start_time: '08:15', end_time: '09:45', room: 'H1', max_capacity: 30, assigned_count: 1 },
    { _id: id(), type: 'TUTORIAL', group_number: '1', day: 'MONDAY', start_time: '10:00', end_time: '11:30', room: 'C6.01', max_capacity: 30, assigned_count: 1 },
  ];
  slotCount = slots.length;
  const offering = await CourseOffering.create({ term_id: term._id, academic_year: '2026/2027', season: 'WINTER', course_id: course._id,
    course_code: course.course_code, course_name: course.course_name, instructors: ['Dr. Test'],
    eligible_groups: [{ major: 'CS', semester: 3 }], is_published: true, groups: slots });
  const template = await ScheduleTemplate.create({ term_id: term._id, major: 'CS', semester: 3, study_group: '1', is_published: true,
    entries: [{ offering_id: offering._id, course_code: offering.course_code, course_name: offering.course_name, slot_ids: slots.map((s) => s._id) }] });

  sara = await makeUser('Sara Normal', 'STUDENT', 'NORMAL'); //     a normal student's standard schedule is processed
  dina = await makeUser('Dina Advising', 'STUDENT', 'ADVISING'); // no processed schedule
  advisor = await makeUser('Amr Advisor', 'ADVISOR');
  await GroupAssignment.create({ student_id: sara._id, term_id: term._id, template_id: template._id, major: 'CS', semester: 3, study_group: '1' });
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('routes: only a signed-in student can connect a calendar', async () => {
  await request(app).get('/api/calendar/google').expect(401);
  await request(app).get('/api/calendar/google').set(auth(advisor)).expect(403);
});

test('routes: without Google credentials the page is told the calendar is not configured', async () => {
  const saved = [process.env.GOOGLE_CALENDAR_CLIENT_ID, process.env.GOOGLE_CALENDAR_CLIENT_SECRET];
  delete process.env.GOOGLE_CALENDAR_CLIENT_ID; delete process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
  try {
    const res = await request(app).get('/api/calendar/google').set(auth(sara)).set('Accept', 'application/json').expect(503);
    assert.equal(res.body.message, 'Google Calendar is not configured.');
  } finally {
    if (saved[0] !== undefined) process.env.GOOGLE_CALENDAR_CLIENT_ID = saved[0];
    if (saved[1] !== undefined) process.env.GOOGLE_CALENDAR_CLIENT_SECRET = saved[1];
  }
});

test('routes: a student without a processed schedule cannot sync', async (t) => {
  withGoogle(t);
  await request(app).get('/api/calendar/google').set(auth(dina)).set('Accept', 'application/json').expect((res) => {
    assert.ok([404, 409].includes(res.status), `expected 404/409, got ${res.status}`);
  });
});

test('routes: connecting sends the student to Google with OAuth + PKCE, asking only for calendar events', async (t) => {
  withGoogle(t);
  const { res, params } = await connect(sara);
  assert.equal(new URL(res.body.url).origin + new URL(res.body.url).pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(params.get('client_id'), 'client-123.apps.googleusercontent.com');
  assert.equal(params.get('redirect_uri'), `${origin}${CALLBACK}`);
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('scope'), 'https://www.googleapis.com/auth/calendar.events.owned'); // no password, no full calendar access
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.match(params.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
  assert.match(params.get('state'), /^[A-Za-z0-9_-]{43}$/);
  assert.equal(params.get('client_secret'), null); // the secret never goes to the browser
  assert.equal(res.headers['cache-control'], 'no-store');

  const cookie = res.headers['set-cookie'].find((c) => c.startsWith(`${COOKIE}=`));
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, new RegExp(`Path=${CALLBACK.replace(/\//g, '\\/')}`));

  // A normal link click (no JSON) is redirected straight to Google.
  const redirect = await request(app).get('/api/calendar/google').set(auth(sara)).expect(302);
  assert.match(redirect.headers.location, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
});

test('routes: the callback refuses a wrong state, a missing cookie or a missing code, and calls nobody', async (t) => {
  withGoogle(t);
  const calls = fakeFetch(t, () => ({ status: 500 }));
  const { params, cookie } = await connect(sara);
  await callback({ state: 'not-the-state', code: 'abc' }, cookie).expect(302).expect('Location', '/schedule?calendar=cancelled');
  await callback({ state: params.get('state') }, cookie).expect(302).expect('Location', '/schedule?calendar=cancelled');
  await callback({ state: params.get('state'), code: 'abc' }).expect(302).expect('Location', '/schedule?calendar=failed');
  await callback({ state: params.get('state'), code: 'abc' }, `${COOKIE}=forged.jwt.value`).expect(302).expect('Location', '/schedule?calendar=failed');
  assert.equal(calls.length, 0);
});

test('routes: the callback needs the login session that started the sync to still be valid', async (t) => {
  withGoogle(t);
  const calls = fakeFetch(t, () => ({ status: 500 }));
  const student = await makeUser('Leaving Normal', 'STUDENT', 'NORMAL');
  await GroupAssignment.create({ student_id: student._id, term_id: (await AcademicTerm.findOne().lean())._id,
    template_id: (await ScheduleTemplate.findOne().lean())._id, major: 'CS', semester: 3, study_group: '1' });

  // Logged out (session removed) between clicking Sync and coming back from Google.
  let { params, cookie } = await connect(student);
  await AuthSession.deleteMany({ user_id: student._id });
  await callback({ state: params.get('state'), code: 'abc' }, cookie).expect(302).expect('Location', '/schedule?calendar=failed');

  // Deactivated by the Administrator in the meantime.
  await signIn(student);
  ({ params, cookie } = await connect(student));
  await User.updateOne({ _id: student._id }, { $set: { account_status: 'DEACTIVATED' } });
  await callback({ state: params.get('state'), code: 'abc' }, cookie).expect(302).expect('Location', '/schedule?calendar=failed');
  assert.equal(calls.length, 0); // nothing was sent to Google
});

test('routes: a successful callback exchanges the code with the PKCE verifier and writes every slot to the calendar', async (t) => {
  withGoogle(t);
  const { params, cookie } = await connect(sara);
  const calls = fakeFetch(t, ({ url, method }) => {
    if (url === TOKEN_URL) return { body: { access_token: 'google-access-token', token_type: 'Bearer', expires_in: 3599 } };
    if (method === 'GET') return { body: { items: [] } };
    return { status: 200 };
  });
  const res = await callback({ state: params.get('state'), code: 'auth-code-789' }, cookie).expect(302);
  assert.equal(res.headers.location, '/schedule?calendar=synced');
  assert.match(res.headers['set-cookie'].find((c) => c.startsWith(`${COOKIE}=`)), /Expires=Thu, 01 Jan 1970/); // used once

  const token = calls[0];
  assert.equal(token.url, TOKEN_URL);
  assert.equal(token.method, 'POST');
  const sent = new URLSearchParams(String(token.body));
  assert.equal(sent.get('code'), 'auth-code-789');
  assert.equal(sent.get('grant_type'), 'authorization_code');
  assert.equal(sent.get('client_secret'), 'client-secret-456');
  assert.equal(sent.get('redirect_uri'), `${origin}${CALLBACK}`);
  // The verifier sent to Google hashes to the challenge the browser carried: proves the same flow finished it.
  assert.equal(createHash('sha256').update(sent.get('code_verifier')).digest('base64url'), params.get('code_challenge'));

  const writes = calls.filter((c) => c.url.startsWith(EVENTS_URL) && c.method === 'POST');
  assert.equal(writes.length, slotCount);
  for (const w of writes) {
    assert.equal(w.headers.Authorization, 'Bearer google-access-token');
    const event = JSON.parse(w.body);
    assert.match(event.summary, /^CSEN 301 Algorithms \((Lecture|Tutorial)\)$/);
    assert.equal(event.description, 'Instructors: Dr. Test');
    assert.equal(event.start.timeZone, 'Africa/Cairo');
    assert.match(event.recurrence[0], /^RRULE:FREQ=WEEKLY;COUNT=\d+$/);
  }
});

test('routes: when Google refuses the code or the calendar write fails, the student is told it failed', async (t) => {
  withGoogle(t);
  let scenario = 'token';
  fakeFetch(t, ({ url, method }) => {
    if (url === TOKEN_URL) return scenario === 'token' ? { status: 400, body: { error: 'invalid_grant' } } : { body: { access_token: 'x' } };
    if (method === 'GET') return { body: { items: [] } };
    return { status: 403 };
  });
  let { params, cookie } = await connect(sara);
  await callback({ state: params.get('state'), code: 'bad' }, cookie).expect(302).expect('Location', '/schedule?calendar=failed');
  scenario = 'write';
  ({ params, cookie } = await connect(sara));
  await callback({ state: params.get('state'), code: 'good' }, cookie).expect(302).expect('Location', '/schedule?calendar=failed');
});
