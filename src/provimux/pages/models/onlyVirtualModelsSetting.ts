/**
 * "Serve only virtual models": the setting as the page reads it from its one read of the configuration,
 * the whole object each write sends, and what the switch, its preview, "Not served" and the refused strip
 * show. Pure.
 *
 * A model name is a virtual model when the configuration sets it: an alias row gives it, or
 * `models.only-virtual-models.keep` lists it (a model kept under its provider's name). Names are compared
 * exactly, trimmed and nothing else: `GPT-5.5` kept does not include `gpt-5.5`. With the switch on, every
 * other model is refused. The gateway's status endpoint, `GET /provimux/virtual-models`, lists both sides
 * under the rule it applies now, virtual models with the ids served through them (`copies`: under an
 * account's prefix, or with a thinking level); the page joins it with the 30-day usage it already reads.
 */
import { isRecord } from '@/utils/helpers';
import type { ProvimuxVirtualModelsResponse } from '../../api/types';
import { inexactNumbers } from '../aliases/rows';
import { nameKey, type SetNames } from './catalog';

/** The config API's path for the setting: written whole, with `If-Match`. */
export const ONLY_VIRTUAL_MODELS_PATH = '/config/models/only-virtual-models';

// --- the setting, as read --------------------------------------------------------------------------------

export interface OnlyVirtualModelsSetting {
  /** `models.only-virtual-models` as read; null when the file does not set it (off). */
  stored: Readonly<Record<string, unknown>> | null;
  enabled: boolean;
  /** `keep` as stored, every element in order: a write changes only what it means to. */
  keepStored: readonly unknown[];
  /** The names `keep` serves by: its strings, trimmed, without empty entries, patterns and `auto`. */
  keep: string[];
  /**
   * The setting cannot be written whole: `models` or the setting is not a map, `keep` is
   * not a list, or it holds a number the browser cannot hold exactly. Nothing is written then.
   */
  unreadable: boolean;
}

/**
 * `auto` is never a name: clients send it for the first available model, and the gateway ignores it on `keep`
 * (`keep_ignored` reason `reserved`). Compared exactly, as every name is.
 */
export const RESERVED_NAME = 'auto';

/**
 * A `keep` entry the gateway serves by: a string with something in it, no `*` (no wildcards), and not
 * `auto`.
 */
export const keepable = (entry: unknown): entry is string =>
  typeof entry === 'string' &&
  entry.trim() !== '' &&
  !entry.includes('*') &&
  entry.trim() !== RESERVED_NAME;

/**
 * A name without its thinking suffix, as the gateway cuts it (`registry.ProvimuxBase`): `opus(high)` is `opus`; a
 * name without one is itself.
 */
export function thinkingBase(name: string): string {
  const open = name.lastIndexOf('(');
  if (open === -1 || !name.endsWith(')')) return name;
  return name.slice(0, open).trim();
}

export function readSetting(document: unknown): OnlyVirtualModelsSetting {
  const off: OnlyVirtualModelsSetting = {
    stored: null,
    enabled: false,
    keepStored: [],
    keep: [],
    unreadable: false,
  };
  const models = isRecord(document) ? document.models : undefined;
  if (models === undefined || models === null) return off;
  if (!isRecord(models)) return { ...off, unreadable: true };
  const stored = models['only-virtual-models'];
  if (stored === undefined || stored === null) return off;
  if (!isRecord(stored)) return { ...off, unreadable: true };
  const keep = stored.keep;
  const keepStored = Array.isArray(keep) ? keep : [];
  return {
    stored,
    enabled: stored.enabled === true,
    keepStored,
    keep: keepStored.filter(keepable).map((entry) => entry.trim()),
    unreadable:
      (keep !== undefined && keep !== null && !Array.isArray(keep)) ||
      inexactNumbers(stored, 'models.only-virtual-models').length > 0,
  };
}

/** The whole object a write sends: what the file holds, with `enabled` and `keep` set. Other fields stay. */
const bodyOf = (
  setting: OnlyVirtualModelsSetting,
  enabled: boolean,
  keep: readonly unknown[]
): Record<string, unknown> => ({ ...(setting.stored ?? {}), enabled, keep: [...keep] });

/**
 * Keep: the names added at the end of `keep`, each once and exactly as served (the gateway compares names exactly:
 * `GPT-5.5` kept does not serve `gpt-5.5`); the switch as it is.
 */
