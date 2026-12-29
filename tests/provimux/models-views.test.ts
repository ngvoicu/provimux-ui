// The Models page's three views (design models-page.md): Virtual models, Provider models and Excluded, behind one
// bar with the page's one search. Which view an address opens (every kind of link), which view each name is in
// (each in exactly one), what each view's tab counts under the search and "Served by", what an empty view says
// (which other view holds the matches, one press away), and the page pressed through: the tabs, the landing, the
// jumps, and "Keep all" for a key just added while only virtual models are served.
import { afterAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFilesResponse } from '@/types/authFile';
import { readModelRoutes } from '@/provimux/api/normalize';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type { ProvimuxVirtualModelsResponse } from '@/provimux/api/types';
import { draftEntries, startDraft } from '@/provimux/pages/aliases/draft';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasState } from '@/provimux/pages/aliases/types';
import { excludedModels, readExclusions } from '@/provimux/pages/excluded/exclusions';
import {
  MODELS_PATH,
  MODELS_VIEWS,
  excludedAddress,
  explicitViewOf,
  filterAddress,
  landingView,
  landingWaits,
  modelsAddressFor,
  viewAddress,
  type ModelsView,
  type ViewCounts,
} from '@/provimux/pages/models/address';
import type { NameItem } from '@/provimux/pages/models/catalog';
import { buildNames } from '@/provimux/pages/models/catalogBuild';
import {
  EMPTY_MODELS_FILTER,
  initialModelsFilter,
  type ModelsFilter,
} from '@/provimux/pages/models/catalogFilter';
import type { BoardNames } from '@/provimux/pages/models/ModelsBoard';
import { learnedNamesOf } from '@/provimux/pages/models/notServedFilter';
import type { VirtualModelsWrite } from '@/provimux/pages/models/OnlyVirtualModels';
import { copyKeysOf, othersOf } from '@/provimux/pages/models/onlyVirtualModelsAnswer';
import {
  readSetting,
  setNamesOf,
  virtualModelKeys,
} from '@/provimux/pages/models/onlyVirtualModelsSetting';
import { ViewEmpty } from '@/provimux/pages/models/ViewEmpty';
import {
  VIEW_PANEL_ID,
  excludedMatching,
  isNarrowed,
  loginChannels,
  namesByView,
  nothingServedYet,
  placeProviderKeys,
  viewEmptyState,
  viewHolding,
  viewRows,
  viewTabId,
  type ViewRowsInput,
} from '@/provimux/pages/models/viewRows';
import { ViewTabs } from '@/provimux/pages/models/ViewTabs';
import type { DevinCooling } from '@/provimux/pages/modelRoutes/useDevinCooling';
import {
  BoardUnderHeader,
  OWNER_NOW,
  ownerFixture,
  ownerLists,
  ownerRoutes,
  ownerState,
  ownerUsage,
  tabsOf,
  textOf,
} from './support/models';
import { mountModelsPage } from './support/modelsPage';
import { createSheetDom } from './support/sheetDom';

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

type Doc = Record<string, unknown>;
const params = (query: string) => new URLSearchParams(query);
const counts = (virtual: number, provider: number, excluded = 0): ViewCounts => ({
  virtual,
  provider,
  excluded,
});

// --- which view an address opens ---------------------------------------------------------------------------

