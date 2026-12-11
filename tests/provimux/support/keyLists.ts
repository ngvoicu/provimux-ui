// The owner install's model lists on a server with self-refreshing key lists: `keys` rows, and the `logins`
// row a Gemini key on Google's own host keeps while it has no rows of its own.
import { readModelLists } from '@/provimux/api/normalize';
import type { ProvimuxModelListsResponse } from '@/provimux/api/types';
import { ownerFixture } from './models';

type Doc = Record<string, unknown>;

/** A list fetched half an hour before the fixtures' clock (`OWNER_NOW`): held, in use, healthy. */
const liveNow = (change: Doc = {}): Doc => ({
  supported: true,
  held: true,
  expired: false,
  fetched_at: '2026-11-24T13:30:00.000Z',
  from_cache: false,
  fetching: false,
  listed_models: 5,
  last_failure: null,
  ...change,
});

/** The `logins` row of the owner's Gemini key (`ak-gemini-1`, Google's own host, no rows). */
export const geminiLoginRow = (change: { source?: string; live?: Doc } = {}): Doc => ({
  auth_index: 'ak-gemini-1',
  provider: 'gemini',
  login: { name: null, email: null, label: 'gemini-apikey' },
  disabled: false,
  source: change.source ?? 'live',
  live: liveNow(change.live),
  registered_models: 5,
  learned_models: 0,
  models: null,
});

/** A `keys` row: a key with a list of its own, and what it learned beyond the rows of its settings. */
export const keyListRow = (
  authIndex: string,
  type: string,
  learned: string[],
  change: { source?: string; live?: Doc; fixed?: boolean; notAsked?: string | null } = {}
): Doc => ({
  auth_index: authIndex,
  provider: type,
  login: { name: null, email: null, label: `${type}-apikey` },
  disabled: false,
  source: change.source ?? 'live',
  live: liveNow(change.live),
  registered_models: learned.length,
  learned_models: learned.length,
  models: null,
  key: {
    type,
    name: type,
    fixed: change.fixed === true,
    not_asked: change.notAsked ?? null,
    configured_models: 0,
    unlisted_models: 0,
    learned,
    unlisted: [],
  },
});

/**
 * The owner's model lists with key lists: its three logins, then `logins` (the Gemini key's row unless told
 * otherwise), and `keys` (none unless given). `keys: null` is a server without key lists.
 */
export function ownerKeyLists(
  options: { keys?: Doc[] | null; logins?: Doc[]; liveLists?: boolean } = {}
): ProvimuxModelListsResponse {
  const raw = structuredClone(ownerFixture('model-lists')) as Doc & {
    logins: Doc[];
    options: Doc;
  };
  return readModelLists({
    ...raw,
    options: { ...raw.options, live_lists: options.liveLists ?? raw.options.live_lists },
    logins: [...raw.logins, ...(options.logins ?? [geminiLoginRow()])],
    ...(options.keys === null ? {} : { keys: options.keys ?? [] }),
  });
}
