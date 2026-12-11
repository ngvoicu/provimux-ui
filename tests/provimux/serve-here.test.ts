/**
 * "Serve here" (design models-page.md, section 6): on a provider model's open row, and on an open "Not served"
 * row, each account that offers the model has a switch. Off writes the exclusion for that account's place at
 * once, with the request Excluded models makes (`tests/provimux/excluded.test.ts`); the line stays where it is,
 * dimmed, and the same switch takes the exclusion out. A virtual model has no such switch: it is edited in its
 * sheet.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement, useEffect, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type {
  ProvimuxModelRoutesResponse,
  ProvimuxVirtualModelAccount,
  ProvimuxVirtualModelsResponse,
} from '@/provimux/api/types';
import { draftEntries, startDraft } from '@/provimux/pages/aliases/draft';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasEntry, AliasState } from '@/provimux/pages/aliases/types';
import type { ExclusionWriteRequest } from '@/provimux/pages/excluded/ExcludedView';
import { readExclusions, type ExclusionState } from '@/provimux/pages/excluded/exclusions';
import { exclusionsApi } from '@/provimux/pages/excluded/exclusionsApi';
import { EXCLUDED_LOGINS_PATH, planExclusion } from '@/provimux/pages/excluded/writes';
import type { NameItem } from '@/provimux/pages/models/catalog';
import { buildNames } from '@/provimux/pages/models/catalogBuild';
import { EMPTY_MODELS_FILTER } from '@/provimux/pages/models/catalogFilter';
import { ModelsBoard, type BoardNames } from '@/provimux/pages/models/ModelsBoard';
import { NameCard } from '@/provimux/pages/models/NameCard';
import { OtherRow } from '@/provimux/pages/models/OnlyVirtualModelsRows';
import type { VirtualModelsState } from '@/provimux/pages/models/OnlyVirtualModels';
import type { OtherItem } from '@/provimux/pages/models/onlyVirtualModelsAnswer';
import { readSetting } from '@/provimux/pages/models/onlyVirtualModelsSetting';
import { ServeHerePanel, type ServeContext } from '@/provimux/pages/models/ServeHere';
import {
  asksFirst,
  excludedLines,
  offersOfAccounts,
  offersOfHeldLines,
  offersOfLines,
  placeOfOffer,
  serveImpact,
  serveLines,
  withoutPrefix,
  writingIdOf,
  type ServeLine,
} from '@/provimux/pages/models/serveLines';
import type { DevinCooling } from '@/provimux/pages/modelRoutes/useDevinCooling';
import { fakeProxy, restoreProxy } from './support/fakeProxy';
import {
  OWNER_NOW,
  nameOf,
  ownerFixture,
  ownerLists,
  ownerRoutes,
  ownerState,
  textOf,
} from './support/models';
import { createSheetDom } from './support/sheetDom';

afterEach(restoreProxy);
afterAll(async () => {
  await i18n.changeLanguage('en');
});

type Doc = Record<string, unknown>;
const noop = () => undefined;

// --- the owner's install, with rules written into its configuration ---------------------------------------------

/** The owner's configuration with `excluded-models` set on a key (by family) or on a login type. */
function ownerDoc(rules: { keys?: Record<string, string[]>; logins?: Record<string, string[]> }) {
  const doc = structuredClone(ownerFixture('config')) as Doc;
  const families = doc['api-keys'] as Record<string, Doc[]>;
  for (const [family, list] of Object.entries(rules.keys ?? {})) {
    families[family][0]['excluded-models'] = list;
  }
  if (rules.logins) (doc.oauth as Doc)['excluded-models'] = rules.logins;
  return doc;
}

const stateOfOwner = (doc: unknown, etag: string | null = '"owner-1"'): AliasState => {
  const base = ownerState(etag);
  const files = [{ type: 'claude' }, { type: 'codex' }, { type: 'devin' }];
  return { ...base, ...readAliasState(doc, files), etag };
};

/** The routes without one account's route of one model, as the proxy reports them once it is excluded. */
function routesWithout(
  routes: ProvimuxModelRoutesResponse,
  model: string,
  authIndex: string
): ProvimuxModelRoutesResponse {
  return {
    ...routes,
    models: routes.models
      .map((entry) =>
        entry.id === model
          ? { ...entry, routes: entry.routes.filter((route) => route.auth_index !== authIndex) }
          : entry
      )
      .filter((entry) => entry.routes.length > 0),
  };
}

interface Read {
  state: AliasState;
  entries: AliasEntry[];
  items: NameItem[];
  exclusions: ExclusionState;
}

function read(
  doc: unknown = ownerFixture('config'),
  options: { routes?: ProvimuxModelRoutesResponse; compatible?: boolean } = {}
): Read {
  const state = stateOfOwner(doc);
  const draft = startDraft(state);
  return {
    state,
    entries: draftEntries(draft),
    items: buildNames({
      draft,
      routes: options.routes ?? ownerRoutes(),
      lists: ownerLists(),
      usage: null,
      nowMs: OWNER_NOW,
    }),
    exclusions: readExclusions(state, { compatible: options.compatible === true }),
  };
}

/** A provider model's lines, as its open card computes them. */
const linesOf = (r: Read, name: string): ServeLine[] =>
  serveLines({
    name,
    offers: offersOfLines(name, nameOf(r.items, name).lines, r.entries),
    exclusions: r.exclusions,
  });

const account = (
  authIndex: string,
  kind: 'oauth' | 'apikey',
  provider: string,
  priority: number,
  host: string | null = null
): ProvimuxVirtualModelAccount => ({
  auth_index: authIndex,
  provider,
  kind,
  priority,
  host,
  login: { name: null, email: null, label: null },
});

const serveOf = (r: Read, change: Partial<ServeContext> = {}): ServeContext => ({
  exclusions: r.exclusions,
  entries: r.entries,
  items: r.items,
  blocked: null,
  busy: false,
  writing: null,
  write: async () => true,
  onManage: noop,
  holdCard: noop,
  holdOther: noop,
  heldCards: new Map(),
  heldOthers: new Map(),
  ...change,
});

/** The switches of a drawn panel: each with its accessible name and where it stands. */
const switchesOf = (html: string) =>
  [...html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map(([tag]) => ({
    label: /aria-label="([^"]*)"/.exec(tag)?.[1] ?? '',
    checked: /\schecked=""/.test(tag),
    disabled: /\sdisabled=""/.test(tag),
  }));

// --- the place of an account -----------------------------------------------------------------------------------

