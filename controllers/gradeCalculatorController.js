const service=require('../services/gradeCalculator');
exports.list=async(req,res)=>res.json(await service.listFor(req.user._id));
exports.update=async(req,res)=>res.json(await service.update(req.user._id,req.params.courseCode,req.body||{}));
