// Req 43: demo slot-change requests, so the Advisor / Coordinator list has every status to show.
// Needs the students and their advising schedules first:
//   npm run seed:all      then      npm run seed:offerings      then      npm run seed:slot-changes
// Safe to run again: every slot-change request is replaced (seedStudents.js and seedOfferings.js re-create
// students and slots with new ids, so old requests would point at nothing). Swap requests are not touched.
// The rows are `ScheduleRequest` documents with kind 'SLOT_CHANGE', the same ones students submit (Req 40).
//
// Resulting lists: Dr. Salma Fathy sees Hana's and Ali's requests, Dr. Karim Nabil sees Malak's and Ziad's,
// the Coordinator sees all of them.
try { require('dotenv').config(); } catch {}
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const CourseOffering = require('../models/CourseOffering');
const ScheduleRequest = require('../models/ScheduleRequest');
const { TYPE_LABEL, slotLabel } = require('../services/offeringRules');

// [GUC student ID, component, status, days ago, preference note, response note]
const DEMO = [
  ['53-1004', 'TUTORIAL', 'PENDING', 1, 'I would prefer a tutorial on Sunday or Monday; I commute on Thursdays.', null],
  ['53-1004', 'LAB', 'PENDING', 2, '', null],
  // Hana's schedule is Ready for Student Review, so she has no Pending request (that would make it Change Request Pending).
  ['53-1003', 'LECTURE', 'REJECTED', 3, 'Any group that is not in the first slot, please.', 'There is only one lecture group for this course.'],
  ['53-1003', 'TUTORIAL', 'WITHDRAWN', 6, 'Group 2 if it has a seat.', null],
  ['54-1005', 'TUTORIAL', 'APPROVED', 9, 'A later slot on the same day would be ideal.', 'Moved to the group you asked for; it still had seats.'],
  ['54-1006', 'LECTURE', 'REJECTED', 12, 'I would like the other lecture group.', 'The other lecture group is full and it clashes with your lab.'],
];

const DAY = 24 * 60 * 60 * 1000;
const STORED = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', WITHDRAWN: 'Withdrawn' };
// The slot view the student's schedule page uses.
const snapshot = (g, entry) => ({
  slot_id: g._id, offering_id: entry.offering_id, course_code: entry.course_code, course_name: entry.course_name,
  type: g.type, type_label: TYPE_LABEL[g.type] ?? g.type, group_number: g.group_number,
  day: g.day, start_time: g.start_time, end_time: g.end_time, room: g.room, label: slotLabel(g),
});

/** The student's first course that has a slot of this type, and another slot of the same type if there is one. */
function pick(schedule, offerings, type, used) {
  for (const entry of schedule.entries) {
    const offering = offerings.get(entry.offering_id);
    const mine = offering?.groups.find((g) => g.type === type && entry.slot_ids.includes(g._id));
    if (!mine || used.has(mine._id)) continue;
    used.add(mine._id);
    const other = offering.groups.find((g) => g.type === type && g._id !== mine._id) ?? null;
    return { entry, mine, other };
  }
  return null;
}

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  await ScheduleRequest.init();
  await ScheduleRequest.deleteMany({ kind: 'SLOT_CHANGE' });
  await StudentProfile.updateMany({}, { $pull: { pending_request_types: 'SLOT_CHANGE' } });

  const usedByStudent = new Map();
  const skipped = [];
  let created = 0;
  for (const [i, [gucId, type, status, daysAgo, note, response]] of DEMO.entries()) {
    const profile = await StudentProfile.findOne({ guc_student_id: gucId }).lean();
    const schedule = profile && await AdvisingSchedule.findOne({ student_id: profile._id }).sort({ created_at: -1 }).lean();
    if (!schedule) { skipped.push(gucId); continue; }
    const offerings = new Map((await CourseOffering.find({ _id: { $in: schedule.entries.map((e) => e.offering_id) } }).lean()).map((o) => [o._id, o]));
    const used = usedByStudent.get(gucId) ?? usedByStudent.set(gucId, new Set()).get(gucId);
    const found = pick(schedule, offerings, type, used);
    if (!found) { skipped.push(`${gucId} (${type.toLowerCase()})`); continue; }

    const { entry, mine, other } = found;
    const approved = status === 'APPROVED' && other;
    // An approved request already moved the student: the slot in their schedule today is the replacement.
    const current = approved ? other : mine;
    const submitted = new Date(Date.now() - daysAgo * DAY);
    const decided = ['APPROVED', 'REJECTED'].includes(status) ? new Date(submitted.getTime() + DAY) : null;
    // Raw insert so each demo request keeps its own submission date.
    await ScheduleRequest.collection.insertOne({
      _id: `demo${String(i + 1).padStart(4, '0')}-${require('node:crypto').randomUUID().slice(9)}`, // shown to staff as SC-DEMO0001 ...
      kind: 'SLOT_CHANGE', student_id: profile._id, term_id: schedule.term_id,
      status: STORED[approved || status !== 'APPROVED' ? status : 'PENDING'],
      offering_id: entry.offering_id, course_code: entry.course_code, component_type: type,
      current_slot: snapshot(current, entry), preference: note,
      ...(response ? { response } : {}),
      ...(approved ? { replacement_slot: snapshot(mine, entry) } : {}),
      ...(decided ? { decided_by: profile.assigned_advisor_id ?? null, decided_at: decided } : {}),
      created_at: submitted, updated_at: decided ?? (status === 'WITHDRAWN' ? new Date(submitted.getTime() + DAY) : submitted),
    });
    // Same flag the app sets when a student submits a request (Req 52 "pending request" filter).
    if (status === 'PENDING') await StudentProfile.updateOne({ _id: profile._id }, { $addToSet: { pending_request_types: 'SLOT_CHANGE' } });
    created += 1;
  }
  console.log(`Slot-change demo: ${created} request(s) created.` +
    (skipped.length ? ` Skipped (no advising schedule or slot; run "npm run seed:offerings" first): ${skipped.join(', ')}` : ''));
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e.message); process.exit(1); });
