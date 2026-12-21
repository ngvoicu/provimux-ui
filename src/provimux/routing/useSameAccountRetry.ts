import { useCallback, useEffect, useState } from 'react';
import { useAuthStore, useConfigStore } from '@/stores';
import { useRequestGuard } from '../pages/shared/requestGuard';
import { sameAccountRetryApi } from './sameAccountRetryApi';
import type { SameAccountRetryLoad } from './sameAccountRetryLogic';

const LOADING: SameAccountRetryLoad = { kind: 'loading' };
const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/**
 * Reads Provimux's read-only same-account retry status on connect and whenever `readAgainWhen`
 * or the cached gateway configuration updates. Resets on disconnect or connection switch so
 * stale state from an earlier server never leaks across connections.
 */
export function useSameAccountRetry(readAgainWhen?: unknown) {
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);
  const managementKey = useAuthStore((state) => state.managementKey);
  const configSnapshot = useConfigStore((state) => state.config);
  const connected = connectionStatus === 'connected';

  const [load, setLoad] = useState<SameAccountRetryLoad>(LOADING);
  const guard = useRequestGuard();

  const reload = useCallback(async () => {
    if (!connected) {
      setLoad(LOADING);
      return;
    }
    const { client, isCurrent } = guard.begin();
    try {
      const next = await sameAccountRetryApi.state(client);
      if (!isCurrent()) return;
      setLoad(next);
    } catch (error) {
      if (!isAbort(error)) throw error;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, apiBase, managementKey]);

  useEffect(() => {
    if (!connected) {
      setLoad(LOADING);
      return;
    }
    void reload();
  }, [connected, reload, readAgainWhen, configSnapshot]);

  return { load, reload };
}
