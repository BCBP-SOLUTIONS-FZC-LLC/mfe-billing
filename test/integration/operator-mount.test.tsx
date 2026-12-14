// The operator App module the operator shell mounts at /operator/billing/*.
import { afterEach, describe, expect, it } from '@rstest/core'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import OperatorApp from '../../src/operator/App'
import { platformNow, startPlatform } from '../fixtures/platform'

afterEach(() => { cleanup(); window.history.replaceState({}, '', '/') })
const OPERATOR = { workspace: { realm: 'operators', trial: false, operator: true } as never, config: { auth: { operatorRealm: 'operators' } } as never, permissions: ['read:platform', 'manage:platform'] }
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname}</output> }

describe('operator App', () => {
  it('inside the shell\'s router it uses that router; a non-operator is turned away (a hint; the server decides)', async () => {
    startPlatform({ permissions: ['read:platform'] })
    const { Wrapper } = platformNow()
    render(<MemoryRouter initialEntries={['/shortfalls']}><Wrapper><OperatorApp /><Where /></Wrapper></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('This area is for platform operators.')
    expect(screen.getByTestId('where')).toHaveTextContent('/shortfalls')
  })
  it('standalone it makes its own router based at /operator/billing', async () => {
    startPlatform(OPERATOR)
    const { Wrapper } = platformNow()
    window.history.replaceState({}, '', '/operator/billing/price-book')
    render(<Wrapper><OperatorApp /></Wrapper>)
    await waitFor(() => expect(document.querySelector('h1')).not.toBeNull())
    expect(window.location.pathname).toBe('/operator/billing/price-book')
  })
  it('standalone, an unknown path goes to Shortfalls inside the base', async () => {
    startPlatform(OPERATOR)
    const { Wrapper } = platformNow()
    window.history.replaceState({}, '', '/operator/billing/nowhere')
    render(<Wrapper><OperatorApp /></Wrapper>)
    await waitFor(() => expect(window.location.pathname).toBe('/operator/billing/shortfalls'))
  })
})
