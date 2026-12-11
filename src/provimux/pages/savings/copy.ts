import type { ProvimuxSavingsResponse } from '../../api/types';
import { formatCount, type Translate } from './format';
import { coverageOf, ratesKey } from './prices';

/* ---------- the copy line (04-console-page.md section 5) ---------- */

/** Rounded down: whole dollars from $100, cents below. Never more than the page says. */
export function floorAmount(amount: number): number {
  if (amount >= 100) return Math.floor(amount + 1e-9);
  return Math.floor(amount * 100 + 1e-6) / 100;
}

/** "$1,429" from $100, "$42.18" below: always English, always rounded down. */
export function copyAmount(amount: number): string {
  const value = floorAmount(amount);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: value >= 100 ? 0 : 2,
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(value);
}

export type CopyBlock = 'nothing_priced' | 'negative' | 'under_cent';

/** Why there is no line to copy, or null when there is one. */
export function copyBlock(data: ProvimuxSavingsResponse): CopyBlock | null {
  const { estimate } = data.totals;
  if (estimate.priced_requests === 0) return 'nothing_priced';
  if (estimate.saved_by_caching_usd < 0) return 'negative';
  if (floorAmount(estimate.saved_by_caching_usd) < 0.01) return 'under_cent';
  return null;
}

const PERIOD_WORDS: ReadonlySet<string> = new Set([
  'today',
  'yesterday',
  '7d',
  '30d',
  'month',
  'last_month',
  'year',
  'all',
]);

/** The period's words in the line; a period the page does not know reads "so far". */
/**
 * Why there is no line to copy, in words. With some requests unpriced, a negative or tiny amount covers only the
 * priced ones, so the reason says so and claims nothing for the period: the rest can change its sign (review
 * T-124, finding 3: −$0.2125 on 1 of 4 became +$0.1295 on 4 of 4).
 */
export function copyBlockText(
  data: ProvimuxSavingsResponse,
  block: CopyBlock,
  t: Translate,
  language: string
): string {
  const coverage = coverageOf(data.totals);
  if (coverage.partial && block !== 'nothing_priced') {
    return t(`provimux.savings.copy.block_partial.${block}`, {
      priced: formatCount(coverage.priced, language),
      requests: formatCount(coverage.requests, language),
    });
  }
  return t(`provimux.savings.copy.block.${block}`);
}

export const periodWordKey = (period: string | null): string =>
  `provimux.savings.copy.period.${period !== null && PERIOD_WORDS.has(period) ? period : 'all'}`;

/**
 * The line, in English (`t` is the English translator), or null with the reason. It names no key, host, model or
 * account: only the amount and the period. The amount includes subscription requests valued at list price, so the
 * line says what caching was worth, never what it saved (owner, 2026-11-20).
 */
export function copyLine(
  data: ProvimuxSavingsResponse,
  t: Translate
): { line: string; block: null } | { line: null; block: CopyBlock } {
  const block = copyBlock(data);
  if (block) return { line: null, block };
  const coverage = coverageOf(data.totals);
  const english = (value: number) => new Intl.NumberFormat('en-US').format(value);
  return {
    line: t(
      ratesKey(
        coverage.partial ? 'provimux.savings.copy.line_partial' : 'provimux.savings.copy.line',
        data
      ),
      {
        amount: copyAmount(data.totals.estimate.saved_by_caching_usd),
        period: t(periodWordKey(data.range.period)),
        priced: english(coverage.priced),
        requests: english(coverage.requests),
        interpolation: { escapeValue: false },
      }
    ),
    block: null,
  };
}
