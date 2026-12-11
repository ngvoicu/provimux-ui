// Putting a model an API key offers without a row behind a virtual model: the gate that says when it is safe,
// the two rows it writes, the name it blocks, and how a pick taken back leaves a key without rows.
import { describe, expect, test } from 'bun:test';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFilesResponse } from '@/types/authFile';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type { ProvimuxModelRoutesResponse } from '@/provimux/api/types';
import {
  addKeyAlias,
  addKeyModel,
  discard,
  removeRow,
  startDraft,
} from '@/provimux/pages/aliases/draft';
import { planCommit, planWrites } from '@/provimux/pages/aliases/plan';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasDraft, AliasState } from '@/provimux/pages/aliases/types';
import { pickableModels, type PickableKey } from '@/provimux/pages/keyLists/keyLists';
import { buildNames } from '@/provimux/pages/models/catalogBuild';
import {
  addToName,
  candidatesFor,
  firstRowKeys,
  listlessKeys,
  offeredOf,
  pickableOf,
  removable,
  removeName,
  type Candidate,
} from '@/provimux/pages/models/catalogEdits';
import { droppedBySave } from '@/provimux/pages/models/onlyVirtualModelsAnswer';
import { geminiLoginRow, keyListRow, ownerKeyLists } from './support/keyLists';
import { OWNER_NOW, nameOf, ownerFixture, ownerRoutes, ownerState } from './support/models';

type Doc = Record<string, unknown>;

const others = () => readVirtualModels(ownerFixture('virtual-models')).others;
const GEMINI = 'gemini/0/0';
const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-3-flash',
  'gemini-3-flash-lite',
  'gemini-3-pro',
];

/** The gate over the owner's configuration, with the lists given. */
const gate = (
  lists: ReturnType<typeof ownerKeyLists> | null,
  state: AliasState = ownerState(),
  routes: ProvimuxModelRoutesResponse | null = ownerRoutes()
) => pickableOf(state, { lists, routes, others: others(), nowMs: OWNER_NOW });

/** The owner's configuration, changed, read as the page reads it. */
const stateWith = (change: (config: Doc) => void): AliasState => {
  const config = structuredClone(ownerFixture('config')) as Doc;
  change(config);
  return {
    ...readAliasState(
      config,
      normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files
    ),
    etag: '"owner-1"',
  };
};
const apiKeys = (config: Doc) => config['api-keys'] as Record<string, Array<Doc & { keys: Doc[] }>>;

const candidate = (
  draft: AliasDraft,
  target: string,
  key: string,
  pickable = gate(ownerKeyLists())
) => candidatesFor(draft, ownerRoutes(), target, others(), pickable).find((c) => c.key === key);
const rowsOf = (draft: AliasDraft, entryId: string) =>
  draft.rows
    .filter((row) => row.entryId === entryId)
    .map((row) => ({ name: row.upstream, alias: row.alias }));

// --- the gate ---------------------------------------------------------------------------------------------

