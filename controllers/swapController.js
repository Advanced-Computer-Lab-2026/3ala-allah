const swapService = require('../services/swapService');

const handleSwap = async (req, res) => {
  try {
    const { studentId1, studentId2 } = req.body;

    if (!studentId1 || !studentId2) {
      return res.status(400).json({ success: false, message: 'Both student IDs are required for a swap.' });
    }

    const result = await swapService.swapSchedules(studentId1, studentId2);
    res.status(200).json({ success: true, message: result.message });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

module.exports = {
  handleSwap
};