describe('the view an address opens', () => {
  test('filter changes replace every old spelling and round-trip the search, Show and Served by', () => {
    const original = params(
      'tab=excluded&settings=lists&account=old&family=claude&provider=old&channel=codex&store=login&view=learned&q=old&model=old'
    );
    for (const provider of [
      'all',
      'logins',
      'keys',
      'openrouter',
      'account:ak:gemini-1',
      'family:gemini',
      'login:claude',
      'id:custom:provider',
    ]) {
      const filter: ModelsFilter = { query: 'opus + sonnet', view: 'paid', provider };
      const next = filterAddress(original, filter);
      expect(initialModelsFilter(next)).toEqual(filter);
      expect(next.has('model')).toBe(false);
      expect(explicitViewOf(next)).toBe('excluded');
    }
    expect(filterAddress(original, EMPTY_MODELS_FILTER).toString()).toBe(
      'tab=excluded&settings=lists'
    );
    expect(original.get('account')).toBe('old');
  });

  test('clearing an account and switching tabs keeps the account out of the reload address', async () => {
    await i18n.changeLanguage('en');
    const { dom, router, teardown } = await mountModelsPage(
      `${MODELS_PATH}?account=ak-gemini-1&tab=provider`
    );
    try {
      await dom.click(dom.button('Clear filters'));
      expect(router.state.location.search).toBe('?tab=provider');
      await dom.click(
        dom.find(
          'Virtual models',
          (node) => node.getAttribute('role') === 'tab' && node.textContent.startsWith('Virtual')
        )
      );
      const reload = params(router.state.location.search);
      expect(initialModelsFilter(reload)).toEqual(EMPTY_MODELS_FILTER);
      expect(explicitViewOf(reload)).toBe('virtual');
      expect(router.state.historyAction).toBe('REPLACE');
    } finally {
      teardown();
    }
  });

  test('an excluded mark’s link left for Provider models keeps its search across a reload', async () => {
    await i18n.changeLanguage('en');
    const { dom, router, teardown } = await mountModelsPage(
      `${MODELS_PATH}?tab=excluded&model=gemini-2.5-flash`
    );
    try {
      await dom.click(
        dom.find(
          'Provider models',
          (node) => node.getAttribute('role') === 'tab' && node.textContent.startsWith('Provider')
        )
      );
      const reload = params(router.state.location.search);
      expect(explicitViewOf(reload)).toBe('provider');
      expect(reload.get('q')).toBe('gemini-2.5-flash');
      expect(reload.has('model')).toBe(false);
      // The reload shows the search the page showed.
      expect(initialModelsFilter(reload)).toEqual({
        ...EMPTY_MODELS_FILTER,
        query: 'gemini-2.5-flash',
      });
    } finally {
      teardown();
    }
  });

  test('a bare address opens Provider models, whatever the views hold', () => {
    expect(landingView(params(''), null)).toBe('provider');
    expect(landingView(params(''), counts(14, 547, 3))).toBe('provider');
    // With only virtual models served, its rows are the models that are not served; with none at all, it says so.
    expect(landingView(params(''), counts(14, 0, 3))).toBe('provider');
    expect(landingView(params(''), counts(0, 0, 0))).toBe('provider');
    expect(landingWaits(params(''))).toBe(false);
  });

  test('the tabs’ order is the order every choice is made in: Provider models, Virtual models, Excluded', () => {
    expect(MODELS_VIEWS).toEqual(['provider', 'virtual', 'excluded']);
  });

  test('a view named in the address always wins: tab=virtual, provider, excluded', () => {
    for (const view of MODELS_VIEWS) {
      // Whatever the counts say, and with every other parameter beside it.
      for (const rest of ['', '&account=ak-1', '&view=learned', '&q=opus', '&family=gemini']) {
        const address = params(`tab=${view}${rest}`);
        expect({ view, rest, lands: landingView(address, null) }).toEqual({
          view,
          rest,
          lands: view,
        });
        expect(landingView(address, counts(0, 0, 0))).toBe(view);
        expect(landingView(address, counts(9, 9, 9))).toBe(view);
        expect(landingWaits(address)).toBe(false);
        expect(explicitViewOf(address)).toBe(view);
      }
    }
    // A name's excluded mark, in a new tab: Excluded, searched for the model.
    const mark = params(excludedAddress('claude-opus-4-1').split('?')[1]);
    expect(landingView(mark, counts(3, 1, 0))).toBe('excluded');
    expect(initialModelsFilter(mark).query).toBe('claude-opus-4-1');
    // A value that names no view is no view: the address is read as if it had none.
    expect(explicitViewOf(params('tab=names'))).toBeNull();
    expect(landingView(params('tab=names'), counts(5, 0))).toBe('provider');
    expect(landingView(params('tab=names&account=ak-1'), counts(5, 0))).toBe('virtual');
  });

  test('Accounts’ link to a key (?account=): Provider models when it offers one, Virtual models when it only answers virtual models', () => {
    const link = params('account=ak-gemini-1');
    expect(landingWaits(link)).toBe(true);
    // A key just added: no virtual model yet, five provider models.
    expect(landingView(link, counts(0, 5))).toBe('provider');
    // A key that also answers virtual models still opens on its provider models; the others are one tab away.
    expect(landingView(link, counts(3, 5))).toBe('provider');
    // Every model it offers is behind a virtual model: that is where its matches are.
    expect(landingView(link, counts(3, 0))).toBe('virtual');
    // Only an exclusion names it: that is where its match is.
    expect(landingView(link, counts(0, 0, 2))).toBe('excluded');
    // No match anywhere: the link stays on Provider models, which then says so.
    expect(landingView(link, counts(0, 0, 0))).toBe('provider');
    // Until the reads answer, the same view is the one waited on.
    expect(landingView(link, null)).toBe('provider');
  });

  test('"See what it learned" (?view=learned), with or without the account', () => {
    for (const query of ['view=learned', 'account=ak-anthropic-1&view=learned']) {
      const link = params(query);
      expect(landingWaits(link)).toBe(true);
      expect(landingView(link, counts(0, 1))).toBe('provider');
      expect(landingView(link, counts(2, 1))).toBe('provider');
      expect(landingView(link, counts(2, 0))).toBe('virtual');
      expect(landingView(link, counts(0, 0))).toBe('provider');
      expect(landingView(link, null)).toBe('provider');
    }
  });

  test('every other link that narrows the list opens the first view that holds a match', () => {
    const links = [
      'q=opus',
      'view=paid',
      'view=several',
      'view=cooling',
      'view=problems',
      'family=gemini',
      'provider=openrouter',
      'channel=claude',
      'store=login',
      'store=api-key',
      'family=claude&view=learned',
    ];
    for (const query of links) {
      const link = params(query);
      expect({ query, waits: landingWaits(link) }).toEqual({ query, waits: true });
      expect({ query, lands: landingView(link, counts(4, 9, 1)) }).toEqual({
        query,
        lands: 'provider',
      });
      expect({ query, lands: landingView(link, counts(4, 0, 1)) }).toEqual({
        query,
        lands: 'virtual',
      });
      expect({ query, lands: landingView(link, counts(0, 0, 1)) }).toEqual({
        query,
        lands: 'excluded',
      });
      // With no match anywhere, and until the reads answer, every link waits on the first view.
      expect({ query, lands: landingView(link, counts(0, 0)) }).toEqual({ query, lands: 'provider' });
      expect({ query, lands: landingView(link, null) }).toEqual({ query, lands: 'provider' });
    }
    // A parameter the page does not read narrows nothing: the address is a bare one.
    expect(landingWaits(params('utm=x'))).toBe(false);
    expect(landingView(params('utm=x'), counts(5, 0))).toBe('provider');
    // An empty search is no search.
    expect(landingWaits(params('q=%20'))).toBe(false);
  });

  test('the old pages’ addresses become these: the two alias pages name Virtual models, Model routes lands like any link', () => {
    // The alias pages listed virtual models: their addresses say so, whatever the views hold.
    const aliasPages: Array<[string, string, string]> = [
      ['/provimux/aliases', '?family=gemini', 'tab=virtual&family=gemini'],
      ['/provimux/aliases', '?store=login&channel=claude', 'tab=virtual&store=login&channel=claude'],
      ['/provimux/aliases', '', 'tab=virtual'],
      ['/auth-files/oauth-model-alias', '?provider=claude', 'tab=virtual&channel=claude'],
      ['/auth-files/oauth-model-alias', '', 'tab=virtual&store=login'],
    ];
    for (const [path, search, query] of aliasPages) {
      const address = modelsAddressFor(path, search);
      expect(address).toBe(`/provimux/models?${query}`);
      const link = params(address.split('?')[1]);
      expect(explicitViewOf(link)).toBe('virtual');
      expect(landingWaits(link)).toBe(false);
      expect(landingView(link, counts(0, 6))).toBe('virtual');
      expect(landingView(link, null)).toBe('virtual');
    }
    // Model routes listed every model served: its address names no view, and lands on the first that matches.
    const routesPage = modelsAddressFor('/provimux/model-routes', '?provider=openrouter');
    expect(routesPage).toBe('/provimux/models?provider=openrouter');
    const link = params(routesPage.split('?')[1]);
    expect(explicitViewOf(link)).toBeNull();
    expect(landingView(link, counts(2, 6))).toBe('provider');
    expect(landingView(link, counts(2, 0))).toBe('virtual');
    // Opened without a filter it is the bare page.
    expect(modelsAddressFor('/provimux/model-routes', '')).toBe('/provimux/models');
  });

  test('a press writes the view into the address and keeps every other parameter; a landing writes nothing', () => {
    const all =
      'account=ak-1&family=gemini&provider=openrouter&channel=claude&store=login&view=learned&q=opus';
    for (const view of MODELS_VIEWS) {
      const next = viewAddress(params(all), view);
      expect(next.toString()).toBe(`${all}&tab=${view}`);
      // The filter the address gives is the same one, so a reload shows the same rows in the same view.
      expect(initialModelsFilter(next)).toEqual(initialModelsFilter(params(all)));
      expect(landingView(next, counts(0, 0, 0))).toBe(view);
    }
    // From one view to another: the view replaced, nothing doubled; the model the old address searched for is
    // still the search shown, so it stays, as the address's search (a reload shows it too).
    const left = viewAddress(params('tab=excluded&model=claude-opus-4-1'), 'provider');
    expect(left.toString()).toBe('tab=provider&q=claude-opus-4-1');
    expect(initialModelsFilter(left)).toEqual(
      initialModelsFilter(params('tab=excluded&model=claude-opus-4-1'))
    );
    // A search of its own is the one shown: the model the link named goes.
    expect(
      viewAddress(params('tab=excluded&model=claude-opus-4-1&q=opus'), 'virtual').toString()
    ).toBe('tab=virtual&q=opus');
    expect(viewAddress(params('tab=virtual&account=ak-1'), 'excluded').toString()).toBe(
      'tab=excluded&account=ak-1'
    );
    // A name's excluded mark pressed: that mark's own link, the model alone.
    expect(viewAddress(params(all), 'excluded', ' claude-opus-4-1 ').toString()).toBe(
      excludedAddress('claude-opus-4-1').split('?')[1]
    );
    expect(viewAddress(params('q=opus'), 'provider', 'ignored').toString()).toBe(
      'q=opus&tab=provider'
    );
  });
});