describe('the gate: when a key’s models beyond its rows can go behind a virtual model', () => {
  test('a Gemini key on Google’s own host without rows, its list held and healthy: every model its index serves', () => {
    expect(gate(ownerKeyLists())).toEqual(new Map([[GEMINI, GEMINI_MODELS]]));
  });

  test('with the switch on its models are held back: read from what the gateway holds back', () => {
    // Nothing of the key is served, so the routes name none of its models.
    const routes = ownerRoutes();
    const none = {
      ...routes,
      models: routes.models.filter(
        (model) => !model.routes.some((route) => route.auth_index === 'ak-gemini-1')
      ),
    };
    expect(gate(ownerKeyLists(), ownerState(), none).get(GEMINI)).toEqual(GEMINI_MODELS);
    // Without either read there is nothing to offer.
    const empty = pickableOf(ownerState(), {
      lists: ownerKeyLists(),
      routes: none,
      others: null,
      nowMs: OWNER_NOW,
    });
    expect(empty.has(GEMINI)).toBe(false);
  });

  test('its list a day old, or with a newer fetch that failed: not offered (a first row would sit on a failing list)', () => {
    const old = ownerKeyLists({
      logins: [geminiLoginRow({ live: { fetched_at: '2026-11-23T13:00:00.000Z' } })],
    });
    expect(gate(old).has(GEMINI)).toBe(false);
    const failing = ownerKeyLists({
      logins: [
        geminiLoginRow({
          live: {
            last_failure: { at: '2026-11-24T13:45:00.000Z', kind: 'http_status', status: 500 },
          },
        }),
      ],
    });
    expect(gate(failing).has(GEMINI)).toBe(false);
    // A failure older than the held list is history: the list was fetched after it.
    const recovered = ownerKeyLists({
      logins: [
        geminiLoginRow({
          live: {
            last_failure: { at: '2026-11-24T12:00:00.000Z', kind: 'http_status', status: 500 },
          },
        }),
      ],
    });
    expect(gate(recovered).get(GEMINI)).toEqual(GEMINI_MODELS);
  });

  test('no list held, an expired one, or a list not in use: not offered', () => {
    for (const row of [
      geminiLoginRow({ live: { held: false, fetched_at: null } }),
      geminiLoginRow({ live: { held: false, expired: true } }),
      geminiLoginRow({ source: 'config' }),
    ]) {
      expect(gate(ownerKeyLists({ logins: [row] })).has(GEMINI)).toBe(false);
    }
  });

  test('set to a fixed list, or live lists off: its service is not asked, so not offered', () => {
    const notAsked = geminiLoginRow({ live: { supported: false, held: false } });
    const fixed = stateWith((config) => {
      apiKeys(config).gemini[0].keys[0]['fixed-models'] = true;
    });
    expect(gate(ownerKeyLists({ logins: [notAsked] }), fixed).has(GEMINI)).toBe(false);
    expect(gate(ownerKeyLists({ logins: [notAsked], liveLists: false })).has(GEMINI)).toBe(false);
  });

  test('a server without key lists, or lists not read: nothing beyond the rows, for any key', () => {
    expect(gate(ownerKeyLists({ keys: null })).size).toBe(0);
    expect(gate(null).size).toBe(0);
  });

  test('a Gemini key with its own address, and Claude, Codex, xAI, Meta, Interactions and Vertex keys without rows: no row to read, not offered', () => {
    const keys: PickableKey[] = [
      'gemini',
      'claude',
      'codex',
      'xai',
      'meta',
      'interactions',
      'vertex',
    ].map((family, index) => ({
      id: `${family}/0/0`,
      authIndexes: [`ak-${index}`],
      prefix: null,
      hasRows: false,
      compatible: false,
      // A Gemini key with its own address: not Google's host.
      gemini: family === 'gemini' ? { fixed: false, googleHost: false } : null,
    }));
    // The routes serve models on every one of those indexes; no `keys` row and no `logins` row names them.
    const route = (index: number) => ({ kind: 'apikey', auth_index: `ak-${index}` });
    const routes = {
      models: keys.map((_key, index) => ({ id: `model-${index}`, routes: [route(index)] })),
    } as unknown as ProvimuxModelRoutesResponse;
    expect(
      pickableModels(keys, { lists: ownerKeyLists({ logins: [] }), routes, nowMs: OWNER_NOW }).size
    ).toBe(0);
  });

  test('a built-in key without rows that a server gave a keys row: never offered, even on a healthy list', () => {
    // The configuration read now says the key has no rows: its first row would leave it with that row alone,
    // whatever an answer of the lists (an older one, or a server's) says it learned.
    const key: PickableKey = {
      id: 'claude/0/0',
      authIndexes: ['ak-x'],
      prefix: null,
      hasRows: false,
      compatible: false,
      gemini: null,
    };
    const models = (live: Doc) =>
      pickableModels([key], {
        lists: ownerKeyLists({ keys: [keyListRow('ak-x', 'claude', ['claude-next'], { live })] }),
        routes: null,
        nowMs: OWNER_NOW,
      }).get(key.id);
    expect(models({})).toBeUndefined();
    expect(models({ fetched_at: '2026-11-23T13:00:00.000Z' })).toBeUndefined();
    // A Gemini key on Google's own host is the one key a first row is offered on, its keys row healthy.
    const gemini: PickableKey = { ...key, id: GEMINI, gemini: { fixed: false, googleHost: true } };
    const ofGemini = (live: Doc) =>
      pickableModels([gemini], {
        lists: ownerKeyLists({ keys: [keyListRow('ak-x', 'gemini', ['gemini-next'], { live })] }),
        routes: null,
        nowMs: OWNER_NOW,
      }).get(GEMINI);
    expect(ofGemini({})).toEqual(['gemini-next']);
    expect(ofGemini({ fetched_at: '2026-11-23T13:00:00.000Z' })).toBeUndefined();
  });

  test('a key with rows: what it learned, while its list is in use; a failing list still only adds', () => {
    const learned = ['claude-fable-5-2', 'claude-brook-5-1'];
    const lists = (change = {}) =>
      ownerKeyLists({ keys: [keyListRow('ak-anthropic-1', 'claude', learned, change)] });
    expect(gate(lists()).get('claude/0/0')).toEqual([...learned].sort());
    // One more row on a key that has rows drops nothing, whatever the state of its list.
    expect(
      gate(lists({ live: { fetched_at: '2026-11-22T13:00:00.000Z' } })).get('claude/0/0')
    ).toEqual([...learned].sort());
    // Not in use (waiting, expired, fixed, live lists off): it serves its rows alone, so nothing more is offered.
    expect(gate(lists({ source: 'config' })).has('claude/0/0')).toBe(false);
    expect(gate(lists({ live: { held: false, expired: true } })).has('claude/0/0')).toBe(false);
    expect(gate(lists({ notAsked: 'fixed', fixed: true })).has('claude/0/0')).toBe(false);
    expect(gate(lists({ notAsked: 'live_lists_off' })).has('claude/0/0')).toBe(false);
  });

  test('an OpenAI-compatible entry: what its keys learned, with or without rows', () => {
    const lists = ownerKeyLists({
      keys: [keyListRow('ak-openrouter-1', 'openai-compatibility', ['openai/o5', 'x-ai/grok-6'])],
    });
    expect(gate(lists).get('openai-compatibility/0/g')).toEqual(['openai/o5', 'x-ai/grok-6']);
    const rowless = stateWith((config) => {
      delete apiKeys(config)['openai-compatibility'][0].models;
    });
    expect(gate(lists, rowless).get('openai-compatibility/0/g')).toEqual([
      'openai/o5',
      'x-ai/grok-6',
    ]);
  });

  test('a key turned off offers nothing; a prefix and a thinking level are not part of a model’s id', () => {
    const off = stateWith((config) => {
      apiKeys(config).gemini[0].keys[0]['excluded-models'] = ['*'];
    });
    expect(gate(ownerKeyLists(), off).has(GEMINI)).toBe(false);
    const key: PickableKey = {
      id: GEMINI,
      authIndexes: ['ak-gemini-1'],
      prefix: 'team',
      hasRows: false,
      compatible: false,
      gemini: { fixed: false, googleHost: true },
    };
    const mine = [{ kind: 'apikey', auth_index: 'ak-gemini-1' }];
    const routes = {
      models: [
        { id: 'team/gemini-3-pro', routes: mine },
        { id: 'gemini-3-pro', routes: mine },
        { id: 'gemini-3-pro(high)', routes: mine },
        { id: 'someone-elses', routes: [{ kind: 'apikey', auth_index: 'ak-other' }] },
        { id: 'a-login-model', routes: [{ kind: 'oauth', auth_index: 'ak-gemini-1' }] },
      ],
    } as unknown as ProvimuxModelRoutesResponse;
    expect(
      pickableModels([key], { lists: ownerKeyLists(), routes, nowMs: OWNER_NOW }).get(GEMINI)
    ).toEqual(['gemini-3-pro']);
  });
});

