// The Models page under a filter while "Serve only virtual models" is on. What Provider models lists then (no model
// is served under its own name, so none has a route: the search, "Served by" and "Learned" read the accounts that
// offer it), and the page drawn from the addresses Accounts links to: a key with no virtual model yet lands on
// Provider models, on its own models, with the one line that says why none is served and "Keep all".
import { afterAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFilesResponse } from '@/types/authFile';
import { readModelLists, readModelRoutes } from '@/provimux/api/normalize';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type {
  ProvimuxModelListsResponse,
  ProvimuxVirtualModelAccount,
  ProvimuxVirtualModelsResponse,
} from '@/provimux/api/types';
import { buildAccounts, type Account } from '@/provimux/pages/accounts/accounts';
import { modelsAddressOf } from '@/provimux/pages/accounts/links';
import { INITIAL_PAGE, pageStep } from '@/provimux/pages/aliases/pageLogic';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasEntry, AliasState } from '@/provimux/pages/aliases/types';
import {
  EMPTY_MODELS_FILTER,
  initialModelsFilter,
  type ModelsFilter,
} from '@/provimux/pages/models/catalogFilter';
import type { ModelsView } from '@/provimux/pages/models/address';
import { ModelsBody } from '@/provimux/pages/models/ModelsBody';
import type { BoardNames } from '@/provimux/pages/models/ModelsBoard';
import {
  learnedNamesOf,
  notServedMatching,
  otherLearned,
} from '@/provimux/pages/models/notServedFilter';
import type { OtherItem } from '@/provimux/pages/models/onlyVirtualModelsAnswer';
import type { DevinCooling } from '@/provimux/pages/modelRoutes/useDevinCooling';
import { PROVIMUX_TRANSLATIONS } from '@/provimux/i18n';
import {
  OWNER_NOW,
  ownerFixture,
  ownerLists,
  ownerRoutes,
  ownerUsage,
  panelOf,
  tabsOf,
  textOf,
} from './support/models';

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

type Doc = Record<string, unknown>;

const NO_VIRTUAL = 'No virtual model matches the search and filters.';
const NO_PROVIDER = 'No provider model matches the search and filters.';
const NOWHERE = 'Nothing matches in the other views either.';
const WHY =
  'Serve only virtual models is on, and no model of the account you filtered by is a virtual model yet. Keep the ones your tools should call by their own name, or put them behind a virtual model.';

// --- the models that are not served, under each view -------------------------------------------------------

