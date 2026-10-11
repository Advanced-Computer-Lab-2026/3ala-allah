const Wallet = require('../models/wallet');
  const WalletTransaction = require('../models/wallet_transaction');

  const getWalletDetails = async (studentId) => {
    // 1. Find the wallet for this specific student
    const wallet = await Wallet.findOne({ where: { student_id: studentId } });

    if (!wallet) {
      throw new Error('Wallet not found for this student');
    }

    // 2. Get all transactions for this wallet, sorted by newest first
    const transactions = await WalletTransaction.findAll({
      where: { wallet_id: wallet.wallet_id },
      order: [['date', 'DESC']]
    });

    // 3. Return both the balance and the history
    return {
      balance: wallet.balance,
      history: transactions
    };
  };

  module.exports = {
    getWalletDetails
  };