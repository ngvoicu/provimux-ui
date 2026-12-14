import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  IconAlertTriangle,
  IconChevronDown,
  IconPencil,
  IconPlus,
  IconTimer,
  IconX,
} from '@/components/ui/icons';
import { IconLiveLists } from '../../components/ProvimuxIcons';
import type { Exclusion } from '../excluded/exclusions';
import { paysPerToken } from '../keyLists/keyLists';
import type { NameItem, RouteLine } from './catalog';
import { coolingNow } from './catalogFilter';
import type { Commit } from './commit';
import { providerName } from './labels';
import { ExcludedMark, NameDetails, PaidOverlap } from './NameCardParts';
import { Line } from './NameLine';
import { WhoGroups } from './OnlyVirtualModelsRows';
import { Released } from './Released';
import { lineGroups } from './rowGroups';
import {
  ExcludeButton,
  ExcludePlace,
  ServeHerePanel,
  ServeMark,
  type ServeContext,
} from './ServeHere';
import { excludedLines, offersOfHeldLines, offersOfLines, serveLines } from './serveLines';
import { useRowExclude } from './useRowExclude';
import styles from './ModelsPage.module.scss';

export interface NameCardProps {
  id: string;
  item: NameItem;
  /** The exclusions that take this name out somewhere (by its name or a model it sends upstream). */
  excludedIn?: readonly Exclusion[];
  /** Opens Excluded models searched for this name; without it the mark is a plain link. */
  onShowExcluded?: (model: string) => void;
  /** The proxy reports its routes: lines carry an order and a "not served now". */
  routesKnown: boolean;
  offsetMs: number;
  locked: boolean;
  /** "Make a virtual model": the sheet, with this model already ticked. */
  onNewName: (item: NameItem) => void;
  /** "Edit" (a virtual model) or "Add models" (a model's own name): the sheet, on this name. */
  onEdit: (item: NameItem) => void;
  /** The page's one write: an API key's priority is written when its button is pressed. */
  onCommit: Commit;
  /**
   * "Exclude it on this key", for a model a key learned that a subscription also serves: written at once, as
   * Excluded models writes it. Absent: the key cannot take an exclusion here (the button is not offered).
   */
  onExclude?: (line: RouteLine, model: string) => void;
  /** Why an exclusion cannot be written now (edits not saved, a write running); null when it can. */
  excludeBlocked?: string | null;
  /**
   * A provider model: one under its own name, not a virtual model nor a copy served with one (a prefix's). Its
   * row says when the model was released.
   */
  providerModel?: boolean;
  /**
   * "Serve here": the switches of a provider model, one for each account that offers it, shown when the card
   * is open. Given for a provider model only: a virtual model is edited in its sheet.
   */
  serve?: ServeContext;
  /**
   * The row stands among rows that have Exclude and has none of its own (a copy under a prefix, while every
   * model is served): it keeps the button's place, so its requests stand under theirs.
   */
  excludePlace?: boolean;
  /**
   * The row is open unless its chevron was pressed: a view that asks for the rows' insides ("Needs a look"),
   * or a test's static render.
   */
  open?: boolean;
  /**
   * "Stop keeping", for a model kept under its own name (`models.only-virtual-models.keep`): written at once.
   * Absent: the gateway has no such setting, and the button is not offered.
   */
  onUnkeep?: (name: string) => void;
  /** Why the setting cannot be written now; null when it can. */
  keepBlocked?: string | null;
  /** The model is being written (its Keep or Stop keeping). */
  keepWriting?: boolean;
  /** With the switch on, a model that stops being kept is refused at once: the button says so. */
  servedOnlyVirtual?: boolean;
  /**
   * The ids an account registers as this name with a thinking level (`opus(high)`), served through it:
   * not names of their own, so drawn here rather than on cards.
   */
  levels?: readonly string[];
  /**
   * No account registers this spelling, one registers it in another case (`b-coder` for `B-Coder`): a request for
   * it reaches that one through upstream's lower-case lookup and is served.
   */
  reaches?: string;
}

/**
 * One name, as a row of the list. Closed, it is one line: the chevron that opens it, the name with its marks,
 * who serves it, how much it was used, and what acts on the whole row (Edit for a virtual model; Exclude and
 * "Make a virtual model" for a provider model). Open, it shows its routes in the order they are tried, its accounts
 * with their "Serve here" switches, its details, what needs a look, and its other actions. It is edited in the
 * sheet.
 */