describe('the place a switch writes to', () => {
  test('a route line: an API key is its own place, a login is every subscription of its type', () => {
    const r = read();
    const item = nameOf(r.items, 'claude-sonnet-5-5');
    const offers = offersOfLines(item.name, item.lines, r.entries);
    expect(offers.map((offer) => [offer.access, offer.model, offer.priority])).toEqual([
      ['sub', 'claude-sonnet-5-5', 10],
      ['api', 'claude-sonnet-5-5', 0],
    ]);
    expect(offers.map((offer) => placeOfOffer(offer, r.exclusions.places)?.id)).toEqual([
      'logins:claude',
      'claude/0/0',
    ]);
    // One line a place, in the order of the places, which a write cannot change.
    expect(
      linesOf(r, 'claude-sonnet-5-5').map((l) => [l.key, l.status, l.rule, l.priority])
    ).toEqual([
      ['logins:claude', 'on', 'claude-sonnet-5-5', 10],
      ['claude/0/0', 'on', 'claude-sonnet-5-5', 0],
    ]);
  });

  test('an account of a "Not served" row: by its auth index for a key, by its type for a login', () => {
    const r = read();
    const offers = offersOfAccounts(
      'claude-sonnet-5-5',
      [
        account('li-claude-1', 'oauth', 'claude', 10),
        account('ak-anthropic-1', 'apikey', 'claude', 0, 'api.anthropic.com'),
      ],
      r.entries
    );
    expect(offers.map((offer) => placeOfOffer(offer, r.exclusions.places)?.id)).toEqual([
      'logins:claude',
      'claude/0/0',
    ]);
    const lines = serveLines({ name: 'claude-sonnet-5-5', offers, exclusions: r.exclusions });
    expect(lines.map((l) => [l.key, l.status, l.rule])).toEqual([
      ['logins:claude', 'on', 'claude-sonnet-5-5'],
      ['claude/0/0', 'on', 'claude-sonnet-5-5'],
    ]);
  });

  test('two logins of one type are one line; their priority is shown only when they share it', () => {
    const r = read();
    const two = (second: number) =>
      serveLines({
        name: 'claude-opus-4-1',
        offers: offersOfAccounts(
          'claude-opus-4-1',
          [
            account('li-claude-1', 'oauth', 'claude', 10),
            account('li-claude-2', 'oauth', 'claude', second),
          ],
          r.entries
        ),
        exclusions: r.exclusions,
      });
    expect(two(10).map((l) => [l.key, l.priority])).toEqual([['logins:claude', 10]]);
    expect(two(5).map((l) => [l.key, l.priority])).toEqual([['logins:claude', null]]);
  });

  test("a key's prefix is not part of the rule: the gateway excludes before it adds the prefix", () => {
    const doc = {
      'config-version': 8,
      'api-keys': {
        gemini: [
          {
            name: 'team',
            prefix: 'team-a',
            keys: [{ 'api-key': 'fixture-gemini-key-0000aa11', auth_index: 'ak-gemini-2' }],
          },
        ],
      },
    };
    const state: AliasState = { ...readAliasState(doc, []), etag: '"t1"' };
    const entry = state.entries[0];
    expect(withoutPrefix('team-a/gemini-3-pro', entry)).toBe('gemini-3-pro');
    expect(withoutPrefix('gemini-3-pro', entry)).toBe('gemini-3-pro');
    const lines = serveLines({
      name: 'team-a/gemini-3-pro',
      offers: offersOfAccounts(
        'team-a/gemini-3-pro',
        [account('ak-gemini-2', 'apikey', 'gemini', 0)],
        state.entries
      ),
      exclusions: readExclusions(state),
    });
    expect(lines.map((l) => [l.key, l.rule, l.status])).toEqual([
      ['gemini/0/0', 'gemini-3-pro', 'on'],
    ]);
    // And a rule on the bare model is found from the prefixed name's row.
    (doc['api-keys'].gemini[0] as Doc)['excluded-models'] = ['gemini-3-pro'];
    const after: AliasState = { ...readAliasState(doc, []), etag: '"t2"' };
    expect(
      serveLines({
        name: 'team-a/gemini-3-pro',
        offers: [],
        exclusions: readExclusions(after),
      }).map((l) => [l.key, l.rule, l.status, l.offered])
    ).toEqual([['gemini/0/0', 'gemini-3-pro', 'off', false]]);
  });

  test('a route that answers the name with another model is a virtual model’s, not an offer of this model', () => {
    const r = read();
    // `deepseek` is OpenRouter's `deepseek/deepseek-v4` under another name: nothing to switch here.
    const deepseek = nameOf(r.items, 'deepseek');
    expect(deepseek.aliased).toBe(true);
    expect(offersOfLines('deepseek', deepseek.lines, r.entries)).toEqual([]);
    expect(linesOf(r, 'deepseek')).toEqual([]);
  });

  test('where nothing can be written, the line is fixed and says why', () => {
    const doc = structuredClone(ownerFixture('config')) as Doc;
    const openrouter = (doc['api-keys'] as Record<string, Doc[]>)['openai-compatibility'][0];
    (openrouter.models as Doc[]).push({ name: 'x-ai/grok-5-mini' });
    const offers = (r: Read) =>
      offersOfAccounts(
        'x-ai/grok-5-mini',
        [account('ak-openrouter-1', 'apikey', 'openai-compatible-openrouter', 0, 'openrouter.ai')],
        r.entries
      );
    // An older server keeps no exclusions for an OpenAI-compatible entry: no place, the switch is fixed.
    const older = read(doc);
    expect(
      serveLines({
        name: 'x-ai/grok-5-mini',
        offers: offers(older),
        exclusions: older.exclusions,
      }).map((l) => [l.place, l.status, l.why, l.offered])
    ).toEqual([[null, 'fixed', 'compatible', true]]);
    // A server with entry exclusions: the entry is a place, with all its keys.
    const newer = read(doc, { compatible: true });
    expect(
      serveLines({
        name: 'x-ai/grok-5-mini',
        offers: offers(newer),
        exclusions: newer.exclusions,
      }).map((l) => [l.key, l.status, l.why])
    ).toEqual([['openai-compatibility/0/g', 'on', null]]);
    // An account the configuration read here does not hold.
    const r = read();
    expect(
      serveLines({
        name: 'gemini-2.5-pro',
        offers: offersOfAccounts(
          'gemini-2.5-pro',
          [account('ak-unknown', 'apikey', 'gemini', 0)],
          r.entries
        ),
        exclusions: r.exclusions,
      }).map((l) => [l.place, l.status, l.why])
    ).toEqual([[null, 'fixed', 'missing']]);
  });
});

// --- an exact rule, a pattern ------------------------------------------------------------------------------------

