// One codebase, two Module Federation remotes: BUILD_TARGET=tenant builds `billing` (./App from
// src/tenant/App.tsx), BUILD_TARGET=operator builds `billing-operator` (src/operator/App.tsx).
// React, the OTel API and the platform SDK come from the shell as singletons (import: false).
// Each target writes its own dist/<target>/ so the tenant artefact can never contain operator code.
import { defineConfig } from '@rsbuild/core'
import { pluginReact } from '@rsbuild/plugin-react'
import { pluginPlatform } from '@bcbp-solutions-fzc-llc/webpack-preset/rsbuild'

// `npm run dev:harness` (BILLING_HARNESS=1) adds dev/harness.tsx as a second, standalone page: the tenant remote
// with a mock session, its /api proxied to dev/mock-commercial. Never set by `npm run build`.
const HARNESS = process.env.BILLING_HARNESS === '1'
const MOCK_URL = process.env.MOCK_URL ?? 'http://localhost:8091'

const target = process.env.BUILD_TARGET === 'operator' ? 'operator' : 'tenant'
const name = target === 'operator' ? 'billing-operator' : 'billing'
const assets = { js: 'assets', css: 'assets', font: 'assets', image: 'assets', svg: 'assets', media: 'assets', wasm: 'assets', assets: 'assets' }

export default defineConfig({
  plugins: [pluginReact()],
  source: { define: { 'import.meta.env.BUILD_VERSION': JSON.stringify(process.env.BUILD_VERSION || process.env.npm_package_version || '') } },
  output: {
    distPath: { root: `dist/${target}`, ...assets },
    cleanDistPath: true,
    sourceMap: { css: false },
    inlineScripts: false,
    inlineStyles: false,
  },
  environments: {
    remote: {
      plugins: [pluginPlatform({ role: 'remote', name, exposes: { './App': `./src/${target}/App.tsx` } })],
      source: { entry: { remote: './src/shared/lib/remote-entry.ts' } },
      // A remoteEntry.js that needs other chunks starts asynchronously and the SDK's loadRemote refuses it.
      splitChunks: { preset: 'none', chunks: 'async' },
      tools: { htmlPlugin: false },
    },
    ...(HARNESS
      ? {
          harness: {
            source: { entry: { harness: target === 'operator' ? './dev/harness-operator.tsx' : './dev/harness.tsx' } },
            output: { target: 'web' as const, distPath: { root: 'dist/harness' } },
            html: { template: './dev/harness.html' },
          },
        }
      : {}),
  },
  server: {
    port: target === 'operator' ? 5011 : 5010,
    strictPort: true,
    host: 'localhost',
    cors: { origin: '*' },
    ...(HARNESS
      ? {
          proxy: { '/api': { target: MOCK_URL, changeOrigin: true } },
          // /t/acme/billing/... (tenant) or /operator/billing/... (operator) reloads into the harness page.
          historyApiFallback: { index: '/harness.html' },
        }
      : {}),
  },
  dev: { hmr: false, liveReload: false },
})