describe('which models that are not served a filter lists', () => {
  const account = (
    auth_index: string,
    kind: 'oauth' | 'apikey',
    provider: string,
    host: string | null = null
  ): ProvimuxVirtualModelAccount => ({
    auth_index,
    provider,
    kind,
    priority: 0,
    host,
    login: { name: null, email: null, label: null },
  });
  const openai = account('ak-openai-1', 'apikey', 'codex', 'api.openai.com');
  const team = account('ak-team-1', 'apikey', 'codex', 'api.openai.com');
  const sub = account('li-codex-1', 'oauth', 'codex');
  const other = (name: string, accounts: ProvimuxVirtualModelAccount[]): OtherItem => ({
    key: name,
    name,
    requests: 0,
    accounts,
  });
  const items = [
    other('gpt-5.5', [sub, openai]), // the key learned it
    other('gpt-4.1', [openai]), // a row of the key's settings
    other('codex-max', [sub]), // a subscription only
    other('team/o5-pro', [team]), // learned, served under the key's prefix
    other('GPT-5.5-Mini', [openai]), // learned; names of a key's list are compared without case
  ];
  const keyRow = (auth_index: string, learned: string[], source = 'live') => ({
    auth_index,
    source,
    key: { learned },
  });
  const lists = (source = 'live') =>
    ({
      keys: [
        keyRow('ak-openai-1', ['gpt-5.5', 'gpt-5.5-mini'], source),
        keyRow('ak-team-1', ['o5-pro'], source),
      ],
    }) as unknown as ProvimuxModelListsResponse;
  const entries = [
    { id: 'e-openai', store: 'api-key', authIndexes: ['ak-openai-1'], prefix: null, keyIndex: 0 },
    { id: 'e-team', store: 'api-key', authIndexes: ['ak-team-1'], prefix: 'team', keyIndex: 0 },
  ] as unknown as AliasEntry[];
  const learned = learnedNamesOf(lists(), entries);
  const names = (filter: Partial<ModelsFilter>, known = learned) =>
    notServedMatching(items, { ...EMPTY_MODELS_FILTER, ...filter }, entries, known).map(
      (item) => item.name
    );

  test('"All": by the search and "Served by" only', () => {
    expect(names({})).toEqual(items.map((item) => item.name));
    expect(names({ query: 'gpt' })).toEqual(['gpt-5.5', 'gpt-4.1', 'GPT-5.5-Mini']);
    expect(names({ provider: 'account:ak-team-1' })).toEqual(['team/o5-pro']);
    expect(names({ provider: 'logins' })).toEqual(['gpt-5.5', 'codex-max']);
  });

  test('"Learned": what a key learned by itself, joined from its model list; a row of its settings is not', () => {
    expect(names({ view: 'learned' })).toEqual(['gpt-5.5', 'team/o5-pro', 'GPT-5.5-Mini']);
    // Accounts' "See what it learned": that key's learned models, not the ones its settings name.
    expect(names({ view: 'learned', provider: 'account:ak-openai-1' })).toEqual([
      'gpt-5.5',
      'GPT-5.5-Mini',
    ]);
    expect(names({ view: 'learned', provider: 'account:ak-team-1' })).toEqual(['team/o5-pro']);
    expect(names({ view: 'learned', query: 'mini' })).toEqual(['GPT-5.5-Mini']);
    expect(otherLearned(items[0], learned)).toBe(true);
    expect(otherLearned(items[1], learned)).toBe(false);
    // A subscription learns nothing here: only a key's own list counts.
    expect(otherLearned(items[2], learned)).toBe(false);
  });

  test('a list not in use, or a server without key lists, learned nothing', () => {
    expect(names({ view: 'learned' }, learnedNamesOf(lists('config'), entries))).toEqual([]);
    expect(names({ view: 'learned' }, learnedNamesOf(null, entries))).toEqual([]);
    expect(
      names(
        { view: 'learned' },
        learnedNamesOf({ keys: null } as ProvimuxModelListsResponse, entries)
      )
    ).toEqual([]);
  });

  test('the views that ask about routes list none: a model not served has no route', () => {
    for (const view of ['several', 'cooling', 'problems', 'paid'] as const) {
      expect({ view, names: names({ view }) }).toEqual({ view, names: [] });
    }
  });
});

// --- the page, from the addresses Accounts links to --------------------------------------------------------

const credentials = () =>
  normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files;
