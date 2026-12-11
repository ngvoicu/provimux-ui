import { useCallback, useEffect, useRef, useState } from 'react';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import type { ProvimuxEndpoint } from '../../presence';
import { useProvimuxPresence } from '../../presence';
import { errorStatus } from '../../api/provimuxApi';
import { clockOffset } from '../time';

export interface ResourceState<T> {
  data: T | null;
  /** The last load failed with this (a 404 hides the page instead). */
  error: string | null;
  /** The raw failure object from the last failed load, when callers need status/body details (e.g. HTTP 503). */
  rawError: unknown;
  /**
   * `data` is an earlier answer: the latest load failed (not with a 404, which drops the data). A page that must
   * not act on what is no longer known (a write decided from it) reads `data` only while this is false.
   */
  stale: boolean;
  loading: boolean;
  /** Server clock minus browser clock, from the last answer. */
  offsetMs: number;
  /** Browser time of the last answer. */
  loadedAt: number | null;
}

/** A load's outcome; null when a newer load or another connection superseded it (its answer was dropped). */
export type LoadResult<T> = { ok: true; data: T } | { ok: false; error: unknown } | null;

/**
 * One Provimux endpoint on its page: loaded on open, on a manual refresh (the page's button, the header's) and, with
 * `pollMs`, while the tab is visible (never while hidden). Every answer reports to the presence store, so a 404 hides
 * the page. Answers that arrive after the connection changed, or after a newer load, are dropped.
 * `alsoOnRefresh` runs with every manual refresh, for what the page shows beside the endpoint (a config switch).
 * A page that reads several endpoints passes `headerRefresh: false` to all but one, or to all and registers
 * its own: the header holds one refresh handler.
 */
export function useProvimuxResource<T extends { observed_at: string | null }>(
  endpoint: ProvimuxEndpoint,
  fetcher: (client: typeof apiClient) => Promise<T>,
  pollMs: number | null,
  alsoOnRefresh?: () => Promise<unknown>,
  options: { headerRefresh?: boolean } = {}
) {
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);
  const [state, setState] = useState<ResourceState<T>>({
    data: null,
    error: null,
    rawError: null,
    stale: false,
    loading: true,
    offsetMs: 0,
    loadedAt: null,
  });
  const requestRef = useRef(0);
  const loadedAtRef = useRef(0);

  const load = useCallback(async (): Promise<LoadResult<T>> => {
    const requestId = ++requestRef.current;
    const connection = apiClient.getConnectionRevision();
    // A newer load, a closed page (cleanup bumps the id) or another connection makes this answer stale.
    const isCurrent = () =>
      requestId === requestRef.current && connection === apiClient.getConnectionRevision();
    const client = apiClient.captureConnection(isCurrent);
    setState((prev) => ({ ...prev, loading: true }));
    try {
      const data = await fetcher(client);
      if (!isCurrent()) return null;
      const receivedAt = Date.now();
      loadedAtRef.current = receivedAt;
      setState({
        data,
        error: null,
        rawError: null,
        stale: false,
        loading: false,
        offsetMs: clockOffset(data.observed_at, receivedAt),
        loadedAt: receivedAt,
      });
      useProvimuxPresence.getState().report(endpoint, {});
      return { ok: true, data };
    } catch (error) {
      if (!isCurrent()) return null;
      useProvimuxPresence.getState().report(endpoint, { error });
      if (errorStatus(error) === 404) {
        setState((prev) => ({
          ...prev,
          data: null,
          error: null,
          rawError: null,
          stale: false,
          loading: false,
        }));
      } else {
        setState((prev) => ({
          ...prev,
          loading: false,
          error: getErrorMessage(error),
          rawError: error,
          stale: prev.data !== null,
        }));
      }
      return { ok: false, error };
    }
  }, [endpoint, fetcher]);

  useEffect(() => {
    if (connectionStatus !== 'connected') {
      requestRef.current += 1;
      setState({
        data: null,
        error: null,
        rawError: null,
        stale: false,
        loading: false,
        offsetMs: 0,
        loadedAt: null,
      });
      return;
    }
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [connectionStatus, apiBase, load]);

  useEffect(() => {
    if (!pollMs || connectionStatus !== 'connected') return;
    const visible = () => document.visibilityState === 'visible';
    const timer = window.setInterval(() => {
      if (visible()) void load();
    }, pollMs);
    const onVisibility = () => {
      if (visible() && Date.now() - loadedAtRef.current >= pollMs) void load();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [connectionStatus, apiBase, load, pollMs]);

  const alsoRef = useRef(alsoOnRefresh);
  useEffect(() => {
    alsoRef.current = alsoOnRefresh;
  }, [alsoOnRefresh]);
  /** A manual refresh: the endpoint and what the page reads beside it, together. */
  const refresh = useCallback(async () => {
    await Promise.all([load(), alsoRef.current?.()]);
  }, [load]);
  useHeaderRefresh(refresh, options.headerRefresh !== false);

  return { ...state, load, refresh };
}