describe('where the switch stands: read from the configuration’s rules, not from the routes', () => {
  test('an exact rule turns the line off, and the same switch takes that very rule out', () => {
    const r = read(ownerDoc({ keys: { claude: ['Claude-Sonnet-5-5'] } }));
    const lines = linesOf(r, 'claude-sonnet-5-5');
    expect(lines.map((l) => [l.key, l.status, l.rule, l.pattern])).toEqual([
      ['logins:claude', 'on', 'claude-sonnet-5-5', null],
      // The rule as it is stored, so the write that removes it names the stored one.
      ['claude/0/0', 'off', 'Claude-Sonnet-5-5', null],
    ]);
    expect(excludedLines(lines).map((l) => l.key)).toEqual(['claude/0/0']);
    expect(writingIdOf(lines[1])).toBe('claude/0/0|claude-sonnet-5-5');
  });

  test('a pattern locks the line and is named, even beside an exact rule', () => {
    for (const rules of [['gemini-2.5-*'], ['gemini-2.5-pro', 'gemini-2.5-*']]) {
      const r = read(ownerDoc({ keys: { gemini: rules } }));
      const [line] = linesOf(r, 'gemini-2.5-pro');
      expect([line.key, line.status, line.pattern]).toEqual([
        'gemini/0/0',
        'pattern',
        'gemini-2.5-*',
      ]);
    }
    // Another model of the key is not touched by it.
    const r = read(ownerDoc({ keys: { gemini: ['gemini-2.5-*'] } }));
    expect(linesOf(r, 'gemini-3-pro').map((l) => l.status)).toEqual(['on']);
  });

  test('a held row keeps its accounts as lines between the rule going and the route coming back', () => {
    const r = read();
    const item = nameOf(r.items, 'gemini-2.5-pro');
    // Its switch was pressed, the rule was written and taken out again; the proxy reports no route yet.
    const remembered = offersOfHeldLines(item.name, item.lines, r.entries);
    const lines = serveLines({ name: item.name, offers: [], remembered, exclusions: r.exclusions });
    expect(lines.map((l) => [l.key, l.status, l.offered, l.rule, l.priority])).toEqual([
      ['gemini/0/0', 'on', false, 'gemini-2.5-pro', null],
    ]);
    // A line that is not served now is no "other account": turning the row's other line off asks first.
    const sonnet = nameOf(r.items, 'claude-sonnet-5-5');
    const held = serveLines({
      name: sonnet.name,
      offers: offersOfLines(sonnet.name, sonnet.lines.slice(0, 1), r.entries),
      remembered: offersOfHeldLines(sonnet.name, sonnet.lines, r.entries),
      exclusions: r.exclusions,
    });
    expect(held.map((l) => [l.key, l.offered])).toEqual([
      ['logins:claude', true],
      ['claude/0/0', false],
    ]);
    expect(asksFirst(serveImpact(held, held[0], r.items))).toBe(true);
    // The account is found again by its auth index: an entry's id is valid for one read only.
    const moved = item.lines.map((line) => ({ ...line, entryId: 'gemini/7/7' }));
    expect(
      offersOfHeldLines(item.name, moved, r.entries).map(
        (offer) => placeOfOffer(offer, r.exclusions.places)?.id
      )
    ).toEqual(['gemini/0/0']);
  });

  test('a place that excludes the model is a line of its row after its route has gone', () => {
    const doc = ownerDoc({ logins: { claude: ['claude-sonnet-5-5'] } });
    // The proxy no longer reports the subscription's route: the line stays, off, in the same place.
    const r = read(doc, {
      routes: routesWithout(ownerRoutes(), 'claude-sonnet-5-5', 'li-claude-1'),
    });
    expect(nameOf(r.items, 'claude-sonnet-5-5').lines.map((l) => l.entryId)).toEqual([
      'claude/0/0',
    ]);
    expect(linesOf(r, 'claude-sonnet-5-5').map((l) => [l.key, l.status, l.offered])).toEqual([
      ['logins:claude', 'off', false],
      ['claude/0/0', 'on', true],
    ]);
    // With every route gone the row has no account, and both lines still stand.
    const both = read(
      ownerDoc({
        logins: { claude: ['claude-sonnet-5-5'] },
        keys: { claude: ['claude-sonnet-5-5'] },
      })
    );
    expect(
      serveLines({ name: 'claude-sonnet-5-5', offers: [], exclusions: both.exclusions }).map(
        (l) => [l.key, l.status]
      )
    ).toEqual([
      ['logins:claude', 'off'],
      ['claude/0/0', 'off'],
    ]);
  });
});

// --- the last account, and the virtual models that lose the account --------------------------------------------

describe('what turning a line off takes away', () => {
  test('the only account that serves the model asks first; one of two does not', () => {
    const r = read();
    const [gemini] = linesOf(r, 'gemini-2.5-pro');
    expect(serveImpact([gemini], gemini, r.items)).toEqual({
      nowhere: true,
      losing: [],
      keeping: [],
    });
    expect(asksFirst(serveImpact([gemini], gemini, r.items))).toBe(true);

    const sonnet = linesOf(r, 'claude-sonnet-5-5');
    expect(sonnet.map((line) => asksFirst(serveImpact(sonnet, line, r.items)))).toEqual([
      false,
      false,
    ]);
  });

  test('the second of two asks once the first is excluded; an account this page cannot exclude still serves', () => {
    const r = read(ownerDoc({ logins: { claude: ['claude-sonnet-5-5'] } }));
    const lines = linesOf(r, 'claude-sonnet-5-5');
    const key = lines.find((line) => line.key === 'claude/0/0')!;
    expect(asksFirst(serveImpact(lines, key, r.items))).toBe(true);

    const fixed: ServeLine = {
      ...key,
      key: 'account:x',
      place: null,
      status: 'fixed',
      why: 'missing',
    };
    expect(asksFirst(serveImpact([key, fixed], key, r.items))).toBe(false);
  });

  test('the virtual models the account answers with the model lose it too, and are named', () => {
    const r = read();
    const sonnet = linesOf(r, 'claude-sonnet-5-5');
    // `sonnet` is Claude's claude-sonnet-5-5 on the subscription; the API key has no row for it.
    expect(serveImpact(sonnet, sonnet[0], r.items).losing).toEqual(['sonnet']);
    expect(serveImpact(sonnet, sonnet[1], r.items).losing).toEqual([]);
    // Devin's own `swe-2` is behind `swe`, and it is the only account of the model.
    const [swe] = linesOf(r, 'swe-2');
    expect(serveImpact([swe], swe, r.items)).toEqual({
      nowhere: true,
      losing: ['swe'],
      keeping: [],
    });
  });
});

// --- the writes ---------------------------------------------------------------------------------------------------

describe('the writes are Excluded models’ own: one request, If-Match on the read', () => {
  test('a subscription line: PUT /config/oauth/excluded-models with that type’s list, and back', async () => {
    const proxy = fakeProxy(ownerFixture('config'));
    let r = read(proxy.doc());
    let state = { ...r.state, etag: proxy.tag() };
    const [line] = linesOf(r, 'claude-opus-4-1');
    expect(line.key).toBe('logins:claude');

    await exclusionsApi.write(state, { place: line.place!, rule: line.rule, excluded: true });
    expect(proxy.puts().map(({ path, ifMatch }) => ({ path, ifMatch }))).toEqual([
      { path: EXCLUDED_LOGINS_PATH, ifMatch: '"t1"' },
    ]);
    expect((proxy.doc().oauth as Doc)['excluded-models']).toEqual({ claude: ['claude-opus-4-1'] });

    // Read again: the line is off, and the same switch sends the request that takes the rule out.
    r = read(proxy.doc());
    state = { ...r.state, etag: proxy.tag() };
    const [off] = serveLines({ name: 'claude-opus-4-1', offers: [], exclusions: r.exclusions });
    expect([off.key, off.status, off.rule]).toEqual(['logins:claude', 'off', 'claude-opus-4-1']);
    await exclusionsApi.write(state, { place: off.place!, rule: off.rule, excluded: false });
    expect(proxy.puts()[1]).toMatchObject({ path: EXCLUDED_LOGINS_PATH, ifMatch: '"t2"' });
    expect((proxy.doc().oauth as Doc)['excluded-models']).toEqual({});
    expect(proxy.unconditional).toBe(0);
  });

  test('a key line: PUT /config/api-keys/<family>, that key’s list changed and the rest as read', async () => {
    const proxy = fakeProxy(ownerFixture('config'));
    const r = read(proxy.doc());
    const state = { ...r.state, etag: proxy.tag() };
    const [line] = linesOf(r, 'gemini-2.5-pro');
    const planned = planExclusion(state.document, {
      place: line.place!,
      rule: line.rule,
      excluded: true,
    });
    expect(planned.path).toBe('/config/api-keys/gemini');

    await exclusionsApi.write(state, { place: line.place!, rule: line.rule, excluded: true });
    expect(proxy.puts().map(({ path, ifMatch }) => ({ path, ifMatch }))).toEqual([
      { path: '/config/api-keys/gemini', ifMatch: '"t1"' },
    ]);
    const families = proxy.doc()['api-keys'] as Record<string, Doc[]>;
    // A key alone on its connection: the connection's list, as Excluded models writes it.
    expect(families.gemini[0]['excluded-models']).toEqual(['gemini-2.5-pro']);
    const before = ownerFixture('config') as Doc;
    expect(families.claude).toEqual((before['api-keys'] as Record<string, Doc[]>).claude);
    expect(proxy.doc().oauth).toEqual(before.oauth);
    expect(proxy.unconditional).toBe(0);
  });
});

