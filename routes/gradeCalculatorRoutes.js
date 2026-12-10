const router=require('express').Router();const {protect,requireRole}=require('../middleware/auth');const c=require('../controllers/gradeCalculatorController');const {handleErrors}=require('../services/httpError');
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
router.use(protect,requireRole('STUDENT'));router.get('/',wrap(c.list));router.put('/:courseCode',wrap(c.update));router.use(handleErrors);module.exports=router;