/** The owner's configuration, read as the page reads it. */
const stateWith = (change?: (config: Doc) => void): AliasState => {
  const config = structuredClone(ownerFixture('config')) as Doc;
  change?.(config);
  return { ...readAliasState(config, credentials()), etag: '"owner-1"' };
};
/** The gateway's answer with the switch on. */
const answerOn = (change?: (answer: Doc) => void): ProvimuxVirtualModelsResponse => {
  const raw = structuredClone(ownerFixture('virtual-models')) as Doc;
  raw.only_virtual_models = { enabled: true, applies: true, not_applied: null };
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
const noop = () => undefined;
const devin = (): DevinCooling => ({
  value: false,
  readError: null,
  logins: { enabled: 1, disabled: 0 },
  saving: false,
  read: async () => undefined,
  set: async () => ({ ok: true }),
});
const paramsOf = (address: string) =>
  new URLSearchParams(address.includes('?') ? address.slice(address.indexOf('?') + 1) : '');

/**
 * The page as it opens from an address: its filter is the address's, and so is its view (`tab`, when the
 * address names one; else the page has none yet and the board lands on the view that holds the results).
 */
function renderPage(options: {
  address?: string;
  /** The view a press chose, in place of the landing. */
  tab?: ModelsView;
  /** What the owner typed or picked since, over the address's filter. */
  filter?: Partial<ModelsFilter>;
  answer?: ProvimuxVirtualModelsResponse | null;
  state?: AliasState;
  lists?: ProvimuxModelListsResponse | null;
  listsReading?: boolean;
  /** The read of what the gateway holds back as the page hands it over, in place of an answer. */
  names?: Pick<BoardNames, 'answer' | 'error'>;
  /** The routes read: not answered yet (`null`), or failed with a message. */
  routes?: null | { error: string };
  dirty?: boolean;
  /** Every row drawn open (what a row holds); closed, as the page starts them, when not given. */
  open?: boolean;
}) {
  const answer = options.answer === undefined ? answerOn() : options.answer;
  const served =
    answer && answer.only_virtual_models.enabled ? routesServing(answer) : ownerRoutes();
  const landing = paramsOf(options.address ?? '');
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ModelsBody, {
        page: pageStep(INITIAL_PAGE, {
          type: 'read-answered',
          state: options.state ?? stateWith(),
        }),
        tab: options.tab,
        landing,
        rowsOpen: options.open,
        routes: options.routes === undefined ? served : null,
        routesKnown: options.routes === undefined ? true : null,
        routesError: options.routes?.error ?? null,
        routesOffsetMs: OWNER_NOW - Date.now(),
        lists: options.lists === undefined ? ownerLists() : options.lists,
        listsReading: options.listsReading,
        usage: ownerUsage(),
        nowMs: OWNER_NOW,
        filter: { ...initialModelsFilter(landing), ...options.filter },
        onFilter: noop,
        onCommit: async () => 'saved' as const,
        onWriteExclusion: async () => true,
        devin: devin(),
        onRoutesChanged: noop,
        onRetry: noop,
        onDismiss: noop,
        writing: null,
        names: options.names
          ? { ...options.names, usage: 'known' as const, write: async () => true }
          : answer
            ? { answer, error: null, usage: 'known' as const, write: async () => true }
            : undefined,
      })
    )
  );
}

/** The view shown: which tab is selected; null while the page still waits to know where to land. */
const viewOf = (html: string): string | null =>
  tabsOf(html).find(([, shown]) => shown)?.[0] ?? null;
const WAITING = /<div[^>]*aria-busy="true"[^>]*aria-label="Loading…"/;
const KEEP_ALL = /<button[^>]*><span>Keep all 5<\/span><\/button>/;

/** The owner's accounts, as Accounts builds them; its links are the addresses under test. */
const accounts = (): Account[] => {
  const state = stateWith();
  return buildAccounts({
    config: state,
    files: credentials(),
    routes: ownerRoutes(),
    nowMs: OWNER_NOW,
    serverNowMs: OWNER_NOW,
  });
};
const keyAccountOf = (family: string): Account => {
  const found = accounts().find((a) => a.kind === 'api' && a.entry.family === family);
  if (!found) throw new Error(`no ${family} key`);
  return found;
};

const GEMINI = [
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-3-flash',
  'gemini-3-flash-lite',
  'gemini-3-pro',
];

