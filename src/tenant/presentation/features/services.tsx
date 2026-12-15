import { createContext, useContext, type ReactNode } from 'react'
import type { Services } from '../../application/ports'

const Ctx = createContext<Services | undefined>(undefined)
export const ServicesProvider = ({ services, children }: { services: Services; children: ReactNode }) => <Ctx.Provider value={services}>{children}</Ctx.Provider>
export function useServices(): Services {
  const s = useContext(Ctx)
  if (!s) throw new Error('ServicesProvider is missing')
  return s
}