// --- drawn ----------------------------------------------------------------------------------------------------------

const cardOf = (r: Read, name: string, change: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(NameCard, {
        id: 'card',
        item: nameOf(r.items, name),
        routesKnown: true,
        offsetMs: 0,
        locked: false,
        onNewName: noop,
        onEdit: noop,
        onCommit: async () => 'saved' as const,
        serve: serveOf(r),
        open: true,
        ...change,
      })
    )
  );

describe('an open provider row', () => {
  test('each account that offers the model has a switch, on, named by the model and the account', async () => {
    await i18n.changeLanguage('en');
    const html = cardOf(read(), 'claude-sonnet-5-5');
    const text = textOf(html);
    expect(text).toContain('Offered by');
    expect(text).toContain('Serve here');
    expect(text).toMatch(/Every Claude subscription 1 login now priority 10/);
    expect(text).toMatch(/Claude API key \S+ .*paid per token priority 0/);
    expect(switchesOf(html)).toEqual([
      {
        label: 'Serve claude-sonnet-5-5 on every Claude subscription',
        checked: true,
        disabled: false,
      },
      {
        label: expect.stringMatching(/^Serve claude-sonnet-5-5 on Claude API key /),
        checked: true,
        disabled: false,
      },
    ]);
    // The subscription's line says which virtual model goes with it; nothing is excluded yet.
    expect(text).toContain('Turning it off also takes this account from sonnet.');
    expect(html).not.toContain('data-excluded');
    expect(text).not.toContain('Excluded in');
  });

  test('closed, it draws no switch; a virtual model never does, and keeps its link to Excluded models', async () => {
    await i18n.changeLanguage('en');
    const r = read(ownerDoc({ logins: { claude: ['claude-opus-5-5'] } }));
    expect(switchesOf(cardOf(r, 'claude-sonnet-5-5', { open: false }))).toEqual([]);
    // The board gives a virtual model no switches: open, it shows its details only.
    const opus = cardOf(r, 'opus', {
      serve: undefined,
      excludedIn: r.exclusions.exclusions,
      view: 'provider',
    });
    expect(switchesOf(opus)).toEqual([]);
    expect(textOf(opus)).not.toContain('Serve here');
    expect(opus).toMatch(/<a[^>]*href="[^"]*tab=excluded[^"]*"[^>]*>.*Excluded in 1 place/);
  });

  test('excluded: the line stays in its place, dimmed, its switch off and still live, and the mark opens the row', async () => {
    await i18n.changeLanguage('en');
    const r = read(ownerDoc({ keys: { claude: ['claude-sonnet-5-5'] } }), {
      routes: routesWithout(ownerRoutes(), 'claude-sonnet-5-5', 'ak-anthropic-1'),
    });
    const html = cardOf(r, 'claude-sonnet-5-5');
    // The same two lines in the same order as before the exclusion, although the key's route has gone.
    expect(
      switchesOf(html).map((s) => [s.label.replace(/ on .*/, ''), s.checked, s.disabled])
    ).toEqual([
      ['Serve claude-sonnet-5-5', true, false],
      ['Serve claude-sonnet-5-5', false, false],
    ]);
    const lines = [...html.matchAll(/<li[^>]*data-status="(\w+)"[^>]*>/g)].map(([tag, status]) => [
      status,
      tag.includes('data-excluded="true"'),
    ]);
    expect(lines).toEqual([
      ['on', false],
      ['off', true],
    ]);
    expect(textOf(html)).toContain('This key no longer serves the model under its own name.');
    // The mark is a button of the row, not a link away from the view.
    expect(html).toMatch(
      /<button[^>]*aria-expanded="true"[^>]*aria-controls="card-body"[^>]*>.*Excluded in 1 place/
    );
    expect(html).not.toMatch(/<a[^>]*tab=excluded/);
  });

  test('excluded everywhere: the row says so, and each line can be turned back on', async () => {
    await i18n.changeLanguage('en');
    const r = read(
      ownerDoc({
        logins: { claude: ['claude-sonnet-5-5'] },
        keys: { claude: ['claude-sonnet-5-5'] },
      })
    );
    // A row the board holds after the reads lost it: no route left.
    const held = { ...nameOf(read().items, 'claude-sonnet-5-5'), lines: [], accounts: 0 };
    const html = cardOf(r, 'claude-sonnet-5-5', { item: held });
    const text = textOf(html);
    expect(text).toContain('No account currently serves the model under this name.');
    expect(text).toContain('Excluded in 2 places');
    expect(text).toContain(
      'Excluded: no Claude subscription serves it, under any name, unless its login file has a list of its own.'
    );
    // That list is never read here: the subscriptions' line links to Subscriptions, as Excluded models does.
    // The key's line has no such link.
    const links = [...html.matchAll(/<button[^>]*>([^<]*in Subscriptions)<\/button>/g)];
    expect(links).toHaveLength(1);
    expect(links[0][1]).toMatch(/^See Claude.*s in Subscriptions$/);
    expect(switchesOf(html).map((s) => [s.checked, s.disabled])).toEqual([
      [false, false],
      [false, false],
    ]);
  });

  test('a pattern: the switch is off and locked, the pattern is named, with "Manage in Excluded"', async () => {
    await i18n.changeLanguage('en');
    const r = read(ownerDoc({ keys: { gemini: ['gemini-2.5-*'] } }));
    const html = cardOf(r, 'gemini-2.5-pro');
    expect(switchesOf(html).map((s) => [s.checked, s.disabled])).toEqual([[false, true]]);
    expect(textOf(html)).toContain(
      'Excluded here by the pattern gemini-2.5-*, so this switch is locked. Manage in Excluded'
    );
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Manage in Excluded<\/button>/);
    // The switch is described by that sentence.
    const described = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`<div id="${described}"`);
  });

  test('the only account: it asks in the line before anything is written, naming the virtual models', async () => {
    await i18n.changeLanguage('en');
    const r = read();
    const lines = linesOf(r, 'swe-2');
    const html = renderToStaticMarkup(
      createElement(ServeHerePanel, {
        name: 'swe-2',
        lines,
        serve: serveOf(r),
        asking: lines[0].key,
      })
    );
    const text = textOf(html);
    expect(html).toMatch(
      /role="group"[^>]*aria-label="Exclude swe-2 for every Devin subscription\?"/
    );
    expect(text).toContain(
      'No other account serves it now: it will be served nowhere. Turning it off also takes this account from swe.'
    );
    expect(text).toMatch(/Exclude Cancel/);
    // No dialog: the question is in the row. The switch is still on (nothing is written) and keeps the focus.
    expect(html).not.toContain('role="dialog"');
    expect(switchesOf(html).map((s) => [s.checked, s.disabled])).toEqual([[true, false]]);
  });

  test('where the page cannot write: the switches are disabled and the reason is said', async () => {
    await i18n.changeLanguage('en');
    const r = read();
    const lines = linesOf(r, 'claude-sonnet-5-5');
    const panel = (change: Partial<ServeContext>) =>
      renderToStaticMarkup(
        createElement(ServeHerePanel, {
          name: 'claude-sonnet-5-5',
          lines,
          serve: serveOf(r, change),
        })
      );
    const blocked = panel({ blocked: 'No version tag.' });
    expect(switchesOf(blocked).every((s) => s.disabled)).toBe(true);
    expect(textOf(blocked)).toContain('No version tag.');
    // A write is running: the switches wait; the one being written says it is busy.
    const busy = panel({ busy: true, writing: 'claude/0/0|claude-sonnet-5-5' });
    expect(switchesOf(busy).every((s) => s.disabled)).toBe(true);
    expect(
      [...busy.matchAll(/<li[^>]*>/g)].map(([tag]) => tag.includes('aria-busy="true"'))
    ).toEqual([false, true]);
    // An OpenAI-compatible entry on an older server: fixed, with the way to take the model out.
    const fixed: ServeLine = {
      ...lines[1],
      key: 'account:or',
      place: null,
      status: 'fixed',
      why: 'compatible',
      provider: 'openai-compatible-openrouter',
      host: 'openrouter.ai',
    };
    const html = renderToStaticMarkup(
      createElement(ServeHerePanel, { name: 'x', lines: [fixed], serve: serveOf(r) })
    );
    expect(switchesOf(html).map((s) => [s.checked, s.disabled])).toEqual([[true, true]]);
    expect(textOf(html)).toContain('This entry has no exclusions on this server');
  });
});

