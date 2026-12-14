import { useCallback, useState } from 'react'
import { isUnknownOutcome, type AppError } from '../../../shared/domain/errors'
import { asAppError } from './queries'

const UNKNOWN: AppError = { code: 'UNKNOWN', status: 0, fields: [], ext: {}, source: 'unknown' }

/** Runs one user-initiated command: busy flag, the AppError of a failure, and whether its outcome is unknown (spec §9.5). */
export function useCommand() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<AppError | undefined>()
  const run = useCallback(async <T,>(f: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true)
    setError(undefined)
    try {
      return await f()
    } catch (e) {
      setError(asAppError(e) ?? UNKNOWN)
      return undefined
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, unknownOutcome: error ? isUnknownOutcome(error) : false, run, clear: () => setError(undefined) }
}