describe('Accounts’ link to a key’s models, with only virtual models served', () => {
  // The owner's Gemini key has no model in its settings and none of its models is a virtual model: a key
  // just added.
  const address = () => modelsAddressOf(keyAccountOf('gemini'), true);

  test('a key with no virtual model yet lands on Provider models: its models, why none is served, and "Keep all 5"', async () => {
    await i18n.changeLanguage('en');
    expect(address()).toBe('/provimux/models?account=ak-gemini-1');
    const html = renderPage({ address: address() });
    // The address names no view: the page opens on the one that holds the key's models, never on an empty one.
    expect(tabsOf(html)).toEqual([
      ['Provider models 5', true],
      ['Virtual models 0', false],
      ['Excluded 0', false],
    ]);
    const panel = panelOf(html)!;
    expect(panel).not.toContain(NO_VIRTUAL);
    expect(panel).not.toContain(NO_PROVIDER);
    // One calm line says why nothing of the key is served yet, with one button that keeps them all.
    expect(panel).toContain('None of the 5 models listed here is served yet');
    expect(panel).toContain(WHY);
    const keepAll = html.match(KEEP_ALL)?.[0] ?? '';
    expect(keepAll).not.toBe('');
    expect(keepAll).not.toContain('disabled');
    expect(html.match(/role="note"/g)).toHaveLength(1);
    // The view keeps its shape: each model is a row that says it is not served, closed, with Keep as its one
    // action and a chevron that opens it.
    for (const model of GEMINI) {
      expect(panel).toContain(`${model} Not served`);
      expect(html).toContain(`aria-label="Keep ${model}"`);
      expect(html).toContain(`aria-label="Accounts that offer ${model}"`);
      expect(html).not.toContain(`aria-label="Make a virtual model with ${model}"`);
    }
    // Accounts names the view when it knows the key's models are held back ("Choose which to serve on
    // Models"): the same page, without waiting to know where to land.
    const named = modelsAddressOf(keyAccountOf('gemini'), true, undefined, 'provider');
    expect(named).toBe('/provimux/models?account=ak-gemini-1&tab=provider');
    const straight = renderPage({ address: named, tab: 'provider' });
    expect(viewOf(straight)).toBe('Provider models 5');
    expect(panelOf(straight)).toBe(panel);
    // Opened, a row holds the rest: where it is served (the key's switch) and the sheet.
    const opened = renderPage({ address: '?account=ak-gemini-1', open: true });
    for (const model of GEMINI) {
      expect(opened).toContain(`aria-label="Make a virtual model with ${model}"`);
      expect(opened).toMatch(
        new RegExp(
          `<input[^>]*type="checkbox"[^>]*aria-label="Serve ${model.replace(/\./g, '\\.')} on `
        )
      );
    }
    // Under a filter nothing is folded away.
    expect(panel).not.toMatch(/Show \d+ other model/);
  });

  test('a read the page cannot save over: "Keep all" waits with every Keep, and one line says why', async () => {
    await i18n.changeLanguage('en');
    const html = renderPage({ address: address(), state: { ...stateWith(), etag: null } });
    expect(html.match(KEEP_ALL)?.[0]).toContain('disabled=""');
    expect(panelOf(html)).toContain(
      "The gateway sent no version tag with your configuration, so this page can't change this setting safely."
    );
    const keeps = html.match(/<button[^>]*aria-label="Keep [^"]+"[^>]*>/g) ?? [];
    expect(keeps).toHaveLength(5);
    expect(keeps.every((button) => button.includes('disabled=""'))).toBe(true);
  });

  test('the switch off: the same address lands on the key’s models as cards, with no line and nothing to keep', async () => {
    await i18n.changeLanguage('en');
    const off = readVirtualModels(ownerFixture('virtual-models'));
    const html = renderPage({ address: address(), answer: off });
    expect(viewOf(html)).toBe('Provider models 5');
    const panel = panelOf(html)!;
    expect(panel).not.toContain(NO_PROVIDER);
    expect(panel).not.toContain('Not served');
    expect(panel).not.toContain('Keep all');
    expect(html).not.toContain('aria-label="Keep ');
    for (const model of GEMINI) {
      expect(html).toMatch(new RegExp(`<article[^>]*aria-label="${model.replace(/\./g, '\\.')}"`));
    }
  });

  test('a key that answers a virtual model and offers another model lands on Provider models; its virtual models are one tab away, with no "nothing served" line', async () => {
    await i18n.changeLanguage('en');
    const claude = modelsAddressOf(keyAccountOf('claude'), true);
    const html = renderPage({ address: claude });
    // Provider models is tried first: the one model the key offers that is not a virtual model.
    const [provider, virtual] = tabsOf(html);
    expect(provider).toEqual(['Provider models 1', true]);
    expect(virtual[0]).toMatch(/^Virtual models [1-9]/);
    expect(virtual[1]).toBe(false);
    expect(panelOf(html)).toContain('claude-sonnet-5-5 Not served');
    // The key does serve something, so the line for an account that serves nothing is not drawn.
    expect(panelOf(html)).not.toContain('is served yet');
    expect(panelOf(html)).not.toContain('Keep all');
    expect(panelOf(html)).toContain(
      'Your accounts offer these, but tools asking for them are refused.'
    );
    // A press on Provider models shows the same rows.
    expect(panelOf(renderPage({ address: claude, tab: 'provider' }))).toBe(panelOf(html));
    // The other tab pressed: the virtual models the key answers, all served.
    const own = renderPage({ address: claude, tab: 'virtual' });
    expect(panelOf(own)).not.toContain(NO_VIRTUAL);
    expect(panelOf(own)).not.toContain('Not served');
  });

  test('a search on top that nothing answers anywhere: the view says so, with the way back', async () => {
    await i18n.changeLanguage('en');
    const html = renderPage({ address: `${address()}&q=no-such-model-anywhere` });
    expect(tabsOf(html)).toEqual([
      ['Provider models 0', true],
      ['Virtual models 0', false],
      ['Excluded 0', false],
    ]);
    const panel = panelOf(html)!;
    expect(panel).toContain(NO_PROVIDER);
    expect(panel).toContain(NOWHERE);
    expect(panel).toContain('Clear filters');
    expect(panel).not.toContain('is served yet');
    expect(html).not.toContain('pmx-models-rest');
  });

  test('a view no model that is not served can answer: Provider models is empty, and says which view holds the matches', async () => {
    await i18n.changeLanguage('en');
    // Cooling down asks about routes; a model that is not served has none.
    const html = renderPage({ tab: 'provider', filter: { view: 'cooling' } });
    expect(tabsOf(html)).toEqual([
      ['Provider models 0', true],
      ['Virtual models 1', false],
      ['Excluded 0', false],
    ]);
    const panel = panelOf(html)!;
    expect(panel).toContain(NO_PROVIDER);
    expect(panel).toContain('Show the 1 virtual model that matches');
    expect(panel).not.toContain(NOWHERE);
    // The same search from the other side: Virtual models lists them.
    const virtual = renderPage({ tab: 'virtual', filter: { view: 'cooling' } });
    expect(panelOf(virtual)).not.toContain(NO_VIRTUAL);
    expect(virtual.match(/<article /g)).toHaveLength(1);
  });

  test('while a read that can add names has not answered, the page waits to land: no view chosen, no "no match" on the way in', async () => {
    await i18n.changeLanguage('en');
    // The configuration answered first; what the gateway holds back is still being read.
    const pending = renderPage({ address: address(), names: { answer: null, error: null } });
    expect(viewOf(pending)).toBeNull();
    // A count that is not known yet is not shown.
    expect(tabsOf(pending).map(([tab]) => tab)).toEqual([
      'Provider models',
      'Virtual models',
      'Excluded 0',
    ]);
    expect(textOf(pending)).not.toContain(NO_VIRTUAL);
    expect(textOf(pending)).not.toContain(NO_PROVIDER);
    expect(pending).toMatch(WAITING);
    // That read failed: the page says so, lands, and the filter's answer stands.
    const failed = renderPage({ address: address(), names: { answer: null, error: 'timeout' } });
    expect(viewOf(failed)).toBe('Provider models 0');
    expect(panelOf(failed)).toContain(NO_PROVIDER);
    expect(failed).not.toMatch(WAITING);
    // The switch off and the routes not answered yet: the key's cards are still to come.
    const off = readVirtualModels(ownerFixture('virtual-models'));
    const early = renderPage({ address: address(), answer: off, routes: null });
    expect(viewOf(early)).toBeNull();
    expect(textOf(early)).not.toContain(NO_PROVIDER);
    expect(early).toMatch(WAITING);
    const lost = renderPage({ address: address(), answer: off, routes: { error: 'timeout' } });
    expect(viewOf(lost)).toBe('Provider models 0');
    expect(panelOf(lost)).toContain(NO_PROVIDER);
    expect(lost).not.toMatch(WAITING);
    // A view a press chose is shown at once, and waits for its own rows only.
    const pressed = renderPage({
      address: address(),
      tab: 'provider',
      names: { answer: null, error: null },
    });
    expect(viewOf(pressed)).toBe('Provider models');
    expect(pressed).toMatch(WAITING);
    expect(textOf(pressed)).not.toContain(NO_PROVIDER);
    // Answered: the rows, and nothing waiting.
    expect(renderPage({ address: address() })).not.toMatch(WAITING);
  });

  test('on with no virtual model at all: never "No model yet" while accounts offer models', async () => {
    await i18n.changeLanguage('en');
    const state = stateWith((config) => {
      (config.oauth as Doc)['model-alias'] = {};
      delete ((config['api-keys'] as Doc)['openai-compatibility'] as Doc[])[0].models;
      ((config['api-keys'] as Doc).claude as Doc[])[0].keys = [
        { 'api-key': 'fixture-key-anthropic-1', auth_index: 'ak-anthropic-1' },
      ];
    });
    const answer = answerOn((raw) => {
      raw.virtual_models = [];
    });
    // A bare address: Provider models, every row of it not served.
    const bare = renderPage({ answer, state });
    expect(textOf(bare)).not.toContain('No model yet');
    expect(tabsOf(bare)).toEqual([
      ['Provider models 28', true],
      ['Virtual models 0', false],
      ['Excluded 0', false],
    ]);
    expect(panelOf(bare)).toContain('Not served');
    // Virtual models says what one is and where the models are.
    const whole = renderPage({ answer, state, tab: 'virtual' });
    expect(textOf(whole)).not.toContain('No model yet');
    expect(tabsOf(whole)).toEqual([
      ['Provider models 28', false],
      ['Virtual models 0', true],
      ['Excluded 0', false],
    ]);
    const panel = panelOf(whole)!;
    expect(panel).toContain('No virtual model yet');
    expect(panel).toContain(
      'Serve only virtual models is on, so nothing is served yet. Make a virtual model, or keep a provider model under its own name.'
    );
    expect(panel).toContain('New virtual model');
    expect(panel).toContain('See provider models');
    expect(panel).not.toContain('Clear filters');
    // The key's link lands on its models here too.
    const linked = renderPage({ address: address(), answer, state });
    expect(textOf(linked)).not.toContain('No model yet');
    expect(viewOf(linked)).toBe('Provider models 5');
    expect(panelOf(linked)).toContain('None of the 5 models listed here is served yet');
    // An install with no account at all still says so.
    const empty = renderPage({
      answer: answerOn((raw) => {
        raw.virtual_models = [];
        raw.others = [];
      }),
      state: { ...readAliasState({}, []), etag: '"owner-1"' },
    });
    expect(textOf(empty)).toContain('No model yet');
  });
});