// --- an API key's model that a virtual model sends there: the exclusion stops its own name only --------------

/**
 * The owner's Claude API key with `{ name: claude-haiku-5-5 }` beside `{ name: claude-haiku-5-5, alias: haiku }`: the
 * key serves the model under its own name and as `haiku`. The gateway builds the alias row as the model `haiku`
 * sent upstream as claude-haiku-5-5, and matches an exclusion against that name (service_models.go): excluding
 * claude-haiku-5-5 on the key stops only its own name, and `haiku` keeps sending it there.
 */
function keyWithBareAndAlias(excluded: string[] = []) {
  const doc = ownerDoc(excluded.length ? { keys: { claude: excluded } } : {});
  const claude = (doc['api-keys'] as Record<string, Array<Doc & { keys: Doc[] }>>).claude;
  claude[0].keys[0].models = [
    { name: 'claude-opus-5-5' },
    { name: 'claude-sonnet-5-5' },
    { name: 'claude-haiku-5-5' },
    { name: 'claude-haiku-5-5', alias: 'haiku' },
  ];
  // The key's own route for claude-haiku-5-5, beside the subscription's (gone once it is excluded).
  const routes = ownerRoutes();
  const haiku = routes.models.find((model) => model.id === 'haiku')!.routes[0];
  const served = {
    ...routes,
    models: routes.models.map((model) =>
      model.id === 'claude-haiku-5-5' && !excluded.length
        ? { ...model, routes: [...model.routes, { ...haiku }] }
        : model
    ),
  };
  return read(doc, { routes: served });
}

describe('an API key whose model a virtual model sends there: Serve here says what it really stops', () => {
  test.each([
    ['claude', 'claude-haiku-5-5', 'haiku'],
    ['openai-compatibility', 'deepseek/deepseek-v4', 'deepseek'],
  ])(
    'the configured %s name survives a missing route, unless excluded itself',
    (family, model, alias) => {
      const doc = ownerDoc({ keys: { [family]: [model] } });
      const routes = { ...ownerRoutes(), models: [] };
      const impact = () => {
        const r = read(doc, { routes, compatible: true });
        const [line] = serveLines({ name: model, offers: [], exclusions: r.exclusions });
        expect(line.status).toBe('off');
        expect(nameOf(r.items, alias).lines[0].state).toBe('idle');
        return serveImpact([line], line, r.items);
      };
      expect(impact()).toEqual({ nowhere: true, losing: [], keeping: [alias] });
      (doc['api-keys'] as Record<string, Doc[]>)[family][0]['excluded-models'] = [model, alias];
      expect(impact().keeping).toEqual([]);
    }
  );

  test('an excluded compatible entry without a matching alias only rules out the direct name', async () => {
    await i18n.changeLanguage('en');
    const name = 'qa-direct';
    const r = read(ownerDoc({ keys: { 'openai-compatibility': [name] } }), { compatible: true });
    const lines = serveLines({ name, offers: [], exclusions: r.exclusions });
    const html = renderToStaticMarkup(
      createElement(ServeHerePanel, { name, lines, serve: serveOf(r) })
    );
    expect(textOf(html)).toContain('This entry no longer serves the model under its own name.');
    expect(textOf(html)).not.toContain('under any name');
  });

  test('the key keeps the virtual models (keeping), a subscription loses them (losing)', () => {
    const r = keyWithBareAndAlias();
    const lines = linesOf(r, 'claude-haiku-5-5');
    const key = lines.find((line) => line.key === 'claude/0/0')!;
    expect(serveImpact(lines, key, r.items)).toEqual({
      nowhere: false,
      losing: [],
      keeping: ['haiku'],
    });
    // A subscription's exclusion runs before its logins' names: its virtual models do lose it.
    const sonnet = linesOf(r, 'claude-sonnet-5-5');
    expect(serveImpact(sonnet, sonnet[0], r.items)).toMatchObject({
      losing: ['sonnet'],
      keeping: [],
    });
  });

  test('on: the key’s line never says haiku loses it, and says it still serves it as haiku', async () => {
    await i18n.changeLanguage('en');
    const r = keyWithBareAndAlias();
    const text = textOf(cardOf(r, 'claude-haiku-5-5'));
    expect(text).toContain(
      'Turning it off only stops this account serving it under its own name: the account still serves it as haiku. To stop that too, take this account out of haiku with Edit.'
    );
    expect(text).not.toContain('takes this account from haiku');
    expect(text).not.toContain('under any name');
  });

  test('the last account by its own name: it asks, and says the key still serves it as haiku', async () => {
    await i18n.changeLanguage('en');
    const r = keyWithBareAndAlias();
    // The subscription excludes it already: the key is the last account serving it under its own name.
    const lines = linesOf(r, 'claude-haiku-5-5').filter((line) => line.key === 'claude/0/0');
    const html = renderToStaticMarkup(
      createElement(ServeHerePanel, {
        name: 'claude-haiku-5-5',
        lines,
        serve: serveOf(r),
        asking: lines[0].key,
      })
    );
    const text = textOf(html);
    expect(text).toContain(
      'No other account serves it under its own name now: a request for claude-haiku-5-5 will find no account. Turning it off only stops this account serving it under its own name: the account still serves it as haiku.'
    );
    expect(text).not.toContain('it will be served nowhere');
    expect(text).not.toContain('takes this account from');
  });

  test('excluded: the dimmed line says the key still serves it as haiku, never "under any name"', async () => {
    await i18n.changeLanguage('en');
    const r = keyWithBareAndAlias(['claude-haiku-5-5']);
    const html = cardOf(r, 'claude-haiku-5-5');
    const text = textOf(html);
    expect(text).toContain(
      'Excluded under its own name only: this account no longer serves claude-haiku-5-5 as itself, but still serves it as haiku. To stop that too, take this account out of haiku with Edit.'
    );
    expect(text).not.toContain('this key never serves it, under any name');
    // The write is the key's own list, the model alone, as before.
    const line = linesOf(r, 'claude-haiku-5-5').find((l) => l.key === 'claude/0/0')!;
    expect([line.status, line.rule]).toEqual(['off', 'claude-haiku-5-5']);
  });

  test('a subscription keeps its warning: excluding its model takes the account from its virtual models', async () => {
    await i18n.changeLanguage('en');
    const r = read();
    const lines = linesOf(r, 'swe-2');
    const text = textOf(
      renderToStaticMarkup(
        createElement(ServeHerePanel, {
          name: 'swe-2',
          lines,
          serve: serveOf(r),
          asking: lines[0].key,
        })
      )
    );
    expect(text).toContain(
      'No other account serves it now: it will be served nowhere. Turning it off also takes this account from swe.'
    );
    const off = read(ownerDoc({ logins: { claude: ['claude-sonnet-5-5'] } }));
    expect(textOf(cardOf(off, 'claude-sonnet-5-5'))).toContain(
      'Excluded: no Claude subscription serves it, under any name'
    );
  });
});

