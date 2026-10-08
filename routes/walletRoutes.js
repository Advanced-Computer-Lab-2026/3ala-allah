const express = require('express');
const router = express.Router();
const walletController = require('../controllers/walletController');

// Req 89: View wallet balance and transaction history
router.get('/:studentId', walletController.getWallet);

module.exports = router;
