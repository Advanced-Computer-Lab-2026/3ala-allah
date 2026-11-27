const jwt = require('jsonwebtoken');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const { cookieToken, hashCode } = require('../services/authSecurity');

async function protect(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : cookieToken(req);
  if (!token) return res.status(401).json({ message: 'Please log in.' });
  let payload;
  try {
    payload = jwt.verify(token, req.app.locals.auth.secret, {
      algorithms: ['HS256'], issuer: 'guc-scheduling', audience: 'guc-scheduling',
    });
  } catch {
    return res.status(401).json({ message: 'Invalid or expired session.' });
  }
  try {
    const result = await loadSession(payload.id, payload.jti, req.app.locals.auth.secret);
    if (result.error) return res.status(401).json({ message: result.error });
    req.user = result.user;
    req.authSession = result.session;
    next();
  } catch (error) { next(error); }
}

/**
 * The checks every signed-in request passes: the login session exists and has not expired, the account is active, and
 * the password has not changed since the session started. Returns { user, session } or { error } (the 401 message).
 * Also used where the login cookie cannot be sent, such as the Google Calendar callback (routes/calendarRoutes.js).
 */
async function loadSession(userId, sessionId, secret) {
  const session = await AuthSession.findOne({ _id: sessionId, user_id: userId,
    expires_at: { $gt: new Date() } }).select('+credential_hash').lean();
  if (!session) return { error: 'Please log in again.' };
  const user = await User.findById(userId).select('+password_hash').lean();
  if (!user || user.account_status !== 'ACTIVE') return { error: 'Account is not active.' };
  if (session.credential_hash !== hashCode(user._id, user.password_hash, secret)) return { error: 'Please log in again.' };
  delete user.password_hash;
  return { user, session };
}

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Please log in.' });
  if (!roles.includes(req.user.role)) return res.status(403).json({ message: 'You do not have access to this page.' });
  next();
};

module.exports = { protect, requireRole, loadSession };