// --- "Not served" ---------------------------------------------------------------------------------------------------

const answerOn = (): ProvimuxVirtualModelsResponse => {
  const raw = structuredClone(ownerFixture('virtual-models')) as {
    only_virtual_models: { enabled: boolean };
  };
  raw.only_virtual_models.enabled = true;
  return readVirtualModels(raw);
};

const rowState = (r: Read): VirtualModelsState => ({
  answer: answerOn(),
  setting: readSetting(r.state.document),
  virtualKeys: new Set(),
  others: [],
  alsoServed: [],
  usage: 'known',
  usageSince: null,
  applying: null,
  blocked: null,
  busy: false,
  writing: null,
  write: async () => true,
  nowMs: OWNER_NOW,
});

const otherOf = (name: string): OtherItem => {
  const found = answerOn().others.find((other) => other.name === name);
  if (!found) throw new Error(`not held back: ${name}`);
  return { key: found.name, name: found.name, requests: null, accounts: found.accounts };
};

const rowOf = (r: Read, item: OtherItem, change: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(OtherRow, {
      item,
      state: rowState(r),
      use: null,
      serve: serveOf(r),
      open: true,
      ...change,
    })
  );

describe('an open "Not served" row', () => {
  test('its accounts each have a switch; the row keeps Keep', async () => {
    await i18n.changeLanguage('en');
    const html = rowOf(read(), otherOf('claude-sonnet-5-5'));
    expect(html).toMatch(
      /<button[^>]*aria-expanded="true"[^>]*aria-label="Accounts that offer claude-sonnet-5-5"/
    );
    expect(
      switchesOf(html).map((s) => [s.label.replace(/ API key .*/, ' API key'), s.checked])
    ).toEqual([
      ['Serve claude-sonnet-5-5 on every Claude subscription', true],
      ['Serve claude-sonnet-5-5 on Claude API key', true],
    ]);
    expect(textOf(html)).toContain('Keep');
  });

  test('closed it draws no switch; the preview’s and a refused name’s row have no opener at all', async () => {
    await i18n.changeLanguage('en');
    const r = read();
    const closed = rowOf(r, otherOf('claude-sonnet-5-5'), { open: false });
    expect(closed).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-label="Accounts that offer/);
    expect(switchesOf(closed)).toEqual([]);
    const plain = rowOf(r, otherOf('claude-sonnet-5-5'), { serve: undefined });
    expect(plain).not.toContain('Accounts that offer');
    expect(switchesOf(plain)).toEqual([]);
  });

  test('excluded on one account: dimmed in place with the mark; on its only account, it asks first', async () => {
    await i18n.changeLanguage('en');
    const r = read(ownerDoc({ keys: { claude: ['claude-sonnet-5-5'] } }));
    // The gateway no longer lists the key among the row's accounts.
    const item = otherOf('claude-sonnet-5-5');
    const html = rowOf(r, { ...item, accounts: item.accounts.filter((a) => a.kind === 'oauth') });
    expect(switchesOf(html).map((s) => [s.checked, s.disabled])).toEqual([
      [true, false],
      [false, false],
    ]);
    expect(textOf(html)).toContain('Excluded in 1 place');
    expect(textOf(html)).toContain('This key no longer serves the model under its own name.');
    // The subscription is now the only account that serves it.
    const lines = serveLines({
      name: item.name,
      offers: offersOfAccounts(
        item.name,
        item.accounts.filter((a) => a.kind === 'oauth'),
        r.entries
      ),
      exclusions: r.exclusions,
    });
    expect(asksFirst(serveImpact(lines, lines[0], r.items))).toBe(true);
  });

  test('a pattern on its account: locked, with "Manage in Excluded"', async () => {
    await i18n.changeLanguage('en');
    const r = read(ownerDoc({ logins: { claude: ['claude-opus-4-*'] } }));
    const html = rowOf(r, { ...otherOf('claude-opus-4-1'), accounts: [] });
    expect(switchesOf(html).map((s) => [s.checked, s.disabled])).toEqual([[false, true]]);
    expect(textOf(html)).toContain(
      'Excluded here by the pattern claude-opus-4-*, so this switch is locked. Manage in Excluded'
    );
  });
});

// --- on the page ----------------------------------------------------------------------------------------------------

const devin = (): DevinCooling => ({
  value: false,
  readError: null,
  logins: { enabled: 1, disabled: 0 },
  saving: false,
  read: async () => undefined,
  set: async () => ({ ok: true }),
});

const boardProps = (change: Record<string, unknown>): Record<string, unknown> => ({
  locked: false,
  busy: false,
  routes: ownerRoutes(),
  routesKnown: true,
  routesError: null,
  routesOffsetMs: 0,
  lists: ownerLists(),
  usage: null,
  nowMs: OWNER_NOW,
  filter: EMPTY_MODELS_FILTER,
  onFilter: noop,
  onCommit: async () => 'saved' as const,
  devin: devin(),
  onRoutesChanged: noop,
  ...change,
});

