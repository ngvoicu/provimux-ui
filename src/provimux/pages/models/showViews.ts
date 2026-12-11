/**
 * "Show", the page's one select of what the list is narrowed to, and the one chip beside it that says when
 * something needs attention. Each view is counted the way the tabs count their rows: under the page's search
 * and "Served by" as they are now, so the number an option shows is the number of rows it then lists. Pure.
 */
import type { NameView } from './catalogFilter';
import { viewRows, type ViewRowsInput } from './viewRows';

/** Every view of the list, in the order the select offers them. */
export const SHOW_VIEWS: readonly NameView[] = [
  'all',
  'several',
  'cooling',
  'problems',
  'learned',
  'paid',
];

/** A view that narrows the list (every one but "All"). */
export type NarrowView = Exclude<NameView, 'all'>;

/** How many rows Virtual models and Provider models list together under each narrowing view. */
export type ShowCounts = Record<NarrowView, number>;

/**
 * The rows each view would list, the search and "Served by" kept. Excluded lists none under a narrowing view
 * (a rule has no route), so it adds nothing here.
 */
export function showCounts(input: ViewRowsInput): ShowCounts {
  const count = (view: NarrowView) => {
    const { shown } = viewRows({ ...input, filter: { ...input.filter, view } });
    return shown.virtual + shown.provider;
  };
  return {
    several: count('several'),
    cooling: count('cooling'),
    problems: count('problems'),
    learned: count('learned'),
    paid: count('paid'),
  };
}

/** What the attention chip can point at, the most pressing first. */
export const ATTENTION_VIEWS = ['problems', 'paid', 'cooling'] as const;
export type AttentionView = (typeof ATTENTION_VIEWS)[number];

export interface Attention {
  view: AttentionView;
  count: number;
}

/**
 * The one thing the bar points at, or null when nothing needs attention: a name Provimux cannot serve as set,
 * else a model also paid per token, else a route cooling down. Never more than one: the rest are in "Show".
 */
export function attentionOf(counts: ShowCounts): Attention | null {
  for (const view of ATTENTION_VIEWS) {
    if (counts[view] > 0) return { view, count: counts[view] };
  }
  return null;
}
