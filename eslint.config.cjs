const { defineConfig } = require('eslint/config');
const base = require('expo-module-scripts/eslint.config.base');

module.exports = defineConfig([base, { ignores: ['build', 'plugin/build', 'example'] }]);