describe('on the page', () => {
  test('provider cards need routes for switches, held-back rows have their own account list', async () => {
    await i18n.changeLanguage('en');
    const doc = ownerDoc({
      logins: { claude: ['claude-opus-5-5'] },
      keys: { gemini: ['gemini-2.5-pro'] },
    });
    const draft = startDraft(stateOfOwner(doc));
    const routes = routesWithout(
      routesWithout(ownerRoutes(), 'gemini-2.5-flash', 'none'),
      'claude-opus-5-5',
      'li-claude-1'
    );
    const board = (change: Record<string, unknown> = {}) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(
            ModelsBoard,
            boardProps({
              draft,
              routes,
              filter: { ...EMPTY_MODELS_FILTER, query: 'gemini-2.5-pro' },
              onWriteExclusion: async () => true,
              view: 'provider',
              ...change,
            })
          )
        )
      );
    const card = (html: string, name: string) => {
      const start = html.indexOf(`aria-label="${name}"`);
      return start < 0 ? '' : html.slice(start, html.indexOf('</article>', start));
    };
    // A provider model: the mark is a button of its row.
    const gemini = card(board(), 'gemini-2.5-pro');
    expect(gemini).toMatch(/<button[^>]*aria-expanded="false"[^>]*>.*Excluded in 1 place/);
    expect(gemini).not.toContain('tab=excluded');
    // A virtual model whose model is excluded on an account: the link to Excluded models, as before.
    const opus = card(
      board({ view: 'virtual', filter: { ...EMPTY_MODELS_FILTER, query: 'claude-opus-5-5' } }),
      'opus'
    );
    expect(opus).toMatch(/<a[^>]*tab=excluded[^>]*>.*Excluded in 1 place/);
    expect(opus).not.toMatch(/<button[^>]*aria-controls="[^"]*-serve"/);
    // Without the proxy's routes nothing says who serves what: the row keeps the link.
    const unknown = card(board({ routesKnown: false }), 'gemini-2.5-pro');
    expect(unknown).not.toMatch(/<button[^>]*aria-controls="[^"]*-serve"/);
    // The first routes read failed, but the held-back row has its own accounts and exclusions.
    const held = board({
      routes: null,
      routesKnown: null,
      routesError: '503',
      rowsOpen: true,
      names: { answer: answerOn(), error: null, usage: 'known', write: async () => true },
    });
    expect(
      switchesOf(held).find((s) => s.label.startsWith('Serve gemini-2.5-pro on'))
    ).toMatchObject({
      checked: false,
      disabled: false,
    });
  });

  test('pressed through: off writes at once, the row stays when its last route goes, and the same switch brings it back', async () => {
    await i18n.changeLanguage('en');
    const dom = createSheetDom();
    const proxy = fakeProxy(ownerFixture('config'));
    // The page, stood in for: its read of the configuration and of the routes, and its one exclusion write.
    const page = {
      state: stateOfOwner(proxy.doc(), proxy.tag()),
      routes: ownerRoutes(),
      show: noop as () => void,
    };
    const requests: Array<{ model: string; place: string; excluded: boolean; id: string }> = [];
    const onWriteExclusion = async (request: ExclusionWriteRequest, id: string) => {
      requests.push({
        model: request.model,
        place: request.place,
        excluded: request.change.excluded,
        id,
      });
      await exclusionsApi.write(page.state, request.change);
      // The page reads the configuration again. The proxy stops reporting an excluded route; it takes it a
      // moment longer to serve one again (`routesBack`).
      page.state = stateOfOwner(proxy.doc(), proxy.tag());
      if (request.change.excluded) {
        page.routes = routesWithout(ownerRoutes(), 'gemini-2.5-pro', 'ak-gemini-1');
      }
      page.show();
      return true;
    };
    const routesBack = () =>
      dom.fire(() => {
        page.routes = ownerRoutes();
        page.show();
      });
    function Harness() {
      const [, setTick] = useState(0);
      useEffect(() => {
        page.show = () => setTick((n) => n + 1);
      }, []);
      return createElement(
        MemoryRouter,
        null,
        createElement(
          ModelsBoard,
          boardProps({
            draft: startDraft(page.state),
            routes: page.routes,
            filter: { ...EMPTY_MODELS_FILTER, query: 'gemini-2.5' },
            onWriteExclusion,
            view: 'provider',
          })
        )
      );
    }
    const cards = () =>
      dom
        .findAll((node) => node.tagName === 'ARTICLE')
        .map((node) => node.getAttribute('aria-label'));
    const card = () =>
      dom.find(
        'the card of gemini-2.5-pro',
        (node) => node.tagName === 'ARTICLE' && node.getAttribute('aria-label') === 'gemini-2.5-pro'
      );
    const toggle = () => card().findAll((node) => node.tagName === 'INPUT')[0];
    const flip = (checked: boolean) =>
      dom.fire(() =>
        (dom.props(toggle()).onChange as (event: { target: { checked: boolean } }) => void)({
          target: { checked },
        })
      );
    const inCard = (name: string) =>
      card().findAll((node) => node.tagName === 'BUTTON' && node.textContent.trim() === name)[0];
    // The row's chevron: what opens it.
    const opener = () =>
      card().findAll(
        (node) =>
          node.tagName === 'BUTTON' &&
          node.getAttribute('aria-label') === 'Routes and details of gemini-2.5-pro'
      )[0];

    try {
      dom.render(createElement(Harness));
      const before = cards();
      expect(before).toContain('gemini-2.5-pro');
      // Closed: no switch. Open: one, on.
      expect(toggle()).toBeUndefined();
      expect(opener().getAttribute('aria-expanded')).toBe('false');
      await dom.click(opener());
      expect(opener().getAttribute('aria-expanded')).toBe('true');
      expect(dom.props(toggle()).checked).toBe(true);

      // 1. Off: it is the model's only account, so the row asks; nothing is written yet.
      await flip(false);
      expect(requests).toEqual([]);
      expect(card().textContent).toContain(
        'No other account serves it under its own name now: a request for gemini-2.5-pro will find no account.'
      );
      await dom.click(inCard('Cancel'));
      expect(requests).toEqual([]);
      expect(card().textContent).not.toContain('a request for gemini-2.5-pro will find no account');

      // 2. Off, and "Exclude": one request, the key's own list, with the tag of the read.
      await flip(false);
      await dom.click(inCard('Exclude'));
      expect(requests).toEqual([
        {
          model: 'gemini-2.5-pro',
          place: expect.stringMatching(/^Gemini API key /),
          excluded: true,
          id: 'gemini/0/0|gemini-2.5-pro',
        },
      ]);
      expect(proxy.puts().map(({ path, ifMatch }) => ({ path, ifMatch }))).toEqual([
        { path: '/config/api-keys/gemini', ifMatch: '"t1"' },
      ]);
      expect(
        (proxy.doc()['api-keys'] as Record<string, Doc[]>).gemini[0]['excluded-models']
      ).toEqual(['gemini-2.5-pro']);

      // 3. The proxy no longer serves it, yet the row is where it was, open, its line dimmed, its switch off.
      expect(page.routes.models.some((model) => model.id === 'gemini-2.5-pro')).toBe(false);
      expect(cards()).toEqual(before);
      expect(dom.props(toggle()).checked).toBe(false);
      expect(dom.props(toggle()).disabled).toBe(false);
      expect(card().textContent).toContain(
        'This key no longer serves the model under its own name.'
      );
      expect(card().textContent).toContain(
        'No account currently serves the model under this name.'
      );
      expect(card().textContent).toContain('Excluded in 1 place');

      // 4. The same switch, on: the rule is taken out with one more request, and the row is served again.
      await flip(true);
      expect(requests[1]).toMatchObject({ excluded: false, id: 'gemini/0/0|gemini-2.5-pro' });
      expect(proxy.puts()[1]).toMatchObject({ path: '/config/api-keys/gemini', ifMatch: '"t2"' });
      expect(
        (proxy.doc()['api-keys'] as Record<string, Doc[]>).gemini[0]['excluded-models']
      ).toBeUndefined();
      // The rule is gone and the proxy does not serve the route yet: the row and its line are still there, on.
      expect(page.routes.models.some((model) => model.id === 'gemini-2.5-pro')).toBe(false);
      expect(cards()).toEqual(before);
      expect(dom.props(toggle()).checked).toBe(true);
      expect(card().textContent).not.toContain('Excluded in');
      expect(card().textContent).toContain('No account offers this name now.');
      // The route is back: the row is as it was before anything was pressed.
      await routesBack();
      expect(cards()).toEqual(before);
      expect(dom.props(toggle()).checked).toBe(true);
      expect(card().textContent).not.toContain('No account offers this name now.');
      expect(card().textContent).toContain('priority 0');
      expect(proxy.unconditional).toBe(0);
    } finally {
      dom.teardown();
    }
  });

  test('"Not served" with the switch on: the row stays when the gateway stops listing it', async () => {
    await i18n.changeLanguage('en');
    const dom = createSheetDom();
    const proxy = fakeProxy(ownerFixture('config'));
    const page = {
      state: stateOfOwner(proxy.doc(), proxy.tag()),
      answer: answerOn(),
      show: noop as () => void,
    };
    const virtual = new Set(page.answer.virtual_models.map((item) => item.name));
    const gated = {
      ...ownerRoutes(),
      models: ownerRoutes().models.filter((m) => virtual.has(m.id)),
    };
    const onWriteExclusion = async (request: ExclusionWriteRequest) => {
      await exclusionsApi.write(page.state, request.change);
      page.state = stateOfOwner(proxy.doc(), proxy.tag());
      // The gateway holds back what accounts offer: an excluded model is offered by none. It takes it a
      // moment longer to list one again (`offeredAgain`).
      if (request.change.excluded) {
        const full = answerOn();
        page.answer = {
          ...full,
          others: full.others.filter((other) => other.name !== 'claude-opus-4-1'),
        };
      }
      page.show();
      return true;
    };
    const offeredAgain = () =>
      dom.fire(() => {
        page.answer = answerOn();
        page.show();
      });
    function Harness() {
      const [, setTick] = useState(0);
      useEffect(() => {
        page.show = () => setTick((n) => n + 1);
      }, []);
      const names: BoardNames = {
        answer: page.answer,
        error: null,
        usage: 'known',
        write: async () => true,
      };
      return createElement(
        MemoryRouter,
        null,
        createElement(
          ModelsBoard,
          boardProps({
            draft: startDraft(page.state),
            routes: gated,
            names,
            filter: { ...EMPTY_MODELS_FILTER, query: 'claude-opus-4' },
            onWriteExclusion,
            view: 'provider',
          })
        )
      );
    }
    const rows = () =>
      dom
        .findAll(
          (node) => node.tagName === 'LI' && node.findAll((n) => n.tagName === 'CODE').length > 0
        )
        .map((node) => node.findAll((n) => n.tagName === 'CODE')[0].textContent);
    const row = () =>
      dom.find(
        'the row of claude-opus-4-1',
        (node) =>
          node.tagName === 'LI' &&
          node.findAll((n) => n.tagName === 'CODE')[0]?.textContent === 'claude-opus-4-1'
      );
    const toggle = () => row().findAll((node) => node.tagName === 'INPUT')[0];
    const flip = (checked: boolean) =>
      dom.fire(() =>
        (dom.props(toggle()).onChange as (event: { target: { checked: boolean } }) => void)({
          target: { checked },
        })
      );

    try {
      dom.render(createElement(Harness));
      const before = rows();
      expect(before).toContain('claude-opus-4-1');
      await dom.click(dom.button('Accounts that offer claude-opus-4-1'));
      expect(dom.props(toggle()).checked).toBe(true);

      await flip(false);
      await dom.click(
        row().findAll((n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Exclude')[0]
      );
      expect(proxy.puts().map(({ path, ifMatch }) => ({ path, ifMatch }))).toEqual([
        { path: EXCLUDED_LOGINS_PATH, ifMatch: '"t1"' },
      ]);
      expect((proxy.doc().oauth as Doc)['excluded-models']).toEqual({
        claude: ['claude-opus-4-1'],
      });
      // The gateway's answer no longer has the model; its row is where it was, open, with the way back.
      expect(page.answer.others.some((other) => other.name === 'claude-opus-4-1')).toBe(false);
      expect(rows()).toEqual(before);
      expect(dom.props(toggle()).checked).toBe(false);
      expect(row().textContent).toContain('Excluded in 1 place');
      expect(row().textContent).toContain("See Claude's in Subscriptions");

      await flip(true);
      expect((proxy.doc().oauth as Doc)['excluded-models']).toEqual({});
      // The rule is gone and the gateway does not list the model yet: the row and its line are still there, on.
      expect(page.answer.others.some((other) => other.name === 'claude-opus-4-1')).toBe(false);
      expect(rows()).toEqual(before);
      expect(dom.props(toggle()).checked).toBe(true);
      expect(row().textContent).not.toContain('Excluded in');
      // Listed again: the row is as it was before anything was pressed.
      await offeredAgain();
      expect(rows()).toEqual(before);
      expect(dom.props(toggle()).checked).toBe(true);
      expect(row().textContent).toContain('priority 10');
      expect(proxy.unconditional).toBe(0);
    } finally {
      dom.teardown();
    }
  });
});

