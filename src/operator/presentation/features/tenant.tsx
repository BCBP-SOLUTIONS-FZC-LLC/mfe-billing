import { createContext, useContext } from 'react'
import type { TenantRef } from '../../infrastructure/api/ops'

export interface TenantCtx {
  readonly tenantId: string
  readonly tenant: TenantRef | undefined
  /** False when the tenant could not be identified: reads stay, writes are disabled (spec §5.10). */
  readonly writesEnabled: boolean
}
export const TenantContext = createContext<TenantCtx | undefined>(undefined)
export function useTenant(): TenantCtx {
  const c = useContext(TenantContext)
  if (!c) throw new Error('TenantContext is missing')
  return c
}

export const useOptionalTenant = (): TenantCtx | undefined => useContext(TenantContext)
