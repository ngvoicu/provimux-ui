import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { IconRefreshCw } from '@/components/ui/icons';
import { OAuthFlowDialog } from '@/features/oauth/components/OAuthFlowDialog';
import { SiwcBindDialog } from '@/features/oauth/components/SiwcBindDialog';
import { VertexImportDialog } from '@/features/oauth/components/VertexImportDialog';
import iconVertex from '@/assets/icons/vertex.svg';
import {
  resolveThemedIcon,
  supportsManualCallback,
  type OAuthProviderCard,
} from '@/features/oauth/providers';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useAuthStore, useNotificationStore, useThemeStore } from '@/stores';
import { provimuxApi } from '../../api/provimuxApi';
import { useProvimuxPresence } from '../../presence';
import { useOpenInAuthFiles } from '../shared/authFilesLink';
import { useOpenInProviders } from '../shared/providersLink';
import { usePageClock } from '../shared/clocks';
import { useProvimuxResource } from '../shared/useProvimuxResource';
import { formatClock, formatExact, screenNow } from '../time';
import {
  EMPTY_ACCOUNTS_FILTER,
  accountFromParams,
  buildAccounts,
  type Account,
  type AccountsFilter,
  type KeyAccount,
} from './accounts';
import { AccountSheet } from './AccountSheet';
import { AccountsBoard } from './AccountsBoard';
import { AddAccountSheet } from './AddAccountSheet';
import { firstStep } from './addSteps';
import { serviceLabel } from './labels';
import { listSettingsIn } from './keyListSettings';
import {
  accountKeyRows,
  keyListsSupported,
  keyOverlaps,
  keyRowsByIndex,
  keyRowsOf,
  paysPerToken,
} from '../keyLists/keyLists';
import { configFieldAddress, modelsAddressOf } from './links';
import { ReplaceKeyDialog } from './ReplaceKeyDialog';
import { serviceById } from './services';
import { useAccountsRead } from './useAccountsRead';
import { useAccountSignIn } from './useAccountSignIn';
import { useAccountWrites } from './useAccountWrites';
import shared from '../shared/Shared.module.scss';
import styles from './AccountsPage.module.scss';

/** The routes' rhythm, as on Models: a key's cooldowns are read from them. */
const POLL_MS = 30_000;
const fetchRoutes = (client: Parameters<typeof provimuxApi.modelRoutes>[0]) =>
  provimuxApi.modelRoutes(client);
const fetchLists = (client: Parameters<typeof provimuxApi.modelLists>[0]) =>
  provimuxApi.modelLists(client);
const fetchServed = (client: Parameters<typeof provimuxApi.virtualModels>[0]) =>
  provimuxApi.virtualModels(client);

/**
 * Accounts (design accounts-page.md): every subscription and API key in one list, whether each works now,
 * its priority; adding, fixing, turning off, removing and prioritising them. It reads what Auth Files and
 * Models read and writes with the calls the original pages make (accountsApi.ts). AI Providers, Auth Files
 * and OAuth Login stay at their addresses for everything else; each account links to its page there.
 */
