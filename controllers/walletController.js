// Req 89: an Advising Student views their wallet balance and transaction history.
// Read only. Money moves through services/walletService.js, called by other features.
const StudentProfile = require('../models/StudentProfile');
const { HttpError } = require('../services/httpError');
const { walletView } = require('../services/walletService');

// GET /api/wallet
async function getWallet(req, res, next) {
  try {
    const profile = await StudentProfile.findById(req.user._id).lean();
    if (!profile || profile.student_type !== 'ADVISING') {
      throw new HttpError(403, 'The wallet is only available to Advising Students.');
    }
    res.json(await walletView(req.user._id));
  } catch (error) { next(error); }
}

module.exports = { getWallet };
