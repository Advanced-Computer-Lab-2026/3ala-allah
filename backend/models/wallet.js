 const { DataTypes } = require('sequelize');
  const sequelize = require('../config/database');

  const Wallet = sequelize.define('Wallet', {
    wallet_id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    student_id: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
    },
    balance: {
      type: DataTypes.DECIMAL(10, 2),
      defaultValue: 0.00,
      allowNull: false,
    }
  });

  module.exports = Wallet;