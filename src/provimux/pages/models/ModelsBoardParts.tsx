import { useId, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconAlertTriangle, IconInfo, IconPlus, IconSearch, IconX } from '@/components/ui/icons';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import type { ProvimuxModelRoutesResponse } from '../../api/types';
import { accountsAddressToAdd } from '../shared/accountsLink';
import type { ModelsView, ViewCounts } from './address';
import {
  ATTENTION_LABELS,
  emptyStateForView,
  otherModelsSlice,
  sectionVisibleCount,
  type BoardViewModel,
  type SelectOption,
} from './boardModel';
import type { NameItem } from './catalog';
import type { ModelsFilter, NameView } from './catalogFilter';
import {
  OnlyVirtualModelsSwitch,
  OnlyVirtualModelsUnread,
  type VirtualModelsState,
} from './OnlyVirtualModels';
import { NotServedRows } from './OnlyVirtualModelsNotServed';
import type { RowMake } from './OnlyVirtualModelsRows';
import type { VirtualChip } from './onlyVirtualModelsSetting';
import type { ServeContext } from './ServeHere';
import type { Attention } from './showViews';
import { ViewEmpty } from './ViewEmpty';
import { ViewTabs } from './ViewTabs';
import shared from '../shared/Shared.module.scss';
import styles from './ModelsPage.module.scss';

/** Loading placeholder shown while a view waits for its initial read. */
export function ModelsBoardWaiting() {
  const { t } = useTranslation();
  return (
    <div className={shared.skeletons} aria-busy="true" aria-label={t('provimux.common.loading')}>
      <Skeleton height={56} />
    </div>
  );
}

/** Empty state shown when no account offers any model yet. */
export function ModelsBoardNoModels({ hasUnread }: { hasUnread: boolean }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      title={hasUnread ? t('provimux.models.empty_title_unread') : t('provimux.models.empty_title')}
      description={t('provimux.models.empty_text')}
      action={
        <div className={styles.emptyLinks}>
          <Link to={accountsAddressToAdd()} className={styles.link}>
            {t('provimux.models.empty_link_accounts')}
          </Link>
        </div>
      }
    />
  );
}

/** Policy bar above the tabs ("Serve only virtual models") and route-availability note/error. */
export function ModelsBoardPolicyBar({
  namesState,
  namesError,
  notServedReading,
  virtualChips,
  onlyVirtual,
  refusedCount,
  routesKnown,
  routesError,
  routes,
  onPreview,
  onReview,
  onShowNotServed,
}: {
  namesState: VirtualModelsState | null;
  namesError: string | null | undefined;
  notServedReading: boolean;
  virtualChips: readonly VirtualChip[];
  onlyVirtual: boolean;
  refusedCount: number;
  routesKnown: boolean | null;
  routesError: string | null;
  routes: ProvimuxModelRoutesResponse | null;
  onPreview: () => void;
  onReview: () => void;
  onShowNotServed: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {namesState ? (
        <OnlyVirtualModelsSwitch
          state={namesState}
          virtualModels={virtualChips}
          refused={onlyVirtual ? refusedCount : 0}
          onPreview={onPreview}
          onReview={onReview}
          onShowNotServed={onShowNotServed}
        />
      ) : namesError ? (
        <OnlyVirtualModelsUnread message={namesError} />
      ) : notServedReading ? (
        // Not answered yet: the line's place, without a word (a gateway without the setting draws none).
        <div aria-busy="true" aria-label={t('provimux.common.loading')}>
          <Skeleton height={46} />
        </div>
      ) : null}

      {routesKnown === false ? (
        <p className={shared.note}>
          <IconInfo size={13} />
          <span>{t('provimux.models.routes_unknown')}</span>
        </p>
      ) : routesError && !routes ? (
        <p className={shared.inlineError} role="alert">
          {t('provimux.models.routes_failed', { message: routesError })}
        </p>
      ) : null}
    </>
  );
}

