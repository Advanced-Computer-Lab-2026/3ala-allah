const express = require('express');
const { createHash, randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { protect, requireRole, loadSession } = require('../middleware/auth');
const AcademicTerm = require('../models/AcademicTerm');
const { scheduleOf } = require('../controllers/scheduleController');
const { HttpError, handleErrors } = require('../services/httpError');
const { syncCalendar } = require('../services/googleCalendar');

const router = express.Router();

const cookieName = 'guc_calendar_oauth';
const callback = '/api/calendar/google/callback';
const stateOptions = { algorithms: ['HS256'], audience: 'guc-google-calendar' };

function config(req) {
  const { GOOGLE_CALENDAR_CLIENT_ID: id, GOOGLE_CALENDAR_CLIENT_SECRET: secret } = process.env;
  if (!id || !secret) throw new HttpError(503, 'Google Calendar is not configured.');
  return { client_id: id, client_secret: secret, redirect_uri: new URL(callback, req.app.locals.auth.origin).href };
}

async function processedSchedule(id) {
  const schedule = await scheduleOf(id, { asStudent: true });
  const term = await AcademicTerm.findById(schedule.term.term_id).lean();
  if (!term || (schedule.workflow_status && !schedule.is_final) || !schedule.slots.length || schedule.warnings.length) {
    throw new HttpError(409, 'Only a complete processed schedule can be synced.');
  }
  return { schedule, term };
}

// Google sends the browser back here from accounts.google.com. The login cookie is SameSite=Strict, so the browser does
// not send it on that cross-site redirect: this route cannot use `protect`. It is authenticated instead by the signed,
// HttpOnly state cookie set when the student clicked Sync (SameSite=Lax, only sent to this path, valid 10 minutes),
// which names the student and the login session; that session is checked again exactly as `protect` would.
router.get('/google/callback', async (req, res) => {
  res.clearCookie(cookieName, { path: callback });
  res.set('Referrer-Policy', 'no-referrer');
  try {
    const cookie = (req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(cookieName + '='));
    const token = cookie?.slice(cookieName.length + 1);
    const state = jwt.verify(token, req.app.locals.auth.secret, stateOptions);
    if (state.state !== req.query.state || typeof req.query.code !== 'string') {
      return res.redirect('/schedule?calendar=cancelled');
    }
    // The login session that started the sync must still be valid, for the same active student.
    const login = await loadSession(state.user, state.session, req.app.locals.auth.secret);
    if (login.error || login.user.role !== 'STUDENT') return res.redirect('/schedule?calendar=failed');
    const { schedule, term } = await processedSchedule(login.user._id);
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ ...config(req), code: req.query.code, code_verifier: state.verifier, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('Google rejected the authorization code.');
    const { access_token } = await response.json();
    await syncCalendar(access_token, schedule, term, login.user._id);
    return res.redirect('/schedule?calendar=synced');
  } catch {
    return res.redirect('/schedule?calendar=failed');
  }
});

router.use(protect, requireRole('STUDENT'));

router.get('/google', async (req, res) => {
  const { client_id, redirect_uri } = config(req);
  await processedSchedule(req.user._id);
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const token = jwt.sign({ state, verifier, session: req.authSession._id, user: req.user._id }, req.app.locals.auth.secret,
    { audience: stateOptions.audience, expiresIn: '10m' });
  res.cookie(cookieName, token, { httpOnly: true, secure: req.app.locals.auth.production, maxAge: 600000,
    sameSite: 'lax', path: callback });
  const params = new URLSearchParams({
    client_id, redirect_uri, state, response_type: 'code',
    scope: 'https://www.googleapis.com/auth/calendar.events.owned',
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  res.set('Cache-Control', 'no-store');
  if (req.headers.accept === 'application/json') return res.json({ url });
  res.redirect(url);
});

router.use(handleErrors);
module.exports = router;
