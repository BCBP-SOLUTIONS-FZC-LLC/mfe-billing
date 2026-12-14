// Architecture lint. Inside each build (src/tenant, src/operator) and src/shared the layers are
// presentation → application → domain; infrastructure implements domain/application ports; app is the
// composition root. Builds never import each other; shared imports neither build.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    { name: 'tenant-not-operator', severity: 'error', comment: 'The tenant build never imports operator code.', from: { path: '^src/tenant/' }, to: { path: '^src/operator/' } },
    { name: 'operator-not-tenant', severity: 'error', comment: 'The operator build never imports tenant code.', from: { path: '^src/operator/' }, to: { path: '^src/tenant/' } },
    { name: 'shared-imports-no-build', severity: 'error', comment: 'src/shared depends on neither build.', from: { path: '^src/shared/' }, to: { path: '^src/(tenant|operator)/' } },
    { name: 'domain-pure', severity: 'error', comment: 'domain imports no packages and no other layer.', from: { path: '^src/(tenant|operator|shared)/domain/' }, to: { dependencyTypes: ['npm', 'npm-dev', 'npm-peer', 'npm-no-pkg', 'npm-unknown'] } },
    { name: 'domain-no-layers', severity: 'error', comment: 'domain imports only domain (or shared/domain).', from: { path: '^src/(tenant|operator|shared)/domain/' }, to: { path: '^src/(tenant|operator|shared)/(app|presentation|application|infrastructure)/' } },
    { name: 'application-no-ui-infra', severity: 'error', comment: 'application does not import presentation, infrastructure or app.', from: { path: '^src/(tenant|operator)/application/' }, to: { path: '^src/(tenant|operator|shared)/(app|presentation|infrastructure)/' } },
    { name: 'presentation-no-infra', severity: 'error', comment: 'presentation never imports infrastructure at runtime (injected by app); type-only imports are erased and allowed.', from: { path: '^src/(tenant|operator)/presentation/' }, to: { path: '^src/(tenant|operator|shared)/infrastructure/', dependencyTypesNot: ['type-only'] } },
    { name: 'no-stripe', severity: 'error', comment: 'Never handle card data: no Stripe packages.', from: { path: '^src/' }, to: { path: 'node_modules/@stripe/' } },
    { name: 'no-other-http-libs', severity: 'error', comment: 'HTTP is the SDK ApiClient.', from: { path: '^src/' }, to: { path: 'node_modules/(swr|axios|ky)/' } },
    { name: 'no-circular', severity: 'error', from: { path: '^src/' }, to: { circular: true } },
    { name: 'src-not-to-test', severity: 'error', from: { path: '^src/' }, to: { path: '^test/' } },
    { name: 'no-unresolvable', severity: 'error', from: { path: '^src/' }, to: { couldNotResolve: true } },
  ],
  options: {
    exclude: { path: '^(test|scripts|config|dist|coverage|contracts|dev)/' },
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default', 'types'], mainFields: ['module', 'main', 'types', 'typings'], extensions: ['.ts', '.tsx', '.js', '.mjs', '.json', '.d.ts'] },
  },
}
