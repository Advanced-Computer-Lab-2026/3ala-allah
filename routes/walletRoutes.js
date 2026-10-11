// Req 89: wallet balance and history, for Advising Students.
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const { getWallet } = require('../controllers/walletController');

const router = express.Router();
router.use(protect, requireRole('STUDENT'));

router.get('/', getWallet); // Req 89

router.use(handleErrors);
module.exports = router;