// --- which view a name is in, and what each lists ------------------------------------------------------------

const credentials = () =>
  normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files;
/** The owner's configuration with a change, read as the page reads it. */
const stateWith = (change: (config: Doc) => void): AliasState => {
  const config = structuredClone(ownerFixture('config')) as Doc;
  change(config);
  return { ...readAliasState(config, credentials()), etag: '"owner-1"' };
};

/** The gateway's answer; with the switch on when asked. */
const answerOf = (on: boolean, change?: (raw: Doc) => void): ProvimuxVirtualModelsResponse => {
  const raw = structuredClone(ownerFixture('virtual-models')) as Doc;
  if (on) raw.only_virtual_models = { enabled: true, applies: true, not_applied: null };
  change?.(raw);
  return readVirtualModels(raw);
};
/** The routes the gateway reports with the switch on: only what it serves. */
const routesServing = (answer: ProvimuxVirtualModelsResponse) => {
  const raw = structuredClone(ownerFixture('model-routes')) as { models: Array<{ id: string }> };
  const served = new Set(answer.virtual_models.map((model) => model.name.toLowerCase()));
  return readModelRoutes({
    ...raw,
    models: raw.models.filter((model) => served.has(model.id.toLowerCase())),
  });
};
/** What the board hands `viewRows` on the owner's install. */
function rowsInput(
  on: boolean,
  filter: Partial<ModelsFilter> = {},
  options: { state?: AliasState; answer?: ProvimuxVirtualModelsResponse } = {}
): ViewRowsInput {
  const state = options.state ?? ownerState();
  const draft = startDraft(state);
  const answer = options.answer ?? answerOf(on);
  const setting = readSetting(state.document);
  const entries = draftEntries(draft);
  return {
    items: buildNames({
      draft,
      routes: on ? routesServing(answer) : ownerRoutes(),
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      setNames: setNamesOf(answer, setting),
    }),
    onlyVirtual: on,
    alsoServed: copyKeysOf(answer),
    levelKeys: new Set(),
    others: othersOf(answer, virtualModelKeys(answer, setting), ownerUsage()),
    filter: { ...EMPTY_MODELS_FILTER, ...filter },
    entries,
    learned: learnedNamesOf(ownerLists(), entries),
  };
}
const keysOf = (list: ReadonlyArray<{ key: string }>) => list.map((item) => item.key).sort();

describe('each name is in exactly one view', () => {
  test('every model served: virtual models in one, every other model in the other, nothing in both', () => {
    const input = rowsInput(false);
    const names = namesByView(input);
    expect(names.virtual).toHaveLength(13);
    expect(names.provider).toHaveLength(28);
    expect(names.copies).toEqual([]);
    expect(names.notServed).toEqual([]);
    expect(names.virtual.every((item) => item.virtual)).toBe(true);
    expect(names.provider.some((item) => item.virtual)).toBe(false);
    expect([...keysOf(names.virtual), ...keysOf(names.provider)].sort()).toEqual(
      keysOf(input.items)
    );
    // Virtual models is the gateway's own list of them.
    expect(keysOf(names.virtual)).toEqual(
      answerOf(false)
        .virtual_models.map((model) => model.name.toLowerCase())
        .sort()
    );
  });

  test('only virtual models served: the same two lists, the second one not served; the tabs count the same names', () => {
    const off = namesByView(rowsInput(false));
    const on = namesByView(rowsInput(true));
    expect(keysOf(on.virtual)).toEqual(keysOf(off.virtual));
    expect(on.provider).toEqual([]);
    // The switch changes what a provider model's row says, not which models the view lists.
    expect(keysOf(on.notServed)).toEqual(keysOf(off.provider));
    expect(viewRows(rowsInput(true)).totals).toEqual(viewRows(rowsInput(false)).totals);
    expect(viewRows(rowsInput(true)).shown).toEqual({ virtual: 13, provider: 28 });
  });

  test('a virtual model made over a model’s own name is listed once: the gateway still names it among the others', () => {
    const input = rowsInput(true);
    // The owner just gave a provider model's own name to a virtual model; the gateway has not applied it yet.
    const other = input.others.find((item) => item.key === 'gemini-3-flash')!;
    expect(other).toBeDefined();
    const made = { ...input.items[0], key: other.key, name: other.name, virtual: true };
    const names = namesByView({ ...input, items: [...input.items, made] });
    expect(keysOf(names.virtual)).toContain('gemini-3-flash');
    expect(keysOf(names.notServed)).not.toContain('gemini-3-flash');
    expect(names.virtual).toHaveLength(14);
    expect(names.notServed).toHaveLength(27);
    // A virtual model with an edit not saved yet counts as one while it lasts.
    const fresh = {
      ...input.items[0],
      key: 'draft-name',
      name: 'draft-name',
      virtual: false,
      fresh: true,
    };
    expect(keysOf(namesByView({ ...input, items: [...input.items, fresh] }).virtual)).toContain(
      'draft-name'
    );
  });

  test('a model keeps the date it was released, whichever answer its row comes from', () => {
    const input = rowsInput(true);
    // The gateway's own list of what is not served states the date.
    const dated = input.others.map((other) =>
      other.key === 'gemini-3-flash' ? { ...other, released: '2026-06' } : other
    );
    // A model the routes still serve after the switch was written, before every account registered again: its
    // row is made from the routes' model, which states the date too.
    const lagging: NameItem = {
      ...input.items[0],
      key: 'new-model',
      name: 'new-model',
      virtual: false,
      released: '2026-11-09',
    };
    const names = namesByView({ ...input, items: [...input.items, lagging], others: dated });
    const releasedOf = (key: string) =>
      names.notServed.find((item) => item.key === key)!.released;
    expect(releasedOf('gemini-3-flash')).toBe('2026-06');
    expect(releasedOf('new-model')).toBe('2026-11-09');
    expect(releasedOf('gpt-6.2-sol')).toBeNull();
    // Read from each answer: `others` for what is not served, the routes for what is.
    const answer = answerOf(true);
    const others = othersOf(
      { ...answer, others: [{ ...answer.others[0], release_date: '2026-06' }] },
      new Set(),
      null
    );
    expect(others.map((item) => item.released)).toEqual(['2026-06']);
    const routes = ownerRoutes();
    const built = buildNames({
      draft: startDraft(ownerState()),
      routes: {
        ...routes,
        models: routes.models.map((model) =>
          model.id === 'gpt-5.5' ? { ...model, release_date: '2026-11-09' } : model
        ),
      },
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
    });
    expect(built.find((item) => item.key === 'gpt-5.5')!.released).toBe('2026-11-09');
    expect(built.find((item) => item.key === 'gpt-6-mini')!.released).toBeNull();
  });

  test('a virtual model served under an account’s prefix is with the virtual models; a spelling with a level is no row', () => {
    const input = rowsInput(true);
    const copy = { ...input.items[0], key: 'team/opus', name: 'team/opus', virtual: false };
    const level = { ...input.items[0], key: 'opus(high)', name: 'opus(high)', virtual: false };
    const names = namesByView({
      ...input,
      items: [...input.items, copy, level],
      alsoServed: new Set(['team/opus', 'opus(high)']),
      levelKeys: new Set(['opus(high)']),
    });
    expect(keysOf(names.copies)).toEqual(['team/opus']);
    expect(keysOf(names.notServed)).not.toContain('team/opus');
    const every = [...names.virtual, ...names.copies, ...names.notServed].map((item) => item.key);
    expect(every).not.toContain('opus(high)');
    expect(new Set(every).size).toBe(every.length);
  });
});

