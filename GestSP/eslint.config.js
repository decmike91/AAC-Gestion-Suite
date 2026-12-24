'use strict';
/* Analyse statique : npm run lint (exécutée aussi par la CI avant la construction) */
const js = require('@eslint/js');
const globals = require('globals');
// objets partagés entre les scripts de l'interface (chargés à la suite dans index.html, sans modules)
const PARTAGES = ['api', 'App', 'Connexion', 'Taches', 'Dialogs', 'Explorateur', 'Recherche', 'Archivage', 'Suivi', 'Validation', 'Droits', 'Tableau', 'Journal', 'Parametres', 'Aide',
  '$', '$$', 'el', 'esc', 'fmt', 'fold', 'fico', 'tagChips', 'toast', 'status', 'errMsg', 'call', 'tryDo', 'modal', 'confirmer', 'demander', 'resultats', 'menu', 'grid', 'EXT_COL'];
module.exports = [
  { ignores: ['node_modules/**', 'dist/**', 'package/**', 'src/aide/html/**', 'tmp/**'] },
  js.configs.recommended,
  { rules: { 'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }], 'no-empty': ['error', { allowEmptyCatch: true }], 'no-control-regex': 'off', 'no-useless-escape': 'off', 'no-cond-assign': ['error', 'except-parens'] } },
  { files: ['src/main/**/*.js', 'src/aide/**/*.js', 'tools/**/*.js', 'test/**/*.js', 'eslint.config.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } } },
  { files: ['src/renderer/**/*.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: { ...globals.browser, ...Object.fromEntries(PARTAGES.map(g => [g, 'writable'])) } },
    rules: { 'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', vars: 'local' }], 'no-redeclare': 'off' } },
  { files: ['test/ui_smoke.js'], languageOptions: { globals: { ...globals.browser, App: 'readonly', api: 'readonly', $: 'readonly', $$: 'readonly', Explorateur: 'readonly', Archivage: 'readonly' } } },
];
