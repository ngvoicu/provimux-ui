import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconAlertTriangle, IconInfo } from '@/components/ui/icons';
import { Sheet } from '@/components/ui/Sheet';
import type { ProvimuxRefusedName } from '../../api/types';
import { formatClock, formatExact, formatRelative, timeMs } from '../time';
import { nameKey } from './catalog';
import { offeredSpellingsOf, type OtherItem } from './onlyVirtualModelsAnswer';
import { keepBody, thinkingBase } from './onlyVirtualModelsSetting';
import type { VirtualModelsState } from './OnlyVirtualModels';
import { OtherRow, Rows, type RowMake } from './OnlyVirtualModelsRows';
import type { ServeContext } from './ServeHere';
import type { NothingServedYet } from './viewRows';
import shared from '../shared/Shared.module.scss';
import page from './ModelsPage.module.scss';
import styles from './OnlyVirtualModels.module.scss';

// --- what was refused ----------------------------------------------------------------------------------------

/**
 * The names tools asked for and were refused since the switch went on, in a sheet opened from the policy
 * line's warning: each with how often and when last, Keep, and "Make it a virtual model". What the 30-day
 * preview could not catch shows here. Keep writes at once and the name leaves the list; when the last one has,
 * the sheet says so and stays until it is closed.
 */