describe('Accounts’ "See what it learned", with only virtual models served', () => {
  // The Anthropic key's settings name claude-sonnet-5-5; its service's list taught it claude-fable-5-2. Neither
  // is a virtual model, so the gateway serves neither.
  const LEARNED = 'claude-fable-5-2';
  const answer = () =>
    answerOn((raw) => {
      const others = raw.others as Array<{ name: string; accounts: Doc[] }>;
      const key = others
        .flatMap((other) => other.accounts)
        .find((account) => account.auth_index === 'ak-anthropic-1')!;
      others.push({ name: LEARNED, accounts: [structuredClone(key)] });
    });
  const lists = (): ProvimuxModelListsResponse => {
    const raw = structuredClone(ownerFixture('model-lists')) as Doc;
    raw.keys = [
      {
        auth_index: 'ak-anthropic-1',
        provider: 'claude',
        login: { name: null, email: null, label: 'claude-apikey' },
        disabled: false,
        source: 'live',
        live: {
          supported: true,
          held: true,
          expired: false,
          fetched_at: '2026-11-24T13:40:00Z',
          from_cache: false,
          fetching: false,
          listed_models: 4,
          last_failure: null,
        },
        registered_models: 4,
        learned_models: 1,
        models: null,
        key: {
          type: 'claude',
          name: 'claude',
          fixed: false,
          not_asked: null,
          configured_models: 3,
          unlisted_models: 0,
          learned: [LEARNED],
          unlisted: [],
        },
      },
    ];
    return readModelLists(raw);
  };
  const address = () => modelsAddressOf(keyAccountOf('claude'), true, 'learned');

  test('it lands on Provider models, on the learned model the gateway holds back; the model its settings name is not listed', async () => {
    await i18n.changeLanguage('en');
    expect(address()).toBe('/provimux/models?account=ak-anthropic-1&view=learned');
    expect(initialModelsFilter(paramsOf(address()))).toEqual({
      query: '',
      provider: 'account:ak-anthropic-1',
      view: 'learned',
    });
    // The learned model is not served, so no route says a key learned it: the key's own list does.
    const html = renderPage({ address: address(), answer: answer(), lists: lists() });
    expect(tabsOf(html)).toEqual([
      ['Provider models 1', true],
      ['Virtual models 0', false],
      ['Excluded 0', false],
    ]);
    const panel = panelOf(html)!;
    expect(panel).not.toContain(NO_PROVIDER);
    expect(panel).toContain(`${LEARNED} Not served`);
    expect(panel).not.toContain('claude-sonnet-5-5');
    expect(html).toContain(`aria-label="Keep ${LEARNED}"`);
    // "Show" says what narrows the list, with the one row it lists, though no served name was learned.
    expect(html).toMatch(
      /<button[^>]*aria-haspopup="listbox"[^>]*><span[^>]*>Learned \(1\)<\/span>/
    );
    // Without the view, the same key lists both.
    const all = renderPage({
      address: address(),
      tab: 'provider',
      filter: { view: 'all' },
      answer: answer(),
      lists: lists(),
    });
    expect(viewOf(all)).toBe('Provider models 2');
    expect(panelOf(all)).toContain('claude-sonnet-5-5 Not served');
  });

  test('the model lists not answered yet: the page waits to land, since what a key learned comes from them', async () => {
    await i18n.changeLanguage('en');
    const html = renderPage({
      address: address(),
      answer: answer(),
      lists: null,
      listsReading: true,
    });
    expect(viewOf(html)).toBeNull();
    expect(html).toMatch(WAITING);
    expect(textOf(html)).not.toContain(NO_PROVIDER);
  });

  test('a key that learned nothing: Provider models says so, and nothing is listed', async () => {
    await i18n.changeLanguage('en');
    // The owner's lists carry no key rows: nothing is learned.
    const html = renderPage({ address: address(), answer: answer() });
    expect(viewOf(html)).toBe('Provider models 0');
    const panel = panelOf(html)!;
    expect(panel).toContain(NO_PROVIDER);
    expect(panel).toContain(NOWHERE);
    expect(panel).not.toContain('Not served');
  });
});

