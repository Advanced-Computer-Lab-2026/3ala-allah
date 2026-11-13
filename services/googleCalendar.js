const { createHash } = require('node:crypto');

const timezone = 'Africa/Cairo';
const weekdays = { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, SATURDAY: 6 };
const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, dateStyle: 'short' });

function calendarEvents(schedule, term, studentId) {
  const start = new Date(dateFormatter.format(term.teaching_start) + 'T00:00:00Z');
  const end = dateFormatter.format(term.teaching_end);
  return schedule.slots.flatMap(slot => {
    const first = new Date(start);
    first.setUTCDate(start.getUTCDate() + (weekdays[slot.day] - start.getUTCDay() + 7) % 7);
    const day = first.toISOString().slice(0, 10);
    if (day > end) return [];
    const count = Math.floor((Date.parse(end) - first.valueOf()) / 604800000) + 1;
    const course = schedule.courses.find(row => row.offering_id === slot.offering_id);
    return [{
      id: createHash('sha256').update(JSON.stringify([studentId, schedule.term.term_id, slot.offering_id, slot.slot_id])).digest('hex'),
      summary: `${slot.course_code} ${slot.course_name} (${slot.type_label})`,
      description: course?.instructors?.length ? `Instructors: ${course.instructors.join(', ')}` : '',
      location: slot.room,
      start: { dateTime: `${day}T${slot.start_time}:00`, timeZone: timezone },
      end: { dateTime: `${day}T${slot.end_time}:00`, timeZone: timezone },
      recurrence: [`RRULE:FREQ=WEEKLY;COUNT=${count}`],
      extendedProperties: { private: { gucScheduleOwnerTerm: `${studentId}:${term._id}` } },
    }];
  });
}

async function syncCalendar(accessToken, schedule, term, studentId) {
  const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  const request = (url, options = {}) => fetch(url, { ...options, headers, signal: AbortSignal.timeout(15000) });
  const desired = calendarEvents(schedule, term, studentId);
  const existing = new Set();
  let pageToken;
  do {
    const query = new URLSearchParams({ privateExtendedProperty: `gucScheduleOwnerTerm=${studentId}:${term._id}` });
    if (pageToken) query.set('pageToken', pageToken);
    const response = await request(`${base}?${query}`);
    if (!response.ok) throw new Error('Could not read synced calendar events.');
    const page = await response.json();
    page.items?.forEach(event => existing.add(event.id));
    pageToken = page.nextPageToken;
  } while (pageToken);
  for (const { id, ...event } of desired) {
    let response = existing.has(id)
      ? await request(`${base}/${id}`, { method: 'PATCH', body: JSON.stringify(event) })
      : await request(base, { method: 'POST', body: JSON.stringify({ id, ...event }) });
    if (response.status === 409) response = await request(`${base}/${id}`, { method: 'PATCH', body: JSON.stringify(event) });
    if (!response.ok) throw new Error('Could not write a calendar event.');
    existing.delete(id);
  }
  for (const id of existing) {
    const response = await request(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!response.ok && ![404, 410].includes(response.status)) throw new Error('Could not remove an old calendar event.');
  }
}

module.exports = { calendarEvents, syncCalendar };
