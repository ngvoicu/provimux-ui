import { useId, useMemo, useState } from 'react';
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
 * Who serves a model while it is served (and would, once kept), each kind with its colour and word: a subscription,
 * or an API key, which is paid per token.
 */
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
  return (
    <span className={styles.who}>
      {reaches}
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
  /** The row is open from the start (a test's static render). */
  open?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(initialOpen === true);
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
  return (
    <li className={styles.row} data-two-actions={making ? '' : undefined}>
      <div className={styles.rowText}>
        <span className={styles.rowTitle}>
          {serve && serveRows.length ? (
            <button
              type="button"
              className={serveStyles.opener}
              aria-expanded={open}
              aria-controls={panelId}
              aria-label={t('provimux.models.serve_open_label', { name: item.name })}
              onClick={() => setOpen((shown) => !shown)}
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
            <ServeMark
              lines={serveRows}
              expanded={open}
              controls={panelId}
              onOpen={() => setOpen((shown) => !shown)}
            />
          ) : null}
        </span>
        <Who item={item} />
      </div>
      {making ? (
        <span className={styles.rowActions}>
          {making}
          {keep}
        </span>
      ) : (
        keep
      )}
      {open && serve && serveRows.length ? (
        <ServeHerePanel
          id={panelId}
          name={item.name}
          lines={serveRows}
          serve={serve}
          onPress={() => serve.holdOther(item)}
        />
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
}: {
  items: readonly OtherItem[];
  state: VirtualModelsState;
  label: string;
  make?: RowMake;
  serve?: ServeContext;
  /** The status a row carries, if any (Provider models: "Not served"). */
  statusOf?: (item: OtherItem) => 'not-served' | undefined;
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
