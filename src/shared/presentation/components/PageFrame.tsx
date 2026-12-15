import type { ReactNode } from 'react'
import { page } from '../theme/styles'

/** The page area as mfe-dashboard and mfe-operator draw it inside the shell: the canvas, 16px (24px from md) of padding, one font. */
export function PageFrame({ children }: { children: ReactNode }) {
  return <div className={page}>{children}</div>
}
