// Display-only plan summaries, owned by Product (COM-FE-Q4): no tenant route lists plan prices or grants yet.
// The amount a user confirms always comes from Billing's preview (B-P3), never from here.
export interface PlanSummary {
  readonly summaryKey: string
}
export const PLAN_CATALOGUE: Readonly<Record<string, PlanSummary>> = {
  starter: { summaryKey: 'changePlan.summary.starter' },
  pro: { summaryKey: 'changePlan.summary.pro' },
  enterprise: { summaryKey: 'changePlan.summary.enterprise' },
}
