const Activity = require('../models/ScheduleActivity');
const { HttpError } = require('./httpError');
const TYPES = ['SCHEDULE_PROCESSED', 'SCHEDULE_REOPENED'];
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
async function recordScheduleActivity({ studentId, actionType, performedBy, note, scheduleId }) {
  if (!TYPES.includes(actionType)) throw new HttpError(400, 'Invalid schedule action.');
  const student = await require('../models/StudentProfile').findById(studentId).lean();
  const staff = await require('../models/User').findById(performedBy).lean();
  const schedules = await require('../models/AdvisingSchedule').find({ student_id: studentId }).lean();
  const schedule = scheduleId ? schedules.find(s => s._id === scheduleId) : schedules.length === 1 ? schedules[0] : null;
  if (student?.student_type !== 'ADVISING' || !schedule || !['ADVISOR', 'COORDINATOR'].includes(staff?.role)) {
    throw new HttpError(409, 'An advising student, staff actor and unambiguous schedule are required for activity history.');
  }
  if (actionType === 'SCHEDULE_REOPENED' && !String(note || '').trim()) throw new HttpError(400, 'A reopening reason is required.');
  return Activity.create({ student_id: studentId, student_number: student.guc_student_id,
    term_id: schedule.term_id, schedule_id: schedule._id, schedule_version: schedule.version,
    action_type: actionType, staff_id: staff._id, staff_name: staff.full_name,
    staff_email: staff.guc_email, staff_role: staff.role, reason: String(note || '').trim() });
}
function activityFilter(q) {
  const filter = {};
  if (q.student_id) filter.student_id = String(q.student_id);
  if (q.action) {
    if (!TYPES.includes(q.action)) throw new HttpError(400, 'Invalid action filter.');
    filter.action_type = q.action;
  }
  for (const key of ['from', 'to']) if (q[key]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(q[key]) || !Number.isFinite(Date.parse(q[key])) || new Date(q[key]).toISOString().slice(0,10) !== q[key]) throw new HttpError(400, 'Use valid YYYY-MM-DD dates.');
    // University timezone: Cairo date boundaries, not the server machine timezone.
    const date = new Date(q[key] + 'T00:00:00Z');
    if (key === 'to') date.setUTCDate(date.getUTCDate()+1);
    let boundary = date.getTime();
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    for (let i=0; i<3; i++) {
      const parts = Object.fromEntries(fmt.formatToParts(boundary).map(p => [p.type, p.value]));
      const local = Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);
      boundary += date.getTime()-local;
    }
    filter.created_at ||= {};
    filter.created_at[key === 'from' ? '$gte' : '$lt'] = new Date(boundary);
  }
  if (q.from && q.to && q.from > q.to) throw new HttpError(400, 'Start date must precede end date.');
  if (q.search) {
    if (String(q.search).length > 200) throw new HttpError(400, 'Search is too long.');
    const rx = { $regex: escapeRegex(String(q.search).trim()), $options: 'i' };
    filter.$or = ['student_number','staff_name','staff_email'].map(k => ({ [k]: rx }));
  }
  return filter;
}
const csvCell = value => '"' + String(value ?? '').replace(/^(?:\s*[=+@-]|[\t\r])/, "'$&").replace(/"/g, '""') + '"';
function activityCsv(rows) {
  const keys = ['student_number','action_type','schedule_version','staff_name','staff_email','staff_role','created_at','reason'];
  return '\uFEFF' + [keys.map(csvCell).join(','), ...rows.map(r => keys.map(k => csvCell(r[k] instanceof Date ? r[k].toISOString() : r[k])).join(','))].join('\r\n');
}
async function commitScheduleTransition({ studentId, actionType, performedBy, note, scheduleId }, mutateSchedule) {
  return require('./schedulingTransaction').withSchedulingTransaction(async () => {
    await mutateSchedule();
    return require('./workflowStatus').recordWorkflowAction(studentId, actionType, performedBy, note, { scheduleId });
  });
}
module.exports = { commitScheduleTransition, recordScheduleActivity, activityFilter, activityCsv };
