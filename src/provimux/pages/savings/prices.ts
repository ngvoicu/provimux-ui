import type {
  ProvimuxSavingsMetrics,
  ProvimuxSavingsModel,
  ProvimuxSavingsRegime,
  ProvimuxSavingsResponse,
  ProvimuxSavingsUnitRates,
} from '../../api/types';

/* ---------- states (04-console-page.md section 4) ---------- */

export type SavingsState =
  | 'nothing_recorded'
  | 'nothing_in_period'
  | 'integrity_error'
  | 'partial_coverage'
  | 'pending_receipts'
  | 'unpriced'
  | 'floating'
  | 'no_prices_held'
  | 'negative_saving'
  | 'not_persistent'
  | 'folded_days';

/**
 * Where the prices come from: `providers_dev` (readings snapshot on `prices.providers_dev` or per-regime
 * snapshots / recorded v1 entries), or `none` when no prices are held yet.
 */
export type PriceSource = 'providers_dev' | 'none';

export function priceSourceOf(
  data: Pick<ProvimuxSavingsResponse, 'prices' | 'models'>
): PriceSource {
  const providersDev = data.prices.providers_dev;
  if (providersDev?.dataset_version) return 'providers_dev';
  if (
    data.models.some(
      (model) => model.regime?.snapshot != null || model.price?.source === 'providers.dev'
    )
  ) {
    return 'providers_dev';
  }
  return 'none';
}

/** The answer comes from a gateway that prices by entry, whatever it holds now. */
export const pricesByEntry = (data: Pick<ProvimuxSavingsResponse, 'prices'>): boolean =>
  data.prices.providers_dev !== null;

/** Every state of the answer the page has something to say about, in the order it says it. */
export function savingsStates(data: ProvimuxSavingsResponse): SavingsState[] {
  const recordingStates: SavingsState[] = [];
  if (data.recording.integrity_error) recordingStates.push('integrity_error');
  if (
    data.recording.partial ||
    data.recording.coverage_gap !== null ||
    data.recording.rejected_submissions > 0
  ) {
    recordingStates.push('partial_coverage');
  }
  if (data.recording.pending_receipts > 0) recordingStates.push('pending_receipts');

  if (data.recording.since === null) {
    const states: SavingsState[] = ['nothing_recorded', ...recordingStates];
    if (!data.recording.persistent) states.push('not_persistent');
    return states;
  }
  const states: SavingsState[] = [...recordingStates];
  const { totals } = data;
  if (totals.requests === 0) states.push('nothing_in_period');
  // Only when nothing at all can be valued: no dataset held and no request priced.
  if (priceSourceOf(data) === 'none' && totals.estimate.priced_requests === 0) {
    states.push('no_prices_held');
  }
  if (totals.estimate.unpriced_requests > 0) states.push('unpriced');
  if (totals.estimate.floating_requests > 0) states.push('floating');
  if (totals.estimate.saved_by_caching_usd < 0) states.push('negative_saving');
  if (!data.recording.persistent) states.push('not_persistent');
  if (data.recording.folded_days > 0) states.push('folded_days');
  return states;
}

/** Whether a unit-rates block holds at least one numeric rate. */
export function unitRatesPresent(rates: ProvimuxSavingsUnitRates | null | undefined): boolean {
  if (!rates) return false;
  return (
    rates.input !== null ||
    rates.output !== null ||
    rates.cache_read !== null ||
    Object.values(rates.cache_write).some((value) => value !== null)
  );
}

/** Whether a model row has either a legacy v1 price or a v2 regime with known rates. */
export function modelIsPriced(model: ProvimuxSavingsModel): boolean {
  if (model.price !== null) return true;
  if (!model.regime) return false;
  return (
    unitRatesPresent(model.regime.rates) || unitRatesPresent(model.regime.reference?.rates)
  );
}

/** Models without a price or known regime rates, most tokens first. `~other` is left out. */
export function unpricedModels(data: ProvimuxSavingsResponse): ProvimuxSavingsModel[] {
  return data.models
    .filter((model) => !modelIsPriced(model) && model.model !== '~other')
    .sort((a, b) => b.tokens - a.tokens);
}

/** The reasons a model or receipt is unpriced/unknown, as known words keys or `unknown`. */
export type UnpricedReason =
  | 'no_entry'
  | 'no_price'
  | 'prices_not_held'
  | 'no_reading'
  | 'no_complete_listed_price'
  | 'ambiguous_token_breakdown'
  | 'unknown_write_partition'
  | 'unclassified_text_partition'
  | 'unknown_billing_mode'
  | 'unknown_reference'
  | 'unknown';

