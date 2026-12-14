import type {
  ProvimuxModelUsage,
  ProvimuxRefusedName,
  ProvimuxVirtualModelAccount,
  ProvimuxVirtualModelsResponse,
} from '../../api/types';
import { draftEntries } from '../aliases/draft';
import type { AliasDraft, AliasEntry } from '../aliases/types';
import { accessOf, compatibleEntryOf, type Access } from '../modelRoutes/logic';
import { nameKey, type SetNames } from './catalog';
import { aliasNameKeys } from './catalogEdits';
import { lineProviderKeys, type ModelsFilter } from './catalogFilter';
import { entryOfRoute } from './catalogReads';
import { keepable, thinkingBase } from './onlyVirtualModelsSetting';

// --- what is not a virtual model -------------------------------------------------------------------------

/** A model that is not a virtual model: served while the switch is off, refused while it is on. */
export interface OtherItem {
  key: string;
  name: string;
  /** Requests in the last 30 days; null when the usage is not known. */
  requests: number | null;
  /** When its provider released the model, a day or a month as the gateway states it; none when it states none. */
  released?: string | null;
  /** Who serves it while the switch is off, and would serve it once kept; highest priority first. */
  accounts: ProvimuxVirtualModelAccount[];
  /**
   * A spelling no account registers that reaches one that is, in another case, through upstream's lower-case
   * lookup (a tool sent `B-Coder`, an account offers `b-coder`): that spelling. Kept, it is served.
   */
  reaches?: string;
  /** No account offers the name in any case (a typo): keeping it would serve nothing, so it has no Keep. */
  unoffered?: boolean;
}

/** Used names first, most used first; then by name. */
export const byUse = (a: OtherItem, b: OtherItem) =>
  (b.requests ?? 0) - (a.requests ?? 0) || a.name.localeCompare(b.name);

/**
 * The spellings accounts register now, by their lower case (upstream finds a requested name by its lower case when
 * no account registers that spelling): each with the registered spellings and the accounts `others` gives for them.
 * A virtual model with no account adds nothing.
 */
export function offeredSpellingsOf(
  answer: ProvimuxVirtualModelsResponse | null
): Map<string, { spellings: string[]; accounts: ProvimuxVirtualModelAccount[] }> {
  const offered = new Map<
    string,
    { spellings: string[]; accounts: ProvimuxVirtualModelAccount[] }
  >();
  const add = (spelling: string, accounts: readonly ProvimuxVirtualModelAccount[]) => {
    const lower = nameKey(spelling).toLowerCase();
    const found = offered.get(lower) ?? { spellings: [], accounts: [] };
    if (!found.spellings.includes(nameKey(spelling))) found.spellings.push(nameKey(spelling));
    for (const account of accounts) {
      if (
        !found.accounts.some(
          (a) => a.auth_index === account.auth_index && a.provider === account.provider
        )
      )
        found.accounts.push(account);
    }
    offered.set(lower, found);
  };
  for (const other of answer?.others ?? []) add(other.name, other.accounts);
  for (const item of answer?.virtual_models ?? []) {
    if (item.accounts > 0) add(item.name, []);
    for (const copy of item.copies) add(copy.id, []);
  }
  return offered;
}

/**
 * Whether some account offers a name a tool asked for, in any case (a thinking suffix aside): when none does, the
 * gateway still refuses and counts it, but keeping it would serve nothing.
 */
export const offeredInSomeCase = (offered: ReadonlyMap<string, unknown>, name: string): boolean =>
  offered.has(thinkingBase(nameKey(name)).toLowerCase());

/**
 * Every model an account offers that is not a virtual model, used ones first (the preview's and "Not served"'s
 * order). With the usage, also the names tools sent that no account registers in that spelling but reach one in
 * another case (`B-Coder` sent, `b-coder` offered): served while the switch is off, refused once on unless kept
 * exactly. A sent name no account offers in any case was never served (and is not in the usage): it is not here.
 */