// --- the picker's candidates -------------------------------------------------------------------------------

describe('candidates: a key’s rows, then what the gate lets through', () => {
  test('without the gate’s map nothing changes: a key offers its rows, a key without rows nothing', () => {
    const draft = startDraft(ownerState());
    const baseline = candidatesFor(draft, ownerRoutes(), 'sol', others());
    expect(candidatesFor(draft, ownerRoutes(), 'sol', others(), null)).toEqual(baseline);
    expect(candidatesFor(draft, ownerRoutes(), 'sol', others(), new Map())).toEqual(baseline);
    expect(baseline.some((c) => c.entryId === GEMINI)).toBe(false);
    expect(baseline.some((c) => 'learned' in c)).toBe(false);
    expect(listlessKeys(draft).map((entry) => entry.id)).toEqual([GEMINI]);
  });

  test('the Gemini key’s models are offered, marked as having no row yet, and it leaves the "no model list" note', () => {
    const draft = startDraft(ownerState());
    const pickable = gate(ownerKeyLists());
    const offered = candidatesFor(draft, ownerRoutes(), 'flash', others(), pickable).filter(
      (c) => c.entryId === GEMINI
    );
    expect(offered.map((c) => [c.upstream, c.blocked, c.learned])).toEqual(
      GEMINI_MODELS.map((model) => [model, null, true])
    );
    expect(listlessKeys(draft, pickable)).toEqual([]);
    // A list that fails the gate keeps the key in the note.
    const failing = gate(ownerKeyLists({ logins: [geminiLoginRow({ source: 'config' })] }));
    expect(listlessKeys(draft, failing).map((entry) => entry.id)).toEqual([GEMINI]);
  });

  test('a key with rows: its rows as before, then the models it learned', () => {
    const draft = startDraft(ownerState());
    const pickable = gate(
      ownerKeyLists({ keys: [keyListRow('ak-anthropic-1', 'claude', ['claude-fable-5-2'])] })
    );
    const offered = candidatesFor(draft, ownerRoutes(), 'fable', others(), pickable).filter(
      (c) => c.entryId === 'claude/0/0'
    );
    expect(offered.map((c) => [c.upstream, c.learned ?? false])).toEqual([
      ['claude-opus-5-5', false],
      ['claude-sonnet-5-5', false],
      ['claude-haiku-5-5', false],
      ['claude-fable-5-2', true],
    ]);
  });

  test('a key whose model list the page could not read offers nothing beyond it', () => {
    const unread = stateWith((config) => {
      apiKeys(config).gemini[0].keys[0].models = 'not-a-list';
    });
    expect(unread.unread).toContain('api-keys.gemini[0].keys[0].models');
    const draft = startDraft(unread);
    const pickable = new Map([[GEMINI, GEMINI_MODELS]]);
    expect(
      candidatesFor(draft, ownerRoutes(), 'flash', others(), pickable).some(
        (c) => c.entryId === GEMINI
      )
    ).toBe(false);
    expect(addKeyModel(draft, GEMINI, 'gemini-3-pro')).toBe(draft);
  });
});

