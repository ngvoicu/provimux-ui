import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useOAuthFlows, usePluginOAuthProviders } from '@/features/oauth/hooks/useOAuthFlows';
import { useVertexImport } from '@/features/oauth/hooks/useVertexImport';
import { OAUTH_PROVIDERS, type OAuthProviderCard } from '@/features/oauth/providers';
import type { useNotificationStore } from '@/stores';
import { serviceLabel } from './labels';

/** The sign-in dialogs' focus mark for the Vertex import (not one of OAuth Login's flows). */
const VERTEX_FOCUS = '__vertex__';

/**
 * The ways into an account that OAuth Login owns, as the Accounts page drives them: a sign-in (its
 * flow, which one is shown, and for whom), the Vertex service account import and the Sign in with
 * ChatGPT binding. Opening one closes the page's own panels, so it is given their setters.
 */
export function useAccountSignIn({
  apiBase,
  load,
  showNotification,
  t,
  setAddOpen,
  setSheetOpen,
}: {
  apiBase: string;
  load: () => Promise<void>;
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification'];
  t: TFunction;
  setAddOpen: (open: boolean) => void;
  setSheetOpen: (open: boolean) => void;
}) {
  const pluginCards = usePluginOAuthProviders(apiBase);
  const providerCards = useMemo<OAuthProviderCard[]>(
    () => [...OAUTH_PROVIDERS, ...pluginCards],
    [pluginCards]
  );
  const focusedRef = useRef<string | null>(null);
  const flows = useOAuthFlows({
    providerCards,
    isFocused: (provider) => focusedRef.current === provider,
  });
  /** The sign-in shown: its flow, the service, and the account it signs in again (null: a new one). */
  const [signIn, setSignIn] = useState<{ flow: string; service: string; who: string | null } | null>(
    null
  );
  const [signInOpen, setSignInOpen] = useState(false);

  const startSignIn = (flow: string, service: string, who: string | null = null) => {
    focusedRef.current = flow;
    setSignIn({ flow, service, who });
    setSignInOpen(true);
    setAddOpen(false);
    setSheetOpen(false);
    if (!flows.states[flow]?.status) void flows.startAuth(flow);
  };
  const closeSignIn = useCallback(() => {
    if (signIn) flows.dismissSuccess(signIn.flow);
    focusedRef.current = null;
    setSignInOpen(false);
  }, [flows, signIn]);

  // A sign-in that succeeds while its dialog is open: the dialog closes and the list shows the account.
  const signInStatus = signIn ? flows.states[signIn.flow]?.status : undefined;
  useEffect(() => {
    if (!signIn || !signInOpen || signInStatus !== 'success') return;
    showNotification(
      t('provimux.accounts.signed_in', { service: serviceLabel(t, signIn.service) }),
      'success'
    );
    closeSignIn();
    void load();
  }, [signIn, signInOpen, signInStatus, closeSignIn, load, showNotification, t]);

  const signInCard = signIn ? providerCards.find((card) => card.id === signIn.flow) : undefined;

  // --- the other ways in: OAuth Login's Vertex service account import and Sign in with ChatGPT binding ------
  const vertexImport = useVertexImport({
    isFocused: () => focusedRef.current === VERTEX_FOCUS,
    onCredentialAdded: flows.recordCredentialAdded,
  });
  const [vertexOpen, setVertexOpen] = useState(false);
  const openVertex = () => {
    focusedRef.current = VERTEX_FOCUS;
    setAddOpen(false);
    setVertexOpen(true);
  };
  const closeVertex = () => {
    if (vertexImport.vertex.result) vertexImport.resetForAnother();
    focusedRef.current = null;
    setVertexOpen(false);
    void load();
  };
  // Mounted afresh for each binding (a new choice and session); kept mounted while it closes.
  const [siwcKey, setSiwcKey] = useState(0);
  const [siwcOpen, setSiwcOpen] = useState(false);
  const openSiwc = () => {
    setSiwcKey((key) => key + 1);
    setAddOpen(false);
    setSheetOpen(false);
    setSiwcOpen(true);
  };

  return {
    pluginCards,
    flows,
    signIn,
    signInOpen,
    signInCard,
    startSignIn,
    closeSignIn,
    vertexImport,
    vertexOpen,
    openVertex,
    closeVertex,
    siwcKey,
    siwcOpen,
    setSiwcOpen,
    openSiwc,
  };
}
