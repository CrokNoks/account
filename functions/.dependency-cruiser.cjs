/**
 * Règles de dépendances du back (périmètre : src, specs comprises).
 *
 * 1. domain : n'importe que des domain/ (le sien, shared/domain, celui d'un autre module).
 * 2. application : n'importe jamais infrastructure/.
 * 3. un module n'importe pas l'infrastructure d'un autre module
 *    (shared/, auth/ et supabase/ restent importables : infra transverse).
 * 4. shared : n'importe aucun module métier.
 * Composition (*.module.ts, app.module.ts, main.ts, app.controller.ts) : peut tout importer.
 *
 * Les exceptions sont des couples précis fichier source -> fichier cible :
 * le fichier source reste contrôlé pour tous ses autres imports.
 */
const MODULES =
  'accounts|budgets|categories|notifications|periods|recurring|reporting|smart-rules|tags|transactions';
const COMPOSITION = '(^src/(app\\.module|app\\.controller|main)\\.ts$)|(\\.module\\.ts$)';

// À supprimer au cycle 2 : chaque écart connu, nommément.
const EXCEPTIONS = [
  {
    rule: 'module-infrastructure-privee',
    // à supprimer au cycle 2 : BudgetInitDto devrait vivre hors du contrôleur de periods
    from: '^src/(reporting)/infrastructure/reporting\\.controller\\.ts$',
    to: '^src/periods/infrastructure/periods\\.controller\\.ts$',
  },
  {
    rule: 'module-infrastructure-privee',
    // à supprimer au cycle 2
    from: '^src/(periods)/infrastructure/supabase-period\\.repository\\.ts$',
    to: '^src/budgets/infrastructure/budget-payload\\.ts$',
  },
  {
    rule: 'module-infrastructure-privee',
    // à supprimer au cycle 2
    from: '^src/(periods)/infrastructure/supabase-period\\.repository\\.ts$',
    to: '^src/transactions/infrastructure/transaction-payload\\.ts$',
  },
  {
    rule: 'module-infrastructure-privee',
    // à supprimer au cycle 2
    from: '^src/(transactions)/infrastructure/dto/transaction\\.dto\\.ts$',
    to: '^src/accounts/infrastructure/ignored-legacy-field\\.decorator\\.ts$',
  },
  {
    rule: 'shared-sans-module-metier',
    // à supprimer au cycle 2
    from: '^src/shared/application/account-references\\.service\\.ts$',
    to: '^src/tags/domain/tag\\.repository\\.interface\\.ts$',
  },
  {
    rule: 'shared-sans-module-metier',
    // à supprimer au cycle 2
    from: '^src/shared/application/account-references\\.service\\.ts$',
    to: '^src/categories/domain/category\\.repository\\.interface\\.ts$',
  },
  {
    rule: 'shared-sans-module-metier',
    // à supprimer au cycle 2
    from: '^src/shared/application/account-references\\.service\\.spec\\.ts$',
    to: '^src/tags/domain/tag\\.repository\\.interface\\.ts$',
  },
  {
    rule: 'shared-sans-module-metier',
    // à supprimer au cycle 2
    from: '^src/shared/application/account-references\\.service\\.spec\\.ts$',
    to: '^src/categories/domain/category\\.repository\\.interface\\.ts$',
  },
  {
    rule: 'domain-pur',
    // à supprimer au cycle 2 : test de domaine qui importe l'application
    from: '^src/reporting/domain/period-window\\.spec\\.ts$',
    to: '^src/reporting/application/get-period-stats\\.use-case\\.ts$',
  },
];

/**
 * Pour une règle de base, produit la règle générale (sans les fichiers sources
 * en exception) et, pour chaque fichier source en exception, une règle qui
 * contrôle tout sauf les cibles listées.
 */
function withExceptions(base) {
  const own = EXCEPTIONS.filter((e) => e.rule === base.name);
  const sources = [...new Set(own.map((e) => e.from))];
  const general = {
    ...base,
    from: {
      ...base.from,
      pathNot: [...(base.from.pathNot ?? []), ...sources],
    },
  };
  const perSource = sources.map((source) => ({
    ...base,
    from: { ...base.from, path: source, pathNot: base.from.pathNot },
    to: {
      ...base.to,
      pathNot: [
        ...(base.to.pathNot ?? []),
        ...own.filter((e) => e.from === source).map((e) => e.to),
      ],
    },
  }));
  return [general, ...perSource];
}

const bases = [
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
    comment: "application/ n'importe jamais infrastructure/ (du module ou d'un autre).",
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
  forbidden: bases.flatMap(withExceptions),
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