export function othersOf(
  answer: ProvimuxVirtualModelsResponse | null,
  virtualKeys: ReadonlySet<string>,
  usage: Readonly<Record<string, number>> | null
): OtherItem[] {
  const copies = copyKeysOf(answer);
  const items: OtherItem[] = (answer?.others ?? [])
    .filter(
      (other) => !virtualKeys.has(nameKey(other.name)) && !copies.has(nameKey(other.name))
    )
    .map((other) => ({
      key: nameKey(other.name),
      name: other.name,
      requests: usage ? (usage[nameKey(other.name)] ?? 0) : null,
      released: other.release_date ?? null,
      accounts: other.accounts,
    }));
  if (answer && usage) {
    const listed = new Set((answer.others ?? []).map((other) => nameKey(other.name)));
    const offered = offeredSpellingsOf(answer);
    for (const [key, requests] of Object.entries(usage)) {
      if (
        !(requests > 0) ||
        !keepable(key) ||
        virtualKeys.has(key) ||
        copies.has(key) ||
        listed.has(key)
      )
        continue;
      const found = offered.get(key.toLowerCase());
      if (!found || found.spellings.includes(key)) continue;
      items.push({
        key,
        name: key,
        requests,
        accounts: found.accounts,
        reaches: [...found.spellings].sort()[0],
      });
    }
  }
  return items.sort(byUse);
}

/**
 * The ids served through virtual models that are not bare virtual models (`copies`): virtual models under an
 * account's prefix (`team-a/opus` for `opus`), and virtual models with a thinking suffix an account registers as
 * an id (`opus(high)`). Served with virtual models, so never "Not served".
 */
export function copyKeysOf(answer: ProvimuxVirtualModelsResponse | null): Set<string> {
  const direct = new Set((answer?.virtual_models ?? []).map((item) => nameKey(item.name)));
  const copies = new Set<string>();
  for (const item of answer?.virtual_models ?? []) {
    for (const copy of item.copies)
      if (!direct.has(nameKey(copy.id))) copies.add(nameKey(copy.id));
  }
  return copies;
}

/**
 * Of the copies, the spellings with a thinking suffix (`opus(high)`, `team-a/opus(high)`), each with the id it is a
 * spelling of (`opus`, `team-a/opus`). Not a name of its own: any name can be asked for with a level, and an
 * account that registers one as an id adds no name. The page counts it with that id and shows it on its card.
 */
export function levelCopiesOf(answer: ProvimuxVirtualModelsResponse | null): Map<string, string> {
  const levels = new Map<string, string>();
  for (const key of copyKeysOf(answer)) {
    const base = thinkingBase(key);
    if (base !== key && base !== '') levels.set(key, base);
  }
  return levels;
}

/** Copies counted among what is served: under an account's prefix, not a spelling with a thinking level. */
export const servedCopiesOf = (answer: ProvimuxVirtualModelsResponse | null): number => {
  const levels = levelCopiesOf(answer);
  return [...copyKeysOf(answer)].filter((key) => !levels.has(key)).length;
};

export interface Preview {
  /** The names that stop being served once the switch is on: used ones first. */
  stop: OtherItem[];
  /** Of them, the ones used in the last 30 days (most used first). */
  used: OtherItem[];
  /** The rest, by name. */
  unused: OtherItem[];
  /** How many names stay served: his. */
  served: number;
}

export function previewOf(others: readonly OtherItem[], served: number): Preview {
  const used = others.filter((other) => (other.requests ?? 0) > 0);
  const unused = others.filter((other) => !((other.requests ?? 0) > 0));
  return { stop: [...used, ...unused], used, unused, served };
}

/**
 * The 30-day usage behind the order: not read yet, unknown when the read failed, partial when the gateway folded
 * rows (the order by use is then not known for the folded names).
 */
export type UsageState = 'loading' | 'known' | 'unknown' | 'partial';

/**
 * The usage state of the page's 30 days of use. With the names tools sent: partial when names were folded into
 * `~other` or left out (`truncated`), or when the days before them could not be read or were folded. Without: the
 * rows by model, partial when folded.
 */
