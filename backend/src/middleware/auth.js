// STUB - Person 1 owns authentication (Req 1-3). Person 8 only relies on this CONTRACT:
//   authenticate -> sets req.user = { id: <ObjectId string>, role: 'ADVISOR'|'STUDENT'|..., ... } or answers 401
//   authorize(...roles) -> answers 403 when req.user.role is not listed
// When Person 1's middleware is merged, delete this file and point the imports in routes/ to theirs.
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const authenticate = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new ApiError(401, 'Please log in to continue.');

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET || 'change-me');
  } catch {
    throw new ApiError(401, 'Your session has expired. Please log in again.');
  }
  const user = await User.findById(payload.id || payload.sub).lean();
  if (!user || user.account_status !== 'ACTIVE') throw new ApiError(401, 'This account cannot access the system.');

  req.user = { id: String(user._id), role: user.role, fullName: user.full_name, email: user.guc_email };
  next();
});

const authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new ApiError(403, 'You do not have permission to do this.'));
  }
  return next();
};

module.exports = { authenticate, authorize };