// --- rule 1: the model keeps its own name --------------------------------------------------------------------

describe('a pick writes two rows, so the model keeps its own name on that key', () => {
  const picked = (name: string, model = 'gemini-3-pro') => {
    const draft = startDraft(ownerState());
    return addToName(draft, candidate(draft, name, `${GEMINI}\n${model}`)!, name);
  };

  test('{ name: X } then { name: X, alias: V }, on the key itself', () => {
    const draft = picked('pro');
    expect(rowsOf(draft, GEMINI)).toEqual([
      { name: 'gemini-3-pro', alias: null },
      { name: 'gemini-3-pro', alias: 'pro' },
    ]);
    const writes = planWrites(draft);
    expect(writes.map((write) => write.path)).toEqual(['/config/api-keys/gemini']);
    const groups = writes[0].body as Array<Doc & { keys: Doc[] }>;
    expect(groups[0].keys[0].models).toEqual([
      { name: 'gemini-3-pro' },
      { name: 'gemini-3-pro', alias: 'pro' },
    ]);
    // Everything else of the key is written as it was read.
    const stored = apiKeys(ownerFixture('config') as Doc).gemini[0].keys[0];
    expect({ ...groups[0].keys[0], models: undefined }).toEqual({ ...stored, models: undefined });
  });

  test('a second pick of the same key adds its two rows after the first ones', () => {
    const first = picked('pro');
    const next = addToName(first, candidate(first, 'pro2', `${GEMINI}\ngemini-2.5-pro`)!, 'pro2');
    expect(rowsOf(next, GEMINI)).toEqual([
      { name: 'gemini-3-pro', alias: null },
      { name: 'gemini-3-pro', alias: 'pro' },
      { name: 'gemini-2.5-pro', alias: null },
      { name: 'gemini-2.5-pro', alias: 'pro2' },
    ]);
  });

  test('a second name for a model picked already: one more alias row, the bare row once', () => {
    const first = picked('pro');
    const again = candidate(first, 'best', `${GEMINI}\ngemini-3-pro`)!;
    // It has a row now (in the draft): an ordinary second name.
    expect(again.learned).toBeUndefined();
    expect(rowsOf(addToName(first, again, 'best'), GEMINI)).toEqual([
      { name: 'gemini-3-pro', alias: null },
      { name: 'gemini-3-pro', alias: 'pro' },
      { name: 'gemini-3-pro', alias: 'best' },
    ]);
  });

  test('the name is the model’s own, in any case: the bare row alone, never { name: X, alias: x }', () => {
    const draft = startDraft(ownerState());
    const model: Candidate = {
      key: `${GEMINI}\ngemini-3-pro`,
      entryId: GEMINI,
      store: 'api-key',
      upstream: 'gemini-3-pro',
      blocked: null,
      learned: true,
    };
    for (const name of ['gemini-3-pro', 'Gemini-3-PRO', '  gemini-3-pro ']) {
      expect({ name, rows: rowsOf(addToName(draft, model, name), GEMINI) }).toEqual({
        name,
        rows: [{ name: 'gemini-3-pro', alias: null }],
      });
    }
  });

  test('a key with rows: the learned model gets its bare row after the key’s rows, then the alias row', () => {
    const lists = ownerKeyLists({
      keys: [keyListRow('ak-anthropic-1', 'claude', ['claude-fable-5-2'])],
    });
    const draft = startDraft(ownerState());
    const next = addToName(
      draft,
      candidate(draft, 'fable', 'claude/0/0\nclaude-fable-5-2', gate(lists))!,
      'fable'
    );
    expect(rowsOf(next, 'claude/0/0').slice(-2)).toEqual([
      { name: 'claude-fable-5-2', alias: null },
      { name: 'claude-fable-5-2', alias: 'fable' },
    ]);
    const groups = planWrites(next)[0].body as Array<
      Doc & { keys: Array<Doc & { models: Doc[] }> }
    >;
    expect(groups[0].keys[0].models).toEqual([
      { name: 'claude-opus-5-5' },
      { name: 'claude-sonnet-5-5' },
      { name: 'claude-haiku-5-5', alias: 'haiku' },
      { name: 'claude-fable-5-2' },
      { name: 'claude-fable-5-2', alias: 'fable' },
    ]);
  });

  test('an OpenAI-compatible entry: the two rows land on the entry, after its rows', () => {
    const lists = ownerKeyLists({
      keys: [keyListRow('ak-openrouter-1', 'openai-compatibility', ['openai/o5'])],
    });
    const draft = startDraft(ownerState());
    const next = addToName(
      draft,
      candidate(draft, 'o5', 'openai-compatibility/0/g\nopenai/o5', gate(lists))!,
      'o5'
    );
    const groups = planWrites(next)[0].body as Array<Doc & { models: Doc[] }>;
    expect(groups[0].models.slice(-2)).toEqual([
      { name: 'openai/o5' },
      { name: 'openai/o5', alias: 'o5' },
    ]);
  });

  test('with the switch on, the save stops no name: the footer has nothing to warn about', () => {
    expect(droppedBySave(picked('pro'), { kept: new Set(), spelled: new Map() })).toEqual([]);
  });

  test('addKeyModel: one bare row, once; refused for a login type and for no model', () => {
    const draft = startDraft(ownerState());
    const once = addKeyModel(draft, GEMINI, ' gemini-3-pro ');
    expect(rowsOf(once, GEMINI)).toEqual([{ name: 'gemini-3-pro', alias: null }]);
    expect(addKeyModel(once, GEMINI, 'gemini-3-pro')).toBe(once);
    expect(addKeyModel(draft, 'claude/0/0', 'claude-opus-5-5')).toBe(draft);
    expect(addKeyModel(draft, 'login/claude', 'claude-opus-5-5')).toBe(draft);
    expect(addKeyModel(draft, GEMINI, '  ')).toBe(draft);
    // A name still needs a row of the model: an entry without rows takes the model first.
    expect(addKeyAlias(draft, GEMINI, 'gemini-3-pro', 'pro')).toBe(draft);
    expect(rowsOf(addKeyAlias(once, GEMINI, 'gemini-3-pro', 'pro'), GEMINI)).toHaveLength(2);
  });
});

