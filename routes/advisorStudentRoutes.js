// Person 8, Req 50-53: advisor-side student directory. Mounted at /api/advisor/students. Advisors only.
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { resolveStudent } = require('../middleware/studentAccess');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/advisorStudentController');

const router = express.Router();
router.use(protect, requireRole('ADVISOR'));

router.get('/', c.listAdvisingStudents); //                       Req 50, 51, 52
router.get('/filter-options', c.getFilterOptions); //             Req 52 drop-down values (before /:studentRef)
router.get('/:studentRef', resolveStudent, c.getAdvisingStudentDetails); // Req 53

router.use(handleErrors);
module.exports = router;
