/**
 * Accounts, "What it serves": how many models an account offers and whether they are served now, counted from
 * the gateway's answers the way Models counts its rows under "Served by" that account, and said in a sentence
 * or two with the one link to Models.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../../src/i18n/index';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFilesResponse } from '@/types/authFile';
import { readModelRoutes } from '@/provimux/api/normalize';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type { ProvimuxVirtualModelsResponse } from '@/provimux/api/types';
import { buildAccounts, type Account } from '@/provimux/pages/accounts/accounts';
import { accountServes, type AccountServes } from '@/provimux/pages/accounts/accountServes';
import { modelsAddressOf } from '@/provimux/pages/accounts/links';
import { WhatItServes } from '@/provimux/pages/accounts/WhatItServes';
import { draftEntries, startDraft } from '@/provimux/pages/aliases/draft';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasState } from '@/provimux/pages/aliases/types';
import { explicitViewOf } from '@/provimux/pages/models/address';
import { buildNames } from '@/provimux/pages/models/catalogBuild';
import { EMPTY_MODELS_FILTER } from '@/provimux/pages/models/catalogFilter';
import { learnedNamesOf } from '@/provimux/pages/models/notServedFilter';
import { copyKeysOf, othersOf } from '@/provimux/pages/models/onlyVirtualModelsAnswer';
import {
  readSetting,
  setNamesOf,
  virtualModelKeys,
} from '@/provimux/pages/models/onlyVirtualModelsSetting';
import { viewRows } from '@/provimux/pages/models/viewRows';
import { createSheetDom } from './support/sheetDom';
import {
  OWNER_NOW,
  ownerFixture,
  ownerLists,
  ownerRoutes,
  ownerState,
  ownerUsage,
  textOf,
} from './support/models';

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

type Doc = Record<string, unknown>;
interface RawAccount {
  auth_index: string;
  provider: string;
  kind: string;
  priority: number;
  host: string | null;
  login: { name: string | null; email: string | null; label: string | null };
}
interface RawAnswer {
  only_virtual_models: Doc;
  virtual_models: Array<{ name: string; set_by: string[]; accounts: number; copies: unknown[] }>;
  others: Array<{ name: string; accounts: RawAccount[] }>;
}
interface RawRoutes {
  models: Array<{ id: string; routes: Array<Doc & { auth_index: string }> }>;
}

const credentials = () =>
  normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files;
/** The owner's configuration with a change, read as the pages read it. */
const stateWith = (change?: (config: Doc) => void): AliasState => {
  const config = structuredClone(ownerFixture('config')) as Doc;
  change?.(config);
  return { ...readAliasState(config, credentials()), etag: '"owner-1"' };
};
/** The gateway's answer; with the switch on when asked. */
const answerOf = (
  on: boolean,
  change?: (raw: RawAnswer) => void
): ProvimuxVirtualModelsResponse => {
  const raw = structuredClone(ownerFixture('virtual-models')) as RawAnswer;
  if (on) raw.only_virtual_models = { enabled: true, applies: true, not_applied: null };
  change?.(raw);
  return readVirtualModels(raw);
};
/** The routes the gateway reports: all of them, or with the switch on only what it serves. */
const routesOf = (
  answer: ProvimuxVirtualModelsResponse,
  on: boolean,
  change?: (raw: RawRoutes) => void
) => {
  const raw = structuredClone(ownerFixture('model-routes')) as RawRoutes;
  change?.(raw);
  if (!on) return readModelRoutes(raw);
  const served = new Set(answer.virtual_models.map((model) => model.name.toLowerCase()));
  return readModelRoutes({
    ...raw,
    models: raw.models.filter((model) => served.has(model.id.toLowerCase())),
  });
};
const accountsOf = (state: AliasState, routes = ownerRoutes()): Account[] =>
  buildAccounts({
    config: state,
    files: credentials(),
    routes,
    nowMs: OWNER_NOW,
    serverNowMs: OWNER_NOW,
  });

/** How many rows Models lists under "Served by" one account, in each of its two lists. */
function modelsRows(
  account: Account,
  on: boolean,
  state: AliasState,
  answer: ProvimuxVirtualModelsResponse,
  routes: ReturnType<typeof routesOf>
) {
  const draft = startDraft(state);
  const setting = readSetting(state.document);
  const entries = draftEntries(draft);
  const { shown } = viewRows({
    items: buildNames({
      draft,
      routes,
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      setNames: setNamesOf(answer, setting),
    }),
    onlyVirtual: on,
    alsoServed: copyKeysOf(answer),
    levelKeys: new Set(),
    others: othersOf(answer, virtualModelKeys(answer, setting), ownerUsage()),
    filter: { ...EMPTY_MODELS_FILTER, provider: `account:${account.authIndexes[0]}` },
    entries,
    learned: learnedNamesOf(ownerLists(), entries),
  });
  return shown;
}

