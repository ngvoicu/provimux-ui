import { useId, useMemo, useState, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconChevronDown } from '@/components/ui/icons';
import { getTypeLabel } from '@/features/authFiles/constants';
import { compatibleEntryOf, isOpenRouterHost } from '../modelRoutes/logic';
import { accountGroups, type AccountGroup, type OtherItem } from './onlyVirtualModelsAnswer';
import { keepBody } from './onlyVirtualModelsSetting';
import { providerName } from './labels';
import type { VirtualModelsState } from './OnlyVirtualModels';
import { Released } from './Released';
import { ServeHerePanel, ServeMark, type ServeContext } from './ServeHere';
import { offersOfAccounts, serveLines } from './serveLines';
import page from './ModelsPage.module.scss';
import styles from './OnlyVirtualModels.module.scss';
import serveStyles from './ServeHere.module.scss';

/** How many rows of a long list are drawn at once; the rest on "Show more". */
const ROWS_PAGE = 60;

// --- who serves a name ------------------------------------------------------------------------------------

function groupLabel(t: TFunction, group: AccountGroup): string {
  const named = isOpenRouterHost(group.host) || compatibleEntryOf(group.provider) !== null;
  const name =
    group.access === 'sub'
      ? t('provimux.models.source_login', { name: getTypeLabel(t, group.provider) })
      : group.access === 'api' && !named
        ? t('provimux.models.source_key', { name: providerName(t, group.provider, group.host) })
        : providerName(t, group.provider, group.host);
  return group.count > 1
    ? t('provimux.only_virtual_models.who_times', { name, count: group.count })
    : name;
}

/**
 * Accounts by service and kind, each kind with its colour and word: a subscription, or an API key, which is paid
 * per token. What a row says of who serves its model, on Virtual models and Provider models alike.
 */
export function WhoGroups({
  groups,
  lead,
}: {
  groups: readonly AccountGroup[];
  /** Said before the accounts (a spelling that reaches another one). */
  lead?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <span className={styles.who}>
      {lead}
      <span className="visually-hidden">{t('provimux.only_virtual_models.who_label')}</span>
      {groups.map((group) => (
        <span
          key={`${group.access}|${group.provider}|${group.host ?? ''}`}
          className={styles.whoItem}
          data-access={group.access}
        >
          <span className={styles.whoDot} aria-hidden="true" />
          {groupLabel(t, group)}
          {group.access === 'api' ? (
            <span className={styles.whoPaid}>{t('provimux.only_virtual_models.paid')}</span>
          ) : null}
        </span>
      ))}
    </span>
  );
}

/** Who serves a model while it is served (and would, once kept). */
export function Who({ item }: { item: OtherItem }) {
  const { t } = useTranslation();
  if (item.unoffered) {
    return (
      <span className={styles.whoNone}>{t('provimux.only_virtual_models.who_unoffered')}</span>
    );
  }
  const groups = accountGroups(item.accounts);
  const reaches = item.reaches ? (
    <span className={styles.whoNone}>
      {t('provimux.only_virtual_models.who_reaches', { name: item.reaches })}
    </span>
  ) : null;
  if (!groups.length) {
    return (
      reaches ?? (
        <span className={styles.whoNone}>{t('provimux.only_virtual_models.who_none')}</span>
      )
    );
  }
  return <WhoGroups groups={groups} lead={reaches} />;
}

/** What a row offers beside Keep: the virtual model sheet, started from its model or its name. */
export interface RowMake {
  /** 'model': the model is ticked in the sheet; 'name': the name is typed in it (a name tools were refused). */
  from: 'model' | 'name';
  open: (item: OtherItem) => void;
  /** Why the sheet cannot be opened now; null when it can. */
  blocked: string | null;
}

