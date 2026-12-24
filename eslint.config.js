'use strict';
/* Analyse statique : npm run lint (exécutée aussi par la CI avant la construction) */
const js = require('@eslint/js');
const globals = require('globals');

// objets partagés entre les scripts de l'interface (chargés à la suite dans index.html, sans modules)
const PARTAGES = ['api', 'App', 'UI', 'Data', 'Adh', '$', '$$', 'esc', 'fichePersonne', 'exporterSaison', 'repriseClasseur', 'Charts', 'choixPeriode', 'optsMois'];

module.exports = [
  { ignores: ['node_modules/**', 'dist/**', 'package/**', 'GestSP/**'] },   // GestSP : application distincte, avec sa propre analyse (GestSP/eslint.config.js)
  js.configs.recommended,
  {
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-control-regex': 'off',
      'no-useless-escape': 'off',
      'no-cond-assign': ['error', 'except-parens']
    }
  },
  {
    files: ['src/main/**/*.js', 'tools/**/*.js', 'test/**/*.js', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } }
  },
  {
    files: ['src/renderer/**/*.js', 'src/shared/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023, sourceType: 'script',
      globals: { ...globals.browser, ...Object.fromEntries(PARTAGES.map(g => [g, 'writable'])), module: 'readonly', require: 'readonly' }
    },
    rules: { 'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', vars: 'local' }], 'no-redeclare': 'off' }
  },
  {
    files: ['test/ui_smoke.js'],
    languageOptions: { globals: { ...globals.browser, App: 'readonly', Data: 'readonly', api: 'readonly', UI: 'readonly' } }
  }
];
