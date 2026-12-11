import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IconAlertTriangle, IconInfo, IconLock, IconSearch, IconX } from '@/components/ui/icons';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import type { AliasRow, KeyEntry } from '../aliases/types';
import { AccessBadge } from '../shared/AccessBadge';
import { ProviderPill } from '../shared/ProviderPill';
import { ACCOUNTS_PATH, accountsAddressOfLogin } from '../shared/accountsLink';
import { BLOCKED_TEXT, lineSentence, sourceName } from './labels';
import {
  filterGroups,
  shownPicks,
  type MemberLock,
  type OrderRow,
  type PickFilter,
  type PickGroup,
  type PickItem,
  type PickKind,
  type RowOptions,
} from './sheetForm';
import shared from '../shared/Shared.module.scss';
import page from './ModelsPage.module.scss';
import styles from './VirtualModelSheet.module.scss';

const LOCK_TEXT: Record<MemberLock, { text: string; hint: string }> = {
  'built-in': {
    text: 'provimux.models.member_built_in',
    hint: 'provimux.models.built_in_hint',
  },
  listed: {
    text: 'provimux.models.member_listed',
    hint: 'provimux.models.member_listed_hint',
  },
  unread: {
    text: 'provimux.models.member_unread',
    hint: 'provimux.models.member_unread_hint',
  },
};

// --- the order ------------------------------------------------------------------------------------------------

/** A member's three options: its own name too, what replies say, the name shown in lists. */
function MemberOptions({
  row,
  name,
  held,
  onChange,
}: {
  row: AliasRow;
  name: string;
  /** What the sheet changed of them. */
  held: RowOptions | undefined;
  onChange: (patch: RowOptions) => void;
}) {
  const { t } = useTranslation();
  const login = row.store === 'login';
  const model = row.upstream.trim();
  return (
    <div className={page.options}>
      {login ? (
        <label className={page.option}>
          <input
            type="checkbox"
            checked={held?.fork ?? row.fork === true}
            onChange={(event) => onChange({ fork: event.target.checked })}
          />
          <span>{t('provimux.models.option_fork', { model })}</span>
        </label>
      ) : null}
      <label className={page.option}>
        <input
          type="checkbox"
          checked={held?.forceMapping ?? row.forceMapping === true}
          onChange={(event) => onChange({ forceMapping: event.target.checked })}
        />
        <span>{t('provimux.models.option_force', { name, model })}</span>
      </label>
      {login ? (
        <label className={page.optionText}>
          <span>{t('provimux.models.option_display')}</span>
          <input
            className={page.input}
            value={held?.displayName ?? row.displayName ?? ''}
            placeholder={t('provimux.models.option_display_placeholder')}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => onChange({ displayName: event.target.value })}
          />
        </label>
      ) : null}
    </div>
  );
}

/** An API key's priority, changed with two buttons; the order sorts again at once. */
function PriorityStepper({
  row,
  account,
  disabled,
  onPriority,
}: {
  row: OrderRow;
  account: string;
  disabled: boolean;
  onPriority: (entryId: string, value: number) => void;
}) {
  const { t } = useTranslation();
  const { line } = row;
  const value = line.priority ?? 0;
  return (
    <span
      className={styles.stepper}
      data-edited={line.priorityEdited || undefined}
      title={t('provimux.models.priority_key_hint')}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={t('provimux.models.priority_lower', { account })}
        onClick={() => onPriority(line.entryId!, value - 1)}
      >
        −
      </button>
      <span className={styles.stepperValue}>{t('provimux.models.priority', { value })}</span>
      <button
        type="button"
        disabled={disabled}
        aria-label={t('provimux.models.priority_raise', { account })}
        onClick={() => onPriority(line.entryId!, value + 1)}
      >
        +
      </button>
    </span>
  );
}