/** Tabs and shared filter controls (search, "Served by", "Show", clear, and the attention chip). */
export function ModelsBoardToolbar({
  barRef,
  active,
  shown,
  reading,
  narrowed,
  filter,
  providerOptions,
  showOptions,
  attention,
  onView,
  onPatchFilter,
  onClearFilters,
  onToggleAttention,
}: {
  barRef: RefObject<HTMLDivElement | null>;
  active: ModelsView | null;
  shown: ViewCounts;
  reading: boolean;
  narrowed: boolean;
  filter: ModelsFilter;
  providerOptions: readonly SelectOption[];
  showOptions: readonly SelectOption[];
  attention: Attention | null;
  onView: (view: ModelsView) => void;
  onPatchFilter: (patch: Partial<ModelsFilter>) => void;
  onClearFilters: () => void;
  onToggleAttention: (view: NameView) => void;
}) {
  const { t } = useTranslation();
  const showLabelId = useId();
  const showId = useId();

  return (
    <div ref={barRef} className={styles.viewsBar}>
      <ViewTabs
        view={active}
        counts={{
          virtual: reading ? null : shown.virtual,
          provider: reading ? null : shown.provider,
          excluded: shown.excluded,
        }}
        narrowed={narrowed}
        onView={onView}
      />
      <div className={`${shared.toolbar} ${styles.toolbar}`} role="search">
        <label className={shared.search}>
          <IconSearch size={15} className={shared.searchIcon} />
          <input
            type="search"
            value={filter.query}
            placeholder={t('provimux.models.search_placeholder')}
            aria-label={t('provimux.models.search_placeholder')}
            onChange={(event) => onPatchFilter({ query: event.target.value })}
          />
        </label>
        <Select
          value={filter.provider}
          options={providerOptions}
          onChange={(value) => onPatchFilter({ provider: value })}
          ariaLabel={t('provimux.models.provider_label')}
          size="sm"
          fullWidth={false}
          className={shared.providerSelect}
        />
        <div className={styles.show}>
          <span id={showLabelId} className={styles.showLabel}>
            {t('provimux.models.view_label')}
          </span>
          <Select
            id={showId}
            value={filter.view}
            options={showOptions}
            onChange={(value) => onPatchFilter({ view: value as NameView })}
            // Named by its label and by what it shows ("Show, Needs a look (1)"); its list, by the label.
            ariaLabel={t('provimux.models.view_label')}
            ariaLabelledBy={`${showLabelId} ${showId}`}
            size="sm"
            fullWidth={false}
            className={styles.showSelect}
            dropdownClassName={styles.showList}
            dropdownMinWidth={260}
          />
        </div>
        {narrowed ? (
          <button type="button" className={shared.clear} onClick={onClearFilters}>
            <IconX size={12} />
            {t('provimux.common.clear_filters')}
          </button>
        ) : null}
        {attention ? (
          <button
            type="button"
            className={`${shared.chip} ${styles.attention}`}
            data-view={attention.view}
            aria-pressed={filter.view === attention.view}
            title={
              ATTENTION_LABELS[attention.view].title
                ? t(ATTENTION_LABELS[attention.view].title!)
                : undefined
            }
            onClick={() => onToggleAttention(attention.view)}
          >
            <IconAlertTriangle size={13} aria-hidden="true" />
            {t(ATTENTION_LABELS[attention.view].text, { count: attention.count })}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** One titled section of model rows ("Used in 30 days", "Other models", or "Served with them"). */
export function ModelsBoardSection({
  id,
  list,
  ghosts,
  children,
}: {
  id: 'used' | 'rest' | 'copies';
  list: readonly NameItem[];
  ghosts: ReadonlySet<string>;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section className={styles.section} aria-labelledby={`pmx-models-${id}`}>
      <div className={styles.sectionHead}>
        <h2 id={`pmx-models-${id}`} className={styles.sectionTitle}>
          {id === 'copies'
            ? t('provimux.only_virtual_models.section_copies')
            : t(`provimux.models.section_${id}`)}
          <span className={styles.sectionCount}>{sectionVisibleCount(list, ghosts)}</span>
        </h2>
        <p className={styles.sectionHint}>
          {id === 'copies'
            ? t('provimux.only_virtual_models.section_copies_hint')
            : t(`provimux.models.section_${id}_hint`)}
        </p>
      </div>
      {children}
    </section>
  );
}

/** Virtual models tab panel: virtual names and (when only virtual models are served) their copies. */
export function ModelsBoardVirtualView({
  viewModel,
  hasUnread,
  locked,
  busy,
  onlyVirtual,
  namesApply,
  renderCard,
  onView,
  onClearFilters,
  onCreateVirtual,
}: {
  viewModel: BoardViewModel;
  hasUnread: boolean;
  locked: boolean;
  busy: boolean;
  onlyVirtual: boolean;
  namesApply: boolean;
  renderCard: (item: NameItem) => ReactNode;
  onView: (view: ModelsView) => void;
  onClearFilters: () => void;
  onCreateVirtual: () => void;
}) {
  const { t } = useTranslation();
  const empty = emptyStateForView(viewModel, 'virtual');
  const { rows } = viewModel;
  return (
    <>
      {empty.kind === 'no-models' ? <ModelsBoardNoModels hasUnread={hasUnread} /> : null}
      {empty.kind === 'reading' ? <ModelsBoardWaiting /> : null}
      {empty.kind === 'no-match' ? (
        <ViewEmpty view="virtual" state={empty} onView={onView} onClear={onClearFilters} />
      ) : null}
      {empty.kind === 'empty' ? (
        <ViewEmpty
          view="virtual"
          state={empty}
          onView={onView}
          title={t('provimux.models.virtual_none_title')}
          text={
            onlyVirtual
              ? t('provimux.models.virtual_none_text_on')
              : t('provimux.models.virtual_none_text')
          }
          action={
            <Button
              size="sm"
              className={styles.newName}
              onClick={onCreateVirtual}
              disabled={locked}
              aria-haspopup="dialog"
            >
              <IconPlus size={14} />
              {t('provimux.models.new_virtual')}
            </Button>
          }
        />
      ) : null}
      {viewModel.drawn.virtual > 0 ? (
        <div
          className={styles.namesBox}
          data-locked={locked || undefined}
          aria-busy={busy || undefined}
        >
          {rows.virtual.length ? (
            <section className={styles.section} aria-label={t('provimux.models.section_virtual')}>
              <p className={styles.sectionHint}>
                {namesApply
                  ? t('provimux.only_virtual_models.section_virtual_hint')
                  : t('provimux.models.section_virtual_hint')}
              </p>
              <div className={styles.cards}>{rows.virtual.map(renderCard)}</div>
            </section>
          ) : null}
          {rows.copies.length ? (
            <ModelsBoardSection id="copies" list={rows.copies} ghosts={rows.ghosts}>
              <div className={styles.cards}>{rows.copies.map(renderCard)}</div>
            </ModelsBoardSection>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** Provider models tab panel: served cards (used + folded rest) or "Not served" rows when policy is on. */
export function ModelsBoardProviderView({
  viewModel,
  hasUnread,
  locked,
  busy,
  onlyVirtual,
  namesState,
  otherOpen,
  otherLimit,
  rowsOpen,
  makeFromRow,
  serve,
  renderCard,
  onView,
  onClearFilters,
  onSetOtherOpen,
  onShowMoreOther,
}: {
  viewModel: BoardViewModel;
  hasUnread: boolean;
  locked: boolean;
  busy: boolean;
  onlyVirtual: boolean;
  namesState: VirtualModelsState | null;
  otherOpen: boolean;
  otherLimit: number;
  rowsOpen: boolean;
  makeFromRow: RowMake;
  serve: ServeContext | undefined;
  renderCard: (item: NameItem) => ReactNode;
  onView: (view: ModelsView) => void;
  onClearFilters: () => void;
  onSetOtherOpen: (open: boolean) => void;
  onShowMoreOther: () => void;
}) {
  const { t } = useTranslation();
  const empty = emptyStateForView(viewModel, 'provider');
  const { rows } = viewModel;
  const otherSlice = otherModelsSlice(rows.rest, {
    usedCount: rows.used.length,
    narrowed: viewModel.narrowed,
    otherOpen,
    otherLimit,
  });

  return (
    <>
      {empty.kind === 'no-models' ? <ModelsBoardNoModels hasUnread={hasUnread} /> : null}
      {empty.kind === 'reading' ? <ModelsBoardWaiting /> : null}
      {empty.kind === 'no-match' ? (
        <ViewEmpty view="provider" state={empty} onView={onView} onClear={onClearFilters} />
      ) : null}
      {empty.kind === 'empty' ? (
        <ViewEmpty
          view="provider"
          state={empty}
          onView={onView}
          title={t('provimux.models.provider_none_title')}
          text={t('provimux.models.provider_none_text')}
        />
      ) : null}
      {viewModel.drawn.provider > 0 ? (
        <div
          className={styles.namesBox}
          data-locked={locked || undefined}
          aria-busy={busy || undefined}
        >
          {onlyVirtual && namesState ? (
            <NotServedRows
              state={namesState}
              used={rows.notServedUsed}
              rest={rows.notServedRest}
              ghosts={rows.ghosts}
              restOpen={otherOpen}
              onRestOpen={onSetOtherOpen}
              narrowed={viewModel.narrowed}
              make={makeFromRow}
              serve={serve}
              nothingServed={viewModel.nothingServed}
              rowsOpen={rowsOpen}
            />
          ) : (
            <>
              {rows.used.length ? (
                <ModelsBoardSection id="used" list={rows.used} ghosts={rows.ghosts}>
                  <div className={styles.cards}>{rows.used.map(renderCard)}</div>
                </ModelsBoardSection>
              ) : null}
              {rows.rest.length ? (
                <ModelsBoardSection id="rest" list={rows.rest} ghosts={rows.ghosts}>
                  {otherSlice.showOther ? (
                    <>
                      <div className={styles.cards}>{otherSlice.shown.map(renderCard)}</div>
                      {otherSlice.remaining > 0 ? (
                        <button type="button" className={styles.more} onClick={onShowMoreOther}>
                          {t('provimux.models.show_more', {
                            count: otherSlice.nextPageCount,
                            total: otherSlice.remaining,
                          })}
                        </button>
                      ) : null}
                      {otherSlice.canHide ? (
                        <button
                          type="button"
                          className={styles.more}
                          onClick={() => onSetOtherOpen(false)}
                        >
                          {t('provimux.models.other_hide')}
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <button
                      type="button"
                      className={styles.fold}
                      aria-expanded={false}
                      onClick={() => onSetOtherOpen(true)}
                    >
                      <span>{t('provimux.models.other_show', { count: rows.rest.length })}</span>
                      <span className={styles.foldSample}>
                        {rows.rest
                          .slice(0, 6)
                          .map((item) => item.name)
                          .join(', ')}
                        {rows.rest.length > 6 ? ', …' : ''}
                      </span>
                    </button>
                  )}
                </ModelsBoardSection>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </>
  );
}
