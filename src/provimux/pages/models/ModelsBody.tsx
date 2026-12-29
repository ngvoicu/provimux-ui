import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconAlertTriangle, IconInfo } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/Skeleton';
import type { ProvimuxModelListsResponse, ProvimuxModelRoutesResponse } from '../../api/types';
import { LostEdits } from '../aliases/LostEdits';
import { canEdit, isDirty, type PageState } from '../aliases/pageLogic';
import type { AliasDraft } from '../aliases/types';
import type { DevinCooling } from '../modelRoutes/useDevinCooling';
import type { ExclusionsWritten } from '../excluded/exclusionsApi';
import type { ExclusionWriteRequest } from '../excluded/ExcludedView';
import type { ModelsView } from './address';
import type { ModelDetail } from './catalog';
import type { ModelsFilter } from './catalogFilter';
import type { Commit } from './commit';
import { ModelsBoard, type BoardNames } from './ModelsBoard';
import type { ExcludeAllRequest } from './serveLines';
import shared from '../shared/Shared.module.scss';
import styles from './ModelsPage.module.scss';

export interface ModelsBodyProps {
  /**
   * Which of the three views is shown. Not given (or null): the page has not chosen yet, and the body shows the
   * view its address lands on (`landing`; Provider models for a bare address), then says so through `onView`.
   */
  tab?: ModelsView | null;
  /** The address the page opened with: a link without a view lands on the view that holds its results. */
  landing?: URLSearchParams;
  /** The view changes: by a press, or once, when a link's results are known. `model`: Excluded, searched for it. */
  onView?: (view: ModelsView, change: { by: 'user' | 'landing'; model?: string }) => void;
  /** The exclusion being written: its id, or 'new'. */
  writing?: string | null;
  /** OpenAI-compatible entries have exclusions of their own (a server with self-refreshing key lists). */
  compatibleExclusions?: boolean;
  onWriteExclusion?: (request: ExclusionWriteRequest, writing: string) => Promise<boolean>;
  onWriteExclusions?: (request: ExcludeAllRequest, writing: string) => Promise<ExclusionsWritten>;
  page: PageState;
  routes: ProvimuxModelRoutesResponse | null;
  /** true: the proxy reports its routes; false: it has no such endpoint; null: not answered yet. */
  routesKnown: boolean | null;
  routesError: string | null;
  routesOffsetMs: number;
  lists: ProvimuxModelListsResponse | null;
  /** `lists` is an earlier answer: the latest read of the lists failed. Nothing is decided from it. */
  listsStale?: boolean;
  /** The model lists have not answered yet: what a key learned is not known. */
  listsReading?: boolean;
  usage: Record<string, number> | null;
  /** Per login, its models with where their limits come from. */
  details?: Record<string, Record<string, ModelDetail>>;
  nowMs: number;
  filter: ModelsFilter;
  onFilter: (next: ModelsFilter) => void;
  /** The page's one write of names and priorities: sent when a button is pressed. */
  onCommit: Commit;
  /** The virtual model sheet holds edits (or no longer does). */
  onSheetDirty?: (dirty: boolean) => void;
  /** "Exclude a model" holds a model typed or a place chosen (or no longer does). */
  onExcludeDirty?: (dirty: boolean) => void;
  devin: DevinCooling;
  onRoutesChanged: () => void;
  onSetLiveLists?: (next: boolean) => void;
  /**
   * Devin's quota pause, written by the page as live lists are: it holds the write lock until the configuration
   * read after it has started (the tag moved), even once the settings sheet is closed.
   */
  onSetDevin?: (next: boolean) => void;
  /** The load error's retry. */
  onRetry: () => void;
  onDismiss: (key: number) => void;
  /** "Serve only virtual models"; absent where the gateway has no such setting. */
  names?: BoardNames;
  /**
   * The last draft the page held: drawn, locked, while the read after a save or a write runs, so the panel stays
   * in place instead of giving way to the skeleton for the moment the read takes.
   */
  held?: AliasDraft | null;
  /** The settings sheet is open: the header's "Settings", or a link that names it (`?settings=lists`). */
  settings?: boolean;
  onSettings?: (open: boolean) => void;
  /** How many times the header's "New virtual model" was pressed: each press opens the sheet. */
  createAsked?: number;
  /** The preview or the refused names, open from the start (a test's static render). */
  policySheet?: 'preview' | 'refused';
  /** Every row is open from the start (a test's static render of what an open row holds). */
  rowsOpen?: boolean;
}

