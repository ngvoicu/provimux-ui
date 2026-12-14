/**
 * Excluded models (design models-page.md, section 6): every model an account never serves, read from the
 * Models page's read of the configuration, and each change written at once as one request with If-Match,
 * the request the original pages make for that field (run here against a stand-in for the proxy):
 * `PUT /config/api-keys/<family>` for a key, `PUT /config/oauth/excluded-models` for every subscription of a
 * login type. No login file is read.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { readModelRoutes } from '@/provimux/api/normalize';
import type { ProvimuxModelRoutesResponse } from '@/provimux/api/types';
import { INITIAL_PAGE, pageStep, type PageState } from '@/provimux/pages/aliases/pageLogic';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasState } from '@/provimux/pages/aliases/types';
import {
  EMPTY_MODELS_FILTER,
  initialModelsFilter,
  type ModelsFilter,
} from '@/provimux/pages/models/catalogFilter';
import { ModelsBody } from '@/provimux/pages/models/ModelsBody';
import { excludedAddress, explicitViewOf, type ModelsView } from '@/provimux/pages/models/address';
import {
  excludedModels,
  familyExcludes,
  filterExcluded,
  placesExcluding,
  placesToOffer,
  readExclusions,
  ruleProblem,
  servicesWithExclusions,
  stillServedWithout,
  type KeyPlace,
  type LoginsPlace,
  type Place,
} from '@/provimux/pages/excluded/exclusions';
import {
  ExclusionRequestError,
  exclusionsApi,
  writtenOf,
} from '@/provimux/pages/excluded/exclusionsApi';
import { ExcludedView } from '@/provimux/pages/excluded/ExcludedView';
import {
  EXCLUDED_LOGINS_PATH,
  ExclusionWriteError,
  planExclusion,
  planExclusions,
  type ExclusionChange,
} from '@/provimux/pages/excluded/writes';
import { apiClient } from '@/services/api/client';
import { fakeProxy, restoreProxy } from './support/fakeProxy';
import {
  OWNER_NOW,
  ownerFixture,
  ownerLists,
  ownerRoutes,
  panelOf,
  tabsOf,
} from './support/models';

afterEach(restoreProxy);

type Doc = Record<string, unknown>;

/** A configuration with exclusions of every kind: a connection's, a key's own, the off switch, logins'. */
const config = (): Doc => ({
  'config-version': 8,
  'api-keys': {
    claude: [
      {
        name: 'anthropic',
        'excluded-models': ['claude-3-*'],
        keys: [
          { 'api-key': 'fixture-anthropic-key-0000a1b2', auth_index: 'ak-claude-1' },
          { 'api-key': 'fixture-anthropic-key-0000c9d0', auth_index: 'ak-claude-2' },
          {
            'api-key': 'fixture-anthropic-key-0000e1f2',
            auth_index: 'ak-claude-3',
            'excluded-models': ['claude-opus-4-1'],
          },
        ],
      },
      {
        name: 'claude-2',
        keys: [{ 'api-key': 'fixture-anthropic-key-00003344', auth_index: 'ak-claude-4' }],
      },
    ],
    codex: [
      {
        name: 'openai',
        'base-url': 'https://api.openai.com/v1',
        keys: [
          {
            'api-key': 'fixture-openai-key-00000c3d4',
            auth_index: 'ak-openai-1',
            'excluded-models': ['gpt-5-nano', '*', 42],
          },
        ],
      },
    ],
    gemini: [
      { name: 'gemini', keys: [{ 'api-key': 'fixture-gemini-key-0000e5f6', auth_index: 'ak-gemini-1' }] },
    ],
    'openai-compatibility': [
      {
        name: 'openrouter',
        'base-url': 'https://openrouter.ai/api/v1',
        keys: [{ 'api-key': 'fixture-openrouter-key-00g7h8', auth_index: 'ak-or-1' }],
        models: [{ name: 'deepseek/deepseek-v3.2', alias: 'deepseek' }],
      },
    ],
  },
  oauth: {
    'model-alias': {},
    'excluded-models': {
      Claude: ['claude-opus-4-1'],
      codex: ['gpt-5-codex-mini', 'gpt-4*'],
      kimi: ['kimi-k2'],
    },
  },
});

const FILES = [{ type: 'claude' }, { type: 'codex' }, { type: 'codex' }, { type: 'antigravity' }];

const stateOf = (doc: unknown, etag: string | null = '"t1"'): AliasState => ({
  ...readAliasState(doc, FILES),
  etag,
});