// --- a key just added: 48 models listed by its service, none in its settings ---------------------------------

const NEW_KEY = 'ak-google-new';
const LISTED = Array.from({ length: 48 }, (_, n) => `gemini-new-${String(n + 1).padStart(2, '0')}`);
const newKeyAccount = (): RawAccount => ({
  auth_index: NEW_KEY,
  provider: 'gemini',
  kind: 'apikey',
  priority: 0,
  host: 'generativelanguage.googleapis.com',
  login: { name: null, email: null, label: 'gemini-apikey' },
});
/** The gateway's answer with the new key's 48 models; `kept` of them kept under their own names. */
const newKeyAnswer = (on: boolean, kept: readonly string[] = []) =>
  answerOf(on, (raw) => {
    for (const name of LISTED) {
      if (kept.includes(name)) {
        raw.virtual_models.push({ name, set_by: ['keep'], accounts: 1, copies: [] });
      } else raw.others.push({ name, accounts: [newKeyAccount()] });
    }
  });
/** The routes with the new key's models: every one while all are served, only the kept ones otherwise. */
const newKeyRoutes = (answer: ProvimuxVirtualModelsResponse, on: boolean) =>
  routesOf(answer, on, (raw) => {
    for (const id of LISTED) {
      raw.models.push({
        id,
        routes: [{ ...newKeyAccount(), limits: {}, reasoning: null, recorded_cooldown: null }],
      });
    }
  });
const newKeyServes = (on: boolean, kept: readonly string[] = []) => {
  const answer = newKeyAnswer(on, kept);
  return accountServes({
    authIndexes: [NEW_KEY],
    answer,
    routes: newKeyRoutes(answer, on),
    document: ownerState().document,
  });
};

describe('the counts', () => {
  test('are the rows Models lists under "Served by" the account: every account, the switch on and off', () => {
    const state = ownerState();
    const seen: string[] = [];
    for (const on of [false, true]) {
      const answer = answerOf(on);
      const routes = routesOf(answer, on);
      for (const account of accountsOf(state)) {
        const counted = accountServes({
          authIndexes: account.authIndexes,
          answer,
          routes,
          document: state.document,
        });
        const listed = modelsRows(account, on, state, answer, routes);
        expect({ account: account.id, on, counted }).toEqual({
          account: account.id,
          on,
          counted: { onlyVirtual: on, provider: listed.provider, virtual: listed.virtual },
        });
        seen.push(`${on ? 'on' : 'off'} ${account.kind} ${account.authIndexes[0]}`);
      }
    }
    // A login, a key and an OpenAI-compatible entry are among them, each in both states.
    for (const index of ['sub li-claude-1', 'api ak-gemini-1', 'api ak-openrouter-1']) {
      expect(seen).toContain(`on ${index}`);
      expect(seen).toContain(`off ${index}`);
    }
  });

  test('the owner’s accounts, in numbers', () => {
    const state = ownerState();
    const of = (index: string, on: boolean) => {
      const answer = answerOf(on);
      return accountServes({
        authIndexes: [index],
        answer,
        routes: routesOf(answer, on),
        document: state.document,
      });
    };
    // The Gemini key: five models, none a virtual model.
    expect(of('ak-gemini-1', true)).toEqual({ onlyVirtual: true, provider: 5, virtual: 0 });
    expect(of('ak-gemini-1', false)).toEqual({ onlyVirtual: false, provider: 5, virtual: 0 });
    // The Claude subscription answers three virtual models and offers six more models.
    expect(of('li-claude-1', true)).toEqual({ onlyVirtual: true, provider: 6, virtual: 3 });
    expect(of('li-claude-1', false)).toEqual({ onlyVirtual: false, provider: 6, virtual: 3 });
    // OpenRouter serves only names the owner set: nothing of it is held back.
    expect(of('ak-openrouter-1', true)).toEqual({ onlyVirtual: true, provider: 0, virtual: 7 });
  });

  test('an OpenAI-compatible entry with two keys is one account: a model only its second key offers counts', () => {
    const state = stateWith((config) => {
      const entries = (config['api-keys'] as Doc)['openai-compatibility'] as Array<{
        keys: Doc[];
      }>;
      entries[0].keys.push({
        'api-key': 'fixture-key-openrouter-2',
        auth_index: 'ak-openrouter-2',
      });
    });
    const answer = answerOf(true, (raw) => {
      raw.others.push({
        name: 'mistral-next',
        accounts: [
          {
            auth_index: 'ak-openrouter-2',
            provider: 'openrouter',
            kind: 'apikey',
            priority: 0,
            host: 'openrouter.ai',
            login: { name: null, email: null, label: 'openrouter' },
          },
        ],
      });
    });
    const routes = routesOf(answer, true);
    const openrouter = accountsOf(state, routes).find((account) =>
      account.authIndexes.includes('ak-openrouter-1')
    )!;
    expect(openrouter.authIndexes).toEqual(['ak-openrouter-1', 'ak-openrouter-2']);
    const counted = accountServes({
      authIndexes: openrouter.authIndexes,
      answer,
      routes,
      document: state.document,
    });
    expect(counted).toEqual({ onlyVirtual: true, provider: 1, virtual: 7 });
    // Models, opened on the entry's first key, lists the same.
    const listed = modelsRows(openrouter, true, state, answer, routes);
    expect([listed.provider, listed.virtual]).toEqual([1, 7]);
  });

  test('a key just added: 48 listed and none served while the switch is on; all 48 served while it is off', () => {
    expect(newKeyServes(true)).toEqual({ onlyVirtual: true, provider: 48, virtual: 0 });
    expect(newKeyServes(false)).toEqual({ onlyVirtual: false, provider: 48, virtual: 0 });
    // Three of them kept under their own names: virtual models now, served; the other 45 still held back.
    const kept = LISTED.slice(0, 3);
    expect(newKeyServes(true, kept)).toEqual({ onlyVirtual: true, provider: 45, virtual: 3 });
    expect(newKeyServes(false, kept)).toEqual({ onlyVirtual: false, provider: 45, virtual: 3 });
  });

  test('a switch that does not apply (Home) holds nothing back', () => {
    const answer = answerOf(false, (raw) => {
      raw.only_virtual_models = { enabled: true, applies: false, not_applied: 'home' };
    });
    expect(
      accountServes({
        authIndexes: ['ak-gemini-1'],
        answer,
        routes: routesOf(answer, false),
        document: ownerState().document,
      })
    ).toEqual({ onlyVirtual: false, provider: 5, virtual: 0 });
  });

  test('not known is never zero: no answer (an older gateway, a read not answered or failed), no routes, no index', () => {
    const answer = answerOf(true);
    const routes = routesOf(answer, true);
    const document = ownerState().document;
    expect(
      accountServes({ authIndexes: ['ak-gemini-1'], answer: null, routes, document })
    ).toBeNull();
    expect(
      accountServes({ authIndexes: ['ak-gemini-1'], answer, routes: null, document })
    ).toBeNull();
    expect(accountServes({ authIndexes: [], answer, routes, document })).toBeNull();
    // An account the answers do not name is known to serve nothing.
    expect(accountServes({ authIndexes: ['ak-unknown'], answer, routes, document })).toEqual({
      onlyVirtual: true,
      provider: 0,
      virtual: 0,
    });
  });
});