export function keepBody(setting: OnlyVirtualModelsSetting, names: readonly string[]) {
  const have = new Set(setting.keep.map(nameKey));
  const added: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!keepable(name) || have.has(nameKey(name))) continue;
    have.add(nameKey(name));
    added.push(name);
  }
  return bodyOf(setting, setting.enabled, [...setting.keepStored, ...added]);
}

/**
 * Stop keeping: the entries that are this name (trimmed, exactly) taken out of `keep`; the rest stays, patterns and
 * the name in another case included (another name to the gateway).
 */
export const unkeepBody = (setting: OnlyVirtualModelsSetting, name: string) =>
  bodyOf(
    setting,
    setting.enabled,
    setting.keepStored.filter(
      (entry) => !(typeof entry === 'string' && nameKey(entry) === nameKey(name))
    )
  );

/** The switch, `keep` as it is. */
export const switchBody = (setting: OnlyVirtualModelsSetting, enabled: boolean) =>
  bodyOf(setting, enabled, setting.keepStored);

/** The entries the gateway ignores (a pattern, an empty one), taken out of `keep`. */
export const dropIgnoredBody = (setting: OnlyVirtualModelsSetting, values: readonly string[]) =>
  bodyOf(
    setting,
    setting.enabled,
    setting.keepStored.filter((entry) => !(typeof entry === 'string' && values.includes(entry)))
  );

// --- virtual models --------------------------------------------------------------------------------------

/**
 * The gateway says which rule its answer describes (`applied`): the page then shows what it serves, and a write
 * not applied yet shows as such (`ruleApplied.ts`), not as done. A gateway without it says nothing of the kind,
 * so the page joins the read's `keep` (written a moment ago, before the answer has caught up) to its answer.
 */
const joinsKeep = (answer: ProvimuxVirtualModelsResponse | null) => !answer || answer.applied === null;

/**
 * The models the gateway counts as virtual besides alias rows, for the list: what is kept. Kept: the gateway's
 * kept models when it says which rule it applies (`source: 'shown'`), else `keep` of the page's read;
 * `source: 'config'` is always the read's (what a save of the file keeps).
 */
export function setNamesOf(
  answer: ProvimuxVirtualModelsResponse | null,
  setting: OnlyVirtualModelsSetting,
  source: 'shown' | 'config' = 'shown'
): SetNames {
  const spelled = new Map<string, string>();
  const kept = new Set<string>();
  const keptNames =
    source === 'config' || joinsKeep(answer)
      ? setting.keep
      : (answer?.virtual_models ?? [])
          .filter((item) => item.set_by.includes('keep'))
          .map((item) => item.name);
  for (const name of keptNames) {
    kept.add(nameKey(name));
    if (!spelled.has(nameKey(name))) spelled.set(nameKey(name), name);
  }
  return { kept, spelled };
}

/**
 * Virtual models, by key: the gateway's list; from a gateway that does not say which rule it applies, joined with
 * the read's `keep` (which a write just changed).
 */
export function virtualModelKeys(
  answer: ProvimuxVirtualModelsResponse | null,
  setting: OnlyVirtualModelsSetting
): Set<string> {
  const keys = new Set((answer?.virtual_models ?? []).map((item) => nameKey(item.name)));
  if (!joinsKeep(answer)) return keys;
  for (const item of answer?.virtual_models ?? []) {
    if (
      item.set_by.length === 1 &&
      item.set_by[0] === 'keep' &&
      !setting.keep.some((k) => nameKey(k) === nameKey(item.name))
    ) {
      keys.delete(nameKey(item.name));
    }
  }
  for (const name of setting.keep) keys.add(nameKey(name));
  return keys;
}

/** One virtual model as the preview's chips show it: a kept one can stop being kept there. */
export interface VirtualChip {
  key: string;
  name: string;
  kept: boolean;
}

/** Virtual models for the preview's chips, by name: the gateway's, and any `virtualModelKeys` joined from the read. */
export function virtualChipsOf(
  answer: ProvimuxVirtualModelsResponse | null,
  setNames: SetNames | undefined,
  virtualKeys: ReadonlySet<string>
): VirtualChip[] {
  const kept = setNames?.kept ?? new Set<string>();
  const byKey = new Map<string, VirtualChip>();
  for (const item of answer?.virtual_models ?? []) {
    const key = nameKey(item.name);
    if (virtualKeys.has(key)) byKey.set(key, { key, name: item.name, kept: kept.has(key) });
  }
  for (const key of virtualKeys) {
    if (!byKey.has(key))
      byKey.set(key, { key, name: setNames?.spelled.get(key) ?? key, kept: true });
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
}