/**
 * The routes that answer the name, in the order Provimux tries them: rank, subscription or API key, the
 * account, and the model it sends. An API key's priority is changed here; a subscription's on Accounts. There
 * is no handle to drag: the order is each account's priority.
 */
export function OrderList({
  rows,
  name,
  routesKnown,
  disabled,
  options,
  onTake,
  onPutBack,
  onPriority,
  onOption,
}: {
  rows: readonly OrderRow[];
  /** The name as shown in labels. */
  name: string;
  routesKnown: boolean;
  disabled: boolean;
  options: Readonly<Record<string, RowOptions>>;
  onTake: (take: NonNullable<OrderRow['take']>) => void;
  onPutBack: (rowId: string) => void;
  onPriority: (entryId: string, value: number) => void;
  onOption: (rowId: string, patch: RowOptions) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length) {
    return <p className={styles.orderEmpty}>{t('provimux.models.picked_none')}</p>;
  }
  return (
    <ol className={styles.order} aria-label={t('provimux.models.lines_label', { name })}>
      {rows.map((row) => {
        const { line } = row;
        const gone = line.state === 'removed';
        const account =
          row.logins > 1
            ? t('provimux.models.accounts_count', { count: row.logins })
            : (line.account ?? '');
        const rankTitle =
          line.rank === null
            ? gone
              ? undefined
              : routesKnown || line.priority !== null
                ? t('provimux.models.rank_none')
                : t('provimux.models.rank_unknown')
            : line.sharesRank
              ? t('provimux.models.rank_shared', { rank: line.rank })
              : t('provimux.models.rank', { rank: line.rank });
        const sentence = lineSentence(t, line, routesKnown);
        const lock = row.lock ? LOCK_TEXT[row.lock] : null;
        const shown = open === line.key && row.row !== null;
        return (
          <li
            key={line.key}
            className={styles.orderRow}
            data-state={line.state}
            data-mate={row.mate || undefined}
            data-issue={line.issue ? 'warn' : undefined}
          >
            {row.mate ? (
              // Another model of the route above: the entry takes turns between them.
              <div className={`${styles.orderMain} ${styles.orderMate}`}>
                <span className={page.poolOr} title={t('provimux.models.several_hint')}>
                  {t('provimux.models.several_or')}
                </span>
                <span className={page.sends}>
                  <span aria-hidden="true">→</span>
                  <span className="visually-hidden">{t('provimux.models.sends')}</span>
                  <code>{line.upstream}</code>
                </span>
              </div>
            ) : (
              <div className={styles.orderMain}>
                <span
                  className={page.rank}
                  data-shared={line.sharesRank || undefined}
                  data-tried={line.rank !== null || undefined}
                  title={rankTitle}
                  aria-label={rankTitle}
                >
                  {line.rank ?? '–'}
                </span>
                <AccessBadge access={line.access} kind={null} />
                <ProviderPill provider={line.provider} host={line.host} />
                {account ? <span className={page.account}>{account}</span> : null}
                <span className={page.sends}>
                  <span aria-hidden="true">→</span>
                  <span className="visually-hidden">{t('provimux.models.sends')}</span>
                  <code>{line.upstream}</code>
                </span>
                {line.access === 'api' ? (
                  <span className={styles.paid}>{t('provimux.only_virtual_models.paid')}</span>
                ) : null}
              </div>
            )}
            <div className={styles.orderEnd}>
              {gone || row.mate ? null : line.access === 'api' && line.entryId !== null ? (
                <PriorityStepper
                  row={row}
                  account={account || line.upstream}
                  disabled={disabled}
                  onPriority={onPriority}
                />
              ) : line.access === 'sub' ? (
                <Link
                  to={line.loginFile ? accountsAddressOfLogin(line.loginFile) : ACCOUNTS_PATH}
                  className={styles.priorityLink}
                  title={t('provimux.models.priority_login_title')}
                >
                  {line.priority === null
                    ? t('provimux.models.priority_per_login')
                    : t('provimux.models.priority', { value: line.priority })}
                </Link>
              ) : null}
              {row.row ? (
                <button
                  type="button"
                  className={page.ghost}
                  aria-expanded={shown}
                  disabled={disabled}
                  onClick={() => setOpen(shown ? null : line.key)}
                >
                  {t('provimux.models.options')}
                </button>
              ) : null}
              {row.putBack ? (
                <>
                  <span className={page.tag} data-tone="removed">
                    {t('provimux.models.tag_removed')}
                  </span>
                  <button
                    type="button"
                    className={page.ghost}
                    disabled={disabled}
                    aria-label={t('provimux.models.member_put_back_label', {
                      model: line.upstream,
                      name,
                    })}
                    onClick={() => onPutBack(row.putBack!)}
                  >
                    {t('provimux.models.member_put_back')}
                  </button>
                </>
              ) : gone ? (
                <span className={page.tag} data-tone="removed">
                  {t('provimux.models.tag_removed')}
                </span>
              ) : row.take ? (
                <button
                  type="button"
                  className={`${page.ghost} ${styles.take}`}
                  data-danger
                  disabled={disabled}
                  aria-label={t('provimux.models.member_remove_label', {
                    model: line.upstream,
                    name,
                  })}
                  title={t('provimux.models.member_remove_label', {
                    model: line.upstream,
                    name,
                  })}
                  onClick={() => onTake(row.take!)}
                >
                  <IconX size={14} />
                </button>
              ) : lock ? (
                <span className={styles.lock} title={t(lock.hint)}>
                  <IconLock size={12} />
                  {t(lock.text)}
                </span>
              ) : null}
            </div>
            {sentence ? (
              <p
                className={page.lineSentence}
                data-tone={line.issue || line.off ? 'warn' : undefined}
              >
                {line.issue ? <IconAlertTriangle size={12} /> : null}
                <span>{sentence}</span>
              </p>
            ) : null}
            {shown ? (
              <MemberOptions
                row={row.row!}
                name={name}
                held={options[row.row!.id]}
                onChange={(patch) => onOption(row.row!.id, patch)}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

// --- the models ------------------------------------------------------------------------------------------------

/** How many of an account's models are listed before "Show more"; the ticked ones always are. */
const GROUP_PAGE = 6;
/** Under a search, how many matches an account lists at once. */
const SEARCH_PAGE = 24;

const KINDS: Array<{ value: PickKind; label: string }> = [
  { value: 'all', label: 'provimux.models.view_all' },
  { value: 'sub', label: 'provimux.models.provider_logins' },
  { value: 'api', label: 'provimux.models.provider_keys' },
];

function reasonOf(pick: PickItem): string | null {
  const why = pick.conflict ? pick.candidate.blocked : pick.disabled;
  if (!why) return null;
  return why === 'in-name' || why === 'own-name' || why === 'taken' || why === 'prefixed'
    ? BLOCKED_TEXT[why]
    : LOCK_TEXT[why].text;
}

/**
 * The models that can answer the name, as a checklist grouped by account, subscriptions first: a search over
 * models and accounts, and a filter by kind. What cannot go under the name is listed, greyed, with why.
 */
export function ModelChecklist({
  groups,
  filter,
  onFilter,
  onToggle,
  listless,
  disabled,
}: {
  groups: readonly PickGroup[];
  filter: PickFilter;
  onFilter: (next: PickFilter) => void;
  onToggle: (pick: PickItem) => void;
  /** Keys that can give no model here. */
  listless: readonly KeyEntry[];
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const searchId = useId();
  const [limits, setLimits] = useState<Record<string, number>>({});
  const searching = filter.query.trim() !== '';
  const page0 = searching ? SEARCH_PAGE : GROUP_PAGE;
  const shownGroups = filterGroups(groups, filter, (entry) => sourceName(t, entry));
  return (
    <div className={styles.models}>
      <div className={styles.modelsBar} role="search">
        <label className={`${shared.search} ${styles.modelsSearch}`} htmlFor={searchId}>
          <IconSearch size={15} className={shared.searchIcon} />
          <input
            id={searchId}
            type="search"
            value={filter.query}
            placeholder={t('provimux.models.pick_search')}
            aria-label={t('provimux.models.pick_search')}
            onChange={(event) => onFilter({ ...filter, query: event.target.value })}
          />
        </label>
        <div
          className={shared.segmented}
          role="group"
          aria-label={t('provimux.models.pick_kind_label')}
        >
          {KINDS.map((kind) => (
            <button
              key={kind.value}
              type="button"
              aria-pressed={filter.kind === kind.value}
              onClick={() => onFilter({ ...filter, kind: kind.value })}
            >
              {t(kind.label)}
            </button>
          ))}
        </div>
      </div>

      {groups.length === 0 ? (
        <p className={styles.modelsNone}>{t('provimux.models.pick_empty')}</p>
      ) : shownGroups.length === 0 ? (
        <p className={styles.modelsNone}>{t('provimux.models.pick_none')}</p>
      ) : (
        shownGroups.map((group) => {
          // A model or two beyond the page are listed with it: no button to show one more.
          const limit =
            limits[group.entry.id] ??
            (group.items.length <= page0 + 2 ? group.items.length : page0);
          const shown = shownPicks(group.items, limit);
          const more = group.items.length - shown.length;
          const ticked = group.items.filter((pick) => pick.checked).length;
          const label = sourceName(t, group.entry);
          return (
            <section key={group.entry.id} className={styles.group} aria-label={label}>
              <h4 className={styles.groupHead}>
                <span className={styles.groupDot} data-access={group.access} aria-hidden="true" />
                <span className={styles.groupName}>{label}</span>
                <span className={styles.groupMeta}>
                  {group.access === 'api' ? t('provimux.only_virtual_models.paid') : null}
                </span>
                {ticked ? (
                  <span className={styles.groupTicked}>
                    {t('provimux.models.pick_ticked', { count: ticked })}
                  </span>
                ) : null}
              </h4>
              <ul className={styles.picks}>
                {shown.map((pick) => {
                  const reason = reasonOf(pick);
                  return (
                    <li
                      key={pick.candidate.key}
                      className={styles.pick}
                      data-checked={pick.checked || undefined}
                      data-conflict={pick.conflict || undefined}
                    >
                      <SelectionCheckbox
                        checked={pick.checked}
                        disabled={disabled || pick.disabled !== null}
                        onChange={() => onToggle(pick)}
                        className={styles.pickBox}
                        labelClassName={styles.pickLabel}
                        label={<code>{pick.candidate.upstream}</code>}
                      />
                      {reason ? (
                        <span
                          className={styles.pickReason}
                          data-tone={pick.conflict ? 'warn' : undefined}
                        >
                          {pick.conflict ? <IconAlertTriangle size={12} /> : null}
                          {t(reason)}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {more > 0 ? (
                <button
                  type="button"
                  className={styles.groupMore}
                  onClick={() =>
                    setLimits((prev) => ({ ...prev, [group.entry.id]: limit + SEARCH_PAGE }))
                  }
                >
                  {more <= SEARCH_PAGE
                    ? t('provimux.models.pick_show_all', { count: group.items.length })
                    : t('provimux.models.show_more', { count: SEARCH_PAGE, total: more })}
                </button>
              ) : null}
            </section>
          );
        })
      )}

      {listless.length ? (
        <p className={`${shared.note} ${styles.modelsNote}`}>
          <IconInfo size={13} />
          <span>
            {t('provimux.models.pick_listless', {
              keys: listless.map((entry) => sourceName(t, entry)).join(', '),
            })}{' '}
            <Link to="/ai-providers" className={page.link}>
              {t('provimux.models.open_providers')}
            </Link>
          </span>
        </p>
      ) : null}
    </div>
  );
}
