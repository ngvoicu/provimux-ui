/**
 * Read-only API client for Provimux's same-account retry status (`GET /v8/management/provimux/same-account-retry`).
 * A 404 is treated as absent (stock CLIProxyAPI v8 or older Provimux), never as "off" or an error.
 */
import { apiClient } from '@/services/api/client';
import { errorStatus } from '../api/provimuxApi';
import { normalizeSameAccountRetry, type SameAccountRetryLoad } from './sameAccountRetryLogic';

export type Client = typeof apiClient;

export const SAME_ACCOUNT_RETRY_STATE_PATH = '/provimux/same-account-retry';
export const SAME_ACCOUNT_RETRY_SETTING = 'routing.retry.same-account-retry';

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';
const messageOf = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : String(error ?? '');

export const sameAccountRetryApi = {
  /** A 404 means the gateway does not expose this Provimux endpoint (hide gracefully). */
  async state(client: Client = apiClient): Promise<SameAccountRetryLoad> {
    try {
      const value = normalizeSameAccountRetry(
        await client.get<unknown>(SAME_ACCOUNT_RETRY_STATE_PATH)
      );
      return value
        ? { kind: 'ready', state: value }
        : { kind: 'error', message: 'unexpected answer' };
    } catch (error) {
      if (isAbort(error)) throw error;
      if (errorStatus(error) === 404) return { kind: 'absent' };
      return { kind: 'error', message: messageOf(error) };
    }
  },
};
