// (Person 8, Sprint 2: seedExtraHours.js adds extra-hours requests in every state.)
// One command that seeds everything the Evaluation DB sheet needs:
//   1. students, advisors, coordinator, administrator + workflow history   (seed/seedStudents.js, Person 3)
//   2. every CS/DMET course, 10 electives and the academic terms           (seed/seedCatalogue.js, Person 5)
//   3. academic history (grades, failed / unattended / in-progress courses) for the Advising Students (seedAcademicRecords.js, Person 8)
//   4. a few in-app notifications for every seeded user                    (Req 5, Person 2)
//   5. a wallet with a refund credit per Advising Student (Req 89, Person 7)
//   6. offerings, standard schedules, advising schedules and schedule activity (seedOfferings.js, P6)
//   7. slot-change requests                                                (seedSlotChanges.js)
//   8. extra-hours requests, payments and deferred charges                 (seedFinancialRecords.js, seedExtraHours.js)
//   9. exit exam, graduation plans and mandatory-course removal requests   (seedGraduation.js)
// Every advising student's workflow status is backed by this data (see the table in seedStudents.js).
// Safe to run again. NOTE: seedStudents.js re-creates its users (new ids) on every run, so notifications of
// the old users are removed and re-created here.   npm run seed:all
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Notification = require('../models/Notification');
const Wallet = require('../models/Wallet');
const { creditWallet } = require('../services/walletService');

// Each seed script connects, seeds and disconnects on its own, so run them one after another.
const runSeed = (file) => execFileSync(process.execPath, [path.join(__dirname, file)], { stdio: 'inherit', env: process.env });

async function seedNotifications() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  const users = await User.find({}).select('full_name role').lean();
  const profiles = new Map((await StudentProfile.find({}).lean()).map((p) => [p._id, p]));
  const names = new Map(users.map((u) => [u._id, u.full_name]));

  const wanted = []; // [user_id, message, is_read]
  for (const user of users) {
    wanted.push([user._id, 'Welcome to the GUC scheduling system.', false]);
    const profile = profiles.get(user._id);
    if (!profile) continue;
    if (profile.assigned_advisor_id) {
      wanted.push([user._id, `${names.get(profile.assigned_advisor_id)} is now your advisor.`, true]);
    }
    if (profile.workflow_status) wanted.push([user._id, `Your schedule status is now "${profile.workflow_status}".`, false]);
  }

  // Idempotent: one row per (user, message). Raw driver call so the demo rows get distinct, ordered timestamps.
  let created = 0;
  for (const [i, [user_id, message, is_read]] of wanted.entries()) {
    const r = await Notification.collection.updateOne({ user_id, message }, {
      $setOnInsert: { _id: require('node:crypto').randomUUID(), is_read, created_at: new Date(Date.now() - (wanted.length - i) * 60_000) },
    }, { upsert: true });
    created += r.upsertedCount;
  }
  const orphans = await Notification.deleteMany({ user_id: { $nin: users.map((u) => u._id) } });
  console.log(`Notifications: ${created} new, ${orphans.deletedCount} removed for users that no longer exist.`);
  await mongoose.disconnect();
}

// Req 89: every Advising Student gets a wallet with a refund credit (amounts in piastres).
// Re-running replaces the demo wallets, and wallets of users that no longer exist are removed.
async function seedWallets() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  const advising = await StudentProfile.find({ student_type: 'ADVISING' }).select('_id').lean();
  const ids = advising.map((p) => p._id);
  await Wallet.deleteMany({ student_id: { $nin: ids } });
  for (const id of ids) {
    await Wallet.deleteOne({ student_id: id });
    // Only a refund credit: payment debits come from real extra-hours payments (seedFinancialRecords.js pays one from
    // a wallet), so every debit in a wallet's history points at an actual request (Req 89).
    await creditWallet(id, 150000, { related_type: 'REFUND_REQUEST', related_id: 'DEMO-REFUND-1', description: 'Refund for a dropped course' });
  }
  console.log(`Wallets: ${ids.length} Advising Student wallet(s) seeded.`);
  await mongoose.disconnect();
}

async function run() {
  runSeed('seedStudents.js');
  runSeed('seedCatalogue.js');
  runSeed('seedAcademicRecords.js'); // needs the students and the catalogue above
  await seedNotifications();
  await seedWallets();
  runSeed('seedOfferings.js'); //   Req 22-33: offerings, standard schedules, advising schedules, schedule activity (needs the records)
  runSeed('seedSlotChanges.js'); // Req 40-48: slot-change requests (needs the advising schedules)
  runSeed('seedFinancialRecords.js'); // Person 9: needs the students and their wallets above
  runSeed('seedExtraHours.js'); // Person 8 (Sprint 2): requests in every state (needs the students, catalogue and terms)
  runSeed('seedGraduation.js'); // Person 7: exit-exam and graduation-plan demo data (needs the academic records)
}

run().catch((e) => { console.error(e); process.exit(1); });