describe('what each view lists under the page’s search and "Served by", and so what its tab counts', () => {
  const GEMINI = [
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gemini-3-flash',
    'gemini-3-flash-lite',
    'gemini-3-pro',
  ];

  test('no filter: every name, the used provider models first', () => {
    const rows = viewRows(rowsInput(false));
    expect(rows.shown).toEqual({ virtual: 13, provider: 28 });
    expect(rows.totals).toEqual(rows.shown);
    expect(rows.used).toHaveLength(5);
    expect(rows.rest).toHaveLength(23);
    expect(rows.used.every((item) => (item.requests ?? 0) > 0)).toBe(true);
    // Most used first; the others by name.
    expect(rows.used.map((item) => item.requests)).toEqual(
      [...rows.used.map((item) => item.requests ?? 0)].sort((a, b) => b - a)
    );
    expect(rows.rest.map((item) => item.name)).toEqual(
      [...rows.rest.map((item) => item.name)].sort((a, b) => a.localeCompare(b))
    );
    expect(isNarrowed(EMPTY_MODELS_FILTER)).toBe(false);
  });

  test('a search counts in both views at once, the switch on or off', () => {
    for (const on of [false, true]) {
      const gemini = viewRows(rowsInput(on, { query: 'gemini' }));
      expect({ on, shown: gemini.shown }).toEqual({ on, shown: { virtual: 0, provider: 6 } });
      const opus = viewRows(rowsInput(on, { query: 'opus' }));
      expect(opus.shown.virtual).toBeGreaterThan(0);
      expect(opus.shown.provider).toBeGreaterThan(0);
      // The totals do not move with the search: they say whether accounts offer anything at all.
      expect(gemini.totals).toEqual({ virtual: 13, provider: 28 });
      const none = viewRows(rowsInput(on, { query: 'no-such-model-anywhere' }));
      expect(none.shown).toEqual({ virtual: 0, provider: 0 });
    }
    expect(isNarrowed({ ...EMPTY_MODELS_FILTER, query: ' ' })).toBe(false);
    expect(isNarrowed({ ...EMPTY_MODELS_FILTER, query: 'x' })).toBe(true);
  });

  test('"Served by" one account: a key just added has five provider models and no virtual one', () => {
    for (const on of [false, true]) {
      const rows = viewRows(rowsInput(on, { provider: 'account:ak-gemini-1' }));
      expect({ on, shown: rows.shown }).toEqual({ on, shown: { virtual: 0, provider: 5 } });
      const listed = on
        ? [...rows.notServedUsed, ...rows.notServedRest]
        : [...rows.used, ...rows.rest];
      expect(keysOf(listed)).toEqual(GEMINI);
    }
    // A key that answers virtual models counts in both.
    const claude = viewRows(rowsInput(true, { provider: 'account:ak-anthropic-1' }));
    expect(claude.shown.virtual).toBeGreaterThan(0);
    expect(claude.shown.provider).toBe(1);
  });

  test('a "Show" view asks about routes: a model that is not served has none, so it is not counted', () => {
    expect(viewRows(rowsInput(false, { view: 'cooling' })).shown).toEqual({
      virtual: 1,
      provider: 1,
    });
    expect(viewRows(rowsInput(true, { view: 'cooling' })).shown).toEqual({
      virtual: 1,
      provider: 0,
    });
    expect(viewRows(rowsInput(true, { view: 'several' })).shown.provider).toBe(0);
  });

  test('a row held in place after "Serve here" is drawn, and counted only while an account offers it', () => {
    const input = rowsInput(true, { provider: 'account:ak-gemini-1' });
    const before = viewRows(input);
    const held = [...before.notServedUsed, ...before.notServedRest].find(
      (item) => item.key === 'gemini-2.5-pro'
    )!;
    // The gateway no longer lists the model (it was excluded on its only account).
    const after = viewRows({
      ...input,
      others: input.others.filter((other) => other.key !== held.key),
      heldOthers: new Map([[held.key, held]]),
    });
    expect(keysOf([...after.notServedUsed, ...after.notServedRest])).toEqual(GEMINI);
    expect([...after.ghosts]).toEqual([held.key]);
    expect(after.shown.provider).toBe(4);
  });
});

describe('a key just added, while only virtual models are served', () => {
  test('"Served by" names it and none of its models is a virtual model: all of them, to keep in one write', () => {
    const input = rowsInput(true, { provider: 'account:ak-gemini-1' });
    const found = nothingServedYet(input, viewRows(input))!;
    expect(found.count).toBe(5);
    expect([...found.keep].sort()).toEqual([
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-3-flash',
      'gemini-3-flash-lite',
      'gemini-3-pro',
    ]);
    // By the kind of account too (every Gemini key).
    const family = rowsInput(true, { provider: 'family:gemini' });
    expect(nothingServedYet(family, viewRows(family))?.count).toBe(5);
  });

  test('a search on top narrows what it counts and keeps: never more than the rows listed', () => {
    const input = rowsInput(true, { provider: 'account:ak-gemini-1', query: 'flash' });
    const found = nothingServedYet(input, viewRows(input))!;
    expect(found.count).toBe(3);
    expect([...found.keep].sort()).toEqual([
      'gemini-2.5-flash',
      'gemini-3-flash',
      'gemini-3-flash-lite',
    ]);
    // Nothing listed: nothing to say.
    const none = rowsInput(true, { provider: 'account:ak-gemini-1', query: 'no-such-model' });
    expect(nothingServedYet(none, viewRows(none))).toBeNull();
  });

  test('not said without "Served by", with the switch off, or for an account that serves a virtual model', () => {
    const all = rowsInput(true);
    expect(nothingServedYet(all, viewRows(all))).toBeNull();
    const search = rowsInput(true, { query: 'gemini' });
    expect(nothingServedYet(search, viewRows(search))).toBeNull();
    const off = rowsInput(false, { provider: 'account:ak-gemini-1' });
    expect(nothingServedYet(off, viewRows(off))).toBeNull();
    // The Anthropic key answers virtual models: "none of its models is served" would be false.
    const claude = rowsInput(true, { provider: 'account:ak-anthropic-1' });
    expect(viewRows(claude).shown.provider).toBe(1);
    expect(nothingServedYet(claude, viewRows(claude))).toBeNull();
    // Even when a search hides those virtual models: the claim is about the account, not the search.
    const hidden = rowsInput(true, {
      provider: 'account:ak-anthropic-1',
      query: 'claude-sonnet-5-5',
    });
    expect(viewRows(hidden).shown.provider).toBe(1);
    expect(nothingServedYet(hidden, viewRows(hidden))).toBeNull();
  });

  test('a name the gateway cannot keep, and a row no account offers now, are counted out of the write', () => {
    const input = rowsInput(true, { provider: 'account:ak-gemini-1' });
    const account = input.others.find((other) => other.key === 'gemini-3-pro')!.accounts;
    const withOdd: ViewRowsInput = {
      ...input,
      others: [
        ...input.others,
        // A pattern is not a name `keep` can hold.
        { key: 'gemini-*', name: 'gemini-*', requests: 0, accounts: account },
        {
          key: 'gemini-gone',
          name: 'gemini-gone',
          requests: 0,
          accounts: account,
          unoffered: true,
        },
      ],
    };
    const found = nothingServedYet(withOdd, viewRows(withOdd))!;
    expect(found.count).toBe(7);
    expect(found.keep).toHaveLength(5);
    expect(found.keep).not.toContain('gemini-*');
    expect(found.keep).not.toContain('gemini-gone');
  });
});

