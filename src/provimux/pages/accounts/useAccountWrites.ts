import { useCallback, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import type { AuthFileFieldsPatch } from '@/services/api/authFiles';
import { useConfigStore, type useNotificationStore } from '@/stores';
import type { Account, KeyAccount } from './accounts';
import { accountsApi, type AccountsRead } from './accountsApi';
import {
  familyWithKeyAdded,
  familyWithKeyOn,
  familyWithKeyReplaced,
  familyWithPriority,
  familyWithoutKey,
  type NewKey,
} from './keyWrites';
import { accountName, serviceLabel } from './labels';
import { isChangedError, writeErrorMessage } from './writeErrors';
import { summaryOf, type KeyDraft } from './keySettings';
import { saveKeySettingsDraft } from './keySave';
import { serviceById } from './services';

type Notifications = ReturnType<typeof useNotificationStore.getState>;

/**
 * What the Accounts page writes, one write at a time: turning an account on or off, its priority,
 * removing it, trying a login now, replacing a key, saving a key's or a login's settings, adding a
 * key. Each write is followed by a fresh read of the accounts, the routes, the key lists and what is
 * served, which is why the hook is given their `load`. It closes the page's panels after a removal or an
 * addition.
 */
export function useAccountWrites({
  read,
  load,
  routes,
  lists,
  served,
  keyListsKnown,
  showNotification,
  showConfirmation,
  t,
  setSheetOpen,
  setOpenId,
  setAddOpen,
}: {
  read: AccountsRead | null;
  load: () => Promise<void>;
  routes: { load: () => Promise<unknown> };
  lists: { load: () => Promise<unknown> };
  /** What is served under "Serve only virtual models": a write can change what an account's sheet says of it. */
  served: { load: () => Promise<unknown> };
  keyListsKnown: boolean | null;
  showNotification: Notifications['showNotification'];
  showConfirmation: Notifications['showConfirmation'];
  t: TFunction;
  setSheetOpen: (open: boolean) => void;
  setOpenId: (id: string | null) => void;
  setAddOpen: (open: boolean) => void;
}) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const writing = useRef(false);
  const run = useCallback(
    async (id: string, write: () => Promise<void>, done?: string): Promise<boolean> => {
      // One write at a time: a key's write is conditional on the read before it.
      if (writing.current) return false;
      writing.current = true;
      setBusy((prev) => new Set(prev).add(id));
      try {
        await write();
        useConfigStore.getState().clearCache();
        if (done) showNotification(done, 'success');
        await Promise.all([load(), routes.load(), lists.load(), served.load()]);
        return true;
      } catch (error) {
        const changed = isChangedError(error);
        showNotification(writeErrorMessage(t, error), changed ? 'warning' : 'error');
        if (changed) await load();
        return false;
      } finally {
        writing.current = false;
        setBusy((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [load, routes, lists, served, showNotification, t]
  );

  const writeKey = (account: KeyAccount, groups: (document: unknown) => unknown[]) => async () => {
    if (!read) return;
    await accountsApi.writeFamily(
      account.entry.family,
      groups(read.config.document),
      read.config.etag
    );
  };

  const toggle = (account: Account, on: boolean) =>
    void run(
      account.id,
      account.kind === 'sub'
        ? async () => {
            await accountsApi.setLoginOn(
              { name: account.fileName, authIndex: account.authIndexes[0] },
              on
            );
          }
        : writeKey(account, (doc) => familyWithKeyOn(doc, account.entry, on))
    );

  const savePriority = (account: Account, value: number) =>
    run(
      account.id,
      account.kind === 'sub'
        ? async () => {
            await accountsApi.setLoginPriority(account.fileName, value);
          }
        : writeKey(account, (doc) => familyWithPriority(doc, account.entry, value)),
      t('provimux.accounts.priority_saved', { name: accountName(t, account), value })
    );

  const remove = (account: Account) => {
    const name = accountName(t, account);
    showConfirmation({
      title: t('provimux.accounts.remove_title', { name }),
      message:
        account.kind === 'sub'
          ? t('provimux.accounts.remove_login')
          : account.entry.keyIndex === null
            ? t('provimux.accounts.remove_entry', { name: account.entryName ?? account.who })
            : t('provimux.accounts.remove_key'),
      confirmText: t('provimux.accounts.remove_confirm'),
      cancelText: t('provimux.accounts.cancel'),
      variant: 'danger',
      onConfirm: async () => {
        const removed = await run(
          account.id,
          account.kind === 'sub'
            ? () => accountsApi.removeLogin(account.fileName)
            : writeKey(account, (doc) => familyWithoutKey(doc, account.entry)),
          t('provimux.accounts.removed', { name })
        );
        if (removed) {
          setSheetOpen(false);
          setOpenId(null);
        }
      },
    });
  };

  const tryNow = (account: Account) => {
    const index = account.authIndexes[0];
    if (!index) return;
    void run(
      account.id,
      async () => {
        await accountsApi.tryLoginNow(index);
      },
      t('provimux.accounts.tried_now', { name: accountName(t, account) })
    );
  };

  const replaceKey = (account: KeyAccount, apiKey: string) =>
    run(
      account.id,
      writeKey(account, (doc) => familyWithKeyReplaced(doc, account.entry, apiKey)),
      t('provimux.accounts.replaced', { name: accountName(t, account) })
    );

  /** A key's settings: AI Providers' own save, then its list settings (keySave.ts). */
  const saveKeyDraft = (draft: KeyDraft) =>
    saveKeySettingsDraft(draft, {
      document: read?.config.document,
      listsShown: keyListsKnown === true,
    });

  const saveKeySettings = (account: Account, draft: KeyDraft) =>
    run(
      account.id,
      () => saveKeyDraft(draft),
      t('provimux.accounts.settings.saved', { name: accountName(t, account) })
    );

  const saveLoginSettings = (account: Account, patch: AuthFileFieldsPatch) =>
    account.kind !== 'sub'
      ? Promise.resolve(false)
      : run(
          account.id,
          async () => {
            await accountsApi.setLoginFields(account.fileName, patch);
          },
          t('provimux.accounts.settings.saved', { name: accountName(t, account) })
        );

  /** "Claude key added"; a key of a list-served service is told to pick its models, unless it listed some. */
  const addedMessage = (serviceId: string, input: NewKey, settings: KeyDraft | null) => {
    const service = serviceById(serviceId)?.key?.custom
      ? (input.name ?? '').trim() || serviceLabel(t, serviceId)
      : serviceLabel(t, serviceId);
    const listed = settings !== null && summaryOf(settings).models > 0;
    return (serviceId === 'openrouter' || serviceById(serviceId)?.key?.custom) && !listed
      ? t('provimux.accounts.key_added_listed', { service })
      : t('provimux.accounts.key_added', { service });
  };

  const addKey = async (serviceId: string, input: NewKey, settings: KeyDraft | null) => {
    const service = serviceById(serviceId);
    if (!service?.key || !read) return false;
    const target = service.key;
    const added = await run(
      '__add__',
      settings
        ? () => saveKeyDraft(settings)
        : async () => {
            const { family, groups } = familyWithKeyAdded(read.config.document, target, input);
            await accountsApi.writeFamily(family, groups, read.config.etag);
          },
      addedMessage(serviceId, input, settings)
    );
    if (added) setAddOpen(false);
    return added;
  };

  return {
    busy,
    toggle,
    savePriority,
    remove,
    tryNow,
    replaceKey,
    saveKeySettings,
    saveLoginSettings,
    addKey,
  };
}
