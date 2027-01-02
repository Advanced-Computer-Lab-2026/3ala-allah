const express = require('express');
const router = express.Router();
const swapController = require('../controllers/swapController');

// Req 34: Swap schedules between two students
router.post('/swap', swapController.handleSwap);

module.exports = router;
