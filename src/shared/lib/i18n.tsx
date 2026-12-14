// Each build registers its own message namespace ('billing' or 'billing-operator'); shared components read
// the active one from context so they work in both.
import { createContext, useContext, type ReactNode } from 'react'
import { useT } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'

const NsContext = createContext<string>('billing')
export const NsProvider = ({ ns, children }: { ns: string; children: ReactNode }) => <NsContext.Provider value={ns}>{children}</NsContext.Provider>
export const useNs = () => useContext(NsContext)
/** The translator of the active build's namespace. */
export function useMsg() {
  return useT(useNs())
}
