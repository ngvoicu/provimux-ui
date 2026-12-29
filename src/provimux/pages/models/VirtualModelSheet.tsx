import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconAlertTriangle, IconCheck, IconInfo, IconShield, IconX } from '@/components/ui/icons';
import { Sheet } from '@/components/ui/Sheet/Sheet';
import { useNotificationStore } from '@/stores';
import type { AliasDraft } from '../aliases/types';
import { commitSent, type Commit, type CommitResult } from './commit';
import { sourceName } from './labels';
import { ModelChecklist, OrderList } from './VirtualModelSheetParts';
import {
  putBack,
  setSheetOption,
  setSheetPriority,
  sheetDirty,
  sheetDraft,
  sheetView,
  startSheet,
  takeOut,
  togglePick,
  type PickFilter,
  type SheetReads,
  type SheetRequest,
  type SheetState,
} from './sheetForm';
import shared from '../shared/Shared.module.scss';
import page from './ModelsPage.module.scss';
import styles from './VirtualModelSheet.module.scss';

export interface VirtualModelSheetProps {
  open: boolean;
  /** What it was opened for: a new virtual model (a name or models may be given), or one to edit. */
  request: SheetRequest;
  /** The page's draft: the read, with no edit on it while the sheet is open. */
  draft: AliasDraft;
  reads: SheetReads;
  /** Every name on the page, served or held back (`nameKey`). */
  existing: ReadonlySet<string>;
  /** "Serve only virtual models" is on. */
  onlyVirtual: boolean;
  /** The proxy reports its routes: the order is known. */
  routesKnown: boolean;
  /** The page takes no write now: a read or a write is running, or it has no version tag. */
  locked: boolean;
  /** The page's one write: the sheet's edits go through it when its button is pressed. */
  onCommit: Commit;
  onClose: () => void;
  /** The sheet holds edits (or no longer does): the page asks before it is left. */
  onDirty?: (dirty: boolean) => void;
  /** The save was sent: the name it made or changed (null when it removed one). */
  onSaved?: (name: string | null) => void;
  /** What the sheet holds at first, beyond its request (a test's static render). */
  initial?: Partial<SheetState>;
}

/**
 * New / Edit virtual model: the one place a virtual model is made, renamed, given models, and removed. The
 * name, then the routes that answer it in the order Provimux tries them, then every model that can be put
 * under it, grouped by account. Nothing is written until its button is pressed; that press writes at once
 * (the page's `commit`), and closing with edits asks first.
 */