// --- the sheet's words --------------------------------------------------------------------------------------

const gemini = () =>
  accountsOf(ownerState()).find((account) => account.authIndexes[0] === 'ak-gemini-1')!;

function words(serves: AccountServes | null, listedBy: string | null = null) {
  const html = renderToStaticMarkup(
    createElement(WhatItServes, {
      account: gemini(),
      serves,
      listedBy,
      onShowModels: () => undefined,
    })
  );
  return {
    said: textOf(/<p[^>]*data-tone="[^"]*"[^>]*>.*?<\/p>/s.exec(html)?.[0] ?? '') || null,
    tone: /<p[^>]*data-tone="([^"]*)"/.exec(html)?.[1] ?? null,
    link: textOf(/<button\b.*?<\/button>/s.exec(html)![0]).replace(/ →$/, ''),
    hint: textOf(html.slice(html.lastIndexOf('<p'))),
    buttons: (html.match(/<button\b/g) ?? []).length,
  };
}

const CHOOSE = {
  link: 'Choose which to serve on Models',
  hint: "Opens Provider models with only this account's models. Keep the ones your tools call by their own name, or put them behind a virtual model.",
  buttons: 1,
};
const SEE = {
  link: 'See its models',
  hint: 'Opens Models with only the models this account serves.',
  buttons: 1,
};

