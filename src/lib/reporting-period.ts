export const reportPeriods = ["today", "7", "30", "90", "fy", "custom"] as const;
type Period = typeof reportPeriods[number];
const day = 86_400_000;
function utcDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? parsed : null;
}

export function reportingPeriod(input: { period?: unknown; start?: unknown; end?: unknown }, now = new Date(), offsetMinutes = 0) {
  const period = input.period === undefined ? "30" : reportPeriods.find(option => option === input.period);
  if (!period) return null;
  const shift = offsetMinutes * 60_000;
  const today = utcDate(new Date(now.getTime() + shift).toISOString().slice(0, 10))!;
  let from: Date;
  let last: Date;
  if (period === "custom") {
    if (typeof input.start !== "string" || typeof input.end !== "string") return null;
    const start = utcDate(input.start);
    const end = utcDate(input.end);
    if (!start || !end || end < start || end > today || end.getTime() - start.getTime() >= 90 * day) return null;
    from = start;
    last = end;
  } else if (period === "fy") {
    const year = today.getUTCFullYear() - (today.getUTCMonth() < 3 ? 1 : 0);
    from = new Date(Date.UTC(year, 3, 1));
    last = today;
  } else {
    const length = period === "today" ? 1 : Number(period);
    from = new Date(today.getTime() - (length - 1) * day);
    last = today;
  }
  return { period: period as Period, offsetMinutes, from: new Date(from.getTime() - shift),
    until: new Date(last.getTime() + day - shift), start: from.toISOString().slice(0, 10),
    end: last.toISOString().slice(0, 10) };
}

export type ReportingPeriod = NonNullable<ReturnType<typeof reportingPeriod>>;

export function reportingZone(offset: number) {
  if (!offset) return "UTC";
  const absolute = Math.abs(offset);
  return `UTC${offset < 0 ? "-" : "+"}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
}
