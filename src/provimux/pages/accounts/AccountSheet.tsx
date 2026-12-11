import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconChevronLeft, IconExternalLink, IconTrash2 } from '@/components/ui/icons';
import { Sheet } from '@/components/ui/Sheet';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import type { AuthFileFieldsPatch } from '@/services/api/authFiles';
import { useNotificationStore } from '@/stores';
import type { AuthFileItem } from '@/types';
import {
  formatExcludedRulesText,
  parseExcludedRulesText,
} from '@/components/excludedModels';
import type {
  ProvimuxModelListKeyRow,
  ProvimuxModelRoutesResponse,
  ProvimuxVirtualModelsResponse,
} from '../../api/types';
import { keyListState, learnedOf } from '../keyLists/keyLists';
import { AccessBadge } from '../shared/AccessBadge';
import type { Account } from './accounts';
import { accountServes } from './accountServes';
import { fixOf, keyIssuerLabel, serviceLabel, stateLabel } from './labels';
import { parsePriority, statusSentence } from './sheetLogic';
import { ServiceIcon } from './ServiceIcon';
import { KeySettingsFields } from './KeySettingsFields';
import { KeyListStatus } from './KeyListStatus';
import { LoginSettingsFields } from './LoginSettingsFields';
import {
  draftChanged,
  draftOf,
  draftProblem,
  locateKey,
  summaryOf,
  valueOf,
  withLists,
  withValue,
  type KeyDraft,
} from './keySettings';
import {
  loginChanged,
  loginDraftOf,
  loginPatch,
  loginProblem,
  type LoginDraft,
} from './loginSettings';
import { settingsStatus } from './settingsSummary';
import { modelsAddressOf } from './links';
import { WhatItServes } from './WhatItServes';
import styles from './AccountsPage.module.scss';

export interface AccountSheetProps {
  account: Account | null;
  open: boolean;
  nowMs: number;
  serverNowMs: number;
  busy: boolean;
  /** The configuration as read: a key's settings are read from it. */
  document: unknown;
  /**
   * A key's model list (key-model-lists.md 7.2): `shown` when the server has self-refreshing key lists (the
   * switch and the state are hidden otherwise), and the key's rows of the status.
   */
  keyLists?: { shown: boolean; rows: readonly ProvimuxModelListKeyRow[] };
  /** The served routes: a model the key learned that a subscription also serves. */
  routes?: ProvimuxModelRoutesResponse | null;
  /**
   * What the gateway says of "Serve only virtual models" (GET /provimux/virtual-models): how many models of
   * the account are served, and how many are held back. null or absent: not known (a gateway without it, or
   * a read that has not answered), and "What it serves" says nothing of numbers.
   */
  virtualModels?: ProvimuxVirtualModelsResponse | null;
  /** Models, showing what an account learned by itself. */
  learnedAddress?: (account: Account) => string;
  /** Open on the settings view (a link from Models: "Fix the key's list"). */
  settingsFirst?: boolean;
  /** A subscription's entry of the login list (never its file's content). */
  file: AuthFileItem | null;
  onClose: () => void;
  onToggle: (account: Account, on: boolean) => void;
  onFix: (account: Account) => void;
  onTryNow: (account: Account) => void;
  /** Resolves true when the priority was saved. */
  onSavePriority: (account: Account, value: number) => Promise<boolean>;
  /** Resolves true when the settings were saved. */
  onSaveKeySettings: (account: Account, draft: KeyDraft) => Promise<boolean>;
  onSaveLoginSettings: (account: Account, patch: AuthFileFieldsPatch) => Promise<boolean>;
  /** OAuth Login's Sign in with ChatGPT binding. */
  onSiwc: () => void;
  onRemove: (account: Account) => void;
  /** Models, filtered to the account; `provider`: on Provider models, where held-back models can be kept. */
  onShowModels: (account: Account, tab?: 'provider') => void;
  onMoreSettings: (account: Account) => void;
}

type Settings =
  | { kind: 'key'; draft: KeyDraft }
  | { kind: 'login'; file: AuthFileItem; draft: LoginDraft }
  | { kind: 'none' };

/**
 * One account, managed (design accounts-page.md, section 4): what its state means and the fix for it, on or
 * off, its priority, its settings (a view of its own, every setting the original pages have), the models it
 * serves, what is still only on the original page, and removing it.
 */
