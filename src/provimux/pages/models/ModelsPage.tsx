import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import type { BlockerFunction } from 'react-router';
import { Button } from '@/components/ui/Button';
import { IconPlus, IconRefreshCw, IconSettings } from '@/components/ui/icons';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { apiClient } from '@/services/api/client';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import { errorStatus, provimuxApi } from '../../api/provimuxApi';
import { useProvimuxPresence } from '../../presence';
import { aliasesApi } from '../aliases/aliasesApi';
import {
  INITIAL_PAGE,
  canEdit,
  isDirty,
  leaveGuarded,
  pageStep,
  type PageEvent,
  type PageState,
} from '../aliases/pageLogic';
import type { AliasDraft, AliasState } from '../aliases/types';
import {
  exclusionsApi,
  ExclusionRequestError,
  writtenOf,
  type ExclusionsOutcome,
  type ExclusionsWritten,
} from '../excluded/exclusionsApi';
import type { ExclusionWriteRequest } from '../excluded/ExcludedView';
import { ExclusionWriteError } from '../excluded/writes';
import type { ProvimuxModelListsResponse } from '../../api/types';
import { usePageClock } from '../shared/clocks';
import { useRequestGuard } from '../shared/requestGuard';
import { useProvimuxResource } from '../shared/useProvimuxResource';
import { formatClock, formatExact, screenNow } from '../time';
import { useDevinCooling } from '../modelRoutes/useDevinCooling';
import { keyListsSupported } from '../keyLists/keyLists';
import type { ModelDetail } from './catalog';
import { initialModelsFilter, type ModelsFilter } from './catalogFilter';
import { detailsByLogin, loginsToDetail, usageByName } from './catalogReads';
import { ModelsBody } from './ModelsBody';
import type { BoardNames } from './ModelsBoard';
import { runCommit, type CommitOptions, type CommitResult } from './commit';
import { switchState, usageSinceOf, usageStateOf } from './onlyVirtualModelsAnswer';
import {
  FALLBACK_READS_MS,
  appliedMatches,
  applyingOf,
  waitApplied,
  type PendingWrite,
} from './ruleApplied';
import type { VirtualModelsWrite } from './OnlyVirtualModels';
import { SettingRequestError, onlyVirtualModelsApi } from './onlyVirtualModelsApi';
import type { ExcludeAllRequest } from './serveLines';
import { excludeNotice, notWrittenNotice, type WriteNotice } from './excludeNotice';
import {
  explicitViewOf,
  filterAddress,
  settingsOf,
  viewAddress,
  withoutSettings,
  type ModelsView,
} from './address';
import shared from '../shared/Shared.module.scss';
import styles from './ModelsPage.module.scss';

/** The routes' and the lists' rhythm: on open, on refresh, every 30 s while visible. */
const POLL_MS = 30_000;

/** What became of a write of exclusions. */
interface ExclusionResult {
  /** How much of what was asked was written: what the control that asked is told. */
  written: ExclusionsWritten;
  /** The tag the last confirmed write answered. */
  tag: string | null;
}
const NOT_WRITTEN: ExclusionResult = { written: 'none', tag: null };
const fetchRoutes = (client: Parameters<typeof provimuxApi.modelRoutes>[0]) =>
  provimuxApi.modelRoutes(client);
const fetchLists = (client: Parameters<typeof provimuxApi.modelLists>[0]) =>
  provimuxApi.modelLists(client);
const fetchUsage = (client: Parameters<typeof provimuxApi.modelUsage>[0]) =>
  provimuxApi.modelUsage(client);
const fetchVirtualModels = (client: Parameters<typeof provimuxApi.virtualModels>[0]) =>
  provimuxApi.virtualModels(client);

/**
 * Models (design models-page.md): every name a client can send, with the routes that serve it in the order
 * they are tried; the owner's names first. A virtual model is made and edited in its sheet, and an API key's
 * priority on its route; each is written when its button is pressed (`commit`), with the requests the Aliases
 * page saved with (aliases-page.md 3.4, 3.6), each with If-Match. So the page holds no edit at rest, and
 * nothing waits on a save. The routes, lists and usage are read from Provimux's endpoints; without them the
 * page shows the configuration's names only.
 */
