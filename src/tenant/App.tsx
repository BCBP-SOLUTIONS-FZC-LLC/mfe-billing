// The module the shell mounts (./App): no props. User, session context and permissions come from the SDK.
// Inside the shell a router already exists (basename /t/<slug>); standalone runs its own.
import { BrowserRouter, useInRouterContext } from 'react-router-dom'
import { tryGetConfig } from '@bcbp-solutions-fzc-llc/frontend-sdk/config'
import { NsProvider } from '../shared/lib/i18n'
import { TenantProviders } from './app/providers/TenantProviders'
import { TenantRoutes, workspaceBasename } from './app/routes'
import { hostedAllowList } from '../shared/lib/hostedRedirect'
import { setSessionStoreFactory } from '../shared/application/sessionStore'
import { setTelemetry } from '../shared/application/telemetry'
import { createSessionStore } from '../shared/infrastructure/storage/sessionStore'
import { metricsTelemetry } from './infrastructure/telemetry/metrics'
import './messages'
import '../shared/styles/index.css'

export { workspaceBasename }

setSessionStoreFactory(createSessionStore)
setTelemetry(metricsTelemetry())

export default function App() {
  const allow = hostedAllowList(tryGetConfig()?.flags as Record<string, unknown> | undefined)
  const inner = (
    <NsProvider ns="billing">
      <TenantProviders>
        <TenantRoutes hostedAllowList={allow} />
      </TenantProviders>
    </NsProvider>
  )
  return useInRouterContext() ? inner : <BrowserRouter basename={workspaceBasename(window.location.pathname)}>{inner}</BrowserRouter>
}
