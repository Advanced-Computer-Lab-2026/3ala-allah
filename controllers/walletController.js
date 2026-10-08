 const walletService = require('../services/walletService');

  const getWallet = async (req, res) => {
    try {
      // Get studentId from the URL (e.g., /api/wallet/123)
      const { studentId } = req.params;

      const walletData = await walletService.getWalletDetails(studentId);

      // Send a "Success" response with the data
      res.status(200).json({
        success: true,
        data: walletData
      });
    } catch (error) {
      // Send an "Error" response if something went wrong
      res.status(404).json({
        success: false,
        message: error.message
      });
    }
  };

  module.exports = {
    getWallet
  };