export function VirtualModelSheet(props: VirtualModelSheetProps) {
  const { t } = useTranslation();
  const { request, draft, reads, existing, onlyVirtual, onCommit, onClose, onDirty, onSaved } =
    props;
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const formId = useId();
  const nameId = useId();
  const nameRef = useRef<HTMLInputElement | null>(null);
  const [state, setState] = useState<SheetState>(() => ({
    ...startSheet(request),
    ...props.initial,
  }));
  const [filter, setFilter] = useState<PickFilter>({
    query: request.mode === 'create' ? (request.query ?? '') : '',
    kind: 'all',
  });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<CommitResult | null>(null);

  const view = useMemo(
    () => sheetView(draft, state, reads, { existing, onlyVirtual }),
    [draft, state, reads, existing, onlyVirtual]
  );
  const dirty = props.open && sheetDirty(state, request);
  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  // A new virtual model starts at its name.
  useEffect(() => {
    if (request.mode === 'create' && !request.name) nameRef.current?.focus({ preventScroll: true });
  }, [request]);

  const change = useCallback((next: (prev: SheetState) => SheetState) => {
    setRefused(null);
    setState(next);
  }, []);

  const confirmDiscard = useCallback(
    (): Promise<boolean> =>
      dirty && !busy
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
    [busy, dirty, showConfirmation, t]
  );

  const creating = state.mode === 'create';
  const shownName = view.target || (request.mode === 'edit' ? request.name : '');
  const canSave = view.block === null && !busy && !props.locked;

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setRefused(null);
    const name = state.removing && request.mode === 'edit' ? request.name : view.target;
    const result = await onCommit((current) => sheetDraft(current, state, reads), {
      saved: t(
        state.removing
          ? 'provimux.models.sheet_removed'
          : creating
            ? 'provimux.models.sheet_created'
            : 'provimux.models.sheet_changed',
        { name }
      ),
    });
    setBusy(false);
    if (commitSent(result)) {
      onSaved?.(state.removing ? null : view.target);
      onClose();
    } else setRefused(result);
  };

  // What the line under the name says.
  const feedback = (() => {
    switch (view.name.kind) {
      case 'free':
        return { tone: 'ok', text: t('provimux.models.name_free') };
      case 'exists':
        return {
          tone: 'info',
          text: t('provimux.models.name_exists', { name: view.name.name }),
        };
      case 'conflict':
        return { tone: 'warn', text: t('provimux.models.name_conflict') };
      case 'rename': {
        const accounts = view.name.entries.map((entry) => sourceName(t, entry)).join(', ');
        return {
          tone: 'warn',
          text:
            view.name.why === 'prefixed'
              ? view.name.suggestion
                ? t('provimux.models.name_rename_prefixed', {
                    accounts,
                    suggestion: view.name.suggestion,
                  })
                : t('provimux.models.name_rename_prefixed_plain', { accounts })
              : t('provimux.models.name_rename_taken', { accounts, name: view.target }),
        };
      }
      case 'empty':
        return { tone: 'warn', text: t('provimux.models.name_empty') };
      default:
        return { tone: 'hint', text: t('provimux.models.name_hint') };
    }
  })();

  // Why the button waits, in a few words beside it.
  const why = props.locked
    ? t('provimux.only_virtual_models.blocked_busy')
    : refused === 'busy' || refused === 'blocked'
      ? t('provimux.only_virtual_models.blocked_busy')
      : state.removing
        ? null
        : view.block === 'name'
          ? t(creating ? 'provimux.models.sheet_why_name' : 'provimux.models.name_empty')
          : view.block === 'models' || (view.block === 'unchanged' && creating)
            ? t('provimux.models.sheet_why_models')
            : view.block === 'conflict'
              ? view.name.kind === 'rename'
                ? t('provimux.models.sheet_why_rename')
                : t('provimux.models.name_conflict')
              : view.block === 'unchanged'
                ? t('provimux.models.sheet_why_unchanged')
                : null;

  const title = creating
    ? t('provimux.models.new_virtual')
    : view.aliased
      ? t('provimux.models.editor_label', { name: request.name })
      : t('provimux.models.add_title', { name: request.name });

  const footer = (
    <div className={styles.foot}>
      {state.removing ? (
        <p className={styles.footLine} data-tone="warn" role="status">
          <IconAlertTriangle size={14} />
          <span>{t('provimux.models.sheet_removing', { name: request.name })}</span>
        </p>
      ) : null}
      {view.dropped.length ? (
        <p className={styles.footLine} data-tone="warn" role="status">
          <IconShield size={14} />
          <span>
            {t('provimux.models.sheet_switch_on')}{' '}
            {t('provimux.only_virtual_models.save_drops', {
              count: view.dropped.length,
              names: view.dropped.join(', '),
            })}
          </span>
        </p>
      ) : onlyVirtual && creating ? (
        <p className={styles.footLine} role="note">
          <IconShield size={14} />
          <span>
            {t('provimux.models.sheet_switch_on')}{' '}
            {view.target
              ? t('provimux.models.sheet_served_named', { name: view.target })
              : t('provimux.models.sheet_served_unnamed')}
          </span>
        </p>
      ) : null}
      {view.blocking.length && !state.removing ? (
        <div className={styles.footLine} data-tone="warn" role="alert">
          <IconAlertTriangle size={14} />
          <div>
            <p>{t('provimux.models.sheet_why_ignored')}</p>
            <ul className={styles.ignored}>
              {view.blocking.map(({ row, entry, issue }) => (
                <li key={row.id}>
                  <span>{sourceName(t, entry)}</span>
                  <code>{row.upstream.trim() || '?'}</code>
                  <span aria-hidden="true">→</span>
                  <code>{row.alias?.trim() || '?'}</code>
                  <span className={styles.ignoredWhy}>
                    {t(
                      issue === 'incomplete'
                        ? 'provimux.models.issue_incomplete'
                        : issue === 'same-as-name'
                          ? 'provimux.models.issue_same_as_name'
                          : 'provimux.models.issue_duplicate',
                      { source: sourceName(t, entry) }
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      <div className={styles.footBar}>
        {!creating && view.aliased ? (
          <button
            type="button"
            className={`${page.ghost} ${styles.footRemove}`}
            data-danger
            aria-pressed={state.removing}
            disabled={busy}
            onClick={() => change((prev) => ({ ...prev, removing: !prev.removing }))}
          >
            {state.removing ? null : <IconX size={13} />}
            {state.removing
              ? t('provimux.models.sheet_remove_undo')
              : t('provimux.models.remove_virtual')}
          </button>
        ) : null}
        <span className={styles.footWhy} role="status">
          {why}
        </span>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void confirmDiscard().then((ok) => (ok ? onClose() : undefined))}
        >
          {t('provimux.models.cancel')}
        </Button>
        <Button
          type="submit"
          form={formId}
          variant={state.removing ? 'danger' : 'primary'}
          loading={busy}
          disabled={!canSave}
        >
          {state.removing
            ? t('provimux.models.sheet_remove')
            : creating
              ? t('provimux.models.sheet_create')
              : t('provimux.models.sheet_save')}
        </Button>
      </div>
    </div>
  );

  return (
    <Sheet
      open={props.open}
      onClose={onClose}
      size="lg"
      title={title}
      description={t('provimux.models.new_virtual_lede')}
      footer={footer}
      closeDisabled={busy}
      confirmClose={confirmDiscard}
      className={styles.sheet}
    >
      <form
        id={formId}
        className={styles.form}
        aria-busy={busy || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        onKeyDown={(event) => {
          // Enter saves from the name field; in the search, or an option's text, it does nothing.
          if (event.key === 'Enter' && event.target !== nameRef.current) {
            const tag = (event.target as HTMLElement).tagName;
            if (tag === 'INPUT') event.preventDefault();
          }
        }}
      >
        <section className={styles.part}>
          <label className={styles.partTitle} htmlFor={nameId}>
            {t('provimux.models.name_label')}
          </label>
          <input
            id={nameId}
            ref={nameRef}
            className={`${page.input} ${styles.name}`}
            value={state.name}
            placeholder={t('provimux.models.name_placeholder')}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            disabled={busy || state.removing || !view.aliased}
            aria-describedby={`${nameId}-says`}
            aria-invalid={feedback.tone === 'warn' || undefined}
            onChange={(event) => change((prev) => ({ ...prev, name: event.target.value }))}
          />
          <p id={`${nameId}-says`} className={styles.says} data-tone={feedback.tone}>
            {feedback.tone === 'ok' ? (
              <IconCheck size={13} />
            ) : feedback.tone === 'warn' ? (
              <IconAlertTriangle size={13} />
            ) : feedback.tone === 'info' ? (
              <IconInfo size={13} />
            ) : null}
            <span>
              {!view.aliased && !creating
                ? t('provimux.models.name_fixed', { name: request.name })
                : feedback.text}
            </span>
          </p>
          {view.keepsName && request.mode === 'edit' ? (
            <p className={styles.says} data-tone="hint">
              <span>{t('provimux.models.rename_keeps', { name: request.name })}</span>
            </p>
          ) : null}
        </section>

        <section className={styles.part} data-removing={state.removing || undefined}>
          <h3 className={styles.partTitle}>
            {t('provimux.models.order_title')}
            {view.order.length ? (
              <span className={page.sectionCount}>
                {view.order.filter((row) => row.line.state !== 'removed').length}
              </span>
            ) : null}
          </h3>
          <OrderList
            rows={view.order}
            name={shownName || t('provimux.models.name_label')}
            routesKnown={props.routesKnown}
            disabled={busy || state.removing}
            options={state.options}
            onTake={(take) => change((prev) => takeOut(prev, take))}
            onPutBack={(rowId) => change((prev) => putBack(prev, rowId))}
            onPriority={(entryId, value) =>
              change((prev) => setSheetPriority(prev, draft, entryId, value))
            }
            onOption={(rowId, patch) => change((prev) => setSheetOption(prev, draft, rowId, patch))}
          />
          <p className={styles.hint}>{t('provimux.models.order_hint')}</p>
          {view.firstRows.length && !state.removing ? (
            <p className={`${shared.note} ${styles.firstRow}`} role="note">
              <IconInfo size={13} />
              <span>
                {t('provimux.models.pick_first_row', {
                  keys: view.firstRows.map((entry) => sourceName(t, entry)).join(', '),
                })}
              </span>
            </p>
          ) : null}
        </section>

        {state.removing ? null : (
          <section className={styles.part}>
            <h3 className={styles.partTitle}>{t('provimux.models.add_models')}</h3>
            <ModelChecklist
              groups={view.groups}
              filter={filter}
              onFilter={setFilter}
              onToggle={(pick) => change((prev) => togglePick(prev, pick))}
              listless={view.listless}
              disabled={busy}
            />
          </section>
        )}
      </form>
    </Sheet>
  );
}
