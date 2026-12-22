const PKT = 5 * 3600_000; // Pakistan Standard Time, no daylight saving

export function periodStart(period = 'today', now = new Date()) {
  const local = new Date(now.getTime() + PKT);
  local.setUTCHours(0, 0, 0, 0);
  if (period === 'week') local.setUTCDate(local.getUTCDate() - 6);
  if (period === 'month') local.setUTCDate(1);
  if (period === 'year') local.setUTCMonth(0, 1);
  if (period === 'all') return new Date(0);
  return new Date(local.getTime() - PKT);
}
