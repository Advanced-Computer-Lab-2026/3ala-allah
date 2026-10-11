// Req 89: an Advising Student views their wallet balance and transaction history. Read-only.
const StudentProfile = require('../models/StudentProfile');
const { HttpError } = require('../services/httpError');
const { getWalletView } = require('../services/walletService');

// GET /api/wallet
async function getWallet(req, res) {
  const profile = await StudentProfile.findById(req.user._id).lean();
  if (!profile || profile.student_type !== 'ADVISING') {
    throw new HttpError(403, 'The wallet is only available to Advising Students.');
  }
  res.json(await getWalletView(req.user._id));
}

module.exports = { getWallet };