export const NameCard = memo(function NameCard(props: NameCardProps) {
  const { t } = useTranslation();
  const { item, locked } = props;
  const groups = useMemo(
    () => lineGroups(item.lines, props.routesKnown),
    [item.lines, props.routesKnown]
  );
  const unserved =
    item.accounts === 0
      ? props.reaches && item.lines.length === 0
        ? t('provimux.only_virtual_models.accounts_reaches', { name: props.reaches })
        : t('provimux.models.accounts_none')
      : null;
  // One account is said by the one group that serves the name; more than one are also counted.
  const meta = [
    item.accounts > 1 ? t('provimux.models.accounts_count', { count: item.accounts }) : null,
    item.requests !== null && item.requests > 0
      ? t('provimux.models.requests', { count: item.requests })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const [toggled, setToggled] = useState<boolean | null>(null);
  const details = toggled ?? props.open === true;
  const bodyId = `${props.id}-body`;
  const { serve } = props;
  const paid = item.paid !== null && paysPerToken(item.paid);
  const learnedLine = item.lines.find((line) => line.learned && line.state !== 'removed');
  // Its accounts, and the places that take it out: read from the configuration, so a line stays after its route
  // has gone.
  const held = serve?.heldCards.get(item.key);
  const serveRows = useMemo(
    () =>
      serve
        ? serveLines({
            name: item.name,
            offers: offersOfLines(item.name, item.lines, serve.entries),
            remembered: held ? offersOfHeldLines(held.name, held.lines, serve.entries) : undefined,
            exclusions: serve.exclusions,
          })
        : [],
    [held, item.lines, item.name, serve]
  );
  const hold = useCallback(() => serve?.holdCard(item), [item, serve]);
  const show = useCallback(() => setToggled(true), []);
  const opener = useRef<HTMLButtonElement>(null);
  const excludeButton = useRef<HTMLButtonElement>(null);
  const exclude = useRowExclude({
    name: item.name,
    requests: item.requests,
    lines: serveRows,
    serve,
    hold,
    show,
    button: excludeButton,
    opener,
  });
  const toggle = () => {
    setToggled(!details);
    exclude.dismiss();
  };

  return (
    <article
      id={props.id}
      className={styles.name}
      data-own={item.virtual || undefined}
      data-problem={item.problems.length > 0 || undefined}
      data-open={details || undefined}
      aria-label={item.name}
    >
      <header className={styles.nameHead} data-action={item.virtual ? 'edit' : 'make'}>
        <button
          type="button"
          ref={opener}
          className={styles.opener}
          aria-expanded={details}
          aria-controls={bodyId}
          aria-label={t('provimux.models.row_open_label', { name: item.name })}
          onClick={toggle}
        >
          <IconChevronDown size={14} />
        </button>
        <div className={styles.nameTitle}>
          <h3 className={styles.nameText}>{item.name}</h3>
          {item.fresh ? (
            <span className={styles.tag} data-tone="new">
              {t('provimux.models.tag_unsaved')}
            </span>
          ) : item.virtual && (item.aliased || !item.kept) ? (
            <span className={styles.tag} data-tone="own">
              {t('provimux.models.tag_virtual')}
            </span>
          ) : null}
          {item.kept && !item.fresh ? (
            <span
              className={styles.tag}
              data-tone="kept"
              title={t('provimux.only_virtual_models.kept_title', { name: item.name })}
            >
              {t('provimux.only_virtual_models.tag_kept')}
            </span>
          ) : null}
          {item.problems.length ? (
            <span className={styles.tag} data-tone="problem">
              <IconAlertTriangle size={12} />
              {t('provimux.models.tag_problem')}
            </span>
          ) : null}
          {serve ? (
            <ServeMark lines={serveRows} expanded={details} controls={bodyId} onOpen={toggle} />
          ) : props.excludedIn?.length ? (
            <ExcludedMark name={item.name} in={props.excludedIn} onShow={props.onShowExcluded} />
          ) : null}
          {paid ? (
            <span
              className={styles.tag}
              data-tone="paid"
              title={t('provimux.models.tag_paid_title')}
            >
              <IconAlertTriangle size={12} />
              {t('provimux.models.tag_paid')}
            </span>
          ) : learnedLine ? (
            // A closed row hides its routes: what a key learned by itself is marked on the row too.
            <span
              className={styles.learned}
              title={t('provimux.models.learned_hint', {
                provider: providerName(t, learnedLine.provider, learnedLine.host),
              })}
            >
              <IconLiveLists size={11} aria-hidden="true" />
              {t('provimux.models.tag_learned')}
            </span>
          ) : null}
          {coolingNow(item) ? (
            <span
              className={styles.tag}
              data-tone="cooling"
              title={t('provimux.models.tag_cooling_title')}
            >
              <IconTimer size={12} />
              {t('provimux.models.view_cooling')}
            </span>
          ) : null}
        </div>
        <div className={styles.nameInfo}>
          {groups.length ? <WhoGroups groups={groups} /> : null}
          {unserved ? <span className={styles.nameNone}>{unserved}</span> : null}
          {meta ? <span className={styles.nameMeta}>{meta}</span> : null}
          {/* A provider model's own date: a virtual model can stand over several models. A held row keeps the
              date it had: the reads drop it with the model's last route. */}
          {props.providerModel ? <Released value={item.released ?? held?.released} /> : null}
        </div>
        <div className={styles.nameActions}>
          {item.virtual ? (
            <button
              type="button"
              className={styles.ghost}
              disabled={locked}
              aria-haspopup="dialog"
              aria-label={t('provimux.models.editor_label', { name: item.name })}
              onClick={() => props.onEdit(item)}
            >
              <IconPencil size={13} />
              {t('provimux.models.edit')}
            </button>
          ) : (
            <>
              {serve?.excludeAll ? (
                <ExcludeButton
                  name={item.name}
                  exclude={exclude}
                  blocked={serve.blocked}
                  buttonRef={excludeButton}
                />
              ) : props.excludePlace ? (
                <ExcludePlace />
              ) : null}
              <button
                type="button"
                className={styles.ghost}
                disabled={locked}
                aria-haspopup="dialog"
                aria-label={t('provimux.models.make_virtual_label', { name: item.name })}
                onClick={() => props.onNewName(item)}
              >
                <IconPlus size={13} />
                {t('provimux.models.make_virtual')}
              </button>
            </>
          )}
        </div>
      </header>

      {details ? (
        <div id={bodyId} className={styles.nameBody}>
          {item.lines.length === 0 ? (
            <p className={styles.noLines}>
              {excludedLines(serveRows).length
                ? t('provimux.models.serve_nowhere')
                : props.reaches
                  ? t('provimux.only_virtual_models.no_account_reaches', { name: props.reaches })
                  : t('provimux.only_virtual_models.no_account')}
            </p>
          ) : null}
          {props.levels?.length ? (
            <p className={styles.noLines}>
              {t('provimux.only_virtual_models.levels', {
                ids: props.levels.join(', '),
                name: item.name,
              })}
            </p>
          ) : null}
          <ol
            className={styles.lines}
            aria-label={t('provimux.models.lines_label', { name: item.name })}
          >
            {item.lines
              .filter((line) => line.poolOf === null)
              .map((line) => (
                <Line
                  key={line.key}
                  line={line}
                  pool={item.lines.filter((mate) => mate.poolOf === line.key)}
                  name={item.name}
                  routesKnown={props.routesKnown}
                  offsetMs={props.offsetMs}
                  locked={locked}
                  onCommit={props.onCommit}
                />
              ))}
          </ol>
          {serve && serveRows.length ? (
            <ServeHerePanel
              name={item.name}
              lines={serveRows}
              serve={serve}
              onPress={hold}
              exclude={exclude}
            />
          ) : null}
          <NameDetails item={item} />

          {paid ? (
            <PaidOverlap
              item={item}
              locked={locked}
              onCommit={props.onCommit}
              onExclude={props.onExclude}
              excludeBlocked={props.excludeBlocked ?? null}
            />
          ) : null}

          {item.problems.includes('mixed') ? (
            <p className={styles.problem}>
              <IconAlertTriangle size={13} />
              <span>
                {t('provimux.models.problem_mixed', {
                  name: item.name,
                  models: [...new Set(item.lines.map((l) => l.upstream))].join(', '),
                })}
              </span>
            </p>
          ) : null}

          {!item.virtual || (item.kept && props.onUnkeep) ? (
            <div className={styles.nameFoot}>
              {!item.virtual ? (
                <button
                  type="button"
                  className={styles.ghost}
                  data-tone="action"
                  disabled={locked}
                  aria-haspopup="dialog"
                  aria-label={t('provimux.models.add_title', { name: item.name })}
                  onClick={() => props.onEdit(item)}
                >
                  <IconPencil size={13} />
                  {t('provimux.models.add_under_name')}
                </button>
              ) : null}
              {item.kept && props.onUnkeep ? (
                <button
                  type="button"
                  className={styles.ghost}
                  data-danger
                  disabled={props.keepBlocked != null || props.keepWriting}
                  aria-busy={props.keepWriting || undefined}
                  aria-label={t('provimux.only_virtual_models.unkeep_label', { name: item.name })}
                  title={
                    props.keepBlocked ??
                    t(
                      props.servedOnlyVirtual
                        ? 'provimux.only_virtual_models.unkeep_title_on'
                        : 'provimux.only_virtual_models.unkeep_title',
                      { name: item.name }
                    )
                  }
                  onClick={() => props.onUnkeep!(item.name)}
                >
                  <IconX size={13} />
                  {t('provimux.only_virtual_models.unkeep')}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
});
