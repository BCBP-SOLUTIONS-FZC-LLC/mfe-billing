// Neither service lists past runs or certifications (COM-FE-Q11): the console keeps the ids it created
// in session storage (namespaced by the SDK, cleared on sign-out) and accepts a pasted id.
import { useCallback, useState } from 'react'
import { sessionStore } from '../../../shared/application/sessionStore'
import { isUuid } from '../../domain/rules'

const store = () => sessionStore('billing-operator')
export function useStoredIds(name: string) {
  const [ids, setIds] = useState<string[]>(() => (store().get<string[]>(name) ?? []).filter(isUuid))
  const add = useCallback((id: string) => {
    if (!isUuid(id)) return false
    setIds((cur) => {
      const next = [id, ...cur.filter((x) => x !== id)].slice(0, 20)
      store().set(name, next)
      return next
    })
    return true
  }, [name])
  return { ids, add }
}
