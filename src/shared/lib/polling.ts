import { delayFor, type PollPlan } from '../domain/pollPlans'

export interface PollHandle {
  stop(): void
}

export interface PollEnv {
  now(): number
  setTimeout(f: () => void, ms: number): unknown
  clearTimeout(h: unknown): void
  hidden(): boolean
  onVisible(f: () => void): () => void
}

export const browserEnv: PollEnv = {
  now: () => Date.now(),
  setTimeout: (f, ms) => setTimeout(f, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  hidden: () => document.hidden,
  onVisible: (f) => {
    const l = () => {
      if (!document.hidden) f()
    }
    document.addEventListener('visibilitychange', l)
    return () => document.removeEventListener('visibilitychange', l)
  },
}

/**
 * Calls `tick` on the plan's schedule until it returns true (done) or the budget is spent (then `onGiveUp`).
 * Pauses while the tab is hidden and ticks immediately when it becomes visible again.
 */
export function startPolling(plan: PollPlan, tick: () => Promise<boolean>, o: { onGiveUp?: () => void; env?: PollEnv } = {}): PollHandle {
  const env = o.env ?? browserEnv
  const start = env.now()
  let n = 0
  let timer: unknown
  let stopped = false
  let running = false

  const schedule = () => {
    if (stopped) return
    const d = delayFor(plan, n, env.now() - start)
    if (d === undefined) {
      stopped = true
      o.onGiveUp?.()
      return
    }
    timer = env.setTimeout(run, d)
  }
  const run = async () => {
    if (stopped || running) return
    if (env.hidden()) return // resumed by onVisible
    running = true
    n++
    try {
      if (await tick()) {
        stopped = true
        return
      }
    } catch {
      // a failed read is not a result: keep going until the budget is spent
    } finally {
      running = false
    }
    schedule()
  }
  const off = env.onVisible(() => {
    if (stopped) return
    env.clearTimeout(timer)
    void run()
  })
  schedule()
  return {
    stop() {
      stopped = true
      env.clearTimeout(timer)
      off()
    },
  }
}