// --- a view with no row ------------------------------------------------------------------------------------

describe('a filter set by one press away from the list (a settings card)', () => {
  test('the view on screen keeps it when it holds a match; otherwise the first view that does', () => {
    // On Virtual models, which has none of OpenRouter's models: Provider models has the seven.
    expect(viewHolding(counts(0, 7, 0), 'virtual')).toBe('provider');
    // A virtual model served by OpenRouter: the view on screen has a match, so it stays.
    expect(viewHolding(counts(1, 7, 0), 'virtual')).toBe('virtual');
    expect(viewHolding(counts(1, 7, 0), 'provider')).toBe('provider');
    // The view on screen has none: the first that has, in the tabs' order.
    expect(viewHolding(counts(2, 0, 3), 'provider')).toBe('virtual');
    expect(viewHolding(counts(0, 0, 3), 'provider')).toBe('excluded');
  });

  test('no view holds a match, or none is chosen yet: the view stays, or the first with a match', () => {
    expect(viewHolding(counts(0, 0, 0), 'virtual')).toBeNull();
    expect(viewHolding(counts(0, 4, 0), null)).toBe('provider');
    expect(viewHolding(counts(0, 0, 0), null)).toBeNull();
  });
});

describe('what a view says in place of its rows', () => {
  const base = {
    view: 'virtual' as ModelsView,
    narrowed: true,
    drawn: 0,
    shown: counts(0, 0, 0),
    models: 41,
  };

  test('rows drawn: nothing', () => {
    expect(viewEmptyState({ ...base, drawn: 3 })).toEqual({ kind: 'none', elsewhere: [] });
    expect(viewEmptyState({ ...base, drawn: 1, reading: true, heldBackReading: true }).kind).toBe(
      'none'
    );
  });

  test('the filters leave it empty: "no match", and every other view that holds matches, with how many', () => {
    expect(viewEmptyState({ ...base, shown: counts(0, 5, 0) })).toEqual({
      kind: 'no-match',
      elsewhere: [{ view: 'provider', count: 5 }],
    });
    expect(viewEmptyState({ ...base, shown: counts(0, 5, 2) })).toEqual({
      kind: 'no-match',
      elsewhere: [
        { view: 'provider', count: 5 },
        { view: 'excluded', count: 2 },
      ],
    });
    // From Provider models and from Excluded: the same, never the view itself.
    expect(viewEmptyState({ ...base, view: 'provider', shown: counts(3, 0, 1) }).elsewhere).toEqual(
      [
        { view: 'virtual', count: 3 },
        { view: 'excluded', count: 1 },
      ]
    );
    // In the tabs' order: Provider models before Virtual models.
    expect(viewEmptyState({ ...base, view: 'excluded', shown: counts(3, 6, 0) }).elsewhere).toEqual(
      [
        { view: 'provider', count: 6 },
        { view: 'virtual', count: 3 },
      ]
    );
    // Nothing anywhere: "no match", and nowhere to go.
    expect(viewEmptyState(base)).toEqual({ kind: 'no-match', elsewhere: [] });
  });

  test('nothing narrows it: the view has nothing yet, and says where the models are', () => {
    expect(viewEmptyState({ ...base, narrowed: false, shown: counts(0, 28, 0) })).toEqual({
      kind: 'empty',
      elsewhere: [{ view: 'provider', count: 28 }],
    });
    expect(
      viewEmptyState({ ...base, view: 'provider', narrowed: false, shown: counts(41, 0, 0) })
    ).toEqual({ kind: 'empty', elsewhere: [{ view: 'virtual', count: 41 }] });
  });

  test('"No model yet" only when no account offers anything; Excluded never says it', () => {
    const none = { ...base, models: 0 };
    expect(viewEmptyState(none).kind).toBe('no-models');
    expect(viewEmptyState({ ...none, narrowed: false }).kind).toBe('no-models');
    expect(viewEmptyState({ ...none, view: 'provider' }).kind).toBe('no-models');
    expect(viewEmptyState({ ...none, view: 'excluded' }).kind).toBe('no-match');
    expect(viewEmptyState({ ...none, view: 'excluded', narrowed: false }).kind).toBe('empty');
  });

  test('a read that can still add names has not answered: the view waits instead of saying "no match"', () => {
    expect(viewEmptyState({ ...base, reading: true }).kind).toBe('reading');
    expect(viewEmptyState({ ...base, view: 'provider', reading: true }).kind).toBe('reading');
    expect(viewEmptyState({ ...base, narrowed: false, reading: true }).kind).toBe('reading');
    // "No model yet" waits only for what the gateway holds back: without the routes the page draws the
    // configuration's own names, and says at once when it has none.
    const none = { ...base, models: 0 };
    expect(viewEmptyState({ ...none, reading: true }).kind).toBe('no-models');
    expect(viewEmptyState({ ...none, reading: true, heldBackReading: true }).kind).toBe('reading');
    // Excluded reads the configuration alone: it never waits for the names.
    expect(viewEmptyState({ ...base, view: 'excluded', reading: true }).kind).toBe('no-match');
  });
});

// --- Excluded under the page's filters -----------------------------------------------------------------------

