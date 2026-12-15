import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { isApiFailure, type AppError } from '../../domain/errors'
import { ProblemPanel, Skeleton } from './ProblemPanel'

const UNKNOWN: AppError = { code: 'UNKNOWN', status: 0, fields: [], ext: {}, source: 'unknown' }
/** One section of a page: its own skeleton and error, so one failing service never blanks the page. */
export function Section<T>({ q, children, context }: { q: UseQueryResult<T>; children: (data: T) => ReactNode; context?: string }) {
  if (q.isPending) return <Skeleton />
  if (q.isError) return <ProblemPanel error={isApiFailure(q.error) ? q.error.app : UNKNOWN} onRetry={() => void q.refetch()} {...(context ? { context } : {})} />
  return <>{children(q.data)}</>
}
