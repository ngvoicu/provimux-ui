// The Models page under a filter while "Serve only virtual models" is on: one filter drives the cards and "Not
// served", so the empty message counts both. What the list says for an empty result (pure, every case), what "Not
// served" lists under each view (the "Learned" view joined from the keys' model lists), and the board drawn from
// the addresses Accounts links to: a key with no virtual model yet lands on its models, never on "no match".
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
import { ModelsBody } from '@/provimux/pages/models/ModelsBody';
import type { BoardNames } from '@/provimux/pages/models/ModelsBoard';
import {
  learnedNamesOf,
  modelsEmptyState,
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
  textOf,
} from './support/models';

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

type Doc = Record<string, unknown>;

const NO_MATCH = 'No name matches the filters.';
const HELD_BACK = 'No virtual model matches the filters.';

// --- what the list says for an empty result --------------------------------------------------------------

describe('what the list says when a filter leaves the cards empty', () => {
  const on = {
    narrowed: true,
    onlyVirtual: true,
    cards: 13,
    cardsShown: 0,
    notServed: 28,
    notServedShown: 0,
  };

  test('nothing matches, served or not: "no match"', () => {
    expect(modelsEmptyState(on)).toBe('no-match');
    // The switch off: there is no "Not served" to count.
    expect(modelsEmptyState({ ...on, onlyVirtual: false, notServed: 0 })).toBe('no-match');
  });

  test('no card matches but "Not served" holds matches while only virtual models are served: never "no match"', () => {
    expect(modelsEmptyState({ ...on, notServedShown: 5 })).toBe('not-served');
    expect(modelsEmptyState({ ...on, notServedShown: 1 })).toBe('not-served');
    // Without the switch nothing is held back, whatever the counts say.
    expect(modelsEmptyState({ ...on, onlyVirtual: false, notServedShown: 5 })).toBe('no-match');
  });

  test('a card matches: no message, whatever "Not served" holds', () => {
    expect(modelsEmptyState({ ...on, cardsShown: 1 })).toBe('none');
    expect(modelsEmptyState({ ...on, cardsShown: 2, notServedShown: 5 })).toBe('none');
    expect(modelsEmptyState({ ...on, onlyVirtual: false, cardsShown: 3 })).toBe('none');
  });

  test('no filter narrows the list: no filter message', () => {
    expect(modelsEmptyState({ ...on, narrowed: false, cardsShown: 13, notServedShown: 28 })).toBe(
      'none'
    );
    expect(
      modelsEmptyState({ ...on, narrowed: false, onlyVirtual: false, cardsShown: 13, notServed: 0 })
    ).toBe('none');
  });

  test('"No model yet" only when no account offers anything: models held back are not "no model"', () => {
    const none = { ...on, cards: 0, cardsShown: 0, notServed: 0, notServedShown: 0 };
    expect(modelsEmptyState(none)).toBe('no-models');
    expect(modelsEmptyState({ ...none, narrowed: false, onlyVirtual: false })).toBe('no-models');
    // On, with no virtual model at all: everything is under "Not served".
    const held = { ...none, notServed: 28 };
    expect(modelsEmptyState({ ...held, narrowed: false, notServedShown: 28 })).toBe('none');
    expect(modelsEmptyState({ ...held, notServedShown: 5 })).toBe('not-served');
    expect(modelsEmptyState({ ...held, notServedShown: 0 })).toBe('no-match');
  });

  test('a read that can still add names has not answered: the list waits instead of saying "no match"', () => {
    expect(modelsEmptyState({ ...on, notServedReading: true })).toBe('reading');
    expect(modelsEmptyState({ ...on, routesReading: true })).toBe('reading');
    expect(modelsEmptyState({ ...on, onlyVirtual: false, routesReading: true })).toBe('reading');
    // What is drawn already is not held back by a read.
    expect(modelsEmptyState({ ...on, cardsShown: 1, routesReading: true })).toBe('none');
    expect(modelsEmptyState({ ...on, notServedShown: 5, routesReading: true })).toBe('not-served');
    expect(
      modelsEmptyState({ ...on, narrowed: false, cardsShown: 13, notServedReading: true })
    ).toBe('none');
    // "No model yet" waits for what the gateway holds back; without routes the page draws the
    // configuration's own names, and says at once when it has none.
    const none = { ...on, cards: 0, cardsShown: 0, notServed: 0, notServedShown: 0 };
    expect(modelsEmptyState({ ...none, notServedReading: true })).toBe('reading');
    expect(modelsEmptyState({ ...none, narrowed: false, notServedReading: true })).toBe('reading');
    expect(modelsEmptyState({ ...none, narrowed: false, routesReading: true })).toBe('no-models');
  });
});

// --- "Not served" under each view ------------------------------------------------------------------------