describe('Excluded under the page’s search and "Served by"', () => {
  const state = (): AliasState =>
    stateWith((doc) => {
      doc.oauth = {
        ...(doc.oauth as Doc),
        'excluded-models': { claude: ['claude-opus-4-1'], codex: ['gpt-6-*'] },
      };
      const keys = (doc['api-keys'] as Record<string, Doc[]>).gemini;
      keys[0] = { ...keys[0], 'excluded-models': ['gemini-2.5-pro', 'claude-opus-4-1'] };
    });
  const read = () => {
    const held = state();
    const { exclusions } = readExclusions(held);
    const entries = draftEntries(startDraft(held));
    return {
      items: excludedModels(exclusions, ownerRoutes()),
      entries,
      channels: loginChannels(ownerRoutes(), ownerLists()),
    };
  };
  const rules = (filter: Partial<ModelsFilter>) => {
    const { items, entries, channels } = read();
    return excludedMatching(items, { ...EMPTY_MODELS_FILTER, ...filter }, entries, channels).map(
      (item) => `${item.rule} x${item.exclusions.length}`
    );
  };

  test('no filter: every excluded model, one card each', () => {
    expect(rules({}).sort()).toEqual(['claude-opus-4-1 x2', 'gemini-2.5-pro x1', 'gpt-6-* x1']);
  });

  test('the search finds a rule by its text, by a model a pattern takes out, and by its place', () => {
    expect(rules({ query: 'opus' })).toEqual(['claude-opus-4-1 x2']);
    // `gpt-6-*` takes gpt-6-mini out.
    expect(rules({ query: 'gpt-6-mini' })).toEqual(['gpt-6-* x1']);
    // By the kind of account it is excluded on.
    expect(rules({ query: 'gemini' }).sort()).toEqual(['claude-opus-4-1 x2', 'gemini-2.5-pro x1']);
    expect(rules({ query: 'codex' })).toEqual(['gpt-6-* x1']);
    expect(rules({ query: 'no-such-model-anywhere' })).toEqual([]);
  });

  test('"Served by" keeps only the exclusions of the accounts it names', () => {
    // The Gemini key: its two rules, and of claude-opus-4-1 only the key's own exclusion.
    expect(rules({ provider: 'account:ak-gemini-1' }).sort()).toEqual([
      'claude-opus-4-1 x1',
      'gemini-2.5-pro x1',
    ]);
    expect(rules({ provider: 'family:gemini' }).sort()).toEqual([
      'claude-opus-4-1 x1',
      'gemini-2.5-pro x1',
    ]);
    expect(rules({ provider: 'keys' }).sort()).toEqual(['claude-opus-4-1 x1', 'gemini-2.5-pro x1']);
    // Every subscription of a type, by the type, by "Subscriptions", and by one of its logins.
    expect(rules({ provider: 'login:claude' })).toEqual(['claude-opus-4-1 x1']);
    expect(rules({ provider: 'logins' }).sort()).toEqual(['claude-opus-4-1 x1', 'gpt-6-* x1']);
    expect(rules({ provider: 'account:li-claude-1' })).toEqual(['claude-opus-4-1 x1']);
    expect(rules({ provider: 'account:li-codex-1' })).toEqual(['gpt-6-* x1']);
    // An account with no exclusion lists none.
    expect(rules({ provider: 'account:ak-anthropic-1' })).toEqual([]);
    // With a search on top.
    expect(rules({ provider: 'account:ak-gemini-1', query: 'opus' })).toEqual([
      'claude-opus-4-1 x1',
    ]);
  });

  test('a "Show" view asks about routes, which a rule does not have: none is listed', () => {
    for (const view of ['several', 'cooling', 'problems', 'learned', 'paid'] as const) {
      expect({ view, rules: rules({ view }) }).toEqual({ view, rules: [] });
    }
  });

  test('which "Served by" values a place answers to', () => {
    const { entries, channels } = read();
    const { places } = readExclusions(state());
    const claude = places.find((place) => place.kind === 'logins' && place.type === 'claude')!;
    expect(placeProviderKeys(claude, entries, channels).sort()).toEqual(
      ['account:li-claude-1', 'id:claude', 'login:claude', 'logins'].sort()
    );
    const gemini = places.find((place) => place.kind === 'key' && place.entry.family === 'gemini')!;
    expect(placeProviderKeys(gemini, entries, channels)).toEqual(
      expect.arrayContaining(['keys', 'account:ak-gemini-1', 'family:gemini'])
    );
    // The login types come from the routes, and from the model lists where no route names a login.
    expect(channels.get('li-claude-1')).toBe('claude');
    expect(loginChannels(null, ownerLists()).get('li-claude-1')).toBe('claude');
    expect(loginChannels(null, null).size).toBe(0);
  });
});

// --- the tabs and the empty view, drawn ------------------------------------------------------------------------

describe('the tabs', () => {
  const draw = (
    view: ModelsView | null,
    shown: { [key in ModelsView]: number | null },
    narrowed = false
  ) =>
    renderToStaticMarkup(
      createElement(ViewTabs, { view, counts: shown, narrowed, onView: () => undefined })
    );

  test('three tabs of one panel, each with its count; one selected, and only it in the tab order', async () => {
    await i18n.changeLanguage('en');
    const html = draw('provider', { virtual: 14, provider: 547, excluded: 3 });
    expect(html).toMatch(/<div[^>]*role="tablist"[^>]*aria-label="What Models shows"/);
    expect(tabsOf(html)).toEqual([
      ['Provider models 547', true],
      ['Virtual models 14', false],
      ['Excluded 3', false],
    ]);
    const tabs = html.match(/<button[^>]*role="tab"[^>]*>/g)!;
    expect(tabs).toHaveLength(3);
    for (const [index, view] of MODELS_VIEWS.entries()) {
      expect(tabs[index]).toContain(`id="${viewTabId(view)}"`);
      expect(tabs[index]).toContain(`aria-controls="${VIEW_PANEL_ID}"`);
      expect(tabs[index]).toContain(`tabindex="${view === 'provider' ? 0 : -1}"`);
    }
    expect(html).not.toContain('title="Under the search and filters"');
  });

  test('under a search each count says so; a view left empty steps back; a count not known yet is not shown', async () => {
    await i18n.changeLanguage('en');
    const html = draw('virtual', { virtual: 0, provider: 6, excluded: 0 }, true);
    expect(html.match(/title="Under the search and filters"/g)).toHaveLength(3);
    expect(html.match(/data-none="true"/g)).toHaveLength(2);
    const reading = draw('virtual', { virtual: null, provider: null, excluded: 3 });
    expect(tabsOf(reading)).toEqual([
      ['Provider models', false],
      ['Virtual models', true],
      ['Excluded 3', false],
    ]);
  });

  test('no view chosen yet (a link still landing): none selected, the first one takes the Tab key', async () => {
    await i18n.changeLanguage('en');
    const html = draw(null, { virtual: null, provider: null, excluded: 0 });
    expect(tabsOf(html)).toEqual([
      ['Provider models', false],
      ['Virtual models', false],
      ['Excluded 0', false],
    ]);
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/<button[^>]*role="tab"[^>]*>/)![0]).toContain('tabindex="0"');
    expect(html.match(/<button[^>]*role="tab"[^>]*>/)![0]).toContain(`id="${viewTabId('provider')}"`);
  });
});

describe('an empty view', () => {
  const draw = (
    view: ModelsView,
    kind: 'no-match' | 'empty',
    elsewhere: Array<[ModelsView, number]>
  ) =>
    renderToStaticMarkup(
      createElement(ViewEmpty, {
        view,
        state: { kind, elsewhere: elsewhere.map(([other, count]) => ({ view: other, count })) },
        onView: () => undefined,
        onClear: () => undefined,
        title: 'No virtual model yet',
        text: 'What one is.',
      })
    );

  test('under the filters: which view found nothing, and a button for each view that holds matches', async () => {
    await i18n.changeLanguage('en');
    const text = textOf(
      draw('virtual', 'no-match', [
        ['provider', 5],
        ['excluded', 1],
      ])
    );
    expect(text).toBe(
      'No virtual model matches the search and filters. Show the 5 provider models that match Show the 1 excluded model that matches Clear filters'
    );
    expect(textOf(draw('provider', 'no-match', [['virtual', 1]]))).toBe(
      'No provider model matches the search and filters. Show the 1 virtual model that matches Clear filters'
    );
    expect(textOf(draw('excluded', 'no-match', []))).toBe(
      'No excluded model matches the search and filters. Nothing matches in the other views either. Clear filters'
    );
    expect(draw('virtual', 'no-match', [['provider', 5]])).toMatch(/<div[^>]*role="status"/);
  });

  test('with nothing narrowing it: what the view is for, the way to the models, and no "Clear filters"', async () => {
    await i18n.changeLanguage('en');
    expect(textOf(draw('virtual', 'empty', [['provider', 28]]))).toBe(
      'No virtual model yet What one is. See provider models'
    );
  });
});

// --- the page, pressed through ---------------------------------------------------------------------------------

const noop = () => undefined;
const devin = (): DevinCooling => ({
  value: false,
  readError: null,
  logins: { enabled: 1, disabled: 0 },
  saving: false,
  read: async () => undefined,
  set: async () => ({ ok: true }),
});