export function usageStateOf(answer: ProvimuxModelUsage | null, failed: boolean): UsageState {
  if (!answer) return failed ? 'unknown' : 'loading';
  const folded = (rows: ReadonlyArray<{ model?: string }>) =>
    rows.some((row) => row.model === '~other');
  const requested = answer.requested_models;
  if (requested && requested.from !== null) {
    return requested.truncated ||
      folded(requested.models) ||
      answer.before_failed === true ||
      (answer.before != null && (answer.before.truncated || folded(answer.before.rows)))
      ? 'partial'
      : 'known';
  }
  const breakdown = answer.breakdowns.find((b) => b.by.length === 1 && b.by[0] === 'model');
  if (!breakdown) return 'unknown';
  return breakdown.truncated || folded(breakdown.rows) ? 'partial' : 'known';
}

/**
 * The day from which the names tools sent are counted, when it falls inside the 30 days (the gateway began
 * keeping them since): the page says so in one line. null when they cover the whole range, or are not given.
 */
export function usageSinceOf(answer: ProvimuxModelUsage | null): string | null {
  const from = answer?.requested_models?.from ?? null;
  return from !== null && answer && from > answer.range.from ? from : null;
}

/** A not-served name passes the page's search and "Served by" filter (by its accounts). */
export function otherMatches(
  item: OtherItem,
  filter: Pick<ModelsFilter, 'query' | 'provider'>,
  entries: readonly AliasEntry[]
): boolean {
  if (filter.provider !== 'all') {
    const keys = item.accounts.flatMap((account) =>
      lineProviderKeys(
        {
          provider: account.provider,
          access: accessOf(account.kind),
          entryId: entryOfRoute(account, entries)?.id ?? null,
          authIndex: account.auth_index,
          host: account.host,
        },
        entries
      )
    );
    if (!keys.includes(filter.provider)) return false;
  }
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [
    item.name,
    ...item.accounts.flatMap((account) => [
      account.provider,
      account.host,
      account.login.email,
      account.login.label,
    ]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * Accounts of one kind and service, counted as Accounts counts them: "Claude subscription ×2" for two logins; an
 * OpenAI-compatible entry is one account whatever its number of keys ("OpenRouter").
 */
export interface AccountGroup {
  access: Access;
  provider: string;
  host: string | null;
  count: number;
}

/** A model's accounts grouped by service and kind, in their order (highest priority first). */
export function accountGroups(accounts: readonly ProvimuxVirtualModelAccount[]): AccountGroup[] {
  const groups: AccountGroup[] = [];
  for (const account of accounts) {
    const access = accessOf(account.kind);
    const found = groups.find(
      (group) =>
        group.access === access &&
        group.provider === account.provider &&
        group.host === account.host
    );
    if (found) {
      if (!compatibleEntryOf(account.provider)) found.count += 1;
    } else groups.push({ access, provider: account.provider, host: account.host, count: 1 });
  }
  return groups;
}

/** The refused names that are still not virtual models, most refused first, then by name. */
export const refusedOf = (
  answer: ProvimuxVirtualModelsResponse | null,
  virtualKeys: ReadonlySet<string>
): ProvimuxRefusedName[] =>
  (answer?.refused?.names ?? [])
    .filter((refused) => !virtualKeys.has(nameKey(refused.name)))
    .sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name));

// --- the switch and the save ---------------------------------------------------------------------------

/** Where the switch stands: it does not apply (Home), it is off, or it is on. */
export function switchState(answer: ProvimuxVirtualModelsResponse): 'not-applied' | 'on' | 'off' {
  if (!answer.only_virtual_models.applies || answer.only_virtual_models.not_applied !== null) {
    return 'not-applied';
  }
  return answer.only_virtual_models.enabled ? 'on' : 'off';
}

/**
 * The names a save of the draft stops serving while the switch is on: names an alias row of the read gives and no
 * alias row of the draft does (exactly: a rename that only changes case stops the old spelling), unless `keep` also
 * keeps them as virtual models.
 */
export function droppedBySave(draft: AliasDraft, setNames: SetNames): string[] {
  const { base } = draft;
  const before = aliasNameKeys(base.rows, base.entries, base.forceModelPrefix);
  const after = aliasNameKeys(draft.rows, draftEntries(draft), base.forceModelPrefix);
  return [...before].filter((key) => !after.has(key) && !setNames.kept.has(key));
}