export function RefusedSheet({
  open,
  state,
  refused,
  make,
  onClose,
}: {
  open: boolean;
  state: VirtualModelsState;
  refused: readonly ProvimuxRefusedName[];
  /** "Make it a virtual model": the virtual model sheet, with the refused name typed. */
  make?: RowMake;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const since = timeMs(state.answer.refused?.since);
  const others = new Map(state.others.map((item) => [item.key, item]));
  const offered = offeredSpellingsOf(state.answer);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="lg"
      title={t('provimux.only_virtual_models.refused_label')}
      description={t('provimux.only_virtual_models.refused_text')}
      className={styles.sheet}
    >
      <div className={styles.refused}>
        {refused.length ? (
          <>
            <p className={styles.refusedLead}>
              <IconAlertTriangle size={14} aria-hidden="true" />
              <strong>
                {t('provimux.only_virtual_models.refused_title', { count: refused.length })}
              </strong>
              {since !== null ? (
                <span className={styles.refusedSince} title={formatExact(since, i18n.language)}>
                  {t('provimux.only_virtual_models.refused_since', {
                    time: formatClock(since, i18n.language, state.nowMs),
                  })}
                </span>
              ) : null}
            </p>
            <ul
              className={styles.rows}
              aria-label={t('provimux.only_virtual_models.refused_label')}
            >
              {refused.map((name) => {
                const key = nameKey(name.name);
                const found = offered.get(thinkingBase(key).toLowerCase());
                const item: OtherItem = others.get(key) ?? {
                  key,
                  name: name.name,
                  requests: null,
                  accounts: found?.accounts ?? [],
                  ...(found ? { reaches: [...found.spellings].sort()[0] } : { unoffered: true }),
                };
                const last = timeMs(name.last_at);
                return (
                  <OtherRow
                    key={key}
                    item={{ ...item, name: name.name }}
                    state={state}
                    make={make}
                    use={[
                      t('provimux.only_virtual_models.refused_times', { count: name.requests }),
                      last !== null
                        ? t('provimux.only_virtual_models.refused_last', {
                            time: formatRelative(last, state.nowMs, i18n.language),
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                );
              })}
            </ul>
            {state.answer.refused?.truncated ? (
              <p className={styles.refusedText}>
                {t('provimux.only_virtual_models.refused_truncated')}
              </p>
            ) : null}
          </>
        ) : (
          <p className={styles.groupEmpty} role="status">
            {t('provimux.only_virtual_models.refused_none')}
          </p>
        )}
      </div>
    </Sheet>
  );
}

// --- provider models that are not served ---------------------------------------------------------------------

/** The id of the write that keeps every listed model at once: its button shows it running. */
const KEEP_ALL_ID = 'keep-all|provider';

/**
 * Provider models while only virtual models are served: the view keeps the shape it has when every model is
 * served (the ones used in 30 days, then the others), and each row says "Not served", with Keep and, opened, a
 * "Serve here" switch per account and "Make a virtual model". When "Served by" names an account none of whose models
 * is served yet (a key just added), one line above the rows says why, with one button that keeps them all.
 */
export function NotServedRows({
  state,
  used,
  rest,
  ghosts,
  restOpen,
  onRestOpen,
  narrowed,
  make,
  serve,
  nothingServed,
  rowsOpen,
}: {
  state: VirtualModelsState;
  /** Used in the last 30 days, most used first; then every other model. Filtered by the page. */
  used: readonly OtherItem[];
  rest: readonly OtherItem[];
  /** Rows kept in place after a "Serve here" switch though no account offers them now: not counted. */
  ghosts: ReadonlySet<string>;
  /** "Other models" is unfolded. A search or a filter unfolds it by itself, and so does having no used one. */
  restOpen: boolean;
  onRestOpen: (open: boolean) => void;
  narrowed: boolean;
  /** "Make a virtual model": the sheet, with the row's model ticked. */
  make?: RowMake;
  /** "Serve here": each row opens to its accounts, with a switch for each. */
  serve?: ServeContext;
  /** "Served by" names an account none of whose models is served: what the banner counts and keeps. */
  nothingServed: NothingServedYet | null;
  /** Every row is open unless its chevron was pressed. */
  rowsOpen?: boolean;
}) {
  const { t } = useTranslation();
  const counted = (items: readonly OtherItem[]) =>
    items.filter((item) => !ghosts.has(item.key)).length;
  const statusOf = (item: OtherItem) =>
    ghosts.has(item.key) ? undefined : ('not-served' as const);
  const keepingAll = state.writing === KEEP_ALL_ID;
  const showRest = narrowed || restOpen || used.length === 0;
  return (
    <>
      {nothingServed ? (
        <div className={styles.nothingServed} role="note">
          <IconInfo size={16} />
          <div className={styles.nothingServedBody}>
            <p className={styles.nothingServedTitle}>
              {t('provimux.only_virtual_models.nothing_served_title', {
                count: nothingServed.count,
              })}
            </p>
            <p className={styles.nothingServedText}>
              {t('provimux.only_virtual_models.nothing_served_text')}
            </p>
          </div>
          {nothingServed.keep.length ? (
            <Button
              variant="secondary"
              size="sm"
              className={styles.keepAll}
              loading={keepingAll}
              disabled={state.blocked !== null || (state.busy && !keepingAll)}
              title={state.blocked ?? undefined}
              onClick={() =>
                void state.write({
                  body: keepBody(state.setting, nothingServed.keep),
                  kind: 'keep',
                  names: nothingServed.keep,
                  id: KEEP_ALL_ID,
                })
              }
            >
              {t('provimux.only_virtual_models.keep_all', { count: nothingServed.keep.length })}
            </Button>
          ) : null}
        </div>
      ) : (
        <p className={`${shared.note} ${styles.providerHint}`}>
          <IconInfo size={13} />
          <span>{t('provimux.only_virtual_models.section_not_served_hint')}</span>
        </p>
      )}
      {state.blocked !== null ? (
        <p className={styles.blocked} data-flush>
          <IconInfo size={13} />
          <span>{state.blocked}</span>
        </p>
      ) : null}
      {used.length ? (
        <section className={page.section} aria-labelledby="pmx-models-used">
          <div className={page.sectionHead}>
            <h2 id="pmx-models-used" className={page.sectionTitle}>
              {t('provimux.models.section_used')}
              <span className={page.sectionCount}>{counted(used)}</span>
            </h2>
            <p className={page.sectionHint}>{t('provimux.models.section_used_hint')}</p>
          </div>
          <Rows
            items={used}
            state={state}
            label={t('provimux.models.section_used')}
            make={make}
            serve={serve}
            statusOf={statusOf}
            compact
            open={rowsOpen}
          />
        </section>
      ) : null}
      {rest.length ? (
        <section className={page.section} aria-labelledby="pmx-models-rest">
          <div className={page.sectionHead}>
            <h2 id="pmx-models-rest" className={page.sectionTitle}>
              {t('provimux.models.section_rest')}
              <span className={page.sectionCount}>{counted(rest)}</span>
            </h2>
          </div>
          {showRest ? (
            <>
              <Rows
                items={rest}
                state={state}
                label={t('provimux.models.section_rest')}
                make={make}
                serve={serve}
                statusOf={statusOf}
                compact
                open={rowsOpen}
              />
              {!narrowed && used.length ? (
                <button type="button" className={page.more} onClick={() => onRestOpen(false)}>
                  {t('provimux.models.other_hide')}
                </button>
              ) : null}
            </>
          ) : (
            <button
              type="button"
              className={page.fold}
              aria-expanded={false}
              onClick={() => onRestOpen(true)}
            >
              <span>{t('provimux.models.other_show', { count: rest.length })}</span>
              <span className={page.foldSample}>
                {rest
                  .slice(0, 6)
                  .map((item) => item.name)
                  .join(', ')}
                {rest.length > 6 ? ', …' : ''}
              </span>
            </button>
          )}
        </section>
      ) : null}
    </>
  );
}
