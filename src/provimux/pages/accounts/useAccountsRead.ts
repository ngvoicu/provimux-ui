import { useCallback, useEffect, useRef, useState } from 'react';
import { AUTH_FILES_CHANGED_EVENT } from '@/features/authFiles/authFilesEvents';
import { apiClient } from '@/services/api/client';
import type { ConnectionStatus } from '@/types';
import { getErrorMessage } from '@/utils/helpers';
import { accountsApi, type AccountsRead } from './accountsApi';

/**
 * What the Accounts page reads: the configuration and the logins (accountsApi.ts), on open, on `load()`
 * and whenever a sign-in adds a login. An answer that arrives after a newer read, or after the
 * connection changed, is dropped.
 */
export function useAccountsRead(connectionStatus: ConnectionStatus) {
  const [read, setRead] = useState<AccountsRead | null>(null);
  const [reading, setReading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const load = useCallback(async () => {
    const id = ++requestRef.current;
    const revision = apiClient.getConnectionRevision();
    const isCurrent = () =>
      id === requestRef.current && revision === apiClient.getConnectionRevision();
    setReading(true);
    try {
      const answer = await accountsApi.load(apiClient.captureConnection(isCurrent));
      if (!isCurrent()) return;
      setRead(answer);
      setReadError(null);
    } catch (error) {
      if (!isCurrent()) return;
      setReadError(getErrorMessage(error));
    } finally {
      if (isCurrent()) setReading(false);
    }
  }, []);

  useEffect(() => {
    if (connectionStatus !== 'connected') return;
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [connectionStatus, load]);

  // A sign-in that ends while its dialog is closed (OAuth Login's flow announces it) adds a login.
  useEffect(() => {
    const reload = () => void load();
    window.addEventListener(AUTH_FILES_CHANGED_EVENT, reload);
    return () => window.removeEventListener(AUTH_FILES_CHANGED_EVENT, reload);
  }, [load]);

  return { read, reading, readError, load };
}
