/**
 * Règles de dépendances du back (périmètre : src, specs comprises).
 *
 * 1. domain : n'importe que des domain/ (le sien, shared/domain, celui d'un autre module).
 * 2. application : n'importe jamais infrastructure/.
 * 3. un module n'importe pas l'infrastructure d'un autre module
 *    (shared/, auth/ et supabase/ restent importables : infra transverse).
 * 4. shared : n'importe aucun module métier.
 * Composition (*.module.ts, app.module.ts, main.ts, app.controller.ts) : peut tout importer.
 */
const MODULES =
  'accounts|account-references|budgets|categories|notifications|periods|recurring|reporting|smart-rules|tags|transactions';
const COMPOSITION =
  '(^src/(app\\.module|app\\.controller|main)\\.ts$)|(\\.module\\.ts$)';

const rules = [
  {
    name: 'domain-pur',
    comment:
      "domain/ n'importe que des domain/ (le sien, shared/domain, ou celui d'un autre module).",
    severity: 'error',
    from: { path: '^src/[^/]+/domain/', pathNot: [COMPOSITION] },
    to: { path: '^src/', pathNot: ['^src/[^/]+/domain/'] },
  },
  {
    name: 'application-sans-infrastructure',
    comment:
      "application/ n'importe jamais infrastructure/ (du module ou d'un autre).",
    severity: 'error',
    from: { path: '^src/[^/]+/application/' },
    to: { path: '^src/[^/]+/infrastructure/' },
  },
  {
    name: 'module-infrastructure-privee',
    comment:
      "Un module n'importe pas l'infrastructure d'un autre module (shared, auth, supabase autorisés).",
    severity: 'error',
    from: { path: `^src/(${MODULES})/`, pathNot: [COMPOSITION] },
    to: {
      path: `^src/(${MODULES})/infrastructure/`,
      pathNot: ['^src/$1/infrastructure/'],
    },
  },
  {
    name: 'shared-sans-module-metier',
    comment: "shared/ n'importe aucun module métier.",
    severity: 'error',
    from: { path: '^src/shared/', pathNot: [COMPOSITION] },
    to: { path: `^src/(${MODULES})/` },
  },
];

module.exports = {
  forbidden: rules,
  options: {
    // Seuls src/ (specs comprises) est analysé ; dist/ et node_modules sont ignorés.
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['^dist/', 'node_modules'] },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.js'],
    },
  },
};
