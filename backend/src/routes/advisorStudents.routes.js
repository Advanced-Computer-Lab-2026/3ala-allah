const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { resolveStudent } = require('../middleware/studentAccess');
const c = require('../controllers/advisorStudents.controller');

// Mounted at /api/advisor/students  (ADVISOR only - Req 50-53)
router.use(authenticate, authorize('ADVISOR'));
router.get('/', c.listAdvisingStudents);                              // Req 50, 51, 52
router.get('/filter-options', c.getFilterOptions);                    // drop-down data for Req 52
router.get('/:studentRef', resolveStudent, c.getAdvisingStudentDetails); // Req 53

module.exports = router;
