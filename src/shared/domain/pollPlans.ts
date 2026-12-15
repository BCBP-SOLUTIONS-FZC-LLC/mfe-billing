// Poll intervals are data (spec §8.2), so they are tested and tuned in one place.
export interface PollStep {
  readonly everyMs: number
  /** How many times at this interval; omitted = until the plan's budget runs out. */
  readonly times?: number
}
export interface PollPlan {
  readonly steps: readonly PollStep[]
  /** Give up (keep the "activating" state, stop polling) after this long. Infinity = while the page is open. */
  readonly budgetMs: number
}

const S = 1000
export const POLL_PLANS = {
  purchaseTerminal: { steps: [{ everyMs: 2 * S, times: 10 }, { everyMs: 5 * S }], budgetMs: 120 * S },
  seatsInForce: { steps: [{ everyMs: 3 * S }], budgetMs: 120 * S },
  addonInForce: { steps: [{ everyMs: 5 * S }], budgetMs: 120 * S },
  upgradeApplied: { steps: [{ everyMs: 5 * S }], budgetMs: 120 * S },
  conversionDone: { steps: [{ everyMs: 5 * S, times: 36 }, { everyMs: 30 * S }], budgetMs: Infinity },
  reactivationDone: { steps: [{ everyMs: 5 * S }], budgetMs: 180 * S },
  newDefaultCard: { steps: [{ everyMs: 3 * S }], budgetMs: 60 * S },
  operatorWriteReflected: { steps: [{ everyMs: 2 * S }], budgetMs: 10 * S },
} as const satisfies Record<string, PollPlan>

/** The delay before attempt number `n` (0-based), or undefined when the budget is spent. */
export function delayFor(plan: PollPlan, n: number, elapsedMs: number): number | undefined {
  if (elapsedMs >= plan.budgetMs) return undefined
  let left = n
  for (const s of plan.steps) {
    if (s.times === undefined || left < s.times) return s.everyMs
    left -= s.times
  }
  return plan.steps[plan.steps.length - 1]?.everyMs
}