export function ModelsPage() {
  const { t, i18n } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);

  const [page, setPage] = useState<PageState>(INITIAL_PAGE);
  /** The state handlers act on: every event goes through `send`, so one tick's events compose. */
  const pageRef = useRef<PageState>(INITIAL_PAGE);
  const send = useCallback((event: PageEvent): PageState => {
    const next = pageStep(pageRef.current, event);
    if (next !== pageRef.current) {
      pageRef.current = next;
      setPage(next);
    }
    return next;
  }, []);
  // The page's one search, "Served by" and "Show": they narrow all three views (`?model=` fills the search too,
  // so a name's excluded mark is a link that works in a new tab).
  const [filter, setFilter] = useState<ModelsFilter>(() => initialModelsFilter(searchParams));
  // The address the page opened with: a link that names no view lands on the one that holds its results.
  const [landing] = useState(() => new URLSearchParams(searchParams));
  // The view shown: the one the address names (`?tab=`), else none yet. The board then lands, once, on the view
  // its reads point at (`landingView`), and from there only a press changes it. A press is written back to the
  // address, so a reload opens the same view; a landing is not, so the link stays the link. The page keeps the
  // location it opened with while only its query changes (upstream's page transition), so a change of the query
  // alone never reaches it: switching is this state, not a navigation.
  const [tab, setTab] = useState<ModelsView | null>(() => explicitViewOf(searchParams));
  const [writing, setWriting] = useState<string | null>(null);
  // The virtual model sheet holds edits of its own until its button is pressed: leaving asks first then too.
  const [sheetDirty, setSheetDirty] = useState(false);
  // So does "Exclude a model" with a model typed or a place chosen, until it is written or discarded.
  const [excludeDirty, setExcludeDirty] = useState(false);
  // The address as the page last wrote it. The page's own location stays the one it opened with (see above),
  // so each change is made on this copy: a view pressed after the settings were closed does not bring the
  // settings' parameter back.
  const address = useRef(new URLSearchParams(searchParams));
  const writeAddress = useCallback(
    (change: (current: URLSearchParams) => URLSearchParams) => {
      const next = change(address.current);
      if (next.toString() === address.current.toString()) return;
      address.current = next;
      setSearchParams(next, { replace: true });
    },
    [setSearchParams]
  );
  const changeFilter = useCallback(
    (next: ModelsFilter) => {
      setFilter(next);
      writeAddress((current) => filterAddress(current, next));
    },
    [writeAddress]
  );
  const showView = useCallback(
    (next: ModelsView, change: { by: 'user' | 'landing'; model?: string }) => {
      if (change.by === 'landing') {
        // Only while the page has no view yet: a press that came first stands.
        setTab((current) => current ?? next);
        return;
      }
      setTab(next);
      writeAddress((current) => viewAddress(current, next, change.model));
    },
    [writeAddress]
  );
  // The settings sheet: opened by the header's button, or by a link that names it (`?settings=lists`, from
  // Accounts' "The switch is on Models, under its settings"). Closed, the address forgets it, so a reload
  // does not open it again.
  const [settingsOpen, setSettingsOpen] = useState(() => settingsOf(searchParams) !== null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const showSettings = useCallback(
    (open: boolean) => {
      setSettingsOpen(open);
      if (!open) {
        writeAddress(withoutSettings);
        // A deep link has no trigger for Sheet to restore. Focus the header after its close commits.
        requestAnimationFrame(() => settingsButton.current?.focus({ preventScroll: true }));
      }
    },
    [writeAddress]
  );
  // The header's "New virtual model": the board opens the sheet on each press.
  const [createAsked, setCreateAsked] = useState(0);

  const devin = useDevinCooling();
  const routes = useProvimuxResource('modelRoutes', fetchRoutes, POLL_MS, devin.read, {
    headerRefresh: false,
  });
  const lists = useProvimuxResource('modelLists', fetchLists, POLL_MS, undefined, {
    headerRefresh: false,
  });
  const usage = useProvimuxResource('savings', fetchUsage, null, undefined, {
    headerRefresh: false,
  });
  // "Serve only virtual models": read like the routes, so refused models show within 30 s.
  const virtualModels = useProvimuxResource('virtualModels', fetchVirtualModels, POLL_MS, undefined, {
    headerRefresh: false,
  });
  const virtualModelsStatus = useProvimuxPresence((state) => state.virtualModels.status);
  const routesStatus = useProvimuxPresence((state) => state.modelRoutes.status);
  const listsStatus = useProvimuxPresence((state) => state.modelLists.status);
  // OpenAI-compatible entries have exclusions of their own on a server with self-refreshing key lists.
  const compatibleExclusions = keyListsSupported(lists.data, listsStatus) === true;
  const { refresh: refreshRoutes, load: loadRoutes } = routes;
  const { load: loadLists } = lists;
  const { load: loadUsage } = usage;
  const { load: loadVirtualModels } = virtualModels;
  /**
   * After a write of the configuration (models-page.md 8.1): the gateway answers it before its accounts have
   * registered again, and its names describe the rule it applies now. The page reads them again until their
   * `applied` marker is the configuration the write left (`waitApplied`); until then, and past the limit, the
   * switch says the change is not applied yet. A gateway without the marker is read again at fixed delays.
   */
  const [pending, setPending] = useState<PendingWrite | null>(null);
  const waitRef = useRef(0);
  const fallbackTimers = useRef<number[]>([]);
  const settle = useCallback(
    async (target: string | null, before: string | null = null) => {
      const id = ++waitRef.current;
      for (const timer of fallbackTimers.current) window.clearTimeout(timer);
      fallbackTimers.current = [];
      // What a key serves, and so what it learned, moves with what the gateway registers: the lists are read
      // with the routes, so the picker never decides a key's rows from the lists before a write.
      const fallback = () => {
        setPending(null);
        fallbackTimers.current = FALLBACK_READS_MS.map((delay) =>
          window.setTimeout(
            () => void Promise.all([loadRoutes(), loadVirtualModels(), loadLists()]),
            delay
          )
        );
      };
      if (!target) {
        fallback();
        await Promise.all([loadRoutes(), loadVirtualModels(), loadLists()]);
        return 'unsupported' as const;
      }
      let first = true;
      const started = Date.now();
      const outcome = await waitApplied({
        target,
        read: async () => {
          const result = await loadVirtualModels();
          const marker =
            result === null
              ? undefined
              : result.ok
                ? result.data.applied
                : // A gateway without the endpoint cannot say; any other failure is tried again.
                  errorStatus(result.error) === 404
                  ? null
                  : undefined;
          if (first && id === waitRef.current) {
            first = false;
            if (marker !== null && !(marker && appliedMatches(marker, target)))
              setPending({ target, late: false });
          }
          return marker;
        },
        // The file as it is now, unless it is back at the tag the write was conditional on.
        current: async () => {
          const now = await onlyVirtualModelsApi.configTag();
          return now !== null && now !== before ? now : null;
        },
        sleepUntil: (ms) =>
          new Promise((resolve) =>
            window.setTimeout(resolve, Math.max(0, started + ms - Date.now()))
          ),
        cancelled: () => id !== waitRef.current,
      });
      if (outcome === 'cancelled') return outcome;
      if (outcome === 'unsupported') fallback();
      else if (outcome === 'late') setPending({ target, late: true });
      else setPending(null);
      await Promise.all([loadRoutes(), loadLists()]);
      return outcome;
    },
    [loadVirtualModels, loadRoutes, loadLists]
  );
  useEffect(
    () => () => {
      waitRef.current += 1;
      for (const timer of fallbackTimers.current) window.clearTimeout(timer);
    },
    []
  );
  // Past the limit, the page's own 30 s reads still look: the line goes once an answer reflects the write.
  const ruleApplied = virtualModels.data?.applied ?? null;
  useEffect(() => {
    if (!pending?.late || !ruleApplied || !appliedMatches(ruleApplied, pending.target)) return;
    setPending(null);
    void loadRoutes();
  }, [loadRoutes, ruleApplied, pending]);
  const applying = applyingOf(ruleApplied, pending);
  /**
   * The configuration's tag a write left: the page's read after it when that moved (it may hold a later write from
   * elsewhere, which the gateway then applies instead), else the write's own answer.
   */
  const tagAfter = useCallback((before: string | null, written: string | null) => {
    const read = pageRef.current.draft?.base.etag ?? null;
    return read !== null && read !== before ? read : written;
  }, []);
  const now = screenNow(usePageClock(), routes.loadedAt, routes.offsetMs);
  const usageMap = useMemo(() => usageByName(usage.data), [usage.data]);
  const details = useModelDetails(lists.data);

  const requestRef = useRef(0);
  /** The page's one read of the configuration (aliases-page.md 3.4). Nothing is editable until it answers. */
  const read = useCallback(async () => {
    const id = ++requestRef.current;
    const revision = apiClient.getConnectionRevision();
    const isCurrent = () =>
      id === requestRef.current && revision === apiClient.getConnectionRevision();
    send({ type: 'read-started' });
    try {
      const state = await aliasesApi.load(apiClient.captureConnection(isCurrent));
      if (!isCurrent()) return;
      send({ type: 'read-answered', state });
    } catch (error) {
      if (!isCurrent()) return;
      send({ type: 'read-failed', message: getErrorMessage(error) });
    }
  }, [send]);

  useEffect(() => {
    if (connectionStatus !== 'connected') return;
    void read();
    return () => {
      requestRef.current += 1;
    };
  }, [connectionStatus, read]);

  const { draft } = page;
  // The draft drawn while the read after a save answers (ModelsBody's `held`): the last one the page had.
  const [held, setHeld] = useState<AliasDraft | null>(null);
  if (draft !== null && draft !== held) setHeld(draft);
  const dirty = isDirty(page) || sheetDirty || excludeDirty;

  /**
   * Everything the page shows, read again; the configuration only after asking, when it has edits. While the
   * sheet holds edits the configuration is not read again: they are tied to the read they were made on.
   */
  const refresh = useCallback(async () => {
    const others = Promise.all([refreshRoutes(), loadLists(), loadUsage(), loadVirtualModels()]);
    const current = pageRef.current;
    if (current.saving || current.reading || sheetDirty) return void (await others);
    if (!isDirty(current)) return void (await Promise.all([read(), others]));
    showConfirmation({
      title: t('provimux.aliases.reload_title'),
      message: t('provimux.aliases.reload_message'),
      confirmText: t('provimux.aliases.reload_confirm'),
      cancelText: t('provimux.aliases.unsaved_cancel'),
      variant: 'danger',
      onConfirm: () => {
        void read();
      },
    });
    await others;
  }, [
    loadLists,
    loadVirtualModels,
    loadUsage,
    read,
    refreshRoutes,
    sheetDirty,
    showConfirmation,
    t,
  ]);
  useHeaderRefresh(refresh);

  // The list of edits not saved is the only copy of what was typed: leaving asks first, as with edits.
  const guarded = leaveGuarded(page) || sheetDirty || excludeDirty;
  // Switching between names and excluded models keeps the draft: only leaving the page asks.
  const leaving = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) =>
      guarded && currentLocation.pathname !== nextLocation.pathname,
    [guarded]
  );
  useUnsavedChangesGuard({
    shouldBlock: leaving,
    dialog: dirty
      ? {
          title: t('provimux.aliases.unsaved_title'),
          message: t('provimux.aliases.unsaved_message'),
          confirmText: t('provimux.aliases.unsaved_confirm'),
          cancelText: t('provimux.aliases.unsaved_cancel'),
          variant: 'danger',
        }
      : {
          title: t('provimux.aliases.leave_lost_title'),
          message: t('provimux.aliases.leave_lost_message'),
          confirmText: t('provimux.aliases.unsaved_confirm'),
          cancelText: t('provimux.aliases.unsaved_cancel'),
          variant: 'danger',
        },
  });

  // The browser's own reload or tab close leaves without React Router: its own dialog asks then.
  useEffect(() => {
    if (!guarded) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [guarded]);

  /**
   * One change, written at once: the change is put on the page's read and saved with the requests of
   * aliases-page.md 3.4 (one per key family, one for the logins, each with If-Match). The page holds the edit
   * only from here to the save's answer, so nothing else is ever blocked by it. Whatever the answer, the
   * draft is dropped and the page reads again; what a save did not confirm is listed at the top of the page.
   */
  const commit = useCallback(
    async (
      change: (current: AliasDraft) => AliasDraft,
      options: CommitOptions = {}
    ): Promise<CommitResult> => {
      const run = await runCommit(
        {
          state: () => pageRef.current,
          send,
          write: (draft) => aliasesApi.commit(draft),
          messageOf: getErrorMessage,
        },
        change
      );
      const { sent, outcome } = run;
      if (!sent || !outcome) return run.result;
      useConfigStore.getState().clearCache();
      if (outcome.failure === null) {
        showNotification(options.saved ?? t('provimux.models.saved'), 'success');
      } else showNotification(t('provimux.aliases.save_not_whole'), 'warning');
      // His names follow his alias rows: with the switch on, what is served changes with a save. The control
      // that asked is free at once; the page reads again, and the switch says while the gateway applies it.
      // A key's rows decide what it learned: its lists are read again with the configuration, so a name check
      // never runs on what a key offered before its first row (and again once the gateway applied the save).
      void (async () => {
        await read();
        void loadLists();
        if (outcome.confirmed.length) void settle(tagAfter(sent.base.etag, null), sent.base.etag);
        else await Promise.all([loadRoutes(), loadVirtualModels()]);
      })();
      return run.result;
    },
    [loadLists, loadVirtualModels, loadRoutes, read, send, settle, showNotification, t, tagAfter]
  );

  /**
   * The frame of every write of exclusions (models-page.md 6): the page's lock from before the first request to
   * the last answer, and only over a draft with no edits. The page then reads again, whatever the answer, and
   * waits for the gateway to apply what was written. `write` sends the requests and says what became of them.
   */
  const writeLocked = useCallback(
    async (
      id: string,
      write: (base: AliasState) => Promise<ExclusionResult>
    ): Promise<ExclusionsWritten> => {
      const before = pageRef.current;
      const base = before.draft?.base;
      if (!base) return 'none';
      const started = send({ type: 'write-started' });
      if (started === before) return 'none';
      setWriting(id);
      let result: ExclusionResult;
      try {
        result = await write(base);
      } finally {
        setWriting(null);
        send({ type: 'write-ended' });
        useConfigStore.getState().clearCache();
      }
      await read();
      void loadLists();
      // What accounts register moves with an exclusion: the names wait on it as on their own writes.
      if (result.written === 'none') await loadRoutes();
      else void settle(tagAfter(base.etag, result.tag), base.etag);
      return result.written;
    },
    [loadLists, loadRoutes, read, send, settle, tagAfter]
  );
  const say = useCallback(
    ({ text, type }: WriteNotice) => showNotification(text, type),
    [showNotification]
  );

  /** One exclusion added or removed: one request, with If-Match on the page's read. */
  const writeExclusion = useCallback(
    async ({ change, model, place }: ExclusionWriteRequest, id: string): Promise<boolean> => {
      const written = await writeLocked(id, async (base) => {
        try {
          const tag = await exclusionsApi.write(base, change);
          showNotification(
            t(change.excluded ? 'provimux.excluded.added' : 'provimux.excluded.removed', {
              model,
              place,
            }),
            'success'
          );
          return { written: 'all', tag };
        } catch (error) {
          const reason =
            error instanceof ExclusionRequestError
              ? error.reason
              : error instanceof ExclusionWriteError
                ? error.code === 'not-found'
                  ? 'changed'
                  : 'refused'
                : 'error';
          say(notWrittenNotice(t, reason, getErrorMessage(error)));
          return NOT_WRITTEN;
        }
      });
      return written === 'all';
    },
    [say, showNotification, t, writeLocked]
  );

  /**
   * A row's Exclude: the model excluded in every place of the row that serves it, one request per part of the
   * file, each conditional on the tag the one before it answered (`exclusionsApi.writeAll`). A chain that ends
   * early leaves some of the asked places excluded and the others untouched, never anything else: the notice
   * counts them, the read that follows shows which, and the row keeps its Exclude for the rest. Nothing is undone.
   * The row is told how much was written: it opens on its places only when some of them are left.
   */
  const writeExclusions = useCallback(
    (request: ExcludeAllRequest, id: string): Promise<ExclusionsWritten> =>
      writeLocked(id, async (base) => {
        let outcome: ExclusionsOutcome;
        try {
          outcome = await exclusionsApi.writeAll(
            base,
            request.changes.map((item) => item.change)
          );
        } catch (error) {
          say(notWrittenNotice(t, 'error', getErrorMessage(error)));
          return NOT_WRITTEN;
        }
        say(excludeNotice(t, request, outcome));
        return { written: writtenOf(outcome), tag: outcome.tag };
      }),
    [say, t, writeLocked]
  );

  /**
   * A setting of the settings sheet was written (live model lists, Devin's quota pause): the configuration's tag
   * moved with it, so the page reads the configuration again before any other write (which carries that tag in
   * If-Match), and the routes and lists the setting changes.
   */
  const configWritten = useCallback(() => {
    useConfigStore.getState().clearCache();
    void Promise.all([read(), loadRoutes(), loadLists()]);
  }, [loadLists, loadRoutes, read]);

  // The sheet can close while a switch's PUT is pending. Keep the guard and the write lock on the page
  // until the answer arrives, then start the config read before another edit can use the old tag.
  const liveListsGuard = useRequestGuard();
  const setLiveLists = async (next: boolean) => {
    const before = pageRef.current;
    if (send({ type: 'write-started' }) === before) return;
    const { client, isCurrent } = liveListsGuard.begin();
    try {
      await provimuxApi.setLiveLists(next, client);
    } catch (error) {
      if (isCurrent()) {
        showNotification(
          t('provimux.common.save_failed', { message: getErrorMessage(error) }),
          'error'
        );
      }
      return;
    } finally {
      send({ type: 'write-ended' });
    }
    if (!isCurrent()) return;
    configWritten();
    showNotification(
      next ? t('provimux.lists.saved_on') : t('provimux.lists.saved_off'),
      'success'
    );
  };

  // Devin's quota pause moves the tag the same way: the page holds the write lock from its PUT to the answer
  // and starts the configuration read before letting go, so an edit made after the sheet closed waits for it.
  const setDevinCooling = async (next: boolean) => {
    const before = pageRef.current;
    if (send({ type: 'write-started' }) === before) return;
    let result: Awaited<ReturnType<typeof devin.set>>;
    try {
      result = await devin.set(next);
    } finally {
      send({ type: 'write-ended' });
    }
    // Answered after the page closed or the connection changed: nothing is applied or said.
    if (result === null) return;
    if (!result.ok) {
      showNotification(
        t('provimux.common.save_failed', { message: getErrorMessage(result.error) }),
        'error'
      );
      return;
    }
    configWritten();
    showNotification(
      next ? t('provimux.devin.saved_on') : t('provimux.devin.saved_off'),
      'success'
    );
  };

  /**
   * "Serve only virtual models" written whole, at once: with If-Match on the page's read, and only
   * over a draft with no edits. The page then reads the configuration, the routes and virtual models again.
   */
  const onlyVirtualOn = virtualModels.data !== null && switchState(virtualModels.data) === 'on';
  const writeVirtualModels = useCallback(
    async (write: VirtualModelsWrite): Promise<boolean> => {
      const before = pageRef.current;
      const base = before.draft?.base;
      if (!base) return false;
      const started = send({ type: 'write-started' });
      if (started === before) return false;
      setWriting(write.id);
      let written: string | null = null;
      let failure: string | null = null;
      try {
        written = await onlyVirtualModelsApi.write(base, write.body);
      } catch (error) {
        const reason = error instanceof SettingRequestError ? error.reason : 'error';
        failure =
          reason === 'changed'
            ? t('provimux.only_virtual_models.write_changed')
            : reason === 'no-tag'
              ? t('provimux.only_virtual_models.blocked_no_tag')
              : reason === 'unreadable'
                ? t('provimux.only_virtual_models.blocked_unreadable')
                : reason === 'refused'
                  ? t('provimux.only_virtual_models.write_refused', {
                      message: getErrorMessage(error),
                    })
                  : t('provimux.only_virtual_models.write_failed', {
                      message: getErrorMessage(error),
                    });
        showNotification(failure, reason === 'changed' ? 'warning' : 'error');
      } finally {
        send({ type: 'write-ended' });
        useConfigStore.getState().clearCache();
      }
      await read();
      if (failure !== null) {
        setWriting(null);
        await Promise.all([loadRoutes(), loadVirtualModels()]);
        return false;
      }
      // The button stays busy until the gateway serves the change: its notification says it is done only then.
      const outcome = await settle(tagAfter(base.etag, written), base.etag);
      setWriting(null);
      if (outcome === 'cancelled') return true;
      if (outcome === 'late') {
        showNotification(t('provimux.only_virtual_models.not_applied_notice'), 'warning');
        return true;
      }
      const [first] = write.names;
      const on = write.kind === 'on' || (write.kind !== 'off' && onlyVirtualOn);
      const message =
        write.kind === 'on'
          ? t('provimux.only_virtual_models.turned_on')
          : write.kind === 'off'
            ? t('provimux.only_virtual_models.turned_off')
            : write.kind === 'drop-ignored'
              ? t('provimux.only_virtual_models.ignored_removed', { count: write.names.length })
              : write.kind === 'unkeep'
                ? t(
                    on
                      ? 'provimux.only_virtual_models.unkept_on'
                      : 'provimux.only_virtual_models.unkept',
                    { name: first }
                  )
                : write.names.length > 1
                  ? t('provimux.only_virtual_models.kept_many', { count: write.names.length })
                  : t(
                      on
                        ? 'provimux.only_virtual_models.kept_on'
                        : 'provimux.only_virtual_models.kept',
                      { name: first }
                    );
      showNotification(message, 'success');
      return true;
    },
    [
      loadVirtualModels,
      loadRoutes,
      onlyVirtualOn,
      read,
      send,
      settle,
      showNotification,
      t,
      tagAfter,
    ]
  );
  const usageState = usageStateOf(usage.data, usage.error !== null && usage.data === null);
  const usageSince = usageSinceOf(usage.data);
  const boardNames = useMemo(
    (): BoardNames | undefined =>
      virtualModelsStatus === 'unsupported'
        ? undefined
        : {
            answer: virtualModels.data,
            error: virtualModels.data === null ? virtualModels.error : null,
            usage: usageState,
            usageSince,
            applying,
            write: writeVirtualModels,
            refreshUsage: () => void loadUsage(),
          },
    [
      applying,
      loadUsage,
      virtualModels.data,
      virtualModels.error,
      virtualModelsStatus,
      usageSince,
      usageState,
      writeVirtualModels,
    ]
  );
  // The board is drawn (the configuration is read, or the last read is held while the next one runs): its
  // sheets can open. Until then the header's two buttons that open them wait.
  const boardDrawn = (draft ?? (page.reading ? held : null)) !== null;
  const settingsTrigger = { ref: settingsButton, onClick: () => showSettings(true) };
  return (
    <div className={`${shared.page} ${styles.page}`}>
      <header className={`${shared.header} ${styles.header}`}>
        <div className={shared.headerText}>
          <h1 className={shared.title}>{t('provimux.models.title')}</h1>
          <p className={shared.lede}>{t('provimux.models.lede')}</p>
        </div>
        <div className={`${shared.headerActions} ${styles.headerActions}`}>
          {routes.loadedAt ? (
            <span
              className={shared.updated}
              title={formatExact(routes.loadedAt + routes.offsetMs, i18n.language)}
            >
              {t('provimux.common.updated', {
                time: formatClock(routes.loadedAt + routes.offsetMs, i18n.language, now),
              })}
            </span>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void refresh()}
            loading={(page.reading && draft !== null) || (routes.loading && routes.data !== null)}
            disabled={page.saving}
          >
            <IconRefreshCw size={14} />
            {t('provimux.common.reload')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            {...settingsTrigger}
            disabled={!boardDrawn}
            aria-haspopup="dialog"
          >
            <IconSettings size={14} />
            {t('provimux.models.settings_title')}
          </Button>
          {/* The page's one primary action, in reach from every view. */}
          <Button
            size="sm"
            onClick={() => setCreateAsked((asked) => asked + 1)}
            disabled={!canEdit(page)}
            aria-haspopup="dialog"
          >
            <IconPlus size={14} />
            {t('provimux.models.new_virtual')}
          </Button>
        </div>
      </header>

      <ModelsBody
        tab={tab}
        landing={landing}
        onView={showView}
        writing={writing}
        compatibleExclusions={compatibleExclusions}
        onWriteExclusion={writeExclusion}
        onWriteExclusions={writeExclusions}
        page={page}
        routes={routes.data}
        routesKnown={routesStatus === 'unsupported' ? false : routes.data !== null ? true : null}
        routesError={routes.error}
        routesOffsetMs={routes.offsetMs}
        lists={lists.data}
        listsStale={lists.stale}
        listsReading={lists.data === null && lists.error === null && listsStatus !== 'unsupported'}
        usage={usageMap}
        details={details}
        nowMs={now}
        filter={filter}
        onFilter={changeFilter}
        onCommit={commit}
        onSheetDirty={setSheetDirty}
        onExcludeDirty={setExcludeDirty}
        devin={devin}
        onRoutesChanged={() => void Promise.all([loadRoutes(), loadLists()])}
        onSetLiveLists={setLiveLists}
        onSetDevin={setDevinCooling}
        onRetry={() => void read()}
        onDismiss={(key) => send({ type: 'dismissed', key })}
        names={boardNames}
        held={held}
        settings={settingsOpen}
        onSettings={showSettings}
        createAsked={createAsked}
      />
    </div>
  );
}

/**
 * Each login's models with where their limits come from (Model lists asked per login, `?auth_index=`): asked
 * once per login, and again only when its list changed. A failed ask leaves the login out: its routes then
 * say nothing about where a limit comes from.
 */
function useModelDetails(
  lists: ProvimuxModelListsResponse | null
): Record<string, Record<string, ModelDetail>> {
  const [details, setDetails] = useState<Record<string, Record<string, ModelDetail>>>({});
  const asked = useRef(new Map<string, string>());
  const lastRevision = useRef(apiClient.getConnectionRevision());
  const logins = useMemo(() => loginsToDetail(lists), [lists]);
  useEffect(() => {
    const revision = apiClient.getConnectionRevision();
    if (revision !== lastRevision.current) {
      lastRevision.current = revision;
      asked.current.clear();
      setDetails({});
    }
    const isCurrent = () => revision === apiClient.getConnectionRevision();
    for (const { authIndex, version } of logins) {
      if (asked.current.get(authIndex) === version) continue;
      asked.current.set(authIndex, version);
      provimuxApi
        .modelLists(apiClient.captureConnection(isCurrent), authIndex)
        .then((answer) => {
          if (!isCurrent()) return;
          const models = detailsByLogin([answer])[authIndex] ?? {};
          setDetails((prev) => ({ ...prev, [authIndex]: models }));
        })
        .catch(() => {
          // A detail only: without it the routes say nothing about where a limit comes from.
        });
    }
  }, [logins]);
  return details;
}
