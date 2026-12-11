import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { IconAlertTriangle, IconInfo } from '@/components/ui/icons';
import type { ProvimuxRefusedName } from '../../api/types';
import { formatClock, formatExact, formatRelative, timeMs } from '../time';
import { nameKey } from './catalog';
import { offeredSpellingsOf, type OtherItem } from './onlyVirtualModelsAnswer';
import { thinkingBase } from './onlyVirtualModelsSetting';
import type { VirtualModelsState } from './OnlyVirtualModels';
import { OtherRow, Rows, type RowMake } from './OnlyVirtualModelsRows';
import type { ServeContext } from './ServeHere';
import page from './ModelsPage.module.scss';
import styles from './OnlyVirtualModels.module.scss';

// --- what was refused ----------------------------------------------------------------------------------------

/**
 * The models tools asked for and were refused since the switch went on: on top while there are
 * any, each with how often and when last, and Keep. What the 30-day preview could not catch shows here.
 */
export function RefusedStrip({
  state,
  refused,
  make,
}: {
  state: VirtualModelsState;
  refused: readonly ProvimuxRefusedName[];
  /** "Make it a virtual model": the sheet, with the refused name typed. */
  make?: RowMake;
}) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const since = timeMs(state.answer.refused?.since);
  if (!refused.length) return null;
  const others = new Map(state.others.map((item) => [item.key, item]));
  const offered = offeredSpellingsOf(state.answer);
  return (
    <section className={styles.refused} aria-labelledby={titleId}>
      <div className={styles.refusedHead}>
        <IconAlertTriangle size={15} />
        <h2 id={titleId} className={styles.refusedTitle}>
          {t('provimux.only_virtual_models.refused_title', { count: refused.length })}
        </h2>
        {since !== null ? (
          <span className={styles.refusedSince} title={formatExact(since, i18n.language)}>
            {t('provimux.only_virtual_models.refused_since', {
              time: formatClock(since, i18n.language, state.nowMs),
            })}
          </span>
        ) : null}
      </div>
      <p className={styles.refusedText}>{t('provimux.only_virtual_models.refused_text')}</p>
      <ul className={styles.rows} aria-label={t('provimux.only_virtual_models.refused_label')}>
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
    </section>
  );
}

// --- what is not served --------------------------------------------------------------------------------------

/**
 * With the switch on, everything that is not a virtual model: folded, used ones first, each with Keep.
 */
export function NotServedSection({
  state,
  items,
  open,
  onOpen,
  narrowed,
  id,
  make,
  serve,
  count,
}: {
  state: VirtualModelsState;
  /** "Make a virtual model": the sheet, with the row's model ticked. */
  make?: RowMake;
  /** "Serve here": each row opens to its accounts, with a switch for each. */
  serve?: ServeContext;
  /** How many of `items` the gateway holds back now: a row kept in place after its switch is not one. */
  count?: number;
  /** The models to list: filtered by the page's search when it narrows. */
  items: readonly OtherItem[];
  open: boolean;
  onOpen: (open: boolean) => void;
  /** A search or filter narrows the list: shown unfolded. */
  narrowed: boolean;
  id: string;
}) {
  const { t } = useTranslation();
  const used = items.filter((item) => (item.requests ?? 0) > 0).length;
  const shown = open || narrowed;
  return (
    <section id={id} className={styles.notServed} aria-labelledby={`${id}-title`}>
      <div className={page.sectionHead}>
        <h2 id={`${id}-title`} className={page.sectionTitle}>
          {t('provimux.only_virtual_models.section_not_served')}
          <span className={page.sectionCount}>{count ?? items.length}</span>
        </h2>
        <p className={page.sectionHint}>
          {t('provimux.only_virtual_models.section_not_served_hint')}
        </p>
      </div>
      {state.blocked !== null && shown ? (
        <p className={styles.blocked}>
          <IconInfo size={13} />
          <span>{state.blocked}</span>
        </p>
      ) : null}
      {shown ? (
        <>
          <Rows
            items={items}
            state={state}
            label={t('provimux.only_virtual_models.section_not_served')}
            make={make}
            serve={serve}
          />
          {!narrowed ? (
            <button type="button" className={page.more} onClick={() => onOpen(false)}>
              {t('provimux.only_virtual_models.not_served_hide')}
            </button>
          ) : null}
        </>
      ) : (
        <button
          type="button"
          className={page.fold}
          aria-expanded={false}
          onClick={() => onOpen(true)}
        >
          <span>
            {used > 0
              ? t('provimux.only_virtual_models.not_served_show_used', {
                  count: items.length,
                  used: t('provimux.only_virtual_models.used_count', { count: used }),
                })
              : t('provimux.only_virtual_models.not_served_show', { count: items.length })}
          </span>
          <span className={page.foldSample}>
            {items
              .slice(0, 8)
              .map((item) => item.name)
              .join(', ')}
            {items.length > 8 ? ', …' : ''}
          </span>
        </button>
      )}
    </section>
  );
}