export function AccountSheet(props: AccountSheetProps) {
  const { t, i18n } = useTranslation();
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const { account } = props;
  const priorityId = useId();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<'overview' | 'settings'>('overview');
  const [settings, setSettings] = useState<Settings>({ kind: 'none' });
  const [problem, setProblem] = useState<string | null>(null);
  const [focus, setFocus] = useState<'lists' | 'excluded' | null>(null);
  const priorityRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (account) setText(String(account.priority));
  }, [account?.id, account?.priority]); // eslint-disable-line react-hooks/exhaustive-deps

  // Another account, or the panel closed: back to the overview.
  useEffect(() => {
    setView('overview');
    setProblem(null);
    setFocus(null);
  }, [account?.id, props.open]);

  /** The settings as stored now (the configuration and the login list as last read). */
  const stored = useMemo<Settings>(() => {
    if (!account) return { kind: 'none' };
    if (account.kind === 'sub') {
      return props.file ? { kind: 'login', file: props.file, draft: loginDraftOf(props.file) } : { kind: 'none' };
    }
    const located = locateKey(props.document, account.entry);
    return located ? { kind: 'key', draft: draftOf(located) } : { kind: 'none' };
  }, [account, props.document, props.file]);

  // A link that names the settings (Models' "Fix the key's list"): the panel opens on them, at the switch,
  // turned on and not saved yet, as the panel's own "Use a fixed list" does.
  const settingsFirst = props.settingsFirst === true && stored.kind === 'key';
  useEffect(() => {
    if (!props.open || !settingsFirst || stored.kind !== 'key') return;
    setSettings({ kind: 'key', draft: withLists(stored.draft, { fixed: true }) });
    setFocus('lists');
    setView('settings');
  }, [account?.id, props.open, settingsFirst]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty =
    view === 'settings' &&
    ((settings.kind === 'key' && draftChanged(settings.draft)) ||
      (settings.kind === 'login' && loginChanged(settings.file, settings.draft)));

  const confirmDiscard = useCallback(
    (): Promise<boolean> =>
      dirty
        ? new Promise((resolve) =>
            showConfirmation({
              title: t('providersPage.unsavedChanges.title'),
              message: t('providersPage.unsavedChanges.message'),
              variant: 'danger',
              confirmText: t('providersPage.unsavedChanges.discard'),
              cancelText: t('providersPage.unsavedChanges.keepEditing'),
              onConfirm: () => resolve(true),
              onCancel: () => resolve(false),
            })
          )
        : Promise.resolve(true),
    [dirty, showConfirmation, t]
  );

  if (!account) return <Sheet open={false} onClose={props.onClose} />;
  const keyLists = props.keyLists ?? { shown: false, rows: [] };
  const keyRows = account.kind === 'api' && keyLists.shown ? keyLists.rows : [];
  const learned = keyRows.flatMap(learnedOf);
  const serves = accountServes({
    authIndexes: account.authIndexes,
    answer: props.virtualModels ?? null,
    routes: props.routes ?? null,
    document: props.document,
  });
  // "Google listed 48 models": only of a key whose models are its service's list, all of them (none in its
  // settings, and as many offered as listed), so the number said is the one the service gave.
  const listStates = keyRows.map((row) => keyListState(row, props.serverNowMs));
  const listed = listStates.reduce(
    (sum, state) => sum + (state.kind === 'live' ? (state.listed ?? 0) : 0),
    0
  );
  const listedByService =
    listStates.length > 0 &&
    listStates.every((state) => state.kind === 'live' && !state.configured) &&
    serves !== null &&
    listed === serves.provider + serves.virtual;

  const service = serviceLabel(t, account.service);
  const parsed = parsePriority(text);
  const changed = parsed !== null && parsed !== account.priority;
  const nowMs = account.kind === 'sub' ? props.nowMs : props.serverNowMs;
  const fix = fixOf(account);
  const switchable = !(account.kind === 'sub' && account.runtimeOnly);
  const removable = switchable;

  const save = async () => {
    if (parsed === null || !changed) return;
    setSaving(true);
    try {
      await props.onSavePriority(account, parsed);
    } finally {
      setSaving(false);
    }
  };
  const step = (delta: number) => {
    const base = parsePriority(text) ?? account.priority;
    setText(String(base + delta));
  };

  const openSettings = (change?: (draft: KeyDraft) => KeyDraft, part: typeof focus = null) => {
    setSettings(
      change && stored.kind === 'key' ? { kind: 'key', draft: change(stored.draft) } : stored
    );
    setProblem(null);
    setFocus(part);
    setView('settings');
  };

  /** "Exclude them on this key": its settings, with the models added to those it never serves. */
  const excludeOnKey = (models: string[]) =>
    openSettings((draft) => {
      if (draft.kind === 'compatible') {
        const current = draft.lists.excluded ?? [];
        const known = new Set(current.map((rule) => rule.toLowerCase()));
        return withLists(draft, {
          excluded: [...current, ...models.filter((model) => !known.has(model.toLowerCase()))],
        });
      }
      const current = parseExcludedRulesText(valueOf(draft, 'excludedModelsText'));
      const known = new Set(current.map((rule) => rule.toLowerCase()));
      const next = [...current, ...models.filter((model) => !known.has(model.toLowerCase()))];
      return withValue(draft, 'excludedModelsText', formatExcludedRulesText(next));
    }, 'excluded');

  /** "Lower this key's priority": the priority field, filled in and focused; Save writes it. */
  const lowerPriority = (value: number) => {
    setText(String(value));
    priorityRef.current?.focus();
    priorityRef.current?.scrollIntoView({ block: 'center' });
  };
  const leaveSettings = () =>
    void confirmDiscard().then((ok) => {
      if (ok) setView('overview');
    });

  const saveSettings = async () => {
    let ok = false;
    if (settings.kind === 'key') {
      const issue = draftProblem(settings.draft);
      if (issue) {
        setProblem(t(issue.key, issue.values));
        return;
      }
      setProblem(null);
      setSaving(true);
      try {
        ok = await props.onSaveKeySettings(account, settings.draft);
      } finally {
        setSaving(false);
      }
    } else if (settings.kind === 'login') {
      const issue = loginProblem(settings.draft);
      if (issue) {
        setProblem(t(issue));
        return;
      }
      setProblem(null);
      setSaving(true);
      try {
        ok = await props.onSaveLoginSettings(account, loginPatch(settings.file, settings.draft));
      } finally {
        setSaving(false);
      }
    }
    if (ok) setView('overview');
  };

  const header = {
    eyebrow: (
      <span className={styles.sheetEyebrow}>
        <ServiceIcon service={account.service} provider={account.provider} />
        {view === 'settings' ? t('provimux.accounts.settings.eyebrow', { service }) : service}
      </span>
    ),
    title: account.who,
    description: (
      <span className={styles.sheetDescription}>
        <AccessBadge access={account.kind} kind={null} />
        {account.kind === 'api' && account.detail ? (
          <span className={styles.mono}>{account.detail}</span>
        ) : null}
        {account.kind === 'api' && account.entryName ? (
          <span className={styles.mono}>{account.entryName}</span>
        ) : null}
      </span>
    ),
  };

  if (view === 'settings') {
    const changedNow = dirty;
    return (
      <Sheet
        open={props.open}
        onClose={props.onClose}
        size="lg"
        viewKey={`${account.id}:settings`}
        {...header}
        confirmClose={confirmDiscard}
        closeDisabled={saving}
        footer={
          <div className={styles.sheetFooter}>
            <Button variant="secondary" size="sm" onClick={leaveSettings} disabled={saving}>
              {t('provimux.accounts.cancel')}
            </Button>
            <Button
              size="sm"
              onClick={() => void saveSettings()}
              disabled={!changedNow || props.busy}
              loading={saving}
            >
              {t('provimux.accounts.settings.save')}
            </Button>
          </div>
        }
      >
        <button type="button" className={styles.back} onClick={leaveSettings}>
          <IconChevronLeft size={14} />
          {t('provimux.accounts.settings.back')}
        </button>
        {settings.kind === 'key' ? (
          <KeySettingsFields
            draft={settings.draft}
            onChange={(draft) => setSettings({ kind: 'key', draft })}
            service={keyIssuerLabel(t, account.service)}
            mode="edit"
            disabled={saving || props.busy}
            listsShown={keyLists.shown}
            learned={learned}
            focus={focus}
          />
        ) : settings.kind === 'login' ? (
          <LoginSettingsFields
            draft={settings.draft}
            onChange={(draft) => setSettings({ ...settings, draft })}
            disabled={saving || props.busy}
            onOpenOriginal={() =>
              void confirmDiscard().then((ok) => {
                if (ok) props.onMoreSettings(account);
              })
            }
          />
        ) : (
          <p className={styles.fieldHint}>{t('provimux.accounts.settings.partner')}</p>
        )}
        {problem ? (
          <div className={styles.formProblem} role="alert">
            {problem}
          </div>
        ) : null}
      </Sheet>
    );
  }

  const summary =
    stored.kind === 'key'
      ? settingsStatus(t, summaryOf(stored.draft), true, true)
      : stored.kind === 'login'
        ? loginSummary(t, stored.draft)
        : null;
  const siwc = account.kind === 'sub' && props.file ? siwcState(props.file) : null;

  return (
    <Sheet open={props.open} onClose={props.onClose} size="md" viewKey={account.id} {...header}>
      <div className={styles.sheetBody} aria-busy={props.busy || undefined}>
        <section className={styles.statusCard} data-state={account.reading.state}>
          <div className={styles.statusHead}>
            <span className={styles.stateDot} data-state={account.reading.state} aria-hidden="true" />
            <span className={styles.statusWord}>{stateLabel(t, account)}</span>
          </div>
          <p className={styles.statusText}>{statusSentence(t, account, i18n.language, nowMs)}</p>
          {fix || (account.kind === 'sub' && account.reading.state === 'cooling') ? (
            <div className={styles.statusActions}>
              {fix ? (
                <Button size="sm" disabled={props.busy} onClick={() => props.onFix(account)}>
                  {fix === 'sign-in'
                    ? t('provimux.accounts.fix.sign_in')
                    : t('provimux.accounts.fix.replace')}
                </Button>
              ) : null}
              {account.kind === 'sub' &&
              account.reading.state === 'cooling' &&
              account.authIndexes.length ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={props.busy}
                  onClick={() => props.onTryNow(account)}
                >
                  {t('provimux.accounts.fix.try_now')}
                </Button>
              ) : null}
            </div>
          ) : null}
          {account.kind === 'sub' && account.reading.state === 'cooling' ? (
            <p className={styles.fieldHint}>{t('provimux.accounts.sheet.try_now_hint')}</p>
          ) : null}
        </section>

        {switchable ? (
          <section className={styles.sheetSection}>
            <div className={styles.sheetRow}>
              <div>
                <h3 className={styles.sheetHeading}>{t('provimux.accounts.sheet.on_heading')}</h3>
                <p className={styles.fieldHint}>{t('provimux.accounts.sheet.on_hint')}</p>
              </div>
              <ToggleSwitch
                checked={account.reading.state !== 'off'}
                disabled={props.busy}
                onChange={(on) => props.onToggle(account, on)}
                ariaLabel={t('provimux.accounts.sheet.on_heading')}
              />
            </div>
          </section>
        ) : (
          <p className={styles.fieldHint}>{t('provimux.accounts.sheet.runtime_only')}</p>
        )}

        {switchable ? (
          <section className={styles.sheetSection}>
            <label className={styles.sheetHeading} htmlFor={priorityId}>
              {t('provimux.accounts.sheet.priority_heading')}
            </label>
            <div className={styles.priorityField}>
              <button
                type="button"
                className={styles.stepper}
                onClick={() => step(-1)}
                aria-label={t('provimux.accounts.sheet.priority_down')}
                disabled={props.busy || saving}
              >
                <span aria-hidden="true">−</span>
              </button>
              <input
                id={priorityId}
                ref={priorityRef}
                className={styles.priorityInput}
                value={text}
                inputMode="numeric"
                aria-invalid={parsed === null || undefined}
                aria-describedby={`${priorityId}-hint`}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void save();
                }}
                disabled={props.busy || saving}
              />
              <button
                type="button"
                className={styles.stepper}
                onClick={() => step(1)}
                aria-label={t('provimux.accounts.sheet.priority_up')}
                disabled={props.busy || saving}
              >
                <span aria-hidden="true">+</span>
              </button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void save()}
                disabled={!changed || props.busy}
                loading={saving}
              >
                {t('provimux.accounts.sheet.priority_save')}
              </Button>
            </div>
            <p className={styles.fieldHint} id={`${priorityId}-hint`}>
              {parsed === null
                ? t('provimux.accounts.sheet.priority_invalid')
                : t('provimux.accounts.sheet.priority_hint')}
            </p>
            {account.kind === 'api' && account.priorityFrom === 'group' ? (
              <p className={styles.fieldHint}>
                {t('provimux.accounts.sheet.priority_from_group', { value: account.priority })}
              </p>
            ) : null}
          </section>
        ) : null}

        {switchable ? (
          <section className={styles.sheetSection}>
            <div className={styles.sheetRow}>
              <div className={styles.settingsSummary}>
                <h3 className={styles.sheetHeading}>{t('provimux.accounts.settings.heading')}</h3>
                <p className={styles.fieldHint}>
                  {account.kind === 'sub'
                    ? t('provimux.accounts.settings.lede_login')
                    : t('provimux.accounts.settings.lede_key')}
                </p>
                {summary ? <p className={styles.settingsLine}>{summary}</p> : null}
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={props.busy || stored.kind === 'none'}
                onClick={() => openSettings()}
              >
                {t('provimux.accounts.settings.open')}
              </Button>
            </div>
            {stored.kind === 'none' ? (
              <p className={styles.fieldHint}>{t('provimux.accounts.settings.partner')}</p>
            ) : null}
          </section>
        ) : null}

        {siwc ? (
          <section className={styles.sheetSection}>
            <div className={styles.sheetRow}>
              <div>
                <h3 className={styles.sheetHeading}>{t('provimux.accounts.add_siwc_title')}</h3>
                <p className={styles.fieldHint}>{t(`provimux.accounts.siwc.${siwc}`)}</p>
              </div>
              <Button size="sm" variant="secondary" disabled={props.busy} onClick={props.onSiwc}>
                {siwc === 'unbound' ? t('provimux.accounts.siwc.bind') : t('provimux.accounts.siwc.rebind')}
              </Button>
            </div>
          </section>
        ) : null}

        <section className={styles.sheetSection}>
          <h3 className={styles.sheetHeading}>{t('provimux.accounts.sheet.models_heading')}</h3>
          <WhatItServes
            account={account}
            serves={serves}
            listedBy={listedByService ? keyIssuerLabel(t, account.service) : null}
            onShowModels={props.onShowModels}
          />
          {account.kind === 'api' && keyRows.length ? (
            <KeyListStatus
              rows={keyRows}
              prefix={account.entry.prefix}
              routes={props.routes ?? null}
              service={keyIssuerLabel(t, account.service)}
              nowMs={props.serverNowMs}
              busy={props.busy || stored.kind === 'none'}
              learnedAddress={
                props.learnedAddress?.(account) ?? modelsAddressOf(account, true, 'learned')
              }
              onLowerPriority={lowerPriority}
              onExclude={excludeOnKey}
              onFix={() => openSettings((draft) => withLists(draft, { fixed: true }), 'lists')}
            />
          ) : null}
        </section>

        <section className={styles.sheetSection}>
          <h3 className={styles.sheetHeading}>{t('provimux.accounts.sheet.more_heading')}</h3>
          <p className={styles.fieldHint}>
            {account.kind === 'sub'
              ? t('provimux.accounts.sheet.more_login_only')
              : t('provimux.accounts.sheet.more_key_only')}
          </p>
          <button
            type="button"
            className={styles.sheetLink}
            onClick={() => props.onMoreSettings(account)}
          >
            {account.kind === 'sub'
              ? t('provimux.accounts.sheet.more_login')
              : t('provimux.accounts.sheet.more_key')}
            <IconExternalLink size={13} />
          </button>
        </section>

        {removable ? (
          <section className={`${styles.sheetSection} ${styles.danger}`}>
            <Button
              size="sm"
              variant="danger"
              disabled={props.busy}
              onClick={() => props.onRemove(account)}
            >
              <IconTrash2 size={14} />
              {t('provimux.accounts.sheet.remove')}
            </Button>
          </section>
        ) : null}
      </div>
    </Sheet>
  );
}

type T = (key: string, options?: Record<string, unknown>) => string;

/** A login's settings in a line: what the list shows of them. */
function loginSummary(t: T, draft: LoginDraft): string {
  const parts: string[] = [];
  if (draft.note.trim()) parts.push(t('provimux.accounts.settings.sum_note', { note: draft.note.trim() }));
  parts.push(
    draft.retry.mode === 'custom'
      ? t('provimux.accounts.settings.sum_retries', { count: Number(draft.retry.value) })
      : t('provimux.accounts.settings.sum_retries_inherit')
  );
  if (draft.websockets) parts.push(t('provimux.accounts.settings.sum_websockets'));
  return parts.join(' · ');
}

/** Sign in with ChatGPT on a ChatGPT login: null when the login cannot be bound. */
function siwcState(file: AuthFileItem): 'active' | 'bound' | 'unbound' | null {
  if (file.siwcBindSupported !== true && file.siwcBound !== true) return null;
  return file.useSiwc && file.siwcBound ? 'active' : file.siwcBound ? 'bound' : 'unbound';
}
