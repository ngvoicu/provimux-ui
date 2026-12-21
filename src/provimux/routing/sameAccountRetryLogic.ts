/**
 * Read-only status of `routing.retry.same-account-retry`, as `GET /v8/management/provimux/same-account-retry`
 * reports it. The console keeps no copy of the gateway's rules: whether the rule is enabled, set in the file or
 * using the gateway's default, whether it applies (false in Home mode), its wait bounds, and its in-memory
 * executor-call counters all come straight from the gateway. A 404 means stock CLIProxyAPI v8 or an older Provimux
 * without this endpoint — hide gracefully.
 */
import type { TFunction } from 'i18next';
import { isRecord } from '@/utils/helpers';

export interface SameAccountRetryState {
  observedAt: string | null;
  /** The value in use. */
  enabled: boolean;
  /** Whether the configuration file sets the key; false means `enabled` is `defaultEnabled`. */
  setInFile: boolean;
  /** The value when the key is not set (true in the running gateway). */
  defaultEnabled: boolean;
  /** False when disabled or when Home mode owns the accounts and nothing is retried on the same account. */
  applies: boolean;
  /** Shortest jittered wait before the second try without a Retry-After header, in milliseconds. */
  waitMinMs: number;
  /** Longest jittered wait before the second try without a Retry-After header, in milliseconds. */
  waitMaxMs: number;
  /** Longest vendor Retry-After still waited before a second try, in milliseconds. */
  retryAfterMaxMs: number;
  /** RFC3339 timestamp when the gateway process started (when these in-memory counters began). */
  since: string | null;
  /** Executor calls made a second time on the same account after an overload refusal. */
  secondCalls: number;
  /** Of those second calls, those that returned without an error (complete answer or stream handed on). */
  secondCallsWithoutError: number;
  /** Of those second calls, those that returned an error (gateway continued as without the rule). */
  secondCallsWithError: number;
  /** Refusals after which the client left during the wait; the executor was not called a second time. */
  leftDuringWait: number;
}

export type SameAccountRetryLoad =
  | { kind: 'loading' }
  | { kind: 'ready'; state: SameAccountRetryState }
  /** 404: stock CLIProxyAPI v8 or an older Provimux without this path — hide gracefully. */
  | { kind: 'absent' }
  | { kind: 'error'; message: string };

/** In effect; enabled but inactive in Home mode; or off. */
export type SameAccountRetryMode = 'on' | 'home' | 'off';

export const sameAccountRetryMode = (state: SameAccountRetryState): SameAccountRetryMode => {
  if (!state.enabled) return 'off';
  return state.applies ? 'on' : 'home';
};

const nonNegativeInt = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;

const timestamp = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/** Normalizes the live `SameAccountRetryResponse` contract; null when malformed or missing required fields. */
export function normalizeSameAccountRetry(raw: unknown): SameAccountRetryState | null {
  if (
    !isRecord(raw) ||
    typeof raw.enabled !== 'boolean' ||
    typeof raw.set_in_file !== 'boolean' ||
    typeof raw.default !== 'boolean' ||
    typeof raw.applies !== 'boolean'
  ) {
    return null;
  }
  const waitMinMs = nonNegativeInt(raw.wait_min_ms);
  const waitMaxMs = nonNegativeInt(raw.wait_max_ms);
  const retryAfterMaxMs = nonNegativeInt(raw.retry_after_max_ms);
  const secondCalls = nonNegativeInt(raw.second_calls);
  const secondCallsWithoutError = nonNegativeInt(raw.second_calls_without_error);
  const secondCallsWithError = nonNegativeInt(raw.second_calls_with_error);
  const leftDuringWait = nonNegativeInt(raw.left_during_wait);
  if (
    waitMinMs === null ||
    waitMaxMs === null ||
    retryAfterMaxMs === null ||
    secondCalls === null ||
    secondCallsWithoutError === null ||
    secondCallsWithError === null ||
    leftDuringWait === null
  ) {
    return null;
  }
  return {
    observedAt: timestamp(raw.observed_at),
    enabled: raw.enabled,
    setInFile: raw.set_in_file,
    defaultEnabled: raw.default,
    applies: raw.applies,
    waitMinMs,
    waitMaxMs,
    retryAfterMaxMs,
    since: timestamp(raw.since),
    secondCalls,
    secondCallsWithoutError,
    secondCallsWithError,
    leftDuringWait,
  };
}

/** Formats a millisecond bound cleanly: `500 ms`, `1 s`, `1.5 s`, `2 s`. */
export function formatWaitMs(t: TFunction, ms: number): string {
  if (ms >= 1000) {
    const seconds = Math.round((ms / 1000) * 100) / 100;
    return t('provimux.same_account_retry.unit_s', { n: seconds });
  }
  return t('provimux.same_account_retry.unit_ms', { n: ms });
}

/** Formats the jittered wait range (`500 ms–1 s`, or a single value when min === max). */
export function formatWaitRange(t: TFunction, minMs: number, maxMs: number): string {
  const min = formatWaitMs(t, minMs);
  if (minMs === maxMs) return min;
  const max = formatWaitMs(t, maxMs);
  return t('provimux.same_account_retry.wait_range', { min, max });
}
