import { createContext, useContext, type ReactNode } from 'react'
import type { Ops } from '../../infrastructure/api/ops'

const Ctx = createContext<Ops | undefined>(undefined)
export const OpsProvider = ({ ops, children }: { ops: Ops; children: ReactNode }) => <Ctx.Provider value={ops}>{children}</Ctx.Provider>
export function useOps(): Ops {
  const o = useContext(Ctx)
  if (!o) throw new Error('OpsProvider is missing')
  return o
}