export function AccountsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const openInAuthFiles = useOpenInAuthFiles();
  const openInProviders = useOpenInProviders();

  // --- reading -------------------------------------------------------------------------------------------
  const { read, reading, readError, load } = useAccountsRead(connectionStatus);

  const routes = useProvimuxResource('modelRoutes', fetchRoutes, POLL_MS, undefined, {
    headerRefresh: false,
  });
  const routesStatus = useProvimuxPresence((state) => state.modelRoutes.status);
  const routesKnown =
    routesStatus === 'unsupported' ? false : routes.data !== null ? true : null;
  // Login list refusals and each key's model list come from the same poll.
  const lists = useProvimuxResource('modelLists', fetchLists, POLL_MS, undefined, {
    headerRefresh: false,
  });
  const listsStatus = useProvimuxPresence((state) => state.modelLists.status);
  const keyListsKnown = keyListsSupported(lists.data, listsStatus);
  const keyRows = useMemo(() => keyRowsByIndex(lists.data), [lists.data]);
  // What is served under "Serve only virtual models", for "What it serves" in an account's sheet. A gateway
  // without the answer (404) leaves it null, and the sheet then says nothing of numbers.
  const virtualModels = useProvimuxResource('virtualModels', fetchServed, POLL_MS, undefined, {
    headerRefresh: false,
  });
  const clock = usePageClock();
  const serverNowMs = screenNow(clock, routes.loadedAt, routes.offsetMs);

  const accounts = useMemo(
    () =>
      read
        ? buildAccounts({
            config: read.config,
            files: read.files,
            routes: routes.data,
            lists: lists.data,
            nowMs: Math.max(clock, read.receivedAtMs),
            serverNowMs,
          })
        : [],
    [read, routes.data, lists.data, clock, serverNowMs]
  );

  /** A key's rows of the status: its keys rows, or a keyless Gemini key's logins row. */
  const rowsOfAccount = useCallback(
    (account: KeyAccount) =>
      accountKeyRows(
        lists.data,
        keyRows,
        account.authIndexes,
        account.entry.family === 'gemini'
          ? {
              fixed: listSettingsIn('gemini', account.entry.storedGroup, account.entry.keyIndex)
                .fixed,
            }
          : null
      ),
    [lists.data, keyRows]
  );

  /** Per key, the models it learned that a subscription also serves, while the key is tried first or shares. */
  const paidOverlaps = useMemo(() => {
    const out = new Map<string, number>();
    if (keyListsKnown !== true) return out;
    for (const account of accounts) {
      if (account.kind !== 'api') continue;
      const names = new Set<string>();
      for (const row of keyRowsOf(keyRows, account.authIndexes)) {
        const own = row.auth_index ? [row.auth_index] : [];
        for (const overlap of keyOverlaps(row, account.entry.prefix, own, routes.data)) {
          if (paysPerToken(overlap.order)) names.add(overlap.name);
        }
      }
      if (names.size) out.set(account.id, names.size);
    }
    return out;
  }, [accounts, keyListsKnown, keyRows, routes.data]);

  const refresh = useCallback(async () => {
    await Promise.all([load(), routes.refresh(), lists.load(), virtualModels.load()]);
  }, [load, routes, lists, virtualModels]);
  useHeaderRefresh(refresh);

  // --- filter, panels ------------------------------------------------------------------------------------
  const [filter, setFilter] = useState<AccountsFilter>(EMPTY_ACCOUNTS_FILTER);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [lastOpen, setLastOpen] = useState<Account | null>(null);
  const openAccount = accounts.find((account) => account.id === openId) ?? null;
  useEffect(() => {
    if (openAccount) setLastOpen(openAccount);
  }, [openAccount]);
  const open = (account: Account, onSettings = false) => {
    setOpenId(account.id);
    setSettingsFirst(onSettings);
    setSheetOpen(true);
  };
  const closeSheet = () => {
    setSheetOpen(false);
    setSettingsFirst(false);
  };

  /** The panel was opened on the key's settings by a link (`?settings=lists`). */
  const [settingsFirst, setSettingsFirst] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addService, setAddService] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<KeyAccount | null>(null);

  // --- sign-in (OAuth Login's own flow and dialog) -------------------------------------------------------
  const {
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
  } = useAccountSignIn({ apiBase, load, showNotification, t, setAddOpen, setSheetOpen });

  // --- links that open the page on an account, or on adding one --------------------------------------------
  const handledParams = useRef(false);
  useEffect(() => {
    if (handledParams.current || !read) return;
    handledParams.current = true;
    const target = accountFromParams(accounts, searchParams);
    const add = searchParams.get('add');
    if (target) open(target, searchParams.get('settings') === 'lists');
    else if (add) {
      setAddService(add === '1' ? null : add);
      setAddOpen(true);
    }
    if (searchParams.has('login') || searchParams.has('account') || add) {
      // `settings` goes with `account`.
      setSearchParams({}, { replace: true });
    }
  }, [read, accounts, searchParams, setSearchParams]);

  // --- writes --------------------------------------------------------------------------------------------
  const {
    busy,
    toggle,
    savePriority,
    remove,
    tryNow,
    replaceKey,
    saveKeySettings,
    saveLoginSettings,
    addKey,
  } = useAccountWrites({
    read,
    load,
    routes,
    lists,
    served: virtualModels,
    keyListsKnown,
    showNotification,
    showConfirmation,
    t,
    setSheetOpen,
    setOpenId,
    setAddOpen,
  });

  const fix = (account: Account) => {
    if (account.kind === 'sub' && account.signIn) {
      startSignIn(account.signIn, account.service, account.who);
    }
    else if (account.kind === 'api') setReplacing(account);
  };

  const startAdd = (service?: string) => {
    const known = service ? serviceById(service) : undefined;
    const step = known ? firstStep(known) : null;
    if (known && step?.kind === 'sign-in') {
      startSignIn(step.flow, known.id);
      return;
    }
    if (step?.kind === 'service-account') return openVertex();
    if (step?.kind === 'siwc') return openSiwc();
    setAddService(known ? known.id : null);
    setAddOpen(true);
  };

  const showModels = (account: Account, tab?: 'provider') =>
    navigate(modelsAddressOf(account, routesKnown === true, undefined, tab));
  const moreSettings = (account: Account) => {
    if (account.kind === 'sub') openInAuthFiles(account.fileName);
    else openInProviders(account.entry.family, account.entry.groupName ?? account.who);
  };

  // --- render --------------------------------------------------------------------------------------------
  /** The dialog's heading in the page's words: the service, and the account to use when it is a fix. */
  const headingOf = (card: OAuthProviderCard) => {
    const service = signIn ? serviceLabel(t, signIn.service) : '';
    const method =
      card.kind === 'plugin'
        ? t('auth_login.method_plugin')
        : t(card.flow === 'device' ? 'auth_login.method_device' : 'auth_login.method_browser');
    const where = card.kind === 'builtin' && card.domain ? `${card.domain} · ${method}` : method;
    return {
      title: signIn?.who
        ? t('provimux.accounts.signin_again_title', { service })
        : t('provimux.accounts.signin_title', {
            service: card.kind === 'plugin' ? card.title : service,
          }),
      caption: signIn?.who
        ? `${t('provimux.accounts.signin_as', { who: signIn.who })} · ${where}`
        : where,
      icon: card.kind === 'plugin' ? card.icon : resolveThemedIcon(card.icon, resolvedTheme),
    };
  };

  return (
    <div className={`${shared.page} ${styles.page}`}>
      <header className={shared.header}>
        <div className={shared.headerText}>
          <h1 className={shared.title}>{t('provimux.accounts.title')}</h1>
          <p className={shared.lede}>{t('provimux.accounts.lede')}</p>
        </div>
        <div className={shared.headerActions}>
          {routes.loadedAt ? (
            <span
              className={shared.updated}
              title={formatExact(routes.loadedAt + routes.offsetMs, i18n.language)}
            >
              {t('provimux.common.updated', {
                time: formatClock(routes.loadedAt + routes.offsetMs, i18n.language, serverNowMs),
              })}
            </span>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void refresh()}
            loading={reading && read !== null}
          >
            <IconRefreshCw size={14} />
            {t('provimux.common.reload')}
          </Button>
        </div>
      </header>

      {read === null ? (
        readError ? (
          <div className={shared.inlineError} role="alert">
            {t('provimux.accounts.load_failed', { message: readError })}{' '}
            <button type="button" className={styles.textButton} onClick={() => void load()}>
              {t('provimux.common.retry')}
            </button>
          </div>
        ) : (
          <p className={styles.reading}>
            <span className={styles.readingDot} aria-hidden="true" />
            {t('provimux.accounts.loading')}
          </p>
        )
      ) : (
        <AccountsBoard
          accounts={accounts}
          filter={filter}
          onFilter={setFilter}
          nowMs={Math.max(clock, read.receivedAtMs)}
          serverNowMs={serverNowMs}
          busy={busy}
          routesKnown={routesKnown}
          loginsFailed={read.files === null}
          paidOverlaps={paidOverlaps}
          onAdd={startAdd}
          onOpen={open}
          onToggle={toggle}
          onFix={fix}
        />
      )}

      <AccountSheet
        account={openAccount ?? lastOpen}
        open={sheetOpen && openAccount !== null}
        nowMs={read ? Math.max(clock, read.receivedAtMs) : clock}
        serverNowMs={serverNowMs}
        busy={openAccount ? busy.has(openAccount.id) : false}
        document={read?.config.document ?? null}
        keyLists={{
          shown: keyListsKnown === true,
          rows:
            (openAccount ?? lastOpen)?.kind === 'api'
              ? rowsOfAccount((openAccount ?? lastOpen) as KeyAccount)
              : [],
        }}
        routes={routes.data}
        virtualModels={virtualModels.data}
        learnedAddress={(account) => modelsAddressOf(account, true, 'learned')}
        settingsFirst={settingsFirst}
        file={
          (openAccount ?? lastOpen)?.kind === 'sub'
            ? (read?.files?.find(
                (file) => file.name === ((openAccount ?? lastOpen) as { fileName: string }).fileName
              ) ?? null)
            : null
        }
        onSaveKeySettings={saveKeySettings}
        onSaveLoginSettings={saveLoginSettings}
        onSiwc={openSiwc}
        onClose={closeSheet}
        onToggle={toggle}
        onFix={fix}
        onTryNow={tryNow}
        onSavePriority={savePriority}
        onRemove={remove}
        onShowModels={showModels}
        onMoreSettings={moreSettings}
      />

      <AddAccountSheet
        open={addOpen}
        initialService={addService}
        pluginFlows={pluginCards.map((card) => ({ id: card.id, title: card.title }))}
        document={read?.config.document ?? null}
        loginProxy={{
          value: flows.loginProxy,
          rejected: flows.loginProxyRejected,
          onChange: flows.setLoginProxy,
        }}
        keyListsShown={keyListsKnown === true}
        onClose={() => setAddOpen(false)}
        onSignIn={startSignIn}
        onServiceAccount={openVertex}
        onSiwc={openSiwc}
        onAddKey={addKey}
      />

      <VertexImportDialog
        open={vertexOpen}
        heading={{
          title: t('provimux.accounts.vertex_title'),
          caption: t('vertex_import.file_label'),
          icon: iconVertex,
        }}
        vertex={vertexImport.vertex}
        onPickFile={vertexImport.pickFile}
        onLocationChange={vertexImport.setLocation}
        onImport={() => void vertexImport.importCredential()}
        onImportAnother={vertexImport.resetForAnother}
        onViewAuthFiles={closeVertex}
        onClose={closeVertex}
      />

      {siwcKey > 0 ? (
        <SiwcBindDialog
          key={siwcKey}
          open={siwcOpen}
          onClose={() => {
            setSiwcOpen(false);
            void load();
          }}
          onViewAuthFiles={() => setSiwcOpen(false)}
        />
      ) : null}

      <ReplaceKeyDialog
        account={replacing}
        open={replacing !== null}
        onClose={() => setReplacing(null)}
        onReplace={replaceKey}
      />

      {signInCard ? (
        <OAuthFlowDialog
          open={signInOpen}
          providerId={signInCard.id}
          heading={headingOf(signInCard)}
          state={flows.states[signInCard.id] ?? {}}
          text={(suffix) => flows.providerText(signInCard.id, suffix)}
          supportsCallback={supportsManualCallback(signInCard)}
          signInNote={
            signInCard.kind === 'builtin' && signInCard.signInNoteKey
              ? t(signInCard.signInNoteKey)
              : undefined
          }
          onStart={() => void flows.startAuth(signInCard.id)}
          onCancel={() => void flows.cancelAuth(signInCard.id)}
          onCallbackChange={(value) => flows.setCallbackInput(signInCard.id, value)}
          onCallbackSubmit={() => void flows.submitCallback(signInCard.id)}
          onViewAuthFiles={closeSignIn}
          onConfigure={(fieldId) => {
            closeSignIn();
            void navigate(configFieldAddress(fieldId));
          }}
          onClose={closeSignIn}
        />
      ) : null}
    </div>
  );
}
