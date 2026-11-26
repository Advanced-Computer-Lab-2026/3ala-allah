// Req 121: run hourly; one reminder per staff/student/term/deadline/day.
const { notifyOnce } = require('./inAppNotifications');
async function sendAdvisingReminders(now = new Date()) {
  await require('../models/Notification').init();
  const terms = await require('../models/AcademicTerm').find({ advising_deadline: { $gt: now, $lte: new Date(+now + 7*86400000) } }).lean();
  const coordinators = await require('../models/User').find({ role: 'COORDINATOR', account_status: 'ACTIVE' }).lean();
  let count = 0;
  for (const term of terms) {
    const profiles = await require('../models/StudentProfile').find({ student_type: 'ADVISING' }).lean();
    for (const p of profiles) {
      if (!await require('../models/User').exists({ _id: p._id, account_status: 'ACTIVE' })) continue;
      const actions = await require('../models/WorkflowAction').find({ student_id: p._id }).sort({ created_at: -1, _id: -1 }).lean();
      // Processing belongs to a term. Legacy actions are only usable when there is a single schedule.
      const schedules = await require('../models/AdvisingSchedule').find({ student_id: p._id }).lean();
      const relevant = actions.filter(a => a.term_id === term._id || (!a.term_id && schedules.length <= 1 && (!schedules.length || schedules[0].term_id === term._id)));
      if (require('./workflowStatus').computeWorkflow('ADVISING', relevant).status === 'Processed') continue;
      const recipients = new Set(coordinators.map(u => u._id));
      if (p.assigned_advisor_id && await require('../models/User').exists({ _id: p.assigned_advisor_id, role: 'ADVISOR', account_status: 'ACTIVE', advising_active: { $ne: false } })) recipients.add(p.assigned_advisor_id);
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now);
      for (const id of recipients) {
        await notifyOnce(id, `Advising reminder: ${p.guc_student_id}'s ${term.name} schedule remains open. Deadline: ${new Date(term.advising_deadline).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} (Cairo).`, `advising:${term._id}:${+new Date(term.advising_deadline)}:${p._id}:${day}`);
        count++;
      }
    }
  }
  return count;
}
function startAdvisingReminders() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await sendAdvisingReminders(); } catch (e) { console.error('Advising reminders failed:', e.message); }
    finally { running = false; }
  };
  void run();
  const timer = setInterval(run, 3600000); timer.unref();
  return () => clearInterval(timer);
}
module.exports = { sendAdvisingReminders, startAdvisingReminders };