describe('what "Not served" lists under a filter', () => {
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

// --- the board, from the addresses Accounts links to -------------------------------------------------------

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

function renderBoard(options: {
  filter: ModelsFilter;
  answer?: ProvimuxVirtualModelsResponse | null;
  state?: AliasState;
  lists?: ProvimuxModelListsResponse;
  /** The read of what the gateway holds back as the page hands it over, in place of an answer. */
  names?: Pick<BoardNames, 'answer' | 'error'>;
  /** The routes read: not answered yet (`null`), or failed with a message. */
  routes?: null | { error: string };
}) {
  const answer = options.answer === undefined ? answerOn() : options.answer;
  const served =
    answer && answer.only_virtual_models.enabled ? routesServing(answer) : ownerRoutes();
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ModelsBody, {
        page: pageStep(INITIAL_PAGE, {
          type: 'read-answered',
          state: options.state ?? stateWith(),
        }),
        routes: options.routes === undefined ? served : null,
        routesKnown: options.routes === undefined ? true : null,
        routesError: options.routes?.error ?? null,
        routesOffsetMs: OWNER_NOW - Date.now(),
        lists: options.lists ?? ownerLists(),
        usage: ownerUsage(),
        nowMs: OWNER_NOW,
        filter: options.filter,
        onFilter: noop,
        edit: noop,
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

/** The "Not served" section of a drawn board, as text; null when it is not drawn. */
const notServedOf = (html: string): string | null => {
  const from = html.indexOf('<section id="pmx-models-not-served"');
  if (from < 0) return null;
  return textOf(html.slice(from, html.indexOf('</section>', from)));
};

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
/** The filter the Models page opens with from an address Accounts links to. */
const filterOf = (address: string): ModelsFilter =>
  initialModelsFilter(new URLSearchParams(address.slice(address.indexOf('?') + 1)));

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

  test('a key with no virtual model yet: its models under Not served, each with Keep, and no "no match"', async () => {
    await i18n.changeLanguage('en');
    expect(address()).toBe('/provimux/models?account=ak-gemini-1');
    const html = renderBoard({ filter: filterOf(address()) });
    const text = textOf(html);
    expect(text).not.toContain(NO_MATCH);
    expect(text).toContain(HELD_BACK);
    expect(text).toContain(
      'The models that match are not served: Serve only virtual models is on, and none of them is a virtual model yet. They are listed under Not served, right below, each with Keep.'
    );
    // The section is unfolded under a filter, right after the line that points at it.
    const section = notServedOf(html)!;
    expect(section).toStartWith('Not served 5');
    for (const model of GEMINI) {
      expect(section).toContain(model);
      expect(html).toContain(`aria-label="Keep ${model}"`);
    }
    expect(section).not.toContain('Show the 5 names');
    expect(html.indexOf(HELD_BACK)).toBeLessThan(html.indexOf('id="pmx-models-not-served"'));
    // No card is drawn, so nothing stands between the line and the section.
    expect(text).not.toContain('Virtual models 0');
  });

  test('the switch off: the same address draws the key’s models as cards, with no message', async () => {
    await i18n.changeLanguage('en');
    const off = readVirtualModels(ownerFixture('virtual-models'));
    const html = renderBoard({ filter: filterOf(address()), answer: off });
    const text = textOf(html);
    expect(text).not.toContain(NO_MATCH);
    expect(text).not.toContain(HELD_BACK);
    expect(notServedOf(html)).toBeNull();
    for (const model of GEMINI) expect(text).toContain(model);
  });

  test('a key that answers a virtual model: the card, the rest under Not served, and no message', async () => {
    await i18n.changeLanguage('en');
    const html = renderBoard({ filter: filterOf(modelsAddressOf(keyAccountOf('claude'), true)) });
    const text = textOf(html);
    expect(text).not.toContain(NO_MATCH);
    expect(text).not.toContain(HELD_BACK);
    expect(text).toMatch(/Virtual models [1-9]/);
    expect(notServedOf(html)).toStartWith('Not served 1');
    expect(notServedOf(html)).toContain('claude-sonnet-5-5');
  });

  test('a filter nothing answers, served or not: "no match", and no empty Not served', async () => {
    await i18n.changeLanguage('en');
    const html = renderBoard({
      filter: { ...filterOf(address()), query: 'no-such-model-anywhere' },
    });
    const text = textOf(html);
    expect(text).toContain(NO_MATCH);
    expect(text).not.toContain(HELD_BACK);
    expect(notServedOf(html)).toBeNull();
  });

  test('a view Not served cannot answer hides it, and says "no match" instead of pointing at it', async () => {
    await i18n.changeLanguage('en');
    const html = renderBoard({ filter: { ...filterOf(address()), view: 'cooling' } });
    const text = textOf(html);
    expect(text).toContain(NO_MATCH);
    expect(text).not.toContain(HELD_BACK);
    expect(notServedOf(html)).toBeNull();
  });

  test('while a read that can add names has not answered, the list waits: no "no match" on the way in', async () => {
    await i18n.changeLanguage('en');
    const WAITING = /<div[^>]*aria-busy="true"[^>]*aria-label="Loading…"/;
    // The configuration answered first; what the gateway holds back is still being read.
    const pending = renderBoard({
      filter: filterOf(address()),
      names: { answer: null, error: null },
    });
    expect(textOf(pending)).not.toContain(NO_MATCH);
    expect(textOf(pending)).not.toContain(HELD_BACK);
    expect(pending).toMatch(WAITING);
    // That read failed: the page says so, and the filter's answer stands.
    const failed = renderBoard({
      filter: filterOf(address()),
      names: { answer: null, error: 'timeout' },
    });
    expect(textOf(failed)).toContain(NO_MATCH);
    expect(failed).not.toMatch(WAITING);
    // The switch off and the routes not answered yet: the key's cards are still to come.
    const off = readVirtualModels(ownerFixture('virtual-models'));
    const early = renderBoard({ filter: filterOf(address()), answer: off, routes: null });
    expect(textOf(early)).not.toContain(NO_MATCH);
    expect(early).toMatch(WAITING);
    const lost = renderBoard({
      filter: filterOf(address()),
      answer: off,
      routes: { error: 'timeout' },
    });
    expect(textOf(lost)).toContain(NO_MATCH);
    expect(lost).not.toMatch(WAITING);
    // Answered: the rows, and nothing waiting.
    expect(renderBoard({ filter: filterOf(address()) })).not.toMatch(WAITING);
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
    const whole = renderBoard({ filter: EMPTY_MODELS_FILTER, answer, state });
    expect(textOf(whole)).not.toContain('No model yet');
    expect(textOf(whole)).toContain('Virtual models 0');
    expect(textOf(whole)).toContain('No virtual model yet.');
    expect(notServedOf(whole)).toStartWith('Not served 28');
    // The key's link lands on its models here too.
    const linked = renderBoard({ filter: filterOf(address()), answer, state });
    expect(textOf(linked)).not.toContain('No model yet');
    expect(textOf(linked)).not.toContain(NO_MATCH);
    expect(textOf(linked)).toContain(HELD_BACK);
    expect(notServedOf(linked)).toStartWith('Not served 5');
    // An install with no account at all still says so.
    const empty = renderBoard({
      filter: EMPTY_MODELS_FILTER,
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

  test('the learned model it holds back is listed under Not served; the model its settings name is not', async () => {
    await i18n.changeLanguage('en');
    expect(address()).toBe('/provimux/models?account=ak-anthropic-1&view=learned');
    expect(filterOf(address())).toEqual({
      query: '',
      provider: 'account:ak-anthropic-1',
      view: 'learned',
    });
    const html = renderBoard({ filter: filterOf(address()), answer: answer(), lists: lists() });
    const text = textOf(html);
    expect(text).not.toContain(NO_MATCH);
    expect(text).toContain(HELD_BACK);
    const section = notServedOf(html)!;
    expect(section).toStartWith('Not served 1');
    expect(section).toContain(LEARNED);
    expect(section).not.toContain('claude-sonnet-5-5');
    expect(html).toContain(`aria-label="Keep ${LEARNED}"`);
    // Without the view, the same key lists both.
    const all = notServedOf(
      renderBoard({
        filter: { ...filterOf(address()), view: 'all' },
        answer: answer(),
        lists: lists(),
      })
    )!;
    expect(all).toStartWith('Not served 2');
    expect(all).toContain('claude-sonnet-5-5');
  });

  test('a key that learned nothing: "no match", and Not served stays hidden', async () => {
    await i18n.changeLanguage('en');
    // The owner's lists carry no key rows: nothing is learned.
    const html = renderBoard({ filter: filterOf(address()), answer: answer() });
    const text = textOf(html);
    expect(text).toContain(NO_MATCH);
    expect(text).not.toContain(HELD_BACK);
    expect(notServedOf(html)).toBeNull();
  });
});

describe('the line in seven languages', () => {
  test('each names its own "Not served" section and its own Keep', () => {
    type Strings = Record<string, string>;
    const blocks: Array<[string, Strings]> = [
      [
        'en',
        (i18n.getResourceBundle('en', 'translation').provimux as Doc)
          .only_virtual_models as Strings,
      ],
      ...Object.entries(PROVIMUX_TRANSLATIONS).map(([language, own]): [string, Strings] => [
        language,
        ((own as Doc).provimux as Doc).only_virtual_models as Strings,
      ]),
    ];
    expect(blocks.map(([language]) => language).sort()).toEqual(
      ['en', 'ko', 'ru', 'tr', 'vi', 'zh-CN', 'zh-TW'].sort()
    );
    for (const [language, strings] of blocks) {
      const text = strings.filter_not_served_text;
      expect({ language, title: strings.filter_not_served_title.trim() !== '' }).toEqual({
        language,
        title: true,
      });
      expect({ language, section: text.includes(strings.section_not_served) }).toEqual({
        language,
        section: true,
      });
      expect({ language, keep: text.includes(strings.keep) }).toEqual({ language, keep: true });
      expect({ language, title: text.includes(strings.title) }).toEqual({ language, title: true });
    }
  });
});
