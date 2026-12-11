import type { ProvimuxSavingsResponse, ProvimuxSavingsRow } from '../../api/types';
import { findBreakdown } from './logic';

const DAY_MS = 86_400_000;

/* ---------- days (group=day) ---------- */

export interface DayPoint {
  /** YYYY-MM-DD, or YYYY-MM when the range is long and days are summed by month. */
  label: string;
  requests: number;
  /** Requests with a price; `saved` covers these only. */
  priced: number;
  saved: number;
}

/** A day's value is known when every request has a price, partial when some do, unknown when none do. */
export const dayValue = (point: DayPoint): 'known' | 'partial' | 'none' =>
  point.requests === 0 || point.priced === point.requests
    ? 'known'
    : point.priced === 0
      ? 'none'
      : 'partial';

const dayToMs = (value: string): number => {
  const [y, m, d] = value.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const msToDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * The trend's values: a day with requests and none priced has no value (null, drawn as a gap), never a point
 * at zero; a partial day is its priced requests' amount, as in the daily table. Review T-121, finding 4.
 */
export const trendValues = (points: readonly DayPoint[]): Array<number | null> =>
  points.map((point) => (dayValue(point) === 'none' ? null : point.saved));

/** Beyond this many days, the chart sums days by month. */
export const MAX_DAY_BARS = 62;

/**
 * Every day of the answer's range, oldest first, with zeros where the answer has no row (days without requests
 * are missing in it). The range is the answer's `from` and `to`, never the browser's date. Null without `group=day`.
 */
export function dayPoints(data: ProvimuxSavingsResponse): DayPoint[] | null {
  const breakdown = findBreakdown(data, ['day']);
  if (!breakdown) return null;
  const byDay = new Map<string, ProvimuxSavingsRow>();
  for (const row of breakdown.rows) if (row.day) byDay.set(row.day, row);
  const from = dayToMs(data.range.from);
  const to = dayToMs(data.range.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];
  const days: DayPoint[] = [];
  // Calendar days in UTC arithmetic: no day of 23 or 25 hours, whatever the browser's zone.
  for (let ms = from; ms <= to; ms += DAY_MS) {
    const label = msToDay(ms);
    const row = byDay.get(label);
    days.push({
      label,
      requests: row?.requests ?? 0,
      priced: row ? row.estimate.priced_requests : 0,
      saved: row?.estimate.saved_by_caching_usd ?? 0,
    });
  }
  if (days.length <= MAX_DAY_BARS) return days;
  const months: DayPoint[] = [];
  for (const point of days) {
    const label = point.label.slice(0, 7);
    const last = months[months.length - 1];
    if (last && last.label === label) {
      last.requests += point.requests;
      last.priced += point.priced;
      last.saved += point.saved;
    } else {
      months.push({ ...point, label });
    }
  }
  return months;
}