// --- rule 2: a name that is one of the key's own models ------------------------------------------------------

describe('a name equal to a model the same key serves without a row is refused', () => {
  test('on the Gemini key: another of its models cannot take the name, in any case', () => {
    const draft = startDraft(ownerState());
    const pickable = gate(ownerKeyLists());
    for (const name of ['gemini-3-pro', 'GEMINI-3-PRO']) {
      const offered = Object.fromEntries(
        candidatesFor(draft, ownerRoutes(), name, others(), pickable)
          .filter((c) => c.entryId === GEMINI)
          .map((c) => [c.upstream, c.blocked])
      );
      expect({ name, offered }).toEqual({
        name,
        offered: {
          'gemini-2.5-flash': 'taken',
          'gemini-2.5-pro': 'taken',
          'gemini-3-flash': 'taken',
          'gemini-3-flash-lite': 'taken',
          // The model itself answers its own name already.
          'gemini-3-pro': 'in-name',
        },
      });
    }
    // A blocked pick writes nothing.
    const blocked = candidate(draft, 'gemini-3-pro', `${GEMINI}\ngemini-2.5-pro`)!;
    expect(addToName(draft, blocked, 'gemini-3-pro')).toBe(draft);
  });

  test('a key with rows and learned models: its rows cannot take a learned model’s name either', () => {
    const draft = startDraft(ownerState());
    const pickable = gate(
      ownerKeyLists({ keys: [keyListRow('ak-anthropic-1', 'claude', ['claude-fable-5-2'])] })
    );
    const blockedOf = (name: string, withGate = true) =>
      candidatesFor(draft, ownerRoutes(), name, others(), withGate ? pickable : null).find(
        (c) => c.key === 'claude/0/0\nclaude-opus-5-5'
      )?.blocked;
    expect(blockedOf('claude-fable-5-2')).toBe('taken');
    expect(blockedOf('Claude-Fable-5-2')).toBe('taken');
    expect(blockedOf('fable')).toBeNull();
    // The gap that was open before: rows alone do not show it.
    expect(blockedOf('claude-fable-5-2', false)).toBeNull();
  });

  test('an OpenAI-compatible entry does not pool a row with a model it learned', () => {
    const draft = startDraft(ownerState());
    const pickable = gate(
      ownerKeyLists({
        keys: [keyListRow('ak-openrouter-1', 'openai-compatibility', ['openai/o5'])],
      })
    );
    const blockedOf = (name: string) =>
      candidatesFor(draft, ownerRoutes(), name, others(), pickable).find(
        (c) => c.key === 'openai-compatibility/0/g\nx-ai/grok-5'
      )?.blocked;
    expect(blockedOf('openai/o5')).toBe('taken');
    // Two rows under one name still pool there.
    expect(blockedOf('kimi')).toBeNull();
  });

  test('another key that does not serve that model can take the name', () => {
    const draft = startDraft(ownerState());
    expect(candidate(draft, 'gemini-3-pro', 'claude/0/0\nclaude-opus-5-5')?.blocked).toBeNull();
  });
});

