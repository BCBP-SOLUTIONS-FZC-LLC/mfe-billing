// The module the operator shell mounts (./App) at /operator/billing/*: no props. It must not use the
// tenant session hooks (lint). Inside the shell a router exists; standalone runs its own.
import { BrowserRouter, useInRouterContext } from 'react-router-dom'
import { NsProvider } from '../shared/lib/i18n'
import { OperatorProviders } from './app/providers/OperatorProviders'
import { OperatorRoutes } from './app/routes'
import { setSessionStoreFactory } from '../shared/application/sessionStore'
import { setTelemetry } from '../shared/application/telemetry'
import { createSessionStore } from '../shared/infrastructure/storage/sessionStore'
import { metricsTelemetry } from './infrastructure/telemetry/metrics'
import './messages'
import '../shared/styles/index.css'

setSessionStoreFactory(createSessionStore)
setTelemetry(metricsTelemetry())

export default function App() {
  const inner = (
    <NsProvider ns="billing-operator">
      <OperatorProviders>
        <OperatorRoutes />
      </OperatorProviders>
    </NsProvider>
  )
  return useInRouterContext() ? inner : <BrowserRouter basename="/operator/billing">{inner}</BrowserRouter>
}