/**
 * What the page shows below its header, always in this order (aliases-page.md 3.6): the edits not
 * confirmed saved, in every phase; while a read is held, the line that the page cannot save and the line
 * naming what it cannot read; then the skeleton, the load error with its retry, or the board with its three
 * views and its sheets (the header's "Settings" and "New virtual model" open theirs through it). Plain values
 * only, so it renders in a test without a request.
 */
export function ModelsBody(props: ModelsBodyProps) {
  const { t } = useTranslation();
  const { page, onRetry, onDismiss } = props;
  // A save drops the page's draft (it carries nothing, aliases-page.md 3.6); until the read after it answers, the
  // panel shows the draft it had, locked.
  const draft = page.draft ?? (page.reading ? (props.held ?? null) : null);
  return (
    <>
      <LostEdits notices={page.lost} onDismiss={onDismiss} />

      {draft && draft.base.etag === null ? (
        <p className={styles.cannotSave} role="note">
          <IconAlertTriangle size={14} />
          <span>{t('provimux.aliases.cannot_save')}</span>
        </p>
      ) : null}
      {draft ? <UnreadLine paths={draft.base.unread} /> : null}

      {draft === null ? (
        page.loadError !== null && !page.reading ? (
          <EmptyState
            title={t('provimux.aliases.load_failed')}
            description={page.loadError}
            action={
              <Button variant="secondary" onClick={onRetry}>
                {t('provimux.common.retry')}
              </Button>
            }
          />
        ) : (
          <div
            className={shared.skeletons}
            aria-busy="true"
            aria-label={t('provimux.common.loading')}
          >
            <Skeleton height={44} />
            <Skeleton height={140} />
            <Skeleton height={320} />
          </div>
        )
      ) : (
        <>
          {page.reading ? (
            <p className={styles.reading} role="status">
              <span className={styles.readingDot} aria-hidden="true" />
              <span>{t('provimux.aliases.reading')}</span>
            </p>
          ) : page.loadError !== null ? (
            <p className={shared.inlineError} role="alert">
              {t('provimux.aliases.reload_failed', { message: page.loadError })}
            </p>
          ) : null}
          <ModelsBoard
            draft={draft}
            locked={!canEdit(page)}
            busy={page.reading || page.saving}
            view={props.tab ?? null}
            landing={props.landing}
            onView={props.onView}
            routes={props.routes}
            routesKnown={props.routesKnown}
            routesError={props.routesError}
            routesOffsetMs={props.routesOffsetMs}
            lists={props.lists}
            listsStale={props.listsStale}
            listsReading={props.listsReading}
            usage={props.usage}
            details={props.details}
            nowMs={props.nowMs}
            filter={props.filter}
            onFilter={props.onFilter}
            onCommit={props.onCommit}
            onSheetDirty={props.onSheetDirty}
            onExcludeDirty={props.onExcludeDirty}
            devin={props.devin}
            onRoutesChanged={props.onRoutesChanged}
            onSetLiveLists={props.onSetLiveLists}
            onSetDevin={props.onSetDevin}
            compatibleExclusions={props.compatibleExclusions === true}
            dirty={isDirty(page)}
            writing={props.writing ?? null}
            onWriteExclusion={props.onWriteExclusion}
            onWriteExclusions={props.onWriteExclusions}
            names={props.names}
            settings={props.settings}
            onSettings={props.onSettings}
            createAsked={props.createAsked}
            policySheet={props.policySheet}
            rowsOpen={props.rowsOpen}
          />
        </>
      )}
    </>
  );
}

/** How many unread paths the line names before "N more". */
const UNREAD_SHOWN = 3;

/** aliases-page.md 2.5: the parts of the file the page cannot read, in one line; the file keeps them. */
function UnreadLine({ paths }: { paths: readonly string[] }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  if (!paths.length) return null;
  const shown = all ? paths : paths.slice(0, UNREAD_SHOWN);
  const more = paths.length - shown.length;
  return (
    <p className={`${shared.note} ${styles.unread}`}>
      <IconInfo size={13} />
      <span>
        {t('provimux.aliases.unread_line', { count: paths.length })}{' '}
        {shown.map((path, index) => (
          <Fragment key={path}>
            {index ? ', ' : null}
            <code className={styles.unreadPath}>{path}</code>
          </Fragment>
        ))}
        {more > 0 || all ? (
          <>
            {' '}
            <button
              type="button"
              className={styles.textButton}
              aria-expanded={all}
              onClick={() => setAll((prev) => !prev)}
            >
              {all
                ? t('provimux.aliases.unread_fewer')
                : t('provimux.aliases.unread_more', { count: more })}
            </button>
          </>
        ) : null}
      </span>
    </p>
  );
}