// --- rule 3: taking a pick back ------------------------------------------------------------------------------

describe('a pick taken back leaves the key as it was read', () => {
  const picked = () => {
    const draft = startDraft(ownerState());
    return addToName(draft, candidate(draft, 'pro', `${GEMINI}\ngemini-3-pro`)!, 'pro');
  };
  const idOf = (draft: AliasDraft, alias: string | null) =>
    draft.rows.find((row) => row.entryId === GEMINI && row.alias === alias)!.id;

  test('removing the alias row removes the bare row beside it: no row, nothing to write', () => {
    const draft = picked();
    const back = removeRow(draft, idOf(draft, 'pro'));
    expect(rowsOf(back, GEMINI)).toEqual([]);
    expect(planCommit(back)).toEqual([]);
    expect(firstRowKeys(back)).toEqual([]);
  });

  test('removing the virtual model, or discarding, does the same', () => {
    expect(rowsOf(removeName(picked(), 'pro'), GEMINI)).toEqual([]);
    expect(planCommit(removeName(picked(), 'pro'))).toEqual([]);
    expect(rowsOf(discard(picked()), GEMINI)).toEqual([]);
  });

  test('with two names on the model the bare row stays until the last one goes', () => {
    const draft = picked();
    const two = addToName(draft, candidate(draft, 'best', `${GEMINI}\ngemini-3-pro`)!, 'best');
    const one = removeRow(two, idOf(two, 'pro'));
    expect(rowsOf(one, GEMINI)).toEqual([
      { name: 'gemini-3-pro', alias: null },
      { name: 'gemini-3-pro', alias: 'best' },
    ]);
    expect(rowsOf(removeRow(one, idOf(one, 'best')), GEMINI)).toEqual([]);
  });

  test('the bare row alone cannot be taken out while a name of the model stays', () => {
    const draft = picked();
    const bare = idOf(draft, null);
    expect(removeRow(draft, bare)).toBe(draft);
    const line = nameOf(
      buildNames({ draft, routes: ownerRoutes(), lists: null, usage: null, nowMs: OWNER_NOW }),
      'pro'
    ).lines[0];
    expect(removable(draft, line)).toBe(true);
    const own = {
      ...line,
      rowId: bare,
    };
    expect(removable(draft, own)).toBe(false);
  });

  test('a stored row keeps its protection: the last row of a model loses its alias and stays', () => {
    const draft = startDraft(ownerState());
    const haiku = draft.rows.find((row) => row.alias === 'haiku')!;
    const next = removeRow(draft, haiku.id);
    expect(next.rows.find((row) => row.id === haiku.id)).toMatchObject({
      upstream: 'claude-haiku-5-5',
      alias: null,
    });
    // A saved bare row with a new name beside it: the new name goes, the saved row stays.
    const named = addKeyAlias(draft, 'claude/0/0', 'claude-opus-5-5', 'big');
    const added = named.rows.find((row) => row.alias === 'big')!;
    expect(rowsOf(removeRow(named, added.id), 'claude/0/0')).toEqual(rowsOf(draft, 'claude/0/0'));
  });
});