describe('pressed through', () => {
  /** The page, stood in for: it holds the view and the filter, as ModelsPage does, and records what it is told. */
  function stage(options: { address: string; on: boolean; state?: AliasState }) {
    const dom = createSheetDom();
    const landing = params(options.address);
    const answer = answerOf(options.on);
    const state = options.state ?? ownerState();
    const told: Array<[ModelsView, 'user' | 'landing', string?]> = [];
    const writes: VirtualModelsWrite[] = [];
    const names: BoardNames = {
      answer,
      error: null,
      usage: 'known',
      write: async (write) => {
        writes.push(write);
        return true;
      },
    };
    function Page() {
      const [tab, setTab] = useState<ModelsView | null>(() => explicitViewOf(landing));
      const [filter, setFilter] = useState<ModelsFilter>(() => initialModelsFilter(landing));
      return createElement(
        MemoryRouter,
        null,
        // Under the page's header, stood in for: "Settings" and "New virtual model" are pressed there.
        createElement(BoardUnderHeader, {
          board: {
            draft: startDraft(state),
            locked: false,
            busy: false,
            view: tab,
            landing,
            onView: (view: ModelsView, change: { by: 'user' | 'landing'; model?: string }) => {
              told.push(change.model ? [view, change.by, change.model] : [view, change.by]);
              if (change.by === 'landing') setTab((current) => current ?? view);
              else setTab(view);
            },
            routes: options.on ? routesServing(answer) : ownerRoutes(),
            routesKnown: true,
            routesError: null,
            routesOffsetMs: 0,
            lists: ownerLists(),
            usage: ownerUsage(),
            nowMs: OWNER_NOW,
            filter,
            onFilter: setFilter,
            onCommit: async () => 'saved' as const,
            devin: devin(),
            onRoutesChanged: noop,
            onWriteExclusion: async () => true,
            names,
          },
        })
      );
    }
    dom.render(createElement(Page));
    const tabs = () =>
      dom
        .findAll((node) => node.getAttribute('role') === 'tab')
        .map((node): [string, boolean] => [
          node.textContent.replace(/(\D)(\d)/, '$1 $2').trim(),
          node.getAttribute('aria-selected') === 'true',
        ]);
    const tab = (name: string) =>
      dom.find(
        `the tab ${name}`,
        (node) => node.getAttribute('role') === 'tab' && node.textContent.startsWith(name)
      );
    const panel = () => dom.find('the panel', (node) => node.getAttribute('id') === VIEW_PANEL_ID);
    const search = () =>
      dom.find(
        'the search',
        (node) =>
          node.tagName === 'INPUT' &&
          node.getAttribute('aria-label') === 'Search names, models, accounts'
      );
    const inPanel = (name: string) => {
      const found = panel().findAll(
        (node) => node.tagName === 'BUTTON' && node.textContent.trim() === name
      )[0];
      if (!found) throw new Error(`not in the panel: ${name}`);
      return found;
    };
    return { dom, told, writes, tabs, tab, panel, search, inPanel };
  }

  test('a bare address: Provider models; the tabs switch the one panel, and the search counts in every tab as it is typed', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ address: '', on: false });
    try {
      // Landed once, on Provider models, the first tab; nothing else was told.
      expect(page.told).toEqual([['provider', 'landing']]);
      expect(page.tabs()).toEqual([
        ['Provider models 28', true],
        ['Virtual models 13', false],
        ['Excluded 0', false],
      ]);
      expect(page.panel().getAttribute('aria-labelledby')).toBe(viewTabId('provider'));
      expect(page.panel().textContent).toContain('Used in the last 30 days');
      expect(page.panel().textContent).not.toContain('Virtual model');

      await page.dom.click(page.tab('Virtual models'));
      expect(page.told.at(-1)).toEqual(['virtual', 'user']);
      expect(page.tabs().map(([, shown]) => shown)).toEqual([false, true, false]);
      expect(page.panel().getAttribute('aria-labelledby')).toBe(viewTabId('virtual'));
      expect(page.panel().textContent).toContain('claude-opus-5-5');
      expect(page.panel().textContent).not.toContain('gemini-2.5-pro');

      // Typed: every tab's count follows, whichever view is shown.
      await page.dom.click(page.tab('Provider models'));
      await page.dom.type(page.search(), 'gemini');
      expect(page.tabs()).toEqual([
        ['Provider models 6', true],
        ['Virtual models 0', false],
        ['Excluded 0', false],
      ]);
      expect(page.dom.props(page.search()).value).toBe('gemini');
      expect(page.panel().textContent).toContain('gemini-2.5-pro');

      // The other view has no match: it says where they are, and its button goes there.
      await page.dom.click(page.tab('Virtual models'));
      expect(page.panel().textContent).toContain(
        'No virtual model matches the search and filters.'
      );
      await page.dom.click(page.inPanel('Show the 6 provider models that match'));
      expect(page.told.at(-1)).toEqual(['provider', 'user']);
      expect(page.tabs().map(([, shown]) => shown)).toEqual([true, false, false]);
      // The search is the page's: it is still there, in the one box.
      expect(page.dom.props(page.search()).value).toBe('gemini');

      // Excluded is the third view of the same panel, under the same search.
      const newName = () =>
        page.dom.findAll(
          (node) => node.tagName === 'BUTTON' && node.textContent.trim() === 'New virtual model'
        );
      // The page's one "New virtual model" is its header's: in reach from every view, Excluded included.
      expect(newName()).toHaveLength(1);
      await page.dom.click(page.tab('Excluded'));
      expect(page.told.at(-1)).toEqual(['excluded', 'user']);
      expect(page.panel().getAttribute('aria-labelledby')).toBe(viewTabId('excluded'));
      expect(newName()).toHaveLength(1);
      expect(page.panel().textContent).toContain(
        'No excluded model matches the search and filters.'
      );
      await page.dom.click(page.inPanel('Clear filters'));
      expect(page.dom.props(page.search()).value).toBe('');
      expect(page.panel().textContent).toContain('No model is excluded');
      // Nothing was landed on again: only the presses.
      expect(page.told.filter(([, by]) => by === 'landing')).toHaveLength(1);
    } finally {
      page.dom.teardown();
    }
  });

  test('a bare address while only virtual models are served still opens Provider models: the models that are not served', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ address: '', on: true });
    try {
      // One fixed rule, whatever the switch says: no read is waited on to choose the view.
      expect(page.told).toEqual([['provider', 'landing']]);
      expect(page.tabs().map(([name, shown]) => [name.replace(/ \d+$/, ''), shown])).toEqual([
        ['Provider models', true],
        ['Virtual models', false],
        ['Excluded', false],
      ]);
      expect(page.panel().getAttribute('aria-labelledby')).toBe(viewTabId('provider'));
      expect(page.panel().textContent).toContain('Not served');
      expect(page.panel().textContent).toContain('Keep');
    } finally {
      page.dom.teardown();
    }
  });

  test('the arrow keys move between the tabs; Home and End go to the first and the last', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ address: 'tab=provider', on: false });
    try {
      // The address names the view: nothing to land on.
      expect(page.told).toEqual([]);
      const list = page.dom.find('the tab list', (node) => node.getAttribute('role') === 'tablist');
      const press = (key: string) =>
        page.dom.fire(() =>
          (page.dom.props(list).onKeyDown as (event: unknown) => void)({
            key,
            preventDefault: noop,
          })
        );
      const shown = () => page.tabs().findIndex(([, selected]) => selected);
      const named = () => page.tabs().find(([, selected]) => selected)?.[0].replace(/ \d+$/, '');
      expect([shown(), named()]).toEqual([0, 'Provider models']);
      await press('ArrowRight');
      expect([shown(), named()]).toEqual([1, 'Virtual models']);
      await press('ArrowRight');
      expect([shown(), named()]).toEqual([2, 'Excluded']);
      await press('ArrowRight');
      expect(shown()).toBe(0);
      await press('ArrowLeft');
      expect(shown()).toBe(2);
      await press('Home');
      expect([shown(), named()]).toEqual([0, 'Provider models']);
      await press('End');
      expect([shown(), named()]).toEqual([2, 'Excluded']);
      // Any other key is the page's own.
      await press('a');
      expect(shown()).toBe(2);
      expect(page.told.every(([, by]) => by === 'user')).toBe(true);
    } finally {
      page.dom.teardown();
    }
  });

  test('from Accounts, a key just added with only virtual models served: Provider models, and "Keep all 5" is one write', async () => {
    await i18n.changeLanguage('en');
    // The file and the gateway agree: the switch is on.
    const state = stateWith((doc) => {
      doc.models = {
        ...(doc.models as Doc),
        'only-virtual-models': { enabled: true, keep: ['claude-haiku-5-5'] },
      };
    });
    const page = stage({ address: 'account=ak-gemini-1', on: true, state });
    try {
      expect(page.told).toEqual([['provider', 'landing']]);
      expect(page.tabs()).toEqual([
        ['Provider models 5', true],
        ['Virtual models 0', false],
        ['Excluded 0', false],
      ]);
      expect(page.panel().textContent).toContain('None of the 5 models listed here is served yet');

      await page.dom.click(page.inPanel('Keep all 5'));
      expect(page.writes).toHaveLength(1);
      expect(page.writes[0].kind).toBe('keep');
      expect([...page.writes[0].names].sort()).toEqual([
        'gemini-2.5-flash',
        'gemini-2.5-pro',
        'gemini-3-flash',
        'gemini-3-flash-lite',
        'gemini-3-pro',
      ]);
      // One request holds them all, after what was kept already, and leaves the switch as it is.
      expect(page.writes[0].body).toEqual({
        enabled: true,
        keep: ['claude-haiku-5-5', ...page.writes[0].names],
      });

      // One model kept by its own button is one write of one name.
      await page.dom.click(page.dom.button('Keep gemini-3-pro'));
      expect(page.writes).toHaveLength(2);
      expect(page.writes[1].names).toEqual(['gemini-3-pro']);

      // The policy line's "N not served" ("Show what isn't served") is the same view, from anywhere.
      await page.dom.click(page.tab('Virtual models'));
      expect(page.panel().textContent).toContain(
        'No virtual model matches the search and filters.'
      );
      await page.dom.click(
        page.dom.find(
          'the count of what is not served',
          (node) =>
            node.tagName === 'BUTTON' && node.getAttribute('title') === "Show what isn't served"
        )
      );
      expect(page.told.at(-1)).toEqual(['provider', 'user']);
      expect(page.tabs().map(([, shown]) => shown)).toEqual([true, false, false]);
    } finally {
      page.dom.teardown();
    }
  });

  test('"New virtual model" from the header while on Provider models shows the new name where it is listed', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ address: 'tab=provider', on: false });
    try {
      expect(page.dom.findAll((node) => node.getAttribute('role') === 'dialog')).toHaveLength(0);
      await page.dom.click(page.dom.button('New virtual model'));
      const dialog = page.dom.findAll((node) => node.getAttribute('role') === 'dialog').at(-1)!;
      expect(dialog.textContent).toContain('New virtual model');
      // A provider model's own "Make a virtual model" opens the same sheet, with its model ticked.
      expect(page.tabs().map(([, shown]) => shown)).toEqual([true, false, false]);
    } finally {
      page.dom.teardown();
    }
  });

  test('a name’s excluded mark opens Excluded searched for that name alone', async () => {
    await i18n.changeLanguage('en');
    const state = stateWith((doc) => {
      doc.oauth = { ...(doc.oauth as Doc), 'excluded-models': { claude: ['claude-opus-5-5'] } };
    });
    const page = stage({ address: 'tab=virtual&account=li-claude-1', on: false, state });
    try {
      expect(page.tabs()[2]).toEqual(['Excluded 1', false]);
      // The virtual model `opus` sends claude-opus-5-5, which every Claude subscription excludes.
      const card = page.dom.find(
        'the card of opus',
        (node) => node.tagName === 'ARTICLE' && node.getAttribute('aria-label') === 'opus'
      );
      const mark = card.findAll(
        (node) => node.tagName === 'A' && node.textContent.includes('Excluded in 1 place')
      )[0];
      expect(mark).toBeDefined();
      await page.dom.fire(() =>
        (page.dom.props(mark).onClick as (event: unknown) => void)({
          preventDefault: noop,
          button: 0,
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
          altKey: false,
        })
      );
      expect(page.told.at(-1)).toEqual(['excluded', 'user', 'opus']);
      expect(page.tabs().map(([, shown]) => shown)).toEqual([false, false, true]);
      // The page's filter is that name alone: the account the link named no longer narrows it.
      expect(page.dom.props(page.search()).value).toBe('opus');
      expect(page.panel().textContent).toContain('claude-opus-5-5');
      expect(page.panel().textContent).toContain('Every Claude subscription');
    } finally {
      page.dom.teardown();
    }
  });
});

