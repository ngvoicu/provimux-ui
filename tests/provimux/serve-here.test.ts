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
import {
  exclusionsApi,
  writtenOf,
  type ExclusionsOutcome,
} from '@/provimux/pages/excluded/exclusionsApi';
import { EXCLUDED_LOGINS_PATH, planExclusion } from '@/provimux/pages/excluded/writes';
import type { NameItem } from '@/provimux/pages/models/catalog';
import { buildNames } from '@/provimux/pages/models/catalogBuild';
import { EMPTY_MODELS_FILTER } from '@/provimux/pages/models/catalogFilter';
import { excludeNotice, notWrittenNotice } from '@/provimux/pages/models/excludeNotice';
import { ModelsBoard, type BoardNames } from '@/provimux/pages/models/ModelsBoard';
import { NameCard } from '@/provimux/pages/models/NameCard';
import { OtherRow } from '@/provimux/pages/models/OnlyVirtualModelsRows';
import type { VirtualModelsState } from '@/provimux/pages/models/OnlyVirtualModels';
import type { OtherItem } from '@/provimux/pages/models/onlyVirtualModelsAnswer';
import { readSetting } from '@/provimux/pages/models/onlyVirtualModelsSetting';
import { ServeHerePanel, type ServeContext } from '@/provimux/pages/models/ServeHere';
import {
  asksFirst,
  excludable,
  excludeAsks,
  excludedLines,
  excludeImpact,
  offersOfAccounts,
  offersOfHeldLines,
  offersOfLines,
  placeOfOffer,
  rowWritingIdOf,
  serveImpact,
  serveLines,
  withoutPrefix,
  writingIdOf,
  type ExcludeAllRequest,
  type ServeLine,
} from '@/provimux/pages/models/serveLines';
import type { DevinCooling } from '@/provimux/pages/modelRoutes/useDevinCooling';
import { apiClient } from '@/services/api/client';
import { fakeProxy, restoreProxy } from './support/fakeProxy';
import {
  OWNER_NOW,
  nameOf,
  ownerFixture,
  ownerLists,
  ownerRoutes,
  ownerState,
  ownerUsage,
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
  onlyVirtual: false,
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

// --- a row's Exclude: every place at once ----------------------------------------------------------------------

describe('a row’s Exclude: the places it writes to, what that takes away, and when it asks', () => {
  test('every place that serves the model and can be excluded, and no other', () => {
    const keys = (lines: ServeLine[]) => excludable(lines).map((line) => line.key);
    const sonnet = (doc?: unknown) => linesOf(read(doc), 'claude-sonnet-5-5');
    // A subscription type and an API key: two places, in two parts of the file.
    expect(keys(sonnet())).toEqual(['logins:claude', 'claude/0/0']);
    // Excluded on one already: the other. On both: none, and the row has no button.
    expect(keys(sonnet(ownerDoc({ logins: { claude: ['claude-sonnet-5-5'] } })))).toEqual([
      'claude/0/0',
    ]);
    const everywhere = ownerDoc({
      logins: { claude: ['claude-sonnet-5-5'] },
      keys: { claude: ['claude-sonnet-5-5'] },
    });
    expect(sonnet(everywhere).map((line) => line.status)).toEqual(['off', 'off']);
    expect(keys(sonnet(everywhere))).toEqual([]);
    // A pattern takes it out of the subscriptions already: that place is Excluded models' to change.
    const pattern = sonnet(ownerDoc({ logins: { claude: ['claude-sonnet-*'] } }));
    expect(pattern.map((line) => line.status)).toEqual(['pattern', 'on']);
    expect(keys(pattern)).toEqual(['claude/0/0']);
    // A place this page cannot write to, and one the row only remembers from before, are left alone.
    const [login, key] = sonnet();
    const fixed: ServeLine = {
      ...key,
      key: 'account:x',
      place: null,
      status: 'fixed',
      why: 'missing',
    };
    const remembered: ServeLine = { ...login, key: 'logins:kept', offered: false };
    expect(keys([login, fixed, remembered])).toEqual(['logins:claude']);
  });

  test('what it takes away is every place’s loss together; an account it cannot exclude still serves', () => {
    const r = read();
    const sonnet = linesOf(r, 'claude-sonnet-5-5');
    // Neither place alone leaves the model unserved; both together do, and `sonnet` loses its subscription.
    expect(sonnet.map((line) => serveImpact(sonnet, line, r.items).nowhere)).toEqual([
      false,
      false,
    ]);
    expect(excludeImpact(sonnet, r.items)).toEqual({
      nowhere: true,
      losing: ['sonnet'],
      keeping: [],
    });
    const fixed: ServeLine = {
      ...sonnet[1],
      key: 'account:x',
      place: null,
      status: 'fixed',
      why: 'missing',
    };
    expect(excludeImpact([...sonnet, fixed], r.items).nowhere).toBe(false);
    // One place, nothing behind it.
    expect(excludeImpact(linesOf(r, 'gemini-2.5-pro'), r.items)).toEqual({
      nowhere: true,
      losing: [],
      keeping: [],
    });
    // A key that a virtual model sends the model to keeps answering it: named, and not a loss.
    const k = keyWithBareAndAlias();
    const haiku = linesOf(k, 'claude-haiku-5-5');
    expect(excludable(haiku).map((line) => line.key)).toEqual(['logins:claude', 'claude/0/0']);
    expect(excludeImpact(haiku, k.items)).toEqual({
      nowhere: true,
      losing: [],
      keeping: ['haiku'],
    });
    // Nothing to exclude: nothing is taken.
    const none = linesOf(
      read(ownerDoc({ keys: { gemini: ['gemini-2.5-pro'] } })),
      'gemini-2.5-pro'
    );
    expect(excludable(none)).toEqual([]);
    expect(excludeImpact(none, r.items)).toMatchObject({ losing: [], keeping: [] });
  });

  test('it asks only for what the owner may rely on: a virtual model that loses it, or a model in use while every model is served', () => {
    const losing = { losing: ['sonnet'] };
    const nothing = { losing: [] };
    const cases: Array<[string, { losing: string[] }, number | null, boolean, boolean]> = [
      ['a virtual model loses it, unused', losing, 0, false, true],
      ['a virtual model loses it, use not known', losing, null, false, true],
      ['a virtual model loses it, only virtual models served', losing, 0, true, true],
      ['in use, every model served', nothing, 90, false, true],
      ['asked for once', nothing, 1, false, true],
      ['unused', nothing, 0, false, false],
      ['use not known', nothing, null, false, false],
      ['in use, but refused already: only virtual models are served', nothing, 90, true, false],
      ['unused, only virtual models served', nothing, 0, true, false],
    ];
    for (const [what, impact, requests, onlyVirtual, asks] of cases) {
      expect([what, excludeAsks(impact, requests, onlyVirtual)]).toEqual([what, asks]);
    }
    // On the owner's install: a key that keeps answering a virtual model loses nothing, so it does not ask.
    const k = keyWithBareAndAlias();
    expect(excludeAsks(excludeImpact(linesOf(k, 'claude-haiku-5-5'), k.items), 0, false)).toBe(
      false
    );
    const r = read();
    expect(excludeAsks(excludeImpact(linesOf(r, 'swe-2'), r.items), 0, false)).toBe(true);
    expect(excludeAsks(excludeImpact(linesOf(r, 'gemini-2.5-pro'), r.items), 0, false)).toBe(false);
  });

  test('what the page says after it: places counted, never requests', async () => {
    await i18n.changeLanguage('en');
    const t = i18n.t.bind(i18n);
    const r = read();
    const request = (name: string): ExcludeAllRequest => ({
      model: name,
      changes: excludable(linesOf(r, name)).map((line, index) => ({
        change: { place: line.place!, rule: line.rule, excluded: true },
        place: ['every Claude subscription', 'Claude API key fi******-1'][index],
      })),
    });
    const two = request('claude-sonnet-5-5');
    const [first, second] = two.changes.map((item) => item.change);
    const outcome = (
      written: ExclusionsOutcome['written'],
      failure: ExclusionsOutcome['failure'] = null
    ): ExclusionsOutcome => ({
      written,
      unwritten: [first, second].filter((change) => !written.includes(change)),
      failure,
      tag: written.length ? '"t2"' : null,
    });
    // One place reads as its switch says it; several are counted.
    const one = { ...two, changes: two.changes.slice(0, 1) };
    expect(excludeNotice(t, one, outcome([first]))).toEqual({
      text: 'claude-sonnet-5-5 is now excluded for every Claude subscription.',
      type: 'success',
    });
    expect(excludeNotice(t, two, outcome([first, second]))).toEqual({
      text: 'claude-sonnet-5-5 is now excluded in 2 places.',
      type: 'success',
    });
    // Nothing written: the words of a switch that could not write.
    const changed = { reason: 'changed', message: 'precondition_failed' } as const;
    expect(excludeNotice(t, two, outcome([], changed))).toEqual(
      notWrittenNotice(t, 'changed', 'precondition_failed')
    );
    expect(notWrittenNotice(t, 'changed', '')).toMatchObject({ type: 'warning' });
    expect(excludeNotice(t, two, outcome([], { reason: 'refused', message: 'bad list' }))).toEqual({
      text: 'The proxy refused the change: bad list',
      type: 'error',
    });
    // Part of it written: how many places of how many, why the rest is not, and what to do.
    expect(excludeNotice(t, two, outcome([first], changed))).toEqual({
      text: 'claude-sonnet-5-5 is now excluded in 1 of 2 places. The configuration changed elsewhere before the rest was written. The page has read it again: press Exclude once more for the places that are left.',
      type: 'warning',
    });
    expect(
      excludeNotice(t, two, outcome([first], { reason: 'error', message: 'disk full' }))
    ).toEqual({
      text: 'claude-sonnet-5-5 is now excluded in 1 of 2 places. Press Exclude once more for the places that are left. The rest was not written: disk full',
      type: 'error',
    });
    const noTag = excludeNotice(t, two, outcome([first], { reason: 'no-tag', message: 'x' }));
    expect(noTag.type).toBe('error');
    // What the gateway said comes last: its words end the notice, with or without a full stop of their own.
    expect(noTag.text).toMatch(
      /The rest was not written: The proxy sent no version tag with the configuration.*safely\.$/
    );
    // Russian counts places in its own forms.
    await i18n.changeLanguage('ru');
    const ru = i18n.t.bind(i18n);
    const counted = [2, 5, 21].map((count) =>
      ru('provimux.models.exclude_done', { model: 'm', count })
    );
    expect(new Set(counted).size).toBe(3);
    for (const [index, count] of [2, 5, 21].entries())
      expect(counted[index]).toContain(String(count));
    await i18n.changeLanguage('en');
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

// --- a row's Exclude, drawn and pressed ------------------------------------------------------------------------

describe('a row’s Exclude button', () => {
  const excludeAll = async () => 'all' as const;
  /** The row's Exclude button as drawn: its tag, or nothing. */
  const buttonOf = (html: string, name: string) =>
    new RegExp(`<button\\b[^>]*aria-label="Exclude ${name.replace(/[.]/g, '\\.')}"[^>]*>`).exec(
      html
    )?.[0];

  test('on a provider row whose model some place serves, named by the model; it says how many places it writes to', async () => {
    await i18n.changeLanguage('en');
    const r = read();
    const serve = serveOf(r, { excludeAll });
    const closed = { serve, open: false };
    const sonnet = buttonOf(cardOf(r, 'claude-sonnet-5-5', closed), 'claude-sonnet-5-5')!;
    expect(sonnet).toContain(
      'title="Exclude it in all 2 places that serve it. The row stays here, with the switches that serve it again."'
    );
    expect(sonnet).not.toContain('disabled=""');
    expect(buttonOf(cardOf(r, 'gemini-2.5-pro', closed), 'gemini-2.5-pro')).toContain(
      'title="Exclude it in the 1 place that serves it. The row stays here, with the switch that serves it again."'
    );
    // It is beside "Make a virtual model", before it, on the closed row and on the open one.
    for (const open of [false, true]) {
      const html = cardOf(r, 'claude-sonnet-5-5', { serve, open });
      const at = html.indexOf('aria-label="Exclude claude-sonnet-5-5"');
      expect(at).toBeGreaterThan(-1);
      expect(at).toBeLessThan(
        html.indexOf('aria-label="Make a virtual model with claude-sonnet-5-5"')
      );
    }
    // A virtual model has none, nor its place: Edit is where its models are taken out.
    const virtual = cardOf(r, 'sonnet', closed);
    expect(virtual).not.toContain('aria-label="Exclude ');
    expect(virtual).not.toContain('data-exclude-slot');
    // A model kept under its own name is one the owner set to be served: its row is a virtual model's, with the
    // rule on too, where it is served and may be in use. Edit and Stop keeping are its actions, never Exclude.
    const kept = {
      ...nameOf(r.items, 'claude-sonnet-5-5'),
      virtual: true,
      kept: true,
      aliased: false,
    };
    for (const open of [false, true]) {
      const html = cardOf(r, 'claude-sonnet-5-5', {
        item: { ...kept, requests: 90 },
        serve: serveOf(r, { excludeAll, onlyVirtual: true }),
        onUnkeep: noop,
        keepBlocked: null,
        open,
      });
      expect(html).toContain('aria-label="Edit claude-sonnet-5-5"');
      expect(html).toContain('kept under its own name');
      expect(html).not.toContain('aria-label="Exclude ');
      expect(html).not.toContain('role="group"');
    }
    // Without the page's write for it (the routes are not known, or an older page), there is none, and no row
    // keeps a place for it.
    for (const serve of [serveOf(r), undefined]) {
      const html = cardOf(r, 'claude-sonnet-5-5', { serve, open: false });
      expect(html).not.toContain('aria-label="Exclude ');
      expect(html).not.toContain('data-exclude-slot');
    }
  });

  // The button's place on a row with nothing left to exclude: what it holds, or null where there is none.
  const slotOf = (html: string) =>
    /<span\b[^>]*data-exclude-slot[^>]*>.*?<\/span>/s.exec(html)?.[0] ?? null;

  test('excluded in some places: it writes to the rest; in all of them, or under a pattern alone: no button, only its place', async () => {
    await i18n.changeLanguage('en');
    const row = (doc: unknown, name = 'claude-sonnet-5-5') => {
      const r = read(doc);
      return cardOf(r, name, { serve: serveOf(r, { excludeAll }), open: false });
    };
    const part = row(ownerDoc({ logins: { claude: ['claude-sonnet-5-5'] } }));
    expect(buttonOf(part, 'claude-sonnet-5-5')).toContain(
      'title="Exclude it in the 1 place that serves it.'
    );
    expect(textOf(part)).toContain('Excluded in 1 place');
    expect(slotOf(part)).toBeNull();
    const all = row(
      ownerDoc({
        logins: { claude: ['claude-sonnet-5-5'] },
        keys: { claude: ['claude-sonnet-5-5'] },
      })
    );
    expect(buttonOf(all, 'claude-sonnet-5-5')).toBeUndefined();
    expect(textOf(all)).toContain('Excluded in 2 places');
    // The button's place stays before "Make a virtual model", with its label for its width: every row of a list
    // has one width of actions, so the dates before them keep one right edge. It is nothing to see, hear or press.
    const slot = slotOf(all)!;
    expect(textOf(slot)).toBe('Exclude');
    expect(slot).toContain('aria-hidden="true"');
    expect(slot).not.toContain('aria-label');
    expect(all).not.toMatch(/<button\b[^>]*data-exclude-slot/);
    expect(all.indexOf(slot)).toBeLessThan(
      all.indexOf('aria-label="Make a virtual model with claude-sonnet-5-5"')
    );
    // Its only place is taken by a pattern: Excluded models changes that, not this button.
    const pattern = row(ownerDoc({ keys: { gemini: ['gemini-2.5-*'] } }), 'gemini-2.5-pro');
    expect(buttonOf(pattern, 'gemini-2.5-pro')).toBeUndefined();
    expect(slotOf(pattern)).not.toBeNull();
  });

  test('where the page cannot write it is disabled and says why; while it runs, it and its places wait', async () => {
    await i18n.changeLanguage('en');
    const r = read();
    const row = (change: Partial<ServeContext>, open = false) =>
      cardOf(r, 'claude-sonnet-5-5', { serve: serveOf(r, { excludeAll, ...change }), open });
    const blocked = buttonOf(row({ blocked: 'No version tag.' }), 'claude-sonnet-5-5')!;
    expect(blocked).toContain('disabled=""');
    expect(blocked).toContain('title="No version tag."');
    // Another write is running: it waits, as the switches do.
    const waiting = buttonOf(row({ busy: true, writing: 'keep|x' }), 'claude-sonnet-5-5')!;
    expect(waiting).toContain('disabled=""');
    expect(waiting).not.toContain('aria-busy="true"');
    // Its own write: busy, and every place it writes to waits with it, switch off already.
    const writing = row({ busy: true, writing: rowWritingIdOf('claude-sonnet-5-5') }, true);
    expect(buttonOf(writing, 'claude-sonnet-5-5')).toContain('aria-busy="true"');
    expect(switchesOf(writing).map((s) => [s.checked, s.disabled])).toEqual([
      [false, true],
      [false, true],
    ]);
    expect([...writing.matchAll(/<li[^>]*aria-busy="true"/g)]).toHaveLength(2);
    // A row's id is its model's, whatever the case it is asked in.
    expect(rowWritingIdOf('Claude-Sonnet-5-5')).toBe(rowWritingIdOf('claude-sonnet-5-5'));
    expect(rowWritingIdOf('claude-sonnet-5-5')).not.toBe(
      writingIdOf(linesOf(r, 'claude-sonnet-5-5')[0])
    );
  });

  test('a "Not served" row has it beside Keep; a sheet’s row does not', async () => {
    await i18n.changeLanguage('en');
    const r = read();
    const serve = serveOf(r, { excludeAll, onlyVirtual: true });
    const listed = rowOf(r, otherOf('claude-sonnet-5-5'), { serve, open: false, compact: true });
    const exclude = listed.indexOf('aria-label="Exclude claude-sonnet-5-5"');
    expect(exclude).toBeGreaterThan(-1);
    expect(exclude).toBeLessThan(listed.indexOf('aria-label="Keep claude-sonnet-5-5"'));
    expect(listed).toMatch(/<li[^>]*data-actions-line=""/);
    // The preview's and the refused names' rows are a sheet's: as they were.
    const sheet = rowOf(r, otherOf('claude-sonnet-5-5'), { serve, open: false });
    expect(sheet).not.toContain('aria-label="Exclude ');
    expect(sheet).not.toMatch(/<li[^>]*data-actions-line/);
    expect(slotOf(listed)).toBeNull();
    expect(slotOf(sheet)).toBeNull();
    // Excluded on its only account: Keep with the button's place before it, on the line the two had, so the row
    // keeps its height and its date the list's right edge.
    const gone = read(ownerDoc({ keys: { gemini: ['gemini-2.5-pro'] } }));
    const held = rowOf(gone, otherOf('gemini-2.5-pro'), {
      serve: serveOf(gone, { excludeAll, onlyVirtual: true }),
      open: false,
      compact: true,
    });
    expect(held).not.toContain('aria-label="Exclude ');
    expect(held).toContain('aria-label="Keep gemini-2.5-pro"');
    expect(held).toMatch(/<li[^>]*data-actions-line=""/);
    expect(textOf(slotOf(held)!)).toBe('Exclude');
    expect(held).toMatch(
      /<\/div><span><span[^>]*data-exclude-slot[^>]*>.*?<\/span><button[^>]*aria-label="Keep gemini-2.5-pro"/s
    );
    // A name no account offers has neither button, and keeps no place.
    const unoffered = rowOf(
      r,
      { key: 'fast-model', name: 'fast-model', requests: 7, accounts: [], unoffered: true },
      { serve, open: false, compact: true }
    );
    expect(unoffered).not.toContain('aria-label="Keep ');
    expect(slotOf(unoffered)).toBeNull();
    // Nor does any row where the page has no write for it.
    expect(
      slotOf(
        rowOf(gone, otherOf('gemini-2.5-pro'), {
          serve: serveOf(gone, { onlyVirtual: true }),
          open: false,
          compact: true,
        })
      )
    ).toBeNull();
  });

  test('a held row keeps the date it had when the reads no longer give one', async () => {
    await i18n.changeLanguage('en');
    const r = read();
    const item = nameOf(r.items, 'gemini-2.5-pro');
    expect(item.released).toBeNull();
    const heldCards = new Map([[item.key, { ...item, released: '2026-03-02' }]]);
    const card = (serve: ServeContext) =>
      cardOf(r, 'gemini-2.5-pro', { serve, providerModel: true, open: false });
    expect(card(serveOf(r, { excludeAll, heldCards }))).toContain('<time dateTime="2026-03-02"');
    expect(card(serveOf(r, { excludeAll }))).not.toContain('<time');
    // A "Not served" row too.
    const other = otherOf('gemini-2.5-pro');
    const heldOthers = new Map([[other.key, { ...other, released: '2026-03-02' }]]);
    const line = (serve: ServeContext) => rowOf(r, other, { serve, open: false, compact: true });
    expect(line(serveOf(r, { excludeAll, onlyVirtual: true, heldOthers }))).toContain(
      '<time dateTime="2026-03-02"'
    );
    expect(line(serveOf(r, { excludeAll, onlyVirtual: true }))).not.toContain('<time');
  });

  test('the question, drawn: the places, the use, what is left, and the virtual models, with its two buttons', async () => {
    await i18n.changeLanguage('en');
    const r = read();
    const lines = linesOf(r, 'claude-sonnet-5-5');
    const panel = (onlyVirtual: boolean, requests: number | null) =>
      renderToStaticMarkup(
        createElement(ServeHerePanel, {
          name: 'claude-sonnet-5-5',
          lines,
          serve: serveOf(r, { excludeAll, onlyVirtual }),
          exclude: {
            places: excludable(lines),
            busy: false,
            disabled: false,
            press: noop,
            dismiss: noop,
            ask: {
              places: excludable(lines),
              impact: excludeImpact(lines, r.items),
              requests,
              confirm: noop,
              cancel: noop,
            },
          },
        })
      );
    const off = panel(false, 1234);
    expect(off).toMatch(/role="group"[^>]*aria-label="Exclude claude-sonnet-5-5 in 2 places\?"/);
    const said = textOf(off).replace(/Claude API key [^\s.]+/, 'Claude API key KEY');
    expect(said).toContain(
      'Exclude claude-sonnet-5-5 in 2 places? It will no longer be served by every Claude subscription; Claude API key KEY. Your tools asked for it 1,234 times in the past 30 days. After this no account serves it under this name: a request for it gets an error. These virtual models lose it too: sonnet. Exclude in 2 places Cancel'
    );
    // Not a dialog, and nothing is written: the switches under it stand as they did.
    expect(off).not.toContain('role="dialog"');
    expect(off.indexOf('role="group"')).toBeLessThan(off.indexOf('<input'));
    expect(switchesOf(off).map((s) => [s.checked, s.disabled])).toEqual([
      [true, false],
      [true, false],
    ]);
    // Use that is not known, or none, is not spoken of.
    expect(textOf(panel(false, null))).not.toContain('Your tools asked for it');
    expect(textOf(panel(false, 0))).not.toContain('Your tools asked for it');
    expect(textOf(panel(false, 1))).toContain(
      'Your tools asked for it 1 time in the past 30 days.'
    );
    // While only virtual models are served the name is refused already: only the virtual models are named.
    const on = textOf(panel(true, 1234));
    expect(on).toContain('These virtual models lose it too: sonnet.');
    expect(on).not.toContain('Your tools asked for it');
    expect(on).not.toContain('After this no account serves it');
  });
});

describe('a row’s Exclude, pressed through', () => {
  /** The auth index behind each place of the owner's install: the proxy stops reporting a route it excludes. */
  const AUTH: Record<string, string> = {
    'logins:claude': 'li-claude-1',
    'logins:codex': 'li-codex-1',
    'claude/0/0': 'ak-anthropic-1',
    'gemini/0/0': 'ak-gemini-1',
  };

  /**
   * The board over a fake gateway, with the page stood in for: its read of the configuration, the routes or the
   * "Not served" answer as the gateway reports them after it, and its two writes of exclusions.
   */
  function pageOver(options: {
    query: string;
    on?: boolean;
    usage?: boolean;
    /** Another install than the owner's: its configuration, and the routes the gateway reports for it. */
    install?: { doc: unknown; routes: () => ProvimuxModelRoutesResponse };
  }) {
    const dom = createSheetDom();
    const served = options.install?.routes ?? ownerRoutes;
    const proxy = fakeProxy(options.install?.doc ?? ownerFixture('config'));
    // A read answers each key with its auth index, after a write as before it: the rows find their places by it.
    proxy.reinject = true;
    const page = {
      state: stateOfOwner(proxy.doc(), proxy.tag()),
      routes: served(),
      answer: answerOn(),
      show: noop as () => void,
    };
    const virtual = new Set(page.answer.virtual_models.map((item) => item.name));
    const asked: Array<{ model: string; places: string[]; id: string }> = [];
    const outcomes: ExclusionsOutcome[] = [];
    const readAgain = async () => {
      const { data } = await apiClient.getRaw('/config');
      page.state = stateOfOwner(data, proxy.tag());
      const excluded = readExclusions(page.state).exclusions;
      page.routes = excluded.reduce(
        (routes, { rule, place }) => routesWithout(routes, rule, AUTH[place.id]),
        served()
      );
      const full = answerOn();
      page.answer = {
        ...full,
        others: full.others
          .map((other) => ({
            ...other,
            accounts: other.accounts.filter(
              (account) =>
                !excluded.some(
                  ({ rule, place }) => rule === other.name && AUTH[place.id] === account.auth_index
                )
            ),
          }))
          .filter((other) => other.accounts.length > 0),
      };
      page.show();
    };
    const onWriteExclusion = async (request: ExclusionWriteRequest) => {
      await exclusionsApi.write(page.state, request.change);
      await readAgain();
      return true;
    };
    const onWriteExclusions = async (request: ExcludeAllRequest, id: string) => {
      asked.push({
        model: request.model,
        places: request.changes.map((item) => item.place.replace(/ API key .*/, ' API key')),
        id,
      });
      const outcome = await exclusionsApi.writeAll(
        page.state,
        request.changes.map((item) => item.change)
      );
      outcomes.push(outcome);
      await readAgain();
      return writtenOf(outcome);
    };
    function Harness() {
      const [, setTick] = useState(0);
      useEffect(() => {
        page.show = () => setTick((n) => n + 1);
      }, []);
      const names: BoardNames | undefined = options.on
        ? { answer: page.answer, error: null, usage: 'known', write: async () => true }
        : undefined;
      return createElement(
        MemoryRouter,
        null,
        createElement(
          ModelsBoard,
          boardProps({
            draft: startDraft(page.state),
            routes: options.on
              ? { ...page.routes, models: page.routes.models.filter((m) => virtual.has(m.id)) }
              : page.routes,
            names,
            usage: options.usage ? ownerUsage() : null,
            filter: { ...EMPTY_MODELS_FILTER, query: options.query },
            onWriteExclusion,
            onWriteExclusions,
            view: 'provider',
          })
        )
      );
    }
    const nameOfRow = (node: ReturnType<typeof dom.find>) =>
      node.tagName === 'ARTICLE'
        ? node.getAttribute('aria-label')
        : node.tagName === 'LI'
          ? (node.findAll((n) => n.tagName === 'CODE')[0]?.textContent ?? null)
          : null;
    const row = (name: string) =>
      dom.find(`the row of ${name}`, (node) => nameOfRow(node) === name);
    const button = (name: string, label: string) =>
      row(name).findAll(
        (node) =>
          node.tagName === 'BUTTON' &&
          (node.getAttribute('aria-label') === label || node.textContent.trim() === label)
      )[0];
    return {
      dom,
      proxy,
      page,
      asked,
      outcomes,
      render: () => dom.render(createElement(Harness)),
      /** The rows of the list, in order. */
      rows: () =>
        dom
          .findAll((node) => nameOfRow(node) !== null)
          .map(nameOfRow)
          .filter((name, index, all) => all.indexOf(name) === index),
      row,
      button,
      exclude: (name: string) => button(name, `Exclude ${name}`),
      /** The row's chevron, open or closed. */
      open: (name: string) =>
        row(name)
          .findAll(
            (node) => node.tagName === 'BUTTON' && node.getAttribute('aria-expanded') !== null
          )[0]
          .getAttribute('aria-expanded') === 'true',
      /** The rows drawn open, in order: a row that opens moves every row under it. */
      opened: () =>
        dom
          .findAll((node) => nameOfRow(node) !== null)
          .filter((node) =>
            node
              .findAll((n) => n.tagName === 'BUTTON' && n.getAttribute('aria-expanded') !== null)
              .some((n) => n.getAttribute('aria-expanded') === 'true')
          )
          .map(nameOfRow)
          .filter((name, index, all) => all.indexOf(name) === index),
      /** "Excluded in N places" on the row: a button that opens it on its switches. */
      mark: (name: string) =>
        row(name).findAll(
          (node) => node.tagName === 'BUTTON' && node.textContent.trim().startsWith('Excluded in ')
        )[0],
      switches: (name: string) =>
        row(name)
          .findAll((node) => node.tagName === 'INPUT')
          .map((node) => dom.props(node).checked),
      flip: (name: string, index: number, checked: boolean) =>
        dom.fire(() =>
          (
            dom.props(row(name).findAll((node) => node.tagName === 'INPUT')[index])
              .onChange as (event: { target: { checked: boolean } }) => void
          )({ target: { checked } })
        ),
      question: (name: string) =>
        row(name).findAll((node) => node.getAttribute('role') === 'group')[0]?.textContent ?? null,
      sent: () => proxy.puts().map(({ path, ifMatch, status }) => ({ path, ifMatch, status })),
    };
  }

  test('a model no tool asked for: one press writes it and opens no row; the row stays closed, and its mark opens it on the switch that brings it back', async () => {
    await i18n.changeLanguage('en');
    const h = pageOver({ query: 'gemini-2.5', usage: true });
    const name = 'gemini-2.5-pro';
    const other = 'gemini-2.5-flash';
    try {
      h.render();
      const before = h.rows();
      expect(before).toContain(name);
      expect(h.opened()).toEqual([]);
      expect(h.switches(name)).toEqual([]);
      expect(h.mark(name)).toBeUndefined();

      await h.dom.click(h.exclude(name));
      // No question: the request went with the press, with the tag of the read.
      expect(h.asked).toEqual([{ model: name, places: ['Gemini API key'], id: `row|${name}` }]);
      expect(h.sent()).toEqual([{ path: '/config/api-keys/gemini', ifMatch: '"t1"', status: 200 }]);
      expect(h.outcomes[0]).toMatchObject({ unwritten: [], failure: null, tag: '"t2"' });
      expect(
        (h.proxy.doc()['api-keys'] as Record<string, Doc[]>).gemini[0]['excluded-models']
      ).toEqual([name]);
      // The proxy no longer serves it, and its row is where it was, closed as it was: no row opened, none moved.
      expect(h.page.routes.models.some((model) => model.id === name)).toBe(false);
      expect(h.rows()).toEqual(before);
      expect(h.opened()).toEqual([]);
      expect(h.switches(name)).toEqual([]);
      // It says so on the closed row, and nothing is left to exclude: the button is gone.
      expect(h.mark(name).textContent).toContain('Excluded in 1 place');
      expect(h.mark(name).getAttribute('aria-expanded')).toBe('false');
      expect(h.exclude(name)).toBeUndefined();

      // The next model, one row down: the same, and still no row has opened.
      await h.dom.click(h.exclude(other));
      expect(h.sent()).toHaveLength(2);
      expect(h.rows()).toEqual(before);
      expect(h.opened()).toEqual([]);
      expect(h.mark(other).textContent).toContain('Excluded in 1 place');

      // The mark opens the row on its switch, off and live; the switch serves it again with its own request.
      await h.dom.click(h.mark(name));
      expect(h.opened()).toEqual([name]);
      expect(h.switches(name)).toEqual([false]);
      await h.flip(name, 0, true);
      expect(h.sent()[2]).toEqual({
        path: '/config/api-keys/gemini',
        ifMatch: '"t3"',
        status: 200,
      });
      expect(
        (h.proxy.doc()['api-keys'] as Record<string, Doc[]>).gemini[0]['excluded-models']
      ).toEqual([other]);
      expect(h.switches(name)).toEqual([true]);
      expect(h.exclude(name)).toBeDefined();
      expect(h.asked).toHaveLength(2);
      expect(h.proxy.unconditional).toBe(0);
    } finally {
      h.dom.teardown();
    }
  });

  test('a row opened by hand stays open through a direct write: its switch goes off in sight', async () => {
    await i18n.changeLanguage('en');
    const h = pageOver({ query: 'gemini-2.5' });
    const name = 'gemini-2.5-pro';
    try {
      h.render();
      await h.dom.click(h.button(name, `Routes and details of ${name}`));
      expect(h.opened()).toEqual([name]);
      expect(h.switches(name)).toEqual([true]);
      await h.dom.click(h.exclude(name));
      expect(h.sent()).toHaveLength(1);
      expect(h.opened()).toEqual([name]);
      expect(h.switches(name)).toEqual([false]);
      expect(h.question(name)).toBeNull();
    } finally {
      h.dom.teardown();
    }
  });

  /**
   * The owner's install with claude-haiku-4-5 on the Claude API key too: a model in two places (the subscriptions
   * and the key, two parts of the file) that no virtual model stands on, so its Exclude asks nothing.
   */
  const twoPlaces = () => {
    const doc = structuredClone(ownerFixture('config')) as Doc;
    const key = (doc['api-keys'] as Record<string, Array<Doc & { keys: Doc[] }>>).claude[0].keys[0];
    key.models = [...(key.models as Doc[]), { name: 'claude-haiku-4-5' }];
    const routes = () => {
      const owner = ownerRoutes();
      const onKey = owner.models
        .find((model) => model.id === 'claude-sonnet-5-5')!
        .routes.find((route) => route.auth_index === 'ak-anthropic-1')!;
      return {
        ...owner,
        models: owner.models.map((model) =>
          model.id === 'claude-haiku-4-5'
            ? { ...model, routes: [...model.routes, { ...onKey }] }
            : model
        ),
      };
    };
    return { doc, routes };
  };

  test('two places and nothing to ask: both parts are written on one press, and the row stays closed', async () => {
    await i18n.changeLanguage('en');
    const h = pageOver({ query: 'claude-haiku-4', install: twoPlaces() });
    const name = 'claude-haiku-4-5';
    try {
      h.render();
      const before = h.rows();
      await h.dom.click(h.exclude(name));
      expect(h.question(name)).toBeNull();
      expect(h.asked).toEqual([
        { model: name, places: ['every Claude subscription', 'Claude API key'], id: `row|${name}` },
      ]);
      expect(h.sent()).toEqual([
        { path: EXCLUDED_LOGINS_PATH, ifMatch: '"t1"', status: 200 },
        { path: '/config/api-keys/claude', ifMatch: '"t2"', status: 200 },
      ]);
      expect(writtenOf(h.outcomes[0])).toBe('all');
      expect(h.rows()).toEqual(before);
      expect(h.opened()).toEqual([]);
      expect(h.mark(name).textContent).toContain('Excluded in 2 places');
      expect(h.exclude(name)).toBeUndefined();
    } finally {
      h.dom.teardown();
    }
  });

  test('a direct write that ends part way opens the row: its switches show which place was written, and Exclude stays for the other', async () => {
    await i18n.changeLanguage('en');
    const h = pageOver({ query: 'claude-haiku-4', install: twoPlaces() });
    const name = 'claude-haiku-4-5';
    try {
      h.render();
      const before = h.rows();
      // Someone saves elsewhere after the first part landed.
      h.proxy.beforePut(2, () =>
        h.proxy.foreign((doc) => {
          (doc as Doc)['config-version'] = 9;
        })
      );
      expect(h.opened()).toEqual([]);
      await h.dom.click(h.exclude(name));
      expect(h.sent().map((put) => put.status)).toEqual([200, 412]);
      expect(writtenOf(h.outcomes[0])).toBe('part');
      // The row opened by itself, in its place: one switch off, one still on, and the button for the rest.
      expect(h.rows()).toEqual(before);
      expect(h.opened()).toEqual([name]);
      expect(h.switches(name)).toEqual([false, true]);
      expect(h.mark(name).textContent).toContain('Excluded in 1 place');
      expect(h.dom.props(h.exclude(name)).disabled).toBe(false);

      // The rest, on the next press: written on the page's new read, and the row stays as the owner has it.
      await h.dom.click(h.exclude(name));
      expect(h.sent()[2]).toEqual({
        path: '/config/api-keys/claude',
        ifMatch: '"t3"',
        status: 200,
      });
      expect(writtenOf(h.outcomes[1])).toBe('all');
      expect(h.opened()).toEqual([name]);
      expect(h.switches(name)).toEqual([false, false]);
      expect(h.exclude(name)).toBeUndefined();
    } finally {
      h.dom.teardown();
    }
  });

  test('nothing written (the file changed before the first part): the row stays closed, with its button', async () => {
    await i18n.changeLanguage('en');
    const h = pageOver({ query: 'gemini-2.5' });
    const name = 'gemini-2.5-pro';
    try {
      h.render();
      h.proxy.foreign((doc) => {
        (doc as Doc)['config-version'] = 9;
      });
      await h.dom.click(h.exclude(name));
      expect(h.sent().map((put) => put.status)).toEqual([412]);
      expect(writtenOf(h.outcomes[0])).toBe('none');
      expect(h.opened()).toEqual([]);
      expect(h.mark(name)).toBeUndefined();
      expect(h.dom.props(h.exclude(name)).disabled).toBe(false);
    } finally {
      h.dom.teardown();
    }
  });

  test('a virtual model would lose it: the row opens on the question; Cancel writes nothing; confirmed, both parts are written, the second on the first’s tag', async () => {
    await i18n.changeLanguage('en');
    const h = pageOver({ query: 'claude-sonnet-5' });
    const name = 'claude-sonnet-5-5';
    try {
      h.render();
      const before = h.rows();
      await h.dom.click(h.exclude(name));
      // Nothing is written: the row is open on the question, over its two switches, both still on.
      expect(h.asked).toEqual([]);
      expect(h.sent()).toEqual([]);
      expect(h.open(name)).toBe(true);
      expect(h.question(name)).toContain('Exclude claude-sonnet-5-5 in 2 places?');
      expect(h.question(name)).toContain('These virtual models lose it too: sonnet.');
      expect(h.question(name)).not.toContain('Your tools asked for it');
      expect(h.switches(name)).toEqual([true, true]);

      await h.dom.click(h.button(name, 'Cancel'));
      expect(h.question(name)).toBeNull();
      expect(h.sent()).toEqual([]);
      expect(h.open(name)).toBe(true);
      // The button asks again, and pressed over its question takes it back.
      await h.dom.click(h.exclude(name));
      expect(h.question(name)).not.toBeNull();
      await h.dom.click(h.exclude(name));
      expect(h.question(name)).toBeNull();
      // Closing the row drops the question with it.
      await h.dom.click(h.exclude(name));
      await h.dom.click(h.button(name, `Routes and details of ${name}`));
      expect(h.open(name)).toBe(false);
      await h.dom.click(h.button(name, `Routes and details of ${name}`));
      expect(h.question(name)).toBeNull();
      expect(h.sent()).toEqual([]);

      await h.dom.click(h.exclude(name));
      await h.dom.click(h.button(name, 'Exclude in 2 places'));
      expect(h.asked).toEqual([
        { model: name, places: ['every Claude subscription', 'Claude API key'], id: `row|${name}` },
      ]);
      // Two parts of the file, one request each: the subscriptions' map, then the key's family.
      expect(h.sent()).toEqual([
        { path: EXCLUDED_LOGINS_PATH, ifMatch: '"t1"', status: 200 },
        { path: '/config/api-keys/claude', ifMatch: '"t2"', status: 200 },
      ]);
      expect(h.outcomes[0]).toMatchObject({ unwritten: [], failure: null, tag: '"t3"' });
      expect(h.outcomes[0].written).toHaveLength(2);
      expect((h.proxy.doc().oauth as Doc)['excluded-models']).toEqual({ claude: [name] });
      expect(
        (h.proxy.doc()['api-keys'] as Record<string, Doc[]>).claude[0]['excluded-models']
      ).toEqual([name]);
      // Both routes are gone and the row is where it was, open, with both switches off and live.
      expect(h.page.routes.models.some((model) => model.id === name)).toBe(false);
      expect(h.rows()).toEqual(before);
      expect(h.open(name)).toBe(true);
      expect(h.question(name)).toBeNull();
      expect(h.switches(name)).toEqual([false, false]);
      expect(h.row(name).textContent).toContain('Excluded in 2 places');
      expect(h.exclude(name)).toBeUndefined();
      expect(h.proxy.unconditional).toBe(0);
    } finally {
      h.dom.teardown();
    }
  });

  test('a model in use: asked with its count while every model is served', async () => {
    await i18n.changeLanguage('en');
    const h = pageOver({ query: 'gemini-3-flash', usage: true });
    const name = 'gemini-3-flash';
    try {
      h.render();
      await h.dom.click(h.exclude(name));
      expect(h.sent()).toEqual([]);
      expect(h.question(name)).toContain('Exclude gemini-3-flash in 1 place?');
      expect(h.question(name)).toContain('Your tools asked for it 40 times in the past 30 days.');
      expect(h.question(name)).toContain(
        'After this no account serves it under this name: a request for it gets an error.'
      );
      expect(h.question(name)).not.toContain('These virtual models lose it too');
      // Its unused neighbour is written at once and stays closed, question or not on another row.
      await h.dom.click(h.exclude('gemini-3-flash-lite'));
      expect(h.sent()).toHaveLength(1);
      expect(h.opened()).toEqual([name]);
      expect(h.question(name)).not.toBeNull();
      await h.dom.click(h.button(name, 'Exclude in 1 place'));
      expect(h.sent().map((put) => [put.path, put.status])).toEqual([
        ['/config/api-keys/gemini', 200],
        ['/config/api-keys/gemini', 200],
      ]);
      expect(
        (h.proxy.doc()['api-keys'] as Record<string, Doc[]>).gemini[0]['excluded-models']
      ).toEqual(['gemini-3-flash-lite', name]);
      // The row that asked is open, as the question left it; the one that did not ask is closed, with its mark.
      expect(h.opened()).toEqual([name]);
      expect(h.switches(name)).toEqual([false]);
      expect(h.mark('gemini-3-flash-lite').textContent).toContain('Excluded in 1 place');
    } finally {
      h.dom.teardown();
    }
  });

  test('while only virtual models are served: a model in use is written at once, beside Keep; one a virtual model loses still asks', async () => {
    await i18n.changeLanguage('en');
    const h = pageOver({ query: 'g', on: true, usage: true });
    try {
      h.render();
      const before = h.rows();
      // Refused already under its own name, 40 requests or not: no question.
      const used = 'gemini-3-flash';
      expect(h.row(used).textContent).toContain('40 requests');
      expect(h.button(used, `Keep ${used}`)).toBeDefined();
      await h.dom.click(h.exclude(used));
      expect(h.question(used)).toBeNull();
      expect(h.asked).toEqual([{ model: used, places: ['Gemini API key'], id: `row|${used}` }]);
      expect(h.sent()).toEqual([{ path: '/config/api-keys/gemini', ifMatch: '"t1"', status: 200 }]);
      // The gateway lists it no more; its row is where it was, closed, marked, Keep still beside it.
      expect(h.page.answer.others.some((other) => other.name === used)).toBe(false);
      expect(h.rows()).toEqual(before);
      expect(h.opened()).toEqual([]);
      expect(h.mark(used).textContent).toContain('Excluded in 1 place');
      expect(h.exclude(used)).toBeUndefined();
      expect(h.button(used, `Keep ${used}`)).toBeDefined();
      // The mark opens it on its switch, off and live.
      await h.dom.click(h.mark(used));
      expect(h.switches(used)).toEqual([false]);
      await h.dom.click(h.mark(used));
      expect(h.opened()).toEqual([]);

      // `codex` answers with this one on the same subscriptions: it asks, and names only that.
      const behind = 'gpt-6.1-codex';
      await h.dom.click(h.exclude(behind));
      expect(h.sent()).toHaveLength(1);
      expect(h.question(behind)).toContain('Exclude gpt-6.1-codex in 1 place?');
      expect(h.question(behind)).toContain('These virtual models lose it too: codex.');
      expect(h.question(behind)).not.toContain('Your tools asked for it');
      expect(h.question(behind)).not.toContain('After this no account serves it');
      await h.dom.click(h.button(behind, 'Exclude in 1 place'));
      expect(h.sent()[1]).toEqual({ path: EXCLUDED_LOGINS_PATH, ifMatch: '"t2"', status: 200 });
      expect(h.rows()).toEqual(before);
      expect(h.switches(behind)).toEqual([false]);
    } finally {
      h.dom.teardown();
    }
  });

  test('the file changes between the two parts: one place is excluded, the row keeps Exclude, and the next press writes the rest', async () => {
    await i18n.changeLanguage('en');
    const h = pageOver({ query: 'claude-sonnet-5' });
    const name = 'claude-sonnet-5-5';
    try {
      h.render();
      const before = h.rows();
      h.proxy.beforePut(2, () =>
        h.proxy.foreign((doc) => {
          (doc as Doc)['config-version'] = 9;
        })
      );
      await h.dom.click(h.exclude(name));
      await h.dom.click(h.button(name, 'Exclude in 2 places'));
      expect(h.sent()).toEqual([
        { path: EXCLUDED_LOGINS_PATH, ifMatch: '"t1"', status: 200 },
        { path: '/config/api-keys/claude', ifMatch: '"t2"', status: 412 },
      ]);
      const [outcome] = h.outcomes;
      expect(outcome.written.map((change) => change.place.id)).toEqual(['logins:claude']);
      expect(outcome.unwritten.map((change) => change.place.id)).toEqual(['claude/0/0']);
      expect(outcome.failure?.reason).toBe('changed');
      // What was asked and nothing else: the subscriptions excluded, the key as it was, the other save kept.
      expect((h.proxy.doc().oauth as Doc)['excluded-models']).toEqual({ claude: [name] });
      expect(
        (h.proxy.doc()['api-keys'] as Record<string, Doc[]>).claude[0]['excluded-models']
      ).toBeUndefined();
      expect(h.proxy.doc()['config-version']).toBe(9);
      // The row shows which: one switch off, one still on, and Exclude for the place that is left.
      expect(h.rows()).toEqual(before);
      expect(h.open(name)).toBe(true);
      expect(h.switches(name)).toEqual([false, true]);
      expect(h.row(name).textContent).toContain('Excluded in 1 place');
      expect(h.exclude(name)).toBeDefined();
      expect(h.dom.props(h.exclude(name)).disabled).toBe(false);

      // The key is behind no virtual model: this press writes at once, on the tag of the page's new read.
      await h.dom.click(h.exclude(name));
      expect(h.question(name)).toBeNull();
      expect(h.asked[1]).toEqual({ model: name, places: ['Claude API key'], id: `row|${name}` });
      expect(h.sent()[2]).toEqual({
        path: '/config/api-keys/claude',
        ifMatch: '"t3"',
        status: 200,
      });
      expect(h.switches(name)).toEqual([false, false]);
      expect(h.row(name).textContent).toContain('Excluded in 2 places');
      expect(h.exclude(name)).toBeUndefined();
      expect(h.proxy.unconditional).toBe(0);
    } finally {
      h.dom.teardown();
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
      'exclude_label',
      'exclude_title_other',
      'exclude_ask_other',
      'exclude_ask_places',
      'exclude_ask_used_other',
      'exclude_ask_nowhere',
      'exclude_ask_losing',
      'exclude_ask_keeping',
      'exclude_confirm_other',
      'exclude_done_other',
      'exclude_part_changed',
      'exclude_part_failed',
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
