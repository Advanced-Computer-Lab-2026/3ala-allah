const express = require('express');
const helmet = require('helmet');
const fs = require('node:fs');
const path = require('node:path');
const { createAuthRoutes } = require('./routes/authRoutes');
const { createResetMailer } = require('./services/resetMailer');
const { createAdvisorMailer, createSmtpMailer } = require('./services/notificationService');

function createApp({ secret = process.env.JWT_SECRET, origin = process.env.APP_ORIGIN || 'http://localhost:5050',
  production = process.env.NODE_ENV === 'production', sendResetEmail = createResetMailer(),
  sendAdvisorEmail = createAdvisorMailer(), sendProbationEmail = createSmtpMailer() } = {}) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters.');
  const allowedOrigin = new URL(origin).origin;
  if (production && !allowedOrigin.startsWith('https://')) throw new Error('Production APP_ORIGIN must use HTTPS.');
  const app = express();
  app.locals.auth = { secret, origin: allowedOrigin, production, sendResetEmail };
  app.locals.sendProbationEmail = sendProbationEmail;
  app.locals.advising = { sendAdvisorEmail }; // Req 13 (Person 4)
  app.use(helmet({ strictTransportSecurity: production ? undefined : false,
    contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': production ? [] : null } } }));
  // Person 5 (Req 16-21, 128): academic terms and course catalogue. Mounted before the 8kb JSON
  // parser so a catalogue CSV import (sent as JSON text) can be up to 2 MB.
  app.use('/api/terms', express.json({ limit: '100kb' }), require('./routes/termRoutes'));
  app.use('/api/catalogue', express.json({ limit: '2mb' }), require('./routes/catalogueRoutes'));
  // P6 (Yehia El Shayeb, 58-6588): offerings and standard schedule templates.
  app.use('/api/offerings', express.json({ limit: '200kb' }), require('./routes/offeringRoutes'));
  app.use('/api/templates', express.json({ limit: '200kb' }), require('./routes/templateRoutes'));
  // Sprint 3, Feature 4: Study-Partner Finder for advising students.
  app.use('/api/study-partners', express.json({ limit: '8kb' }), require('./routes/studyPartnerRoutes'));
  // Sprint 3, Feature 5: one-time conflict requests. 3 MB so the proof file (up to 2 MB, sent as base64) fits.
  app.use('/api/conflict-requests', express.json({ limit: '3mb' }), require('./routes/conflictRequestRoutes'));
  app.use(express.json({ limit: '8kb' }));
  // Person 3 (Req 59, 60, 63-70): advising and mandatory-course workflows.
app.use('/api/advising', require('./routes/advisingRoutes'));
  app.use('/api/auth', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const requestOrigin = req.headers.origin;
      if (req.headers['sec-fetch-site'] === 'cross-site' || (requestOrigin && requestOrigin !== allowedOrigin)) {
        return res.status(403).json({ message: 'Request origin is not allowed.' });
      }
      if (!req.is('application/json')) return res.status(415).json({ message: 'Send application/json.' });
    }
    next();
  }, createAuthRoutes());
  app.use('/api/students', require('./routes/studentRoutes'));
  // Person 4 (Req 11-15, 57, 58, 61): advisor management and scheduling preferences.
  app.use('/api/advisors', require('./routes/advisorRoutes'));
  app.use('/api/academic', require('./routes/academicRoutes'));
  // Person 2 (Req 4, 5, 10): own profile, in-app notifications, administrator account status.
  app.use('/api/users', require('./routes/profileRoutes'));
  app.use('/api/notifications', require('./routes/notificationRoutes'));
  app.use('/api/grade-calculator', require('./routes/gradeCalculatorRoutes'));
  app.use('/api/admin', require('./routes/adminRoutes'));
  // Person 7 (Req 31-34, 49, 89): weekly schedule, registered courses and credits, swap groups, export, wallet.
  app.use('/api/semester-standings', require('./routes/semesterStandingRoutes'));
  app.use('/api/calendar', require('./routes/calendarRoutes'));
  app.use('/api/schedule', require('./routes/scheduleRoutes'));
  app.use('/api/wallet', require('./routes/walletRoutes'));
  // Person 8 (Req 50-56): advisor student directory, academic history and transcript.
  app.use('/api/advisor/students', require('./routes/advisorStudentRoutes'));
  app.use('/api/records', require('./routes/academicHistoryRoutes'));
  // Person 9 (Req 94, 97-102, 127): extra-hours financial records, receipts, refunds and export.
  app.use('/api/extra-hours-finance', require('./routes/extraHoursFinanceRoutes'));
  // Person 8 Sprint 2 (Req 83-88, 90-93, 95, 96): extra-hours requests, Coordinator review and the student's payment flow.
  app.use('/api/extra-hours', require('./routes/extraHoursRoutes'));
  // Person 7 Sprint 2 (Req 103-115): exit-exam requests and graduation plans.
  app.use('/api/exit-exams', require('./routes/exitExamRoutes'));
  app.use('/api/graduation-plans', require('./routes/graduationPlanRoutes'));
  // Person 4 Sprint 2 (Req 62, 71-74, 79, 80): build an advising student's draft schedule and mark it Ready for Student Review.
  app.use('/api/draft-schedules', require('./routes/draftScheduleRoutes'));
  // Req 43: advising-student slot-change requests (Advisor / Coordinator list).
  app.use('/api/slot-change-requests', require('./routes/slotChangeRoutes'));
  // Req 122: the Coordinator's pending-work dashboard.
  app.use('/api/dashboard', require('./routes/dashboardRoutes'));
  app.use('/api/schedule-activity', require('./routes/scheduleActivityRoutes'));
  // Sprint 3, Feature 2: the AI Study Coach for advising students.
  app.use('/api/study-coach', require('./routes/studyCoachRoutes'));
  // The React app (frontend/, built by `npm run build:frontend`) is the site at "/". The older
  // public/ pages stay available under their own names (e.g. /offerings.html).
  const frontendDist = path.join(__dirname, 'frontend', 'dist');
  const hasFrontend = fs.existsSync(path.join(frontendDist, 'index.html'));
  if (hasFrontend) app.use(express.static(frontendDist));
  app.use(express.static(path.join(__dirname, 'public')));
  if (hasFrontend) {
    // Client-side routes such as /students or /schedule load the React app on refresh.
    app.use((req, res, next) => {
      // Only browser page loads (they send Accept: text/html); API clients and later routes are untouched.
      if (req.method !== 'GET' || req.path.startsWith('/api/') || !String(req.headers.accept).includes('text/html')) return next();
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }
  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Request is too large.' });
    console.error('Authentication service error:', error.name);
    res.status(503).json({ message: 'Service is temporarily unavailable. Please try again.' });
  });
  return app;
}

module.exports = { createApp };