/** A model that is not a virtual model, with Keep: the preview's, "Not served"'s and the refused strip's row. */
export function OtherRow({
  item,
  state,
  use,
  make,
  serve,
  status,
  open: initialOpen,
  compact,
}: {
  item: OtherItem;
  state: VirtualModelsState;
  /** What the row says of its use: requests in 30 days, or times refused. */
  use: string | null;
  /**
   * The row says where the model stands: "Not served", in Provider models while only virtual models are
   * served. Absent in the preview and for a refused name, whose lists say it themselves.
   */
  status?: 'not-served';
  /** "Make a virtual model"; absent in the preview. */
  make?: RowMake;
  /**
   * "Serve here": the row opens to its accounts, each with its switch. "Not served" only; absent in the preview
   * and for a refused name.
   */
  serve?: ServeContext;
  /**
   * The row is open unless its chevron was pressed: a view that asks for the rows' insides, or a test's static
   * render.
   */
  open?: boolean;
  /**
   * A row of the page's list: closed, it has its chevron and one action (Keep); "Make a virtual model" is in
   * the open row, with the accounts. Without it (the preview's and the refused names' sheets) the row does not
   * open and its actions stand side by side.
   */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? initialOpen === true;
  const toggle = () => setToggled(!open);
  const panelId = useId();
  // The accounts that would serve it, and the places that take it out (they are no account of the row any more).
  const held = serve?.heldOthers.get(item.key);
  const serveRows = useMemo(
    () =>
      serve && !item.unoffered
        ? serveLines({
            name: item.name,
            offers: offersOfAccounts(item.name, item.accounts, serve.entries),
            remembered: held
              ? offersOfAccounts(held.name, held.accounts, serve.entries)
              : undefined,
            exclusions: serve.exclusions,
          })
        : [],
    [held, item.accounts, item.name, item.unoffered, serve]
  );
  const id = `keep|${item.key}`;
  const busy = state.writing === id;
  const keep = item.unoffered ? null : (
    <Button
      variant="secondary"
      size="sm"
      className={styles.keep}
      loading={busy}
      disabled={state.blocked !== null || (state.busy && !busy)}
      title={state.blocked ?? t('provimux.only_virtual_models.keep_title', { name: item.name })}
      aria-label={t('provimux.only_virtual_models.keep_label', { name: item.name })}
      onClick={() =>
        void state.write({
          body: keepBody(state.setting, [item.name]),
          kind: 'keep',
          names: [item.name],
          id,
        })
      }
    >
      {t('provimux.only_virtual_models.keep')}
    </Button>
  );
  // A name no account offers has no model to tick: only its name can start a virtual model.
  const making =
    make && (make.from === 'name' || !item.unoffered) ? (
      <button
        type="button"
        className={`${page.ghost} ${styles.make}`}
        disabled={make.blocked !== null}
        title={make.blocked ?? undefined}
        aria-haspopup="dialog"
        aria-label={t(
          make.from === 'name'
            ? 'provimux.models.make_virtual_named_label'
            : 'provimux.models.make_virtual_label',
          { name: item.name }
        )}
        onClick={() => make.open(item)}
      >
        {t(
          make.from === 'name'
            ? 'provimux.models.make_virtual_named'
            : 'provimux.models.make_virtual'
        )}
      </button>
    ) : null;
  // A row of the list opens whenever it has something inside: its accounts, or "Make a virtual model".
  const opens = compact ? serveRows.length > 0 || making !== null : serve && serveRows.length > 0;
  const beside = compact ? null : making;
  return (
    <li
      className={styles.row}
      data-two-actions={beside ? '' : undefined}
      data-open={(opens && open) || undefined}
    >
      <div className={styles.rowText}>
        <span className={styles.rowTitle}>
          {opens ? (
            <button
              type="button"
              className={serveStyles.opener}
              aria-expanded={open}
              aria-controls={panelId}
              aria-label={t('provimux.models.serve_open_label', { name: item.name })}
              onClick={toggle}
            >
              <IconChevronDown size={14} />
            </button>
          ) : null}
          <code className={styles.rowName}>{item.name}</code>
          {status === 'not-served' ? (
            <span className={`${page.tag} ${styles.rowStatus}`}>
              {t('provimux.only_virtual_models.section_not_served')}
            </span>
          ) : null}
          {use ? <span className={styles.rowUse}>{use}</span> : null}
          {serve ? (
            <ServeMark lines={serveRows} expanded={open} controls={panelId} onOpen={toggle} />
          ) : null}
        </span>
        <Who item={item} />
        {compact ? <Released value={item.released} /> : null}
      </div>
      {beside ? (
        <span className={styles.rowActions}>
          {beside}
          {keep}
        </span>
      ) : (
        keep
      )}
      {opens && open ? (
        <div id={panelId} className={styles.rowBody}>
          {serve && serveRows.length ? (
            <ServeHerePanel
              name={item.name}
              lines={serveRows}
              serve={serve}
              onPress={() => serve.holdOther(item)}
            />
          ) : null}
          {compact && making ? <div className={styles.rowFoot}>{making}</div> : null}
        </div>
      ) : null}
    </li>
  );
}

/** A long list of rows: drawn a page at a time. */
export function Rows({
  items,
  state,
  label,
  make,
  serve,
  statusOf,
  compact,
  open,
}: {
  items: readonly OtherItem[];
  state: VirtualModelsState;
  label: string;
  make?: RowMake;
  serve?: ServeContext;
  /** The status a row carries, if any (Provider models: "Not served"). */
  statusOf?: (item: OtherItem) => 'not-served' | undefined;
  /** Rows of the page's list: one action closed, the rest in the open row. */
  compact?: boolean;
  /** Every row is open unless its chevron was pressed. */
  open?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [limit, setLimit] = useState(ROWS_PAGE);
  const shown = items.slice(0, limit);
  return (
    <>
      <ul className={styles.rows} aria-label={label}>
        {shown.map((item) => (
          <OtherRow
            key={item.key}
            item={item}
            state={state}
            make={make}
            serve={serve}
            status={statusOf?.(item)}
            compact={compact}
            open={open}
            use={
              item.requests
                ? t('provimux.only_virtual_models.requests', {
                    count: item.requests,
                    formatted: item.requests.toLocaleString(i18n.language),
                  })
                : null
            }
          />
        ))}
      </ul>
      {items.length > shown.length ? (
        <button type="button" className={page.more} onClick={() => setLimit((n) => n + ROWS_PAGE)}>
          {t('provimux.models.show_more', {
            count: Math.min(ROWS_PAGE, items.length - shown.length),
            total: items.length - shown.length,
          })}
        </button>
      ) : null}
    </>
  );
}
