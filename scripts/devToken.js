// DEV ONLY: prints login tokens for seeded users so Person 5's pages can be tested before the
// real login (Req 1) is merged. Uses the same JWT_SECRET default as server.js ('dev-secret').
//   npm run token                          -> one token per role
//   npm run token -- omar.khaled@student.guc.edu.eg
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');

const SECRET = process.env.JWT_SECRET || 'dev-secret';
const sign = (u) => jwt.sign({ id: u._id }, SECRET, { expiresIn: '12h' });
const line = (label, u, extra = '') =>
  console.log(`\n${label}: ${u.full_name} <${u.guc_email}>${extra}\n  student/user id: ${u._id}\n  token: ${sign(u)}`);

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  const email = process.argv[2];
  if (email) {
    const u = await User.findOne({ guc_email: email.toLowerCase() }).lean();
    if (!u) console.log(`No user with email ${email}. Did you run "npm run seed"?`);
    else line(u.role, u);
  } else {
    const advisor = await User.findOne({ role: 'ADVISOR', account_status: 'ACTIVE' }).sort('full_name').lean();
    const coordinator = await User.findOne({ role: 'COORDINATOR' }).lean();
    const admin = await User.findOne({ role: 'ADMIN' }).lean();
    const advising = await StudentProfile.findOne({ student_type: 'ADVISING' }).sort('guc_student_id').lean();
    const normal = await StudentProfile.findOne({ student_type: 'NORMAL' }).sort('guc_student_id').lean();
    const users = await User.find({ _id: { $in: [advising?._id, normal?._id].filter(Boolean) } }).lean();
    const byId = (id) => users.find((u) => u._id === id);
    if (!advisor) console.log('No users found. Run "npm run seed" then "npm run seed:academic" first.');
    if (advisor) line('ADVISOR', advisor);
    if (coordinator) line('COORDINATOR', coordinator);
    if (admin) line('ADMIN', admin);
    if (advising) line('ADVISING STUDENT', byId(advising._id), ` (${advising.guc_student_id})`);
    if (normal) line('NORMAL STUDENT (should be refused)', byId(normal._id), ` (${normal.guc_student_id})`);
  }
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e.message); process.exit(1); });