// --- words ----------------------------------------------------------------------------------------------------------

describe('the words, in seven languages', () => {
  test('every language has the switch’s strings, with the same placeholders', () => {
    const keys = [
      'serve_title',
      'serve_here',
      'serve_label',
      'serve_open_label',
      'serve_mark_title',
      'serve_excluded_key',
      'serve_excluded_entry',
      'serve_excluded_own',
      'serve_excluded_logins',
      'serve_pattern',
      'serve_manage',
      'serve_fixed_compatible',
      'serve_fixed_unread',
      'serve_fixed_missing',
      'serve_losing',
      'serve_keeps',
      'serve_nowhere_own_name',
      'serve_ask_label',
      'serve_nowhere',
    ];
    const placeholders = (text: string) =>
      [...text.matchAll(/\{\{([^}]+)\}\}/g)].map((match) => match[1]).sort();
    const en = (ownerLocale('en').provimux as Doc).models as Record<string, string>;
    for (const lang of ['en', 'ru', 'tr', 'vi', 'zh-CN', 'zh-TW', 'ko']) {
      const models = (ownerLocale(lang).provimux as Doc).models as Record<string, string>;
      for (const key of keys) {
        expect(typeof models[key], `${lang} ${key}`).toBe('string');
        expect(placeholders(models[key]), `${lang} ${key}`).toEqual(placeholders(en[key]));
        if (lang !== 'en') expect(models[key], `${lang} ${key}`).not.toBe(en[key]);
      }
    }
  });
});

function ownerLocale(lang: string): Doc {
  return JSON.parse(readFileSync(`src/provimux/locales/${lang}.json`, 'utf8')) as Doc;
}