const place = (state: AliasState, id: string): Place => {
  const found = readExclusions(state).places.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no place ${id}`);
  return found;
};

/** A routes answer: each model with the accounts that serve it. */
const routes = (models: Record<string, Array<[string, 'oauth' | 'apikey', string]>>) =>
  ({
    observed_at: null,
    models: Object.entries(models).map(([id, list]) => ({
      id,
      display_name: null,
      owned_by: null,
      limits: { context: null, output: null },
      routes: list.map(([authIndex, kind, provider]) => ({
        auth_index: authIndex,
        provider,
        kind,
        priority: null,
        host: kind === 'apikey' ? 'api.anthropic.com' : null,
        login: { name: null, email: kind === 'oauth' ? 'alex@example.com' : null, label: null },
        limits: { context: null, output: null },
        reasoning: null,
        recorded_cooldown: null,
      })),
    })),
  }) as unknown as ProvimuxModelRoutesResponse;

const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ');

describe('reading where models are excluded', () => {
  test('every native key and every login type with a subscription is a place; OpenAI-compatible entries are not', () => {
    const read = readExclusions(stateOf(config()));
    expect(read.places.map((p) => p.id)).toEqual([
      'logins:claude',
      'claude/0/0',
      'claude/0/1',
      'claude/0/2',
      'claude/1/0',
      'logins:codex',
      'codex/0/0',
      'gemini/0/0',
      'logins:antigravity',
      'logins:kimi',
    ]);
    expect(read.loginMapWritable).toBe(true);
    expect(read.unread).toEqual([]);
  });

  test('OpenAI-compatible entries: none on an older server, one list of their own on a server with key lists', () => {
    // An older server has no excluded-models for them (and drops the field on save): no place, one line.
    expect(familyExcludes('openai-compatibility')).toBe(false);
    expect(familyExcludes('openai-compatibility', true)).toBe(true);
    for (const family of ['claude', 'codex', 'gemini', 'interactions', 'vertex', 'xai', 'meta'] as const) {
      expect(familyExcludes(family)).toBe(true);
    }
    const state = stateOf(config());
    const older = readExclusions(state);
    expect(older.withoutExclusions.map((entry) => entry.groupName)).toEqual(['openrouter']);
    expect(older.places.some((p) => p.kind === 'key' && p.entry.family === 'openai-compatibility')).toBe(false);

    // A server with self-refreshing key lists (key-model-lists.md 6.1): the entry is one place, its own list.
    const doc = config();
    const entries = (doc['api-keys'] as Doc)['openai-compatibility'] as Doc[];
    entries[0] = { ...entries[0], 'excluded-models': ['text-embedding-*', 'X-AI/*', '*'] };
    const current = readExclusions(stateOf(doc), { compatible: true });
    expect(current.withoutExclusions).toEqual([]);
    const entryPlace = current.places.find(
      (p): p is KeyPlace => p.kind === 'key' && p.entry.family === 'openai-compatibility'
    )!;
    // `*` is a rule here, not an off switch: the entry's off switch is `disabled`.
    expect(entryPlace).toMatchObject({ storedOn: 'group', sharing: 0, off: false });
    expect(entryPlace.rules).toEqual(['text-embedding-*', 'X-AI/*', '*']);
    expect(current.exclusions.filter((e) => e.place === entryPlace).map((e) => e.wildcard)).toEqual([
      true,
      true,
      true,
    ]);

    // A rule added or taken out is written on the entry, its keys and models untouched.
    const added = planExclusion(doc, { place: entryPlace, rule: 'openai/gpt-5.5', excluded: true });
    expect(added.path).toBe('/config/api-keys/openai-compatibility');
    const [written] = added.body as Doc[];
    expect(written['excluded-models']).toEqual(['text-embedding-*', 'X-AI/*', '*', 'openai/gpt-5.5']);
    expect(written.keys).toEqual(entries[0].keys);
    expect(written.models).toEqual(entries[0].models);
    // Every spelling of a rule goes; the last rule taken out removes the field.
    const removed = planExclusion(doc, { place: entryPlace, rule: 'x-ai/*', excluded: false });
    expect((removed.body as Doc[])[0]['excluded-models']).toEqual(['text-embedding-*', '*']);
    const bare = config();
    const barePlace = readExclusions(stateOf(bare), { compatible: true }).places.find(
      (p): p is KeyPlace => p.kind === 'key' && p.entry.family === 'openai-compatibility'
    )!;
    const once = planExclusion(bare, { place: barePlace, rule: 'a', excluded: true }).body as Doc[];
    const back = { ...bare, 'api-keys': { ...(bare['api-keys'] as Doc), 'openai-compatibility': once } };
    const none = planExclusion(back, { place: barePlace, rule: 'a', excluded: false }).body as Doc[];
    expect('excluded-models' in none[0]).toBe(false);
  });

  test("a key's list is its own when it has one, else its connection's, shared with the keys that use it", () => {
    const state = stateOf(config());
    const inherits = place(state, 'claude/0/0') as KeyPlace;
    expect(inherits).toMatchObject({ storedOn: 'group', sharing: 2, rules: ['claude-3-*'], off: false });
    const own = place(state, 'claude/0/2') as KeyPlace;
    expect(own).toMatchObject({ storedOn: 'key', sharing: 0, rules: ['claude-opus-4-1'] });
    // `*` alone is the key's off switch, not an exclusion; what is not a string is not a rule.
    const off = place(state, 'codex/0/0') as KeyPlace;
    expect(off).toMatchObject({ storedOn: 'key', rules: ['gpt-5-nano'], off: true });
  });

  test('every subscription of a type: the map under any spelling, with the count of its logins', () => {
    const state = stateOf(config());
    expect(place(state, 'logins:claude')).toMatchObject({
      type: 'claude',
      spellings: ['Claude'],
      loginCount: 1,
      rules: ['claude-opus-4-1'],
      service: 'claude',
    });
    expect(place(state, 'logins:codex')).toMatchObject({ loginCount: 2, service: 'openai' });
    // A type with rules and no subscription is listed, not offered; one with logins and no rule is offered.
    expect(place(state, 'logins:kimi')).toMatchObject({ loginCount: 0, rules: ['kimi-k2'] });
    const offered = placesToOffer(readExclusions(state).places).map((p) => p.id);
    expect(offered).toContain('logins:antigravity');
    expect(offered).not.toContain('logins:kimi');
  });

  test('one item per model or pattern, with every place excluding it; served nowhere is said', () => {
    const state = stateOf(config());
    const served = routes({
      'claude-3-5-haiku': [['ak-claude-4', 'apikey', 'claude']],
      'gpt-5-codex-mini': [['li-codex-9', 'oauth', 'codex']],
    });
    const items = excludedModels(readExclusions(state).exclusions, served);
    const opus = items.find((item) => item.key === 'claude-opus-4-1')!;
    expect(opus.exclusions.map((e) => e.place.id)).toEqual(['logins:claude', 'claude/0/2']);
    expect(opus.stillServed).toEqual([]);
    const pattern = items.find((item) => item.key === 'claude-3-*')!;
    expect(pattern.wildcard).toBe(true);
    expect(pattern.exclusions.map((e) => e.place.id)).toEqual(['claude/0/0', 'claude/0/1']);
    // The pattern still lets the other connection's key serve a Claude 3 model.
    expect(pattern.stillServed!.map((s) => s.model)).toEqual(['claude-3-5-haiku']);
    // Without the routes, nothing is claimed either way.
    expect(excludedModels(readExclusions(state).exclusions, null)[0].stillServed).toBeNull();
  });

  test('a map the browser cannot hold exactly is not read, not offered and never written', () => {
    const doc = config();
    (doc.oauth as Doc)['excluded-models'] = { claude: ['x'], codex: [2 ** 60] };
    const state = stateOf(doc);
    const read = readExclusions(state);
    expect(read.loginMapWritable).toBe(false);
    expect(read.places.some((p) => p.kind === 'logins')).toBe(false);
    expect(read.unread).toEqual(['oauth.excluded-models.codex[0]']);
    const logins: LoginsPlace = {
      kind: 'logins',
      id: 'logins:claude',
      type: 'claude',
      spellings: ['claude'],
      service: 'claude',
      loginCount: 1,
      rules: [],
    };
    expect(() => planExclusion(doc, { place: logins, rule: 'y', excluded: true })).toThrow(
      ExclusionWriteError
    );
  });

  test('filtering by service and by a model name: a pattern answers the models it takes out', () => {
    const items = excludedModels(readExclusions(stateOf(config())).exclusions, null);
    const claude = filterExcluded(items, { query: '', service: 'claude' });
    expect(claude.map((item) => item.key)).toEqual(['claude-3-*', 'claude-opus-4-1']);
    const byModel = filterExcluded(items, { query: 'claude-3-opus', service: 'all' });
    expect(byModel.map((item) => item.key)).toEqual(['claude-3-*']);
    const openai = filterExcluded(items, { query: 'gpt', service: 'openai' });
    expect(openai.map((item) => item.key)).toEqual(['gpt-4*', 'gpt-5-codex-mini', 'gpt-5-nano']);
    expect(servicesWithExclusions(readExclusions(stateOf(config())).exclusions)).toEqual([
      { service: 'claude', count: 4 },
      { service: 'openai', count: 3 },
      { service: 'kimi', count: 1 },
    ]);
  });

  test("a name on Models is marked where a rule takes it out, by its name or the model it sends", () => {
    const { exclusions } = readExclusions(stateOf(config()));
    expect(placesExcluding(exclusions, ['opus', 'claude-opus-4-1']).map((e) => e.place.id)).toEqual([
      'logins:claude',
      'claude/0/2',
    ]);
    expect(placesExcluding(exclusions, ['claude-3-opus']).map((e) => e.place.id)).toEqual([
      'claude/0/0',
      'claude/0/1',
    ]);
    expect(placesExcluding(exclusions, ['sonnet', 'claude-sonnet-4-5'])).toEqual([]);
  });
});

describe('adding one: what can be added, and what it will mean', () => {
  test('refused with why: empty, the off switch, a space or comma, already there, covered by a pattern', () => {
    const state = stateOf(config());
    const inherits = place(state, 'claude/0/0');
    expect(ruleProblem(inherits, ' ')).toEqual({ problem: 'empty' });
    expect(ruleProblem(inherits, '*')).toEqual({ problem: 'reserved' });
    expect(ruleProblem(inherits, 'a b')).toEqual({ problem: 'invalid' });
    expect(ruleProblem(inherits, 'a,b')).toEqual({ problem: 'invalid' });
    expect(ruleProblem(inherits, 'CLAUDE-3-*')).toEqual({ problem: 'exists' });
    expect(ruleProblem(inherits, 'claude-3-opus')).toEqual({ problem: 'covered', pattern: 'claude-3-*' });
    expect(ruleProblem(inherits, 'claude-sonnet-4-5')).toBeNull();
  });

  test('who would still serve it: the routes of the names it matches, less the place’s own', () => {
    const state = stateOf(config());
    const served = routes({
      'claude-sonnet-4-5': [
        ['li-claude-1', 'oauth', 'claude'],
        ['ak-claude-1', 'apikey', 'claude'],
      ],
    });
    const logins = place(state, 'logins:claude');
    expect(stillServedWithout(logins, 'claude-sonnet-4-5', served)!.map((s) => s.route.auth_index)).toEqual([
      'ak-claude-1',
    ]);
    const key = place(state, 'claude/0/0');
    expect(stillServedWithout(key, 'claude-sonnet-4-5', served)!.map((s) => s.route.auth_index)).toEqual([
      'li-claude-1',
    ]);
    expect(stillServedWithout(key, 'claude-sonnet-4-5', null)).toBeNull();
  });
});

describe('the writes: one request each, the original pages’ own, with If-Match on the read', () => {
  test('every subscription of a type: PUT /config/oauth/excluded-models, the map as read with that list changed', async () => {
    const proxy = fakeProxy(config());
    const state = stateOf(proxy.doc(), proxy.tag());
    const tag = await exclusionsApi.write(state, {
      place: place(state, 'logins:antigravity'),
      rule: 'gemini-3-pro',
      excluded: true,
    });
    expect(proxy.puts().map(({ path, ifMatch }) => ({ path, ifMatch }))).toEqual([
      { path: EXCLUDED_LOGINS_PATH, ifMatch: '"t1"' },
    ]);
    expect(tag).toBe('"t2"');
    // The other types stay exactly as stored, their spelling included.
    expect((proxy.doc().oauth as Doc)['excluded-models']).toEqual({
      Claude: ['claude-opus-4-1'],
      codex: ['gpt-5-codex-mini', 'gpt-4*'],
      kimi: ['kimi-k2'],
      antigravity: ['gemini-3-pro'],
    });
    // The alias map, the other half of `oauth`, is not touched.
    expect((proxy.doc().oauth as Doc)['model-alias']).toEqual({});
    expect(proxy.unconditional).toBe(0);
  });

  test('taking out the last rule of a type removes its list; another spelling is folded in, as Auth Files writes it', async () => {
    const proxy = fakeProxy(config());
    const state = stateOf(proxy.doc(), proxy.tag());
    await exclusionsApi.write(state, {
      place: place(state, 'logins:claude'),
      rule: 'claude-opus-4-1',
      excluded: false,
    });
    expect((proxy.doc().oauth as Doc)['excluded-models']).toEqual({
      codex: ['gpt-5-codex-mini', 'gpt-4*'],
      kimi: ['kimi-k2'],
    });
    const again = stateOf(proxy.doc(), proxy.tag());
    await exclusionsApi.write(again, { place: place(again, 'logins:codex'), rule: 'GPT-4*', excluded: false });
    expect(((proxy.doc().oauth as Doc)['excluded-models'] as Doc).codex).toEqual(['gpt-5-codex-mini']);
  });

  test("a key: PUT /config/api-keys/<family>, one list changed, the rest of the family as read", async () => {
    const proxy = fakeProxy(config());
    let state = stateOf(proxy.doc(), proxy.tag());
    const claude = () => ((proxy.doc()['api-keys'] as Doc).claude as Doc[]);

    // A key sharing its connection's list with another key gets its own: the connection's plus the rule.
    await exclusionsApi.write(state, {
      place: place(state, 'claude/0/0'),
      rule: 'claude-sonnet-4-5',
      excluded: true,
    });
    expect(proxy.puts()[0].path).toBe('/config/api-keys/claude');
    expect(proxy.puts()[0].ifMatch).toBe('"t1"');
    expect(claude()[0]['excluded-models']).toEqual(['claude-3-*']);
    expect((claude()[0].keys as Doc[])[0]['excluded-models']).toEqual(['claude-3-*', 'claude-sonnet-4-5']);
    expect((claude()[0].keys as Doc[])[1]['excluded-models']).toBeUndefined();

    // A key alone on its connection: the connection's list.
    state = stateOf(proxy.doc(), proxy.tag());
    await exclusionsApi.write(state, { place: place(state, 'claude/1/0'), rule: 'claude-opus-4-1', excluded: true });
    expect(claude()[1]['excluded-models']).toEqual(['claude-opus-4-1']);
    expect((claude()[1].keys as Doc[])[0]['excluded-models']).toBeUndefined();

    // Its own list: the rule leaves it, and the empty list stays, so it still does not use the connection's.
    state = stateOf(proxy.doc(), proxy.tag());
    await exclusionsApi.write(state, { place: place(state, 'claude/0/2'), rule: 'claude-opus-4-1', excluded: false });
    expect((claude()[0].keys as Doc[])[2]['excluded-models']).toEqual([]);

    // The off switch and anything not a string stay.
    state = stateOf(proxy.doc(), proxy.tag());
    await exclusionsApi.write(state, { place: place(state, 'codex/0/0'), rule: 'gpt-5-nano', excluded: false });
    const codex = (proxy.doc()['api-keys'] as Doc).codex as Doc[];
    expect((codex[0].keys as Doc[])[0]['excluded-models']).toEqual(['*', 42]);

    // Nothing else of the file moved: the other families and the login map are as they were.
    const before = config();
    expect((proxy.doc()['api-keys'] as Doc).gemini).toEqual((before['api-keys'] as Doc).gemini);
    expect((proxy.doc()['api-keys'] as Doc)['openai-compatibility']).toEqual(
      (before['api-keys'] as Doc)['openai-compatibility']
    );
    expect(proxy.doc().oauth).toEqual(before.oauth);
    expect(proxy.puts().every((put) => put.ifMatch !== undefined)).toBe(true);
    expect(proxy.unconditional).toBe(0);
  });

  test('a file changed since the read: 412, nothing written; a read without a tag sends nothing', async () => {
    const proxy = fakeProxy(config());
    const state = stateOf(proxy.doc(), proxy.tag());
    proxy.foreign((doc) => {
      (doc as Doc)['config-version'] = 8;
    });
    const after = structuredClone(proxy.doc());
    const failed = await exclusionsApi
      .write(state, { place: place(state, 'logins:claude'), rule: 'x', excluded: true })
      .catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(ExclusionRequestError);
    expect((failed as ExclusionRequestError).reason).toBe('changed');
    expect(proxy.doc()).toEqual(after);
    expect(proxy.puts()[0].status).toBe(412);

    const untagged = stateOf(proxy.doc(), null);
    const refused = await exclusionsApi
      .write(untagged, { place: place(untagged, 'logins:claude'), rule: 'x', excluded: true })
      .catch((error: unknown) => error);
    expect((refused as ExclusionRequestError).reason).toBe('no-tag');
    expect(proxy.puts()).toHaveLength(1);
  });

  test('a refusal of the proxy is said with its words', async () => {
    const proxy = fakeProxy(config());
    proxy.failPut(1, { status: 422, message: 'excluded-models must be a list' });
    const state = stateOf(proxy.doc(), proxy.tag());
    const failed = await exclusionsApi
      .write(state, { place: place(state, 'claude/0/0'), rule: 'x', excluded: true })
      .catch((error: unknown) => error);
    expect((failed as ExclusionRequestError).reason).toBe('refused');
    expect((failed as Error).message).toContain('excluded-models must be a list');
  });

  test('several changes are one request per part: the logins’ map first, then each key family, each part’s changes in one body', () => {
    const state = stateOf(config());
    const at = (id: string, rule: string): ExclusionChange => ({
      place: place(state, id),
      rule,
      excluded: true,
    });
    // Given in a row's order, which is not the file's: a key, a login type, a key of another family, a login type.
    const changes = [
      at('claude/1/0', 'claude-haiku-5-5'),
      at('logins:codex', 'gpt-6-mini'),
      at('gemini/0/0', 'gemini-3-flash'),
      at('logins:antigravity', 'gemini-3-pro'),
    ];
    const writes = planExclusions(state.document, changes);
    expect(
      writes.map((write) => [write.path, write.changes.map((change) => change.place.id)])
    ).toEqual([
      [EXCLUDED_LOGINS_PATH, ['logins:codex', 'logins:antigravity']],
      ['/config/api-keys/claude', ['claude/1/0']],
      ['/config/api-keys/gemini', ['gemini/0/0']],
    ]);
    // Both login types are in the one map, and the types not asked stay as stored.
    expect(writes[0].body).toEqual({
      Claude: ['claude-opus-4-1'],
      codex: ['gpt-5-codex-mini', 'gpt-4*', 'gpt-6-mini'],
      kimi: ['kimi-k2'],
      antigravity: ['gemini-3-pro'],
    });
    // One change is the single request, body and all.
    for (const change of changes) {
      const [only] = planExclusions(state.document, [change]);
      const { path, body } = planExclusion(state.document, change);
      expect([only.path, only.body, only.changes]).toEqual([path, body, [change]]);
    }
    expect(planExclusions(state.document, [])).toEqual([]);
  });

  test('two keys of one family in one body leave what their two switches pressed in turn leave, whatever the order given', async () => {
    const rule = 'claude-sonnet-5-5';
    // The switches, one after the other, each on the read after the one before.
    const proxy = fakeProxy(config());
    for (const id of ['claude/0/0', 'claude/0/1', 'claude/1/0']) {
      const state = stateOf(proxy.doc(), proxy.tag());
      await exclusionsApi.write(state, { place: place(state, id), rule, excluded: true });
    }
    const turns = (proxy.doc()['api-keys'] as Doc).claude as Doc[];
    // Two keys shared their connection's list: the first got its own, the last one left changed the shared one.
    expect((turns[0].keys as Doc[])[0]['excluded-models']).toEqual(['claude-3-*', rule]);
    expect((turns[0].keys as Doc[])[1]['excluded-models']).toBeUndefined();
    expect(turns[0]['excluded-models']).toEqual(['claude-3-*', rule]);
    expect(turns[1]['excluded-models']).toEqual([rule]);

    const state = stateOf(config());
    for (const order of [
      ['claude/0/0', 'claude/0/1', 'claude/1/0'],
      ['claude/1/0', 'claude/0/1', 'claude/0/0'],
    ]) {
      const writes = planExclusions(
        state.document,
        order.map((id) => ({ place: place(state, id), rule, excluded: true }))
      );
      expect(writes).toHaveLength(1);
      // As the proxy stores it: without the auth indexes a read carries.
      const once = fakeProxy(config());
      await exclusionsApi.writeAll(
        stateOf(once.doc(), once.tag()),
        order.map((id) => ({ place: place(state, id), rule, excluded: true }))
      );
      expect((once.doc()['api-keys'] as Doc).claude).toEqual(turns);
      expect(once.puts()).toHaveLength(1);
      expect(writes[0].changes.map((change) => change.place.id)).toEqual([
        'claude/0/0',
        'claude/0/1',
        'claude/1/0',
      ]);
    }
  });

  test('a change that cannot be planned stops everything before a request is sent', async () => {
    const proxy = fakeProxy(config());
    const state = stateOf(proxy.doc(), proxy.tag());
    const gone: KeyPlace = structuredClone(place(state, 'claude/1/0') as KeyPlace);
    gone.entry.groupIndex = 7;
    const changes: ExclusionChange[] = [
      { place: place(state, 'logins:codex'), rule: 'gpt-6-mini', excluded: true },
      { place: gone, rule: 'gpt-6-mini', excluded: true },
    ];
    expect(() => planExclusions(state.document, changes)).toThrow(ExclusionWriteError);
    const outcome = await exclusionsApi.writeAll(state, changes);
    // A place the read no longer holds reads as a file that changed: nothing was sent, both are unwritten.
    expect(outcome).toEqual({
      written: [],
      unwritten: changes,
      failure: { reason: 'changed', message: 'not-found' },
      tag: null,
    });
    expect(proxy.puts()).toEqual([]);
    // A rule that is no rule is refused the same way.
    const blank = await exclusionsApi.writeAll(state, [{ ...changes[0], rule: ' ' }]);
    expect(blank.failure).toEqual({ reason: 'refused', message: 'invalid' });
    expect(proxy.puts()).toEqual([]);
  });

  test('the page never reads a login file, and writes only the two paths', () => {
    const sources = ['exclusions.ts', 'writes.ts', 'exclusionsApi.ts', 'ExcludedView.tsx', 'ExclusionComposer.tsx']
      .map((file) => readFileSync(`src/provimux/pages/excluded/${file}`, 'utf8'))
      .join('\n');
    expect(sources).not.toContain('/credentials/download');
    expect(sources).not.toContain('downloadText');
    expect(sources).not.toMatch(/apiClient\.(put|patch|post|delete)\(/);
  });
});

describe('several places at once: one request per part, each on the tag the one before it answered', () => {
  const MODEL = 'claude-haiku-5-5';
  /** A login type, a Claude key and a Gemini key: three parts of the file. */
  const three = (state: AliasState): ExclusionChange[] =>
    ['logins:claude', 'claude/1/0', 'gemini/0/0'].map((id) => ({
      place: place(state, id),
      rule: MODEL,
      excluded: true,
    }));
  const sent = (proxy: ReturnType<typeof fakeProxy>) =>
    proxy.puts().map(({ path, ifMatch, status, tag }) => ({ path, ifMatch, status, tag }));

  test('every part written: the first carries the read’s tag, each next one the tag the write before it answered', async () => {
    const proxy = fakeProxy(config());
    const state = stateOf(proxy.doc(), proxy.tag());
    const changes = three(state);
    const outcome = await exclusionsApi.writeAll(state, changes);
    expect(sent(proxy)).toEqual([
      { path: EXCLUDED_LOGINS_PATH, ifMatch: '"t1"', status: 200, tag: '"t2"' },
      { path: '/config/api-keys/claude', ifMatch: '"t2"', status: 200, tag: '"t3"' },
      { path: '/config/api-keys/gemini', ifMatch: '"t3"', status: 200, tag: '"t4"' },
    ]);
    expect(outcome).toEqual({ written: changes, unwritten: [], failure: null, tag: '"t4"' });
    expect(writtenOf(outcome)).toBe('all');
    // Nothing is read in between, and nothing is sent without a condition.
    expect(proxy.gets()).toEqual([]);
    expect(proxy.unconditional).toBe(0);
    // The file holds the three exclusions, and the rest as it was.
    const after = stateOf(proxy.doc(), proxy.tag());
    const excluding = readExclusions(after)
      .exclusions.filter((exclusion) => exclusion.rule === MODEL)
      .map((exclusion) => exclusion.place.id);
    expect(excluding.sort()).toEqual(['claude/1/0', 'gemini/0/0', 'logins:claude']);
    expect((proxy.doc()['api-keys'] as Doc).codex).toEqual(
      (fakeProxy(config()).doc()['api-keys'] as Doc).codex
    );
  });

  test('the file changed between two parts: the second is a 412, the first stays, and nothing after it is sent', async () => {
    const proxy = fakeProxy(config());
    const state = stateOf(proxy.doc(), proxy.tag());
    const changes = three(state);
    // Someone saves elsewhere after the first part landed.
    proxy.beforePut(2, () =>
      proxy.foreign((doc) => {
        (doc as Doc)['config-version'] = 9;
      })
    );
    const outcome = await exclusionsApi.writeAll(state, changes);
    expect(sent(proxy)).toEqual([
      { path: EXCLUDED_LOGINS_PATH, ifMatch: '"t1"', status: 200, tag: '"t2"' },
      { path: '/config/api-keys/claude', ifMatch: '"t2"', status: 412, tag: '"t3"' },
    ]);
    expect(outcome.written).toEqual([changes[0]]);
    expect(outcome.unwritten).toEqual([changes[1], changes[2]]);
    expect(outcome.failure?.reason).toBe('changed');
    // Some of it, not all: what the row that asked is told.
    expect(writtenOf(outcome)).toBe('part');
    // The tag of what did land: the page waits on it.
    expect(outcome.tag).toBe('"t2"');
    // Only what was asked is in the file: the first place excluded, the other two untouched, the foreign save kept.
    expect(((proxy.doc().oauth as Doc)['excluded-models'] as Doc).claude).toEqual([
      'claude-opus-4-1',
      MODEL,
    ]);
    expect((proxy.doc()['api-keys'] as Doc).claude).toEqual(
      (fakeProxy(config()).doc()['api-keys'] as Doc).claude
    );
    expect(proxy.doc()['config-version']).toBe(9);
  });

  test('the first part refused, or the file changed before it: nothing is written, and nothing more is sent', async () => {
    const changed = fakeProxy(config());
    const stale = stateOf(changed.doc(), changed.tag());
    changed.foreign((doc) => {
      (doc as Doc)['config-version'] = 9;
    });
    const before = structuredClone(changed.doc());
    const first = await exclusionsApi.writeAll(stale, three(stale));
    expect(first).toMatchObject({ written: [], failure: { reason: 'changed' }, tag: null });
    expect(first.unwritten).toHaveLength(3);
    expect(writtenOf(first)).toBe('none');
    expect(sent(changed).map((put) => put.status)).toEqual([412]);
    expect(changed.doc()).toEqual(before);

    const refusing = fakeProxy(config());
    refusing.failPut(1, { status: 422, message: 'excluded-models must be a map' });
    const state = stateOf(refusing.doc(), refusing.tag());
    const refused = await exclusionsApi.writeAll(state, three(state));
    expect(refused.failure).toEqual({
      reason: 'refused',
      message: 'excluded-models must be a map',
    });
    expect(refused.written).toEqual([]);
    expect(refusing.puts()).toHaveLength(1);
  });

  test('a later part that fails otherwise ends it the same way: a 500, no answer, a success that is not a 200', async () => {
    for (const [fault, reason] of [
      [{ status: 500, message: 'disk full' }, 'error'],
      [{ reject: 'socket hang up' }, 'error'],
      [{ accepted: 202, lands: true }, 'error'],
      [{ status: 400, message: 'bad list' }, 'refused'],
    ] as const) {
      const proxy = fakeProxy(config());
      proxy.failPut(2, fault);
      const state = stateOf(proxy.doc(), proxy.tag());
      const changes = three(state);
      const outcome = await exclusionsApi.writeAll(state, changes);
      expect([reason, outcome.failure?.reason]).toEqual([reason, reason]);
      expect(outcome.written).toEqual([changes[0]]);
      expect(outcome.unwritten).toEqual([changes[1], changes[2]]);
      expect(outcome.tag).toBe('"t2"');
      // The part that was not confirmed is not sent again, and the one after it never.
      expect(proxy.puts()).toHaveLength(2);
    }
  });

  test('no tag, no write: a read without one sends nothing, and an answer without one sends nothing after it', async () => {
    const proxy = fakeProxy(config());
    const untagged = stateOf(proxy.doc(), null);
    const none = await exclusionsApi.writeAll(untagged, three(untagged));
    expect(none).toMatchObject({ written: [], failure: { reason: 'no-tag' }, tag: null });
    expect(none.unwritten).toHaveLength(3);
    expect(proxy.puts()).toEqual([]);

    // The first write lands and answers no tag: the next one has nothing to be conditional on.
    proxy.answerTag = (n) => n !== 1;
    const state = stateOf(proxy.doc(), proxy.tag());
    const changes = three(state);
    const outcome = await exclusionsApi.writeAll(state, changes);
    expect(outcome.written).toEqual([changes[0]]);
    expect(outcome.unwritten).toEqual([changes[1], changes[2]]);
    expect(outcome.failure?.reason).toBe('no-tag');
    expect(outcome.tag).toBeNull();
    expect(proxy.puts()).toHaveLength(1);
    expect(proxy.unconditional).toBe(0);
    // One part alone needs no tag back: it is written, and that is all.
    const single = fakeProxy(config());
    single.answerTag = () => false;
    const one = stateOf(single.doc(), single.tag());
    expect(await exclusionsApi.writeAll(one, three(one).slice(0, 1))).toMatchObject({
      unwritten: [],
      failure: null,
      tag: null,
    });
  });

  test('the management connection changed between two parts: it stops there, and says so by rejecting', async () => {
    const proxy = fakeProxy(config());
    const state = stateOf(proxy.doc(), proxy.tag());
    // Another gateway is signed in to while the first part is on its way (`restoreProxy` puts the client back).
    let revision = 1;
    apiClient.getConnectionRevision = () => revision;
    proxy.beforePut(1, () => {
      revision = 2;
    });
    const failed = await exclusionsApi
      .writeAll(state, three(state))
      .catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(DOMException);
    expect((failed as DOMException).name).toBe('AbortError');
    // The second part was never sent to the other gateway.
    expect(proxy.puts()).toHaveLength(1);
  });

  test('`write`, the single change, is as it was: one request, the tag back, an error thrown', () => {
    const source = readFileSync('src/provimux/pages/excluded/exclusionsApi.ts', 'utf8');
    const write = source.slice(
      source.indexOf('  async write('),
      source.indexOf('  /**\n   * Several changes')
    );
    expect(write).toContain('const { path, body } = planExclusion(read.document, change);');
    expect(write).toContain('return await putWithTag(path, body, read.etag);');
    expect(write).not.toContain('planExclusions');
  });
});

describe('the page while a write runs', () => {
  const read = (state: AliasState): PageState => pageStep(INITIAL_PAGE, { type: 'read-answered', state });

  test('a write starts only over a draft without edits, locks the page, and ends; a read landing meanwhile is dropped', () => {
    const page = read(stateOf(config()));
    const writing = pageStep(page, { type: 'write-started' });
    expect(writing).toMatchObject({ saving: true, writing: true });
    expect(pageStep(writing, { type: 'write-started' })).toBe(writing);
    // A read that answers during the write is dropped; the page reads again when it ends.
    const dropped = pageStep(pageStep(writing, { type: 'read-started' }), {
      type: 'read-answered',
      state: stateOf(config(), '"t9"'),
    });
    expect(dropped.draft!.base.etag).toBe('"t1"');
    expect(pageStep(writing, { type: 'write-ended' })).toMatchObject({ saving: false, writing: false });
    // A names save in progress is not ended by a write's end.
    const saving = pageStep(page, { type: 'save-started' });
    expect(pageStep(saving, { type: 'write-ended' })).toBe(saving);
  });

  test('with names edited and not saved, no write starts', () => {
    const page = read(stateOf(config()));
    const edited = pageStep(page, {
      type: 'edited',
      change: (draft) => ({ ...draft, priorities: { 'claude/0/0': 7 } }),
    });
    expect(pageStep(edited, { type: 'write-started' })).toBe(edited);
  });
});

describe('the view', () => {
  const ownerWithExclusions = (): Doc => {
    const doc = structuredClone(ownerFixture('config')) as Doc;
    doc.oauth = {
      ...(doc.oauth as Doc),
      'excluded-models': { claude: ['claude-opus-4-1'], codex: ['gpt-6-*'] },
    };
    return doc;
  };
  const ownerState = (): AliasState => ({ ...readAliasState(ownerWithExclusions(), FILES), etag: '"o1"' });

  const renderView = (state: AliasState, served: ProvimuxModelRoutesResponse | null, dirty = false) =>
    renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ExcludedView, {
          state,
          locked: false,
          dirty,
          writing: null,
          routes: served,
          routesKnown: served !== null,
          filter: { query: '', service: 'all' },
          onFilter: () => undefined,
          onWrite: async () => true,
        })
      )
    );

  test('one card per model: where, which kind, served nowhere or by whom; the login files and OpenAI-compatible lines', async () => {
    await i18n.changeLanguage('en');
    const served = routes({ 'gpt-6-mini': [['li-codex-1', 'oauth', 'codex']] });
    const html = renderView(stateOf(config()), served);
    const text = textOf(html);
    expect(text).toContain('8 exclusions');
    expect(text).toContain('claude-opus-4-1');
    expect(text).toContain('Every Claude subscription');
    expect(text).toContain('1 login now');
    expect(text).toContain('Claude API key');
    expect(text).toContain('from its connection “anthropic”, shared by 2 keys');
    expect(text).toContain('turned off');
    expect(text).toContain('Served nowhere now');
    expect(text).toContain('pattern');
    expect(text).toContain('No subscription now');
    // The one line on what is in login files, with the link to Subscriptions; OpenAI-compatible entries named.
    expect(text).toContain('That file is never downloaded here');
    expect(text).toContain('See them in Subscriptions');
    expect(text).toContain('OpenAI-compatible entries (openrouter) have no exclusions');
    // A key's place links to its account on Accounts.
    expect(html).toContain('href="/provimux/accounts?account=ak-claude-3"');
    // No stored key is rendered.
    expect(html).not.toContain('fixture-anthropic-key');
  });

  test('while a change of names is being saved, it says why nothing can be changed; an empty install says what exclusions are', async () => {
    await i18n.changeLanguage('en');
    const html = renderView(stateOf(config()), null, true);
    expect(textOf(html)).toContain('A change to your virtual models is being saved.');
    expect(html).toMatch(/disabled=""[^>]*><span><svg[^]*?<\/svg>Exclude a model/);
    expect(textOf(html)).toContain('Whether another account still serves it isn');
    const empty = config();
    delete (empty.oauth as Doc)['excluded-models'];
    (empty['api-keys'] as Doc).claude = [];
    (empty['api-keys'] as Doc).codex = [];
    expect(textOf(renderView(stateOf(empty), null))).toContain('No model is excluded');
  });

  test("Models: the view is the address's, and a name excluded somewhere links there", async () => {
    await i18n.changeLanguage('en');
    expect(explicitViewOf(new URLSearchParams('tab=excluded'))).toBe('excluded');
    expect(explicitViewOf(new URLSearchParams('view=problems'))).toBeNull();
    expect(excludedAddress('claude-opus-4-1')).toBe('/provimux/models?tab=excluded&model=claude-opus-4-1');
    // The link's model fills the page's one search, which narrows Excluded as it narrows the other views.
    expect(initialModelsFilter(new URLSearchParams('tab=excluded&model=claude-opus-4-1'))).toEqual({
      ...EMPTY_MODELS_FILTER,
      query: 'claude-opus-4-1',
    });

    const page = pageStep(INITIAL_PAGE, { type: 'read-answered', state: ownerState() });
    const body = (tab: ModelsView, filter: Partial<ModelsFilter> = {}) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(ModelsBody, {
            tab,
            page,
            routes: ownerRoutes(),
            routesKnown: true,
            routesError: null,
            routesOffsetMs: OWNER_NOW - Date.now(),
            lists: ownerLists(),
            usage: null,
            nowMs: OWNER_NOW,
            filter: { ...EMPTY_MODELS_FILTER, ...filter },
            onFilter: () => undefined,
            onCommit: async () => 'saved' as const,
            devin: {
              logins: { enabled: 0, disabled: 0 },
              read: () => undefined,
            } as never,
            onRoutesChanged: () => undefined,
            onRetry: () => undefined,
            onDismiss: () => undefined,
          })
        )
      );
    const names = body('provider', { query: 'claude-opus-4-1' });
    expect(names).toContain('href="/provimux/models?tab=excluded&amp;model=claude-opus-4-1"');
    expect(textOf(names)).toContain('Excluded in 1 place');
    // A name a pattern takes out is marked too; one no rule matches is not.
    expect(textOf(body('provider', { query: 'gpt-6-mini' }))).toContain('Excluded in 1 place');
    expect(textOf(body('provider', { query: 'gemini-3-pro' }))).not.toContain('Excluded in');

    // The third view shows the exclusions, not the names; its tab counts its cards.
    const excluded = body('excluded');
    expect(tabsOf(excluded)[2]).toEqual(['Excluded 2', true]);
    const panel = panelOf(excluded)!;
    expect(panel).toContain('Every Claude subscription');
    expect(panel).toContain('gpt-6-*');
    expect(panel).toContain('Exclude a model');
    expect(panel).not.toContain('Virtual model');
    // No settings of the names below it, and no search of its own: the page's is the one.
    expect(textOf(excluded)).not.toContain("Each login's own model list");
    expect(excluded.match(/<input[^>]*type="search"/g)).toHaveLength(1);
  });

  test('Models: the page’s search and "Served by" narrow Excluded too, and an empty result names the view that holds matches', async () => {
    await i18n.changeLanguage('en');
    const page = pageStep(INITIAL_PAGE, { type: 'read-answered', state: ownerState() });
    const body = (filter: Partial<ModelsFilter>) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(ModelsBody, {
            tab: 'excluded',
            page,
            routes: ownerRoutes(),
            routesKnown: true,
            routesError: null,
            routesOffsetMs: OWNER_NOW - Date.now(),
            lists: ownerLists(),
            usage: null,
            nowMs: OWNER_NOW,
            filter: { ...EMPTY_MODELS_FILTER, ...filter },
            onFilter: () => undefined,
            onCommit: async () => 'saved' as const,
            devin: {
              logins: { enabled: 0, disabled: 0 },
              read: () => undefined,
            } as never,
            onRoutesChanged: () => undefined,
            onRetry: () => undefined,
            onDismiss: () => undefined,
          })
        )
      );
    // A model a pattern takes out finds the pattern; the tab's count follows the search.
    const mini = body({ query: 'gpt-6-mini' });
    expect(tabsOf(mini)[2]).toEqual(['Excluded 1', true]);
    expect(panelOf(mini)).toContain('gpt-6-*');
    expect(panelOf(mini)).not.toContain('claude-opus-4-1');
    // "Served by" a login type: only the exclusions of its subscriptions.
    const claude = body({ provider: 'login:claude' });
    expect(tabsOf(claude)[2]).toEqual(['Excluded 1', true]);
    expect(panelOf(claude)).toContain('claude-opus-4-1');
    expect(panelOf(claude)).not.toContain('gpt-6-*');
    // Nothing excluded matches, a provider model does: the view says so, one press away.
    const gemini = body({ query: 'gemini-3-pro' });
    expect(tabsOf(gemini)).toEqual([
      ['Provider models 2', false],
      ['Virtual models 0', false],
      ['Excluded 0', true],
    ]);
    expect(panelOf(gemini)).toContain('No excluded model matches the search and filters.');
    expect(panelOf(gemini)).toContain('Show the 2 provider models that match');
    expect(panelOf(gemini)).not.toContain('Nothing matches in the other views either.');
    // Nothing matches anywhere: it says that too, and offers to clear the filters.
    const nowhere = panelOf(body({ query: 'no-such-model-anywhere' }))!;
    expect(nowhere).toContain('No excluded model matches the search and filters.');
    expect(nowhere).toContain('Nothing matches in the other views either.');
    expect(nowhere).toContain('Clear filters');
    // A "Show" view asks about routes, which a rule does not have: none is listed, and the view says where.
    const several = body({ view: 'several' });
    expect(tabsOf(several)[2]).toEqual(['Excluded 0', true]);
    expect(panelOf(several)).toMatch(/Show the \d+ virtual models that match/);
  });

  test('routes read from a real answer: a model still served elsewhere is named', async () => {
    await i18n.changeLanguage('en');
    const state = ownerState();
    const items = excludedModels(readExclusions(state).exclusions, ownerRoutes());
    const opus = items.find((item) => item.key === 'claude-opus-4-1')!;
    // The owner's routes still list claude-opus-4-1: something else serves it, and the card says who.
    expect(opus.stillServed!.length).toBeGreaterThan(0);
    const html = renderView(state, readModelRoutes(ownerFixture('model-routes')));
    expect(textOf(html)).toMatch(/Still served by \d+ accounts?/);
  });
});

describe('strings in seven languages', () => {
  test('every language has the excluded view, the tabs, the mark and the menu drawer', () => {
    for (const language of ['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr']) {
      const own = JSON.parse(readFileSync(`src/provimux/locales/${language}.json`, 'utf8')).provimux;
      expect(own.nav.advanced_settings).toBeTruthy();
      expect(own.nav_meta.advanced_settings).toBeTruthy();
      expect(own.models.tab_excluded).toBeTruthy();
      expect(own.models.excluded_mark_other).toContain('{{count}}');
      expect(own.excluded.login_files).toBeTruthy();
      expect(own.excluded.composer.problem_covered).toContain('{{pattern}}');
      // The menu's old group name is gone from Accounts' lines too.
      expect(JSON.stringify(own.accounts)).not.toMatch(
        /All settings|全部设置|全部設定|Все настройки|Mọi cài đặt|전체 설정|Tüm ayarlar/
      );
    }
  });
});
