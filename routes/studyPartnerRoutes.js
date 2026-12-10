// Sprint 3, Feature 4: Study-Partner Finder. Advising students only (checked in the controller).
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/studyPartnerController');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.use(protect, requireRole('STUDENT'));
router.get('/me', wrap(c.mySetting));
router.put('/me', wrap(c.updateMySetting));
router.get('/', wrap(c.listPartners));

router.use(handleErrors);
module.exports = router;
