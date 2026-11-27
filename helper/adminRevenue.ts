const DAY_MS = 24 * 60 * 60_000;
// India uses UTC+05:30 year-round. Shift calendar calculations into IST,
// then return UTC instants for the existing UTC timestamp database columns.
const IST_OFFSET_MS = 330 * 60_000;

export function getIstTodayRange(now = new Date()) {
  const local = new Date(now.getTime() + IST_OFFSET_MS);
  const start = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) -
      IST_OFFSET_MS,
  );
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

export function getRevenueRange(now = new Date()) {
  const today = getIstTodayRange(now);
  // Thirty calendar dates in IST: today and the preceding 29 days.
  return {
    start: new Date(today.start.getTime() - 29 * DAY_MS),
    end: today.end,
  };
}

export function buildRevenueData(
  period: ReturnType<typeof getRevenueRange>,
  rows: { date: string; total: number | string | null }[],
) {
  const totals = new Map(rows.map((row) => [row.date, Number(row.total || 0)]));
  const data: { date: string; revenue: number }[] = [];
  for (let time = period.start.getTime(); time < period.end.getTime(); time += DAY_MS) {
    const date = new Date(time + IST_OFFSET_MS).toISOString().slice(0, 10);
    data.push({ date, revenue: totals.get(date) || 0 });
  }
  return data;
}