// --- rule 4: the first row -----------------------------------------------------------------------------------

describe('the keys a save gives their first row', () => {
  test('the Gemini key on its first pick; not a key that had rows; none once the pick is taken back', () => {
    const draft = startDraft(ownerState());
    expect(firstRowKeys(draft)).toEqual([]);
    const gemini = addToName(draft, candidate(draft, 'pro', `${GEMINI}\ngemini-3-pro`)!, 'pro');
    expect(firstRowKeys(gemini).map((entry) => entry.id)).toEqual([GEMINI]);
    const claude = addKeyAlias(draft, 'claude/0/0', 'claude-opus-5-5', 'big');
    expect(firstRowKeys(claude)).toEqual([]);
  });
});

// --- the list of names -----------------------------------------------------------------------------------------

describe('the list: a model the key already serves is one line, with or without its new row', () => {
  test('the bare row beside a name draws no second line under the model’s own name', () => {
    const draft = startDraft(ownerState());
    const picked = addToName(draft, candidate(draft, 'pro', `${GEMINI}\ngemini-3-pro`)!, 'pro');
    const names = (of: AliasDraft) =>
      buildNames({ draft: of, routes: ownerRoutes(), lists: null, usage: null, nowMs: OWNER_NOW });
    const before = nameOf(names(draft), 'gemini-3-pro');
    const after = nameOf(names(picked), 'gemini-3-pro');
    expect(after.lines.map((line) => [line.entryId, line.state])).toEqual(
      before.lines.map((line) => [line.entryId, line.state])
    );
    expect(after).toMatchObject({ fresh: false, edited: false, virtual: false });
    // The new name has its one new line, on the key.
    expect(nameOf(names(picked), 'pro').lines.map((line) => [line.entryId, line.state])).toEqual([
      [GEMINI, 'new'],
    ]);
  });
});

// --- the gate reads the configuration as it is now ----------------------------------------------------------

describe('a first row is decided on the configuration read now, not on what the lists said before', () => {
  test('the Gemini key set to a fixed list, or live lists turned off, in the configuration: nothing, though the lists still say live', () => {
    const fixed = stateWith((config) => {
      apiKeys(config).gemini[0].keys[0]['fixed-models'] = true;
    });
    // The lists were read before the change: their login row is live and healthy.
    expect(gate(ownerKeyLists(), fixed).has(GEMINI)).toBe(false);
    const fixedGroup = stateWith((config) => {
      apiKeys(config).gemini[0]['fixed-models'] = true;
    });
    expect(gate(ownerKeyLists(), fixedGroup).has(GEMINI)).toBe(false);
    const off = stateWith((config) => {
      config.models = { ...(config.models as Doc), 'live-lists': false };
    });
    expect(gate(ownerKeyLists(), off).has(GEMINI)).toBe(false);
    // Unset is on, as the gateway reads it.
    const unset = stateWith((config) => {
      delete (config.models as Doc)['live-lists'];
    });
    expect(gate(ownerKeyLists(), unset).get(GEMINI)).toEqual(GEMINI_MODELS);
  });

  test('the Gemini key moved to its own address: nothing; Google’s own address written out: offered', () => {
    const own = stateWith((config) => {
      apiKeys(config).gemini[0]['base-url'] = 'https://relay.example.com/v1beta';
    });
    expect(gate(ownerKeyLists(), own).has(GEMINI)).toBe(false);
    const google = stateWith((config) => {
      apiKeys(config).gemini[0]['base-url'] = 'https://generativelanguage.googleapis.com';
    });
    expect(gate(ownerKeyLists(), google).get(GEMINI)).toEqual(GEMINI_MODELS);
  });

  test('a Claude key whose rows were taken out: nothing, whatever its keys row from before says it learned', () => {
    const lists = ownerKeyLists({
      keys: [keyListRow('ak-anthropic-1', 'claude', ['claude-fable-5-2'])],
    });
    expect(gate(lists).get('claude/0/0')).toEqual(['claude-fable-5-2']);
    const rowless = stateWith((config) => {
      delete apiKeys(config).claude[0].keys[0].models;
    });
    expect(gate(lists, rowless).has('claude/0/0')).toBe(false);
    const draft = startDraft(rowless);
    expect(
      candidatesFor(draft, ownerRoutes(), 'fable', others(), gate(lists, rowless)).some(
        (c) => c.entryId === 'claude/0/0'
      )
    ).toBe(false);
  });
});

