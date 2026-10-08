const courseService = require('../services/courseService');

const getCourses = async (req, res) => {
  try {
    const { studentId } = req.params;
    const courseData = await courseService.getRegisteredCourses(studentId);
    res.status(200).json({ success: true, data: courseData });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getCourses
};
