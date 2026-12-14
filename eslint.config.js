// Flat config: TypeScript + React hooks, with the platform's rules (SDK imports through public
// subpaths, no identity headers, no raw storage, no unsafe HTML, API route templates).
import platform from '@bcbp-solutions-fzc-llc/eslint-plugin'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules', 'src/shared/infrastructure/api/generated'] },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  { files: ['src/**/*.{ts,tsx}'], ...platform.configs.recommended },
  {
    files: ['**/*.{js,mjs}', '.github/**/*.{js,mjs}', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    // LLD §5.1: the operator build and src/shared never use the tenant session hooks.
    files: ['src/operator/**/*.{ts,tsx}', 'src/shared/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { paths: [{ name: '@bcbp-solutions-fzc-llc/frontend-sdk/react', importNames: ['useSessionContext', 'useReadOnly', 'useFeatureFlag', 'useSwitchWorkspace', 'useRefreshSessionContext'], message: 'The operator build has no tenant session (LLD §5.1).' }], patterns: [{ group: ['@stripe/*'], message: 'Never handle card data.' }] }],
    },
  },
  {
    // Never handle card data (COM-UX-2): no iframes, no Stripe packages, no raw navigation to a URL string.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', { selector: "JSXOpeningElement[name.name='iframe']", message: 'No iframes: provider pages are full-page redirects.' }, { selector: "MemberExpression[object.object.name='window'][object.property.name='location'][property.name='assign']", message: 'Navigate to a provider only through redirectToProvider(HostedUrl).' }],
    },
  },
  {
    files: ['src/tenant/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['@stripe/*'], message: 'Never handle card data.' }] }] },
  },
  {
    // The one place allowed to call location.assign.
    files: ['src/shared/lib/hostedRedirect.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // Tests drive the real browser APIs the SDK wraps (storage, DOM) to set up fixtures.
    files: ['test/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
)