// --- the name check reads wide ----------------------------------------------------------------------------------

describe('rule 2 keeps a key’s own models after its first row, on any read the page holds', () => {
  /** The Gemini key after Flash → qa-first was saved: its two rows. */
  const afterFirstRow = () =>
    stateWith((config) => {
      apiKeys(config).gemini[0].keys[0].models = [
        { name: 'gemini-2.5-flash' },
        { name: 'gemini-2.5-flash', alias: 'qa-first' },
      ];
    });
  const FLASH = `${GEMINI}\ngemini-2.5-flash`;

  test('offeredOf: what each key serves by itself, less what its rows name', () => {
    const state = afterFirstRow();
    const offered = offeredOf(state, {
      lists: ownerKeyLists(),
      routes: ownerRoutes(),
      others: others(),
    });
    expect(offered.get(GEMINI)).toEqual([
      'gemini-2.5-pro',
      'gemini-3-flash',
      'gemini-3-flash-lite',
      'gemini-3-pro',
    ]);
    // A key whose rows give all it serves offers nothing by itself.
    expect(offered.has('claude/0/0')).toBe(false);
    // What a keys row says it learned counts too, whatever its list's state.
    const learned = offeredOf(state, {
      lists: ownerKeyLists({
        keys: [keyListRow('ak-anthropic-1', 'claude', ['claude-fable-5-2'], { source: 'config' })],
      }),
      routes: null,
      others: null,
    });
    expect(learned.get('claude/0/0')).toEqual(['claude-fable-5-2']);
  });

  test('Flash → gemini-3-pro after Flash → qa-first: refused with the lists from before the save, or none at all', () => {
    const state = afterFirstRow();
    const draft = startDraft(state);
    for (const lists of [ownerKeyLists(), null]) {
      // The gate offers nothing beyond the key's rows on such lists...
      const pickable = pickableOf(state, {
        lists,
        routes: ownerRoutes(),
        others: others(),
        nowMs: OWNER_NOW,
      });
      expect(pickable.has(GEMINI)).toBe(false);
      // ...and the name check still knows what the key serves by itself.
      const offered = offeredOf(state, { lists, routes: ownerRoutes(), others: others() });
      const blocked = (name: string) =>
        candidatesFor(draft, ownerRoutes(), name, others(), pickable, offered).find(
          (c) => c.key === FLASH
        )?.blocked;
      expect(blocked('gemini-3-pro')).toBe('taken');
      expect(blocked('GEMINI-3-PRO')).toBe('taken');
      expect(blocked('pro')).toBeNull();
    }
    // With the switch on its models are only held back: what the gateway holds back says the same.
    const offered = offeredOf(state, { lists: null, routes: null, others: others() });
    expect(
      candidatesFor(draft, null, 'gemini-3-pro', others(), null, offered).find(
        (c) => c.key === FLASH
      )?.blocked
    ).toBe('taken');
  });

  test('under the key’s prefix too: an alias served as team/X would hide the model the key serves as team/X', () => {
    const state = stateWith((config) => {
      apiKeys(config).gemini[0].prefix = 'team';
      apiKeys(config).gemini[0].keys[0].models = [{ name: 'gemini-2.5-flash' }];
    });
    const draft = startDraft(state);
    const offered = offeredOf(state, { lists: null, routes: ownerRoutes(), others: others() });
    const blocked = (name: string) =>
      candidatesFor(draft, ownerRoutes(), name, others(), null, offered).find(
        (c) => c.key === FLASH
      )?.blocked;
    expect(blocked('team/gemini-3-pro')).toBe('taken');
    expect(blocked('gemini-3-pro')).toBe('taken');
    expect(blocked('team/fast')).toBeNull();
  });
});