describe('"What it serves" in the sheet', () => {
  test('a key just added, the switch on: "Google listed 48 models. None is served yet", and the link says what to do', async () => {
    await i18n.changeLanguage('en');
    expect(words(newKeyServes(true), 'Google')).toEqual({
      said: 'Google listed 48 models. None is served yet: Serve only virtual models is on.',
      tone: 'held',
      ...CHOOSE,
    });
    // An account whose models are not, or not only, its service's list.
    expect(words(newKeyServes(true)).said).toBe(
      'This account offers 48 models. None is served yet: Serve only virtual models is on.'
    );
    expect(words({ onlyVirtual: true, provider: 1, virtual: 0 }, 'Google').said).toBe(
      'Google listed 1 model. None is served yet: Serve only virtual models is on.'
    );
  });

  test('the switch off: all of them are served, and the link only shows them', async () => {
    await i18n.changeLanguage('en');
    expect(words(newKeyServes(false), 'Google')).toEqual({
      said: 'Google listed 48 models. All of them are served.',
      tone: 'served',
      ...SEE,
    });
    expect(words({ onlyVirtual: false, provider: 1, virtual: 0 }).said).toBe(
      'This account offers 1 model. It is served.'
    );
  });

  test('an account that answers virtual models never reads "none is served"', async () => {
    await i18n.changeLanguage('en');
    // Three kept, 45 held back: there is still something to choose.
    expect(words(newKeyServes(true, LISTED.slice(0, 3)), 'Google')).toEqual({
      said: '3 virtual models use this account. 45 more of its models are not served: Serve only virtual models is on.',
      tone: 'held',
      ...CHOOSE,
    });
    expect(words({ onlyVirtual: true, provider: 1, virtual: 1 }).said).toBe(
      '1 virtual model uses this account. 1 more of its models is not served: Serve only virtual models is on.'
    );
    // Nothing of it is held back: nothing to choose.
    expect(words({ onlyVirtual: true, provider: 0, virtual: 7 })).toEqual({
      said: '7 virtual models use this account.',
      tone: 'served',
      ...SEE,
    });
    expect(words({ onlyVirtual: false, provider: 6, virtual: 4 })).toEqual({
      said: '4 virtual models use this account. 6 more are served under their own names.',
      tone: 'served',
      ...SEE,
    });
    expect(words({ onlyVirtual: false, provider: 1, virtual: 4 }).said).toBe(
      '4 virtual models use this account. 1 more is served under its own name.'
    );
  });

  test('an account that serves nothing says so, in either state', async () => {
    await i18n.changeLanguage('en');
    for (const onlyVirtual of [true, false]) {
      expect(words({ onlyVirtual, provider: 0, virtual: 0 })).toEqual({
        said: 'No model of this account is served now.',
        tone: 'none',
        ...SEE,
      });
    }
  });

  test('not known (an older gateway answers 404, or the read has not answered): no number, the link as before', async () => {
    await i18n.changeLanguage('en');
    expect(words(null, 'Google')).toEqual({ said: null, tone: null, ...SEE });
  });

  test('pressed: the link opens Provider models while models are held back, and names no view otherwise', async () => {
    await i18n.changeLanguage('en');
    const dom = createSheetDom();
    try {
      const pressed: Array<[string, string | undefined]> = [];
      const press = async (serves: AccountServes | null) => {
        dom.render(
          createElement(WhatItServes, {
            account: gemini(),
            serves,
            listedBy: null,
            onShowModels: (account: Account, tab?: 'provider') => {
              pressed.push([modelsAddressOf(account, true, undefined, tab), tab]);
            },
          })
        );
        await dom.click(dom.find('the link', (node) => node.tagName === 'BUTTON'));
      };
      await press(newKeyServes(true));
      await press(newKeyServes(false));
      await press(null);
      expect(pressed).toEqual([
        ['/provimux/models?account=ak-gemini-1&tab=provider', 'provider'],
        ['/provimux/models?account=ak-gemini-1', undefined],
        ['/provimux/models?account=ak-gemini-1', undefined],
      ]);
      // The view the address names is the one Models opens on, whatever else it would land on.
      expect(explicitViewOf(new URLSearchParams('account=ak-gemini-1&tab=provider'))).toBe(
        'provider'
      );
    } finally {
      dom.teardown();
    }
  });
});

describe('the page', () => {
  const source = (file: string) =>
    readFileSync(new URL(`../../src/provimux/pages/accounts/${file}`, import.meta.url), 'utf8');

  test('reads /provimux/virtual-models once, reads it again with its refresh and after a write, and hands it to the sheet', () => {
    const page = source('AccountsPage.tsx');
    expect(page.match(/useProvimuxResource\('virtualModels'/g)).toHaveLength(1);
    expect(page).toContain('virtualModels.load()');
    expect(page).toContain('served: virtualModels');
    expect(page).toContain('virtualModels={virtualModels.data}');
    expect(source('useAccountWrites.ts')).toContain('served.load()');
    // The sheet counts with it and draws the one panel.
    const sheet = source('AccountSheet.tsx');
    expect(sheet).toContain('answer: props.virtualModels ?? null');
    expect(sheet.match(/<WhatItServes\b/g)).toHaveLength(1);
    expect(sheet).not.toContain('provimux.accounts.sheet.models_link');
  });
});