describe('the words in seven languages', () => {
  test('each names its own switch and its own Keep where the page points at them', () => {
    type Strings = Record<string, string>;
    const blocksOf = (doc: Doc): { models: Strings; only: Strings } => ({
      models: (doc.provimux as Doc).models as Strings,
      only: (doc.provimux as Doc).only_virtual_models as Strings,
    });
    const blocks: Array<[string, { models: Strings; only: Strings }]> = [
      ['en', blocksOf(i18n.getResourceBundle('en', 'translation') as Doc)],
      ...Object.entries(PROVIMUX_TRANSLATIONS).map(
        ([language, own]): [string, { models: Strings; only: Strings }] => [
          language,
          blocksOf(own as Doc),
        ]
      ),
    ];
    expect(blocks.map(([language]) => language).sort()).toEqual(
      ['en', 'ko', 'ru', 'tr', 'vi', 'zh-CN', 'zh-TW'].sort()
    );
    const lower = (text: string) => text.toLowerCase();
    for (const [language, { models, only }] of blocks) {
      // The line for an account none of whose models is served names the switch as its title does.
      expect({ language, title: only.nothing_served_text.includes(only.title) }).toEqual({
        language,
        title: true,
      });
      // "Keep all N" says Keep as each row's button does.
      expect({ language, keep: lower(only.keep_all_other).includes(lower(only.keep)) }).toEqual({
        language,
        keep: true,
      });
      // An empty Virtual models view, while only they are served, names the switch too.
      expect({ language, title: models.virtual_none_text_on.includes(only.title) }).toEqual({
        language,
        title: true,
      });
      // Three tabs, three different names.
      const tabs = [models.tab_virtual, models.tab_provider, models.tab_excluded];
      expect({ language, tabs: new Set(tabs.map((tab) => tab.trim())).size }).toEqual({
        language,
        tabs: 3,
      });
    }
  });
});
