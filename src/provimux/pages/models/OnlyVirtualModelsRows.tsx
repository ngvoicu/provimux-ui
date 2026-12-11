import { useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { getTypeLabel } from '@/features/authFiles/constants';
import { compatibleEntryOf, isOpenRouterHost } from '../modelRoutes/logic';
import { accountGroups, type AccountGroup, type OtherItem } from './onlyVirtualModelsAnswer';
import { keepBody } from './onlyVirtualModelsSetting';
import { providerName } from './labels';
import type { VirtualModelsState } from './OnlyVirtualModels';
import page from './ModelsPage.module.scss';
import styles from './OnlyVirtualModels.module.scss';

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
}: {
  item: OtherItem;
  state: VirtualModelsState;
  /** What the row says of its use: requests in 30 days, or times refused. */
  use: string | null;
  /** "Make a virtual model"; absent in the preview. */
  make?: RowMake;
}) {
  const { t } = useTranslation();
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
    <li className={styles.row}>
      <div className={styles.rowText}>
        <span className={styles.rowTitle}>
          <code className={styles.rowName}>{item.name}</code>
          {use ? <span className={styles.rowUse}>{use}</span> : null}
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
    </li>
  );
}

/** A long list of rows: drawn a page at a time. */
export function Rows({
  items,
  state,
  label,
  make,
}: {
  items: readonly OtherItem[];
  state: VirtualModelsState;
  label: string;
  make?: RowMake;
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