// --- words ------------------------------------------------------------------------------------------------------

describe('strings', () => {
  test('every key the three views ask for exists in English, the ones built from a view’s name included', () => {
    const en = JSON.parse(readFileSync('src/provimux/locales/en.json', 'utf8')) as Doc;
    const get = (path: string): unknown =>
      path.split('.').reduce<unknown>((node, key) => (node as Doc | undefined)?.[key], en);
    const known = (key: string) => get(key) !== undefined || get(`${key}_other`) !== undefined;
    const keys = new Set<string>();
    for (const file of [
      'src/provimux/pages/models/ViewTabs.tsx',
      'src/provimux/pages/models/ViewEmpty.tsx',
      'src/provimux/pages/models/OnlyVirtualModelsNotServed.tsx',
      'src/provimux/pages/models/OnlyVirtualModelsRows.tsx',
    ]) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/'(provimux\.[a-z_.]+)'/g)) keys.add(match[1]);
      // `tab_${view}`, `none_${view}`, `jump_${other.view}`, `see_${other.view}`: one key per view.
      for (const match of source.matchAll(/`(provimux\.[a-z_.]+_)\$\{[a-zA-Z.]+\}`/g)) {
        for (const view of MODELS_VIEWS) keys.add(`${match[1]}${view}`);
      }
    }
    expect(keys.size).toBeGreaterThan(20);
    for (const stem of ['tab_', 'none_', 'jump_', 'see_']) {
      for (const view of MODELS_VIEWS) expect(keys).toContain(`provimux.models.${stem}${view}`);
    }
    for (const key of keys) expect({ key, known: known(key) }).toEqual({ key, known: true });
  });
});
