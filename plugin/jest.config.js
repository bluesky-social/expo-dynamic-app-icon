module.exports = {
  ...require('expo-module-scripts/jest-preset-plugin'),
  // Icon generation is slow on a busy machine
  testTimeout: 30000,
};
