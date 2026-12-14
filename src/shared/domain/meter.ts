export type MeterStatus = 'ok' | 'warning' | 'exceeded' | 'unlimited' | 'unknown'
export function meterState(used: number, limit: number | null): MeterStatus {
  if (limit === null) return 'unlimited'
  if (limit <= 0) return used > 0 ? 'exceeded' : 'ok'
  const pct = used / limit
  return pct >= 1 ? 'exceeded' : pct >= 0.8 ? 'warning' : 'ok'
}