const KNOWN_REASONS: ReadonlySet<string> = new Set<UnpricedReason>([
  'no_entry',
  'no_price',
  'prices_not_held',
  'no_reading',
  'no_complete_listed_price',
  'ambiguous_token_breakdown',
  'unknown_write_partition',
  'unclassified_text_partition',
  'unknown_billing_mode',
  'unknown_reference',
]);

export function reasonWordKey(reason: string): UnpricedReason {
  return KNOWN_REASONS.has(reason) ? (reason as UnpricedReason) : 'unknown';
}

export function unpricedReasonsOf(
  model: Pick<ProvimuxSavingsModel, 'unpriced_reasons'>
): UnpricedReason[] {
  const out: UnpricedReason[] = [];
  for (const reason of model.unpriced_reasons ?? []) {
    const word = reasonWordKey(reason);
    if (!out.includes(word)) out.push(word);
  }
  return out;
}

/** Non-zero unknown reason counts on v2 receipts, highest count first then alphabetical. */
export function unknownReasonEntries(
  metrics: Pick<ProvimuxSavingsMetrics, 'unknown_reasons'>
): Array<[string, number]> {
  return Object.entries(metrics.unknown_reasons)
    .filter(([, count]) => count > 0)
    .sort(([aKey, aCount], [bKey, bCount]) => bCount - aCount || aKey.localeCompare(bKey));
}

/** The displayable rates of a v2 regime: direct rates first, else API-equivalent reference rates. */
export function regimeDisplayRates(
  regime: ProvimuxSavingsRegime
): { rates: ProvimuxSavingsUnitRates; fromReference: boolean } | null {
  if (unitRatesPresent(regime.rates) && regime.rates) {
    return { rates: regime.rates, fromReference: false };
  }
  if (unitRatesPresent(regime.reference?.rates) && regime.reference?.rates) {
    return { rates: regime.reference.rates, fromReference: true };
  }
  return null;
}

/** Whether the answer says rates are conditional (captured per receipt in Savings v2). */
export const isConditionalRates = (data: Pick<ProvimuxSavingsResponse, 'prices'>): boolean =>
  data.prices.rates === 'conditional';

/** The server's zone: its name, or its offset when the name is `Local` (or missing). */
export function zoneLabel(data: Pick<ProvimuxSavingsResponse, 'timezone' | 'utc_offset_seconds'>) {
  if (data.timezone && data.timezone !== 'Local') return data.timezone;
  const total = Math.round(data.utc_offset_seconds / 60);
  const sign = total < 0 ? '-' : '+';
  const abs = Math.abs(total);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** Recording began inside the range: the numbers cover only part of it. */
export const recordedSinceInRange = (data: ProvimuxSavingsResponse): boolean =>
  data.recording.since !== null && data.recording.since > data.range.from;

/**
 * How much of the period the amounts cover. With any request unpriced, an amount is the sum over the priced
 * requests only: not a lower bound, since an unpriced request can be worth less than nothing (a cache write costs
 * more than plain input). Review T-112, finding 3.
 */
export interface Coverage {
  priced: number;
  requests: number;
  /** Some requests have a price and some do not. */
  partial: boolean;
}

export const coverageOf = (metrics: ProvimuxSavingsMetrics): Coverage => ({
  priced: metrics.estimate.priced_requests,
  requests: metrics.requests,
  partial: metrics.estimate.priced_requests > 0 && metrics.estimate.unpriced_requests > 0,
});

/**
 * The estimates are at base rates (long-context tiers not applied), as the answer says in `prices.rates`. Only
 * `base` is known; an absent or unknown value says nothing about tiers.
 */
export const isBaseRates = (data: Pick<ProvimuxSavingsResponse, 'prices'>): boolean =>
  data.prices.rates === 'base';

/** A string key with `_base` when the answer says the rates are base. */
export const ratesKey = (key: string, data: Pick<ProvimuxSavingsResponse, 'prices'>): string =>
  isBaseRates(data) ? `${key}_base` : key;

/** A model's provider has no host in the answer; OpenRouter's own executor is named as OpenRouter. */
export const hostOfProvider = (provider: string): string | undefined =>
  provider === 'openrouter' ? 'openrouter.ai' : undefined;
