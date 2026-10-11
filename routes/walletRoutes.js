const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const { getWallet } = require('../controllers/walletController');

const router = express.Router();
router.use(protect);

router.get('/', requireRole('STUDENT'), (req, res, next) => Promise.resolve(getWallet(req, res)).catch(next)); // Req 89

router.use(handleErrors);
module.exports = router;
