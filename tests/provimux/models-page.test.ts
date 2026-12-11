// The Models page (design models-page.md): one list of every name a client can send, with its routes in the
// order they are tried, built from the configuration's draft and Provimux's endpoints; the edits it makes, all
// through the Aliases data layer; its redirects, its menu item and its settings cards.
import { afterAll, describe, expect, test } from 'bun:test';
import { createElement, useState } from 'react';
import { flushSync } from 'react-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, matchRoutes } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFilesResponse } from '@/types/authFile';
import { readModelLists, readModelRoutes } from '@/provimux/api/normalize';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type { ProvimuxOtherModel, ProvimuxVirtualModelsResponse } from '@/provimux/api/types';
import { buildNames } from '@/provimux/pages/models/catalogBuild';
import { startDraft } from '@/provimux/pages/aliases/draft';
import {
  INITIAL_PAGE,
  changeCount,
  pageStep,
  type PageState,
} from '@/provimux/pages/aliases/pageLogic';
import { planCommit, planWrites } from '@/provimux/pages/aliases/plan';
import { setKeyPriority, storedPriority } from '@/provimux/pages/aliases/priority';
import { familyGroups, readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasDraft, AliasState, KeyEntry } from '@/provimux/pages/aliases/types';
import {
  addToName,
  candidatesFor,
  listlessKeys,
  removable,
  removeName,
  renameName,
  type Candidate,
} from '@/provimux/pages/models/catalogEdits';
import {
  EMPTY_MODELS_FILTER,
  initialModelsFilter,
  matches,
  sections,
  summarizeNames,
  type ModelsFilter,
} from '@/provimux/pages/models/catalogFilter';
import { detailsByLogin, loginsToDetail } from '@/provimux/pages/models/catalogReads';
import { ModelsBoard, type BoardNames } from '@/provimux/pages/models/ModelsBoard';
import { ModelsBody } from '@/provimux/pages/models/ModelsBody';
import { ModelsPage } from '@/provimux/pages/models/ModelsPage';
import { modelsAddressFor } from '@/provimux/pages/models/address';
import { ModelsRedirect } from '@/provimux/pages/models/ModelsRedirect';
import { ModelsSettings } from '@/provimux/pages/models/ModelsSettings';
import { NameDetails } from '@/provimux/pages/models/NameCardParts';
import type { DevinCooling } from '@/provimux/pages/modelRoutes/useDevinCooling';
import { PROVIMUX_PAGES } from '@/provimux/nav';
import { PROVIMUX_ROUTES } from '@/provimux/routes';
import { buildModelRulesPath } from '@/features/authFiles/modelRules/useModelRulesRoute';
import { createMiniDom, type FakeNode } from './support/miniDom';
import {
  OWNER_NOW,
  nameOf,
  ownerFixture,
  ownerLists,
  ownerNames,
  ownerRoutes,
  ownerState,
  renderCard,
  textOf,
} from './support/models';

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

const keys = (items: { key: string }[]) => items.map((item) => item.key);
const candidate = (draft: ReturnType<typeof startDraft>, target: string, key: string): Candidate =>
  candidatesFor(draft, ownerRoutes(), target).find((c) => c.key === key)!;

describe('the list', () => {
  test('every name the proxy serves: virtual models first, then the ones used in 30 days, then the rest', () => {
    const items = ownerNames();
    const parts = sections(items);
    expect(items).toHaveLength(41);
    // Virtual models: the aliases of the configuration, most used first, then by name.
    expect(keys(parts.virtual)).toEqual([
      'opus',
      'claude-opus-5-5',
      'terra',
      'sonnet',
      'haiku',
      'swe',
      'deepseek',
      'codex',
      'glm',
      'gpt-6.1-terra',
      'grok',
      'kimi',
      'qwen-coder',
    ]);
    // Then the models used under their own names, most used first.
    expect(keys(parts.used)).toEqual([
      'claude-haiku-5-5',
      'gpt-6.1-codex',
      'gemini-3-flash',
      'gpt-6.2-sol',
      'swe-2-flash',
    ]);
    expect(parts.rest).toHaveLength(23);
    expect(summarizeNames(items)).toMatchObject({
      names: 41,
      virtual: 13,
      several: 4,
      cooling: 2,
      problems: 1,
    });
    expect(nameOf(items, 'opus').requests).toBe(1840);
  });

  test('a virtual model with several accounts: its routes in the order they are tried, what each sends, its priority and cooldown', () => {
    const opus = nameOf(ownerNames(), 'claude-opus-5-5');
    expect(
      opus.lines.map((l) => [l.rank, l.sharesRank, l.access, l.provider, l.upstream, l.priority])
    ).toEqual([
      [1, false, 'sub', 'claude', 'claude-opus-5-5', 10],
      [2, false, 'sub', 'devin', 'devin/claude-opus-5-5', 5],
      [3, true, 'api', 'claude', 'claude-opus-5-5', 0],
      [3, true, 'api', 'openai-compatible-openrouter', 'anthropic/claude-opus-5.5', 0],
    ]);
    // The Claude login serves it as a built-in model: no row of the configuration is behind it.
    expect(opus.lines.map((l) => l.rowId)).toEqual([
      null,
      'login/devin#0',
      'claude/0/0#0',
      'openai-compatibility/0/g#0',
    ]);
    expect(opus.lines[1].cooldown).toMatchObject({ reason: 'quota', http_status: 429 });
    expect(opus.lines.map((l) => l.list?.source ?? null)).toEqual(['live', 'live', null, null]);
    expect(opus).toMatchObject({ virtual: true, accounts: 4, problems: [], edited: false });
  });

  test('a row Provimux ignores is a problem, in one plain sentence', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const sonnet = nameOf(ownerNames(draft), 'sonnet');
    expect(sonnet.problems).toEqual(['ignored']);
    expect(sonnet.accounts).toBe(1);
    const ignored = sonnet.lines.find((line) => line.issue === 'duplicate')!;
    expect(ignored).toMatchObject({ upstream: 'claude-sonnet-4-5', rank: null, state: 'idle' });
    const text = textOf(renderCard(sonnet, draft));
    expect(text).toContain('Needs a look');
    expect(text).toContain(
      'Provimux ignores this route: your Claude subscription already uses this name for another model.'
    );
  });

  test('without Provimux’s endpoints: the configuration’s names only, and no order that is not known', () => {
    const items = ownerNames(startDraft(ownerState()), null, null);
    // A login's built-in models are not in the configuration: only names a row gives are listed.
    expect(items.some((item) => item.key === 'claude-haiku-5-5')).toBe(false);
    const opus = nameOf(items, 'claude-opus-5-5');
    // The Devin login's priority is in its file, which the page does not read: no order for the name.
    expect(opus.lines.map((l) => [l.provider, l.rank, l.priority])).toEqual([
      ['claude', null, 0],
      ['openai-compatible-openrouter', null, 0],
      ['devin', null, null],
    ]);
    // Without what the proxy serves, the configuration's rows are all there is to count.
    expect(opus.accounts).toBe(3);
    // A name only API keys serve: their priorities are in the configuration, so its order is known.
    expect(nameOf(items, 'deepseek').lines[0]).toMatchObject({ rank: 1, priority: 0 });
    expect(nameOf(items, 'opus').requests).toBeNull();
  });
});

// The owner: "20 on several routes is not correct, for example devin/claude-opus-5-5 is on the same route as
// claude-opus-5-5 or openrouter claude-opus-5.5". The count is of the accounts one name is sent to.
describe('how many accounts a name is sent to', () => {
  interface Key {
    'api-key': string;
    auth_index: string;
    'excluded-models'?: string[];
  }
  interface Config {
    'api-keys': {
      claude: Array<{ keys: Key[] }>;
      'openai-compatibility': Array<{
        keys: Key[];
        models: Array<{ name: string; alias: string }>;
      }>;
    };
  }
  interface Routes {
    models: Array<{ id: string; routes: Array<{ auth_index: string; login: object }> }>;
  }
  const credentials = () =>
    normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files;
  const stateWith = (change: (config: Config) => void): AliasState => {
    const config = structuredClone(ownerFixture('config')) as Config;
    change(config);
    return { ...readAliasState(config, credentials()), etag: '"owner-1"' };
  };
  const routesWith = (change: (routes: Routes) => void) => {
    const routes = structuredClone(ownerFixture('model-routes')) as Routes;
    change(routes);
    return readModelRoutes(routes);
  };
  const several = (items: ReturnType<typeof ownerNames>, draft: ReturnType<typeof startDraft>) =>
    keys(
      items.filter((item) =>
        matches(item, { ...EMPTY_MODELS_FILTER, view: 'several' }, draft.base.entries)
      )
    ).sort();

  test('a name and the same model under other names: each counts its own accounts', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const items = ownerNames(draft);
    // Devin's own name for the model is a name of its own, with one account: Devin's.
    expect(nameOf(items, 'devin/claude-opus-5-5').accounts).toBe(1);
    expect(nameOf(items, 'claude-opus-5-5').accounts).toBe(4);
    expect(several(items, draft)).toEqual(
      ['claude-opus-5-5', 'claude-sonnet-5-5', 'gpt-6.1-terra', 'kimi'].sort()
    );
    const card = textOf(renderCard(nameOf(items, 'claude-opus-5-5'), draft));
    expect(card).toContain('4 accounts');
    expect(card).not.toMatch(/\d+ routes?\b/);
    expect(textOf(renderCard(nameOf(items, 'deepseek'), draft))).toContain('1 account');
  });

  test('each account once, as Accounts counts them: every login; an OpenAI-compatible entry with all its keys', () => {
    const state = stateWith((config) => {
      config['api-keys']['openai-compatibility'][0].keys.push({
        'api-key': 'fixture-key-openrouter-2',
        auth_index: 'ak-openrouter-2',
      });
    });
    const routes = routesWith((answer) => {
      for (const model of answer.models) {
        const openrouter = model.routes.find((route) => route.auth_index === 'ak-openrouter-1');
        if (openrouter) model.routes.push({ ...openrouter, auth_index: 'ak-openrouter-2' });
        if (model.id !== 'claude-opus-5-5') continue;
        const claude = model.routes.find((route) => route.auth_index === 'li-claude-1')!;
        model.routes.push({
          ...claude,
          auth_index: 'li-claude-2',
          login: { name: 'claude-home.json', email: 'home@example.com', label: 'home@example.com' },
        });
      }
    });
    const draft = startDraft(state);
    const items = ownerNames(draft, routes);
    const opus = nameOf(items, 'claude-opus-5-5');
    // Two Claude logins, Devin, the Claude key, and OpenRouter with its two keys.
    expect(opus.lines).toHaveLength(6);
    expect(opus.accounts).toBe(5);
    // A name only OpenRouter serves is one account, whatever its number of keys.
    expect(nameOf(items, 'deepseek').lines).toHaveLength(2);
    expect(nameOf(items, 'deepseek').accounts).toBe(1);
    expect(several(items, draft)).not.toContain('deepseek');
  });

  test('two models under one name in one OpenAI-compatible entry are one account', () => {
    const state = stateWith((config) => {
      config['api-keys']['openai-compatibility'][0].models.push({
        name: 'deepseek/deepseek-v4-pro',
        alias: 'deepseek',
      });
    });
    const draft = startDraft(state);
    const deepseek = nameOf(ownerNames(draft), 'deepseek');
    expect(deepseek.lines.map((line) => line.upstream)).toEqual([
      'deepseek/deepseek-v4',
      'deepseek/deepseek-v4-pro',
    ]);
    expect(deepseek.accounts).toBe(1);
  });

  test('a row Provimux does not serve now, or a key turned off, is not an account', async () => {
    await i18n.changeLanguage('en');
    // The Claude key's row for claude-sonnet-5-5 stays, but the proxy no longer serves it there (excluded).
    const routes = routesWith((answer) => {
      const sonnet = answer.models.find((model) => model.id === 'claude-sonnet-5-5')!;
      sonnet.routes = sonnet.routes.filter((route) => route.auth_index !== 'ak-anthropic-1');
    });
    const draft = startDraft(ownerState());
    const items = ownerNames(draft, routes);
    const sonnet = nameOf(items, 'claude-sonnet-5-5');
    expect(sonnet.lines.map((line) => [line.access, line.state])).toEqual([
      ['sub', 'live'],
      ['api', 'idle'],
    ]);
    expect(sonnet.accounts).toBe(1);
    const card = textOf(renderCard(sonnet, draft, routes));
    expect(card).toContain('1 account');
    expect(card).toContain("Provimux doesn't serve this route now");
    expect(several(items, draft)).not.toContain('claude-sonnet-5-5');

    // The Claude key turned off: none of its models counts it, even where the proxy says nothing.
    const off = startDraft(
      stateWith((config) => {
        config['api-keys'].claude[0].keys[0]['excluded-models'] = ['*'];
      })
    );
    expect(nameOf(ownerNames(off), 'claude-opus-5-5').accounts).toBe(3);
    expect(nameOf(ownerNames(off, null, null), 'claude-opus-5-5').accounts).toBe(2);
  });
});

describe('where a limit comes from, said plainly (owner: “wtf is this”, “who is the provider”)', () => {
  const details = () =>
    detailsByLogin([
      readModelLists(ownerFixture('model-lists-codex')),
      readModelLists(ownerFixture('model-lists-devin')),
    ]);
  const names = () =>
    buildNames({
      draft: startDraft(ownerState()),
      routes: ownerRoutes(),
      lists: ownerLists(),
      usage: null,
      nowMs: OWNER_NOW,
      details: details(),
    });

  test('every login is asked once per list; each model with the source of each limit', () => {
    expect(loginsToDetail(ownerLists()).map((login) => login.authIndex)).toEqual([
      'li-claude-1',
      'li-codex-1',
      'li-devin-1',
    ]);
    expect(details()['li-codex-1']['gpt-6.2-sol']).toEqual({
      learned: true,
      context: 'live',
      output: null,
      reasoning: null,
    });
    expect(details()['li-devin-1']['swe-2-flash'].context).toBeNull();
  });

  test('a model only the login’s own list has: “new: request values from its list”, each value with the company named, said to be for requests sent upstream and not the model’s limits', async () => {
    await i18n.changeLanguage('en');
    const items = names();
    const sol = nameOf(items, 'gpt-6.2-sol');
    expect(sol.lines[0].estimated).toBe('new');
    expect(nameOf(items, 'terra').lines[0].estimated).toBeNull();
    const html = renderCard(sol, startDraft(ownerState()));
    expect(textOf(html)).toContain('new: request values from its list');
    expect(textOf(html)).not.toMatch(/catalog|\bL\b|\bB\b|limits estimated/);
    expect(html.replace(/&#x27;/g, "'")).toContain(
      "title=\"Codex's own list offers this model, but Provimux's built-in list doesn't have it yet. For requests sent upstream (not providers.dev, not the model's limits): Context from Codex's list; output: a default; reasoning levels: a default.\""
    );
  });

  test('no sizes on a row: a value no list states marks the route “request values: defaults”, and nothing else', async () => {
    await i18n.changeLanguage('en');
    const items = names();
    const flash = nameOf(items, 'swe-2-flash');
    expect(flash.lines[0].estimated).toBe('default');
    const html = renderCard(flash, startDraft(ownerState()));
    expect(textOf(html)).toContain('request values: defaults');
    expect(textOf(html)).not.toContain('new: request values');
    expect(textOf(html)).not.toMatch(/context|262K|\boutput\b/i);
    expect(html.replace(/&#x27;/g, "'")).toContain(
      'title="No list states some of this model\'s values, so Provimux sends its requests upstream with defaults (not providers.dev, not the model\'s limits): Context: a default; output: a default; reasoning levels: a default."'
    );
    // A model whose limits a list states says nothing about limits on its row.
    const terra = renderCard(nameOf(items, 'terra'), startDraft(ownerState()));
    expect(textOf(terra)).not.toMatch(/context|estimated|400K/i);
  });

  test('the sizes in the details are providers.dev’s, never a login’s list or the built-in list', async () => {
    await i18n.changeLanguage('en');
    const items = names();
    const details = (key: string) =>
      textOf(
        renderToStaticMarkup(createElement(NameDetails, { id: 'd', item: nameOf(items, key) }))
      );
    // The model-routes limits are the entries' (providers.dev); the login lists only shape requests sent upstream.
    expect(details('swe-2-flash')).toBe(
      'Context 262K from providers.dev Output 33K from providers.dev'
    );
    expect(details('gpt-6.2-sol')).toBe(
      'Context 400K from providers.dev Output 128K from providers.dev'
    );
    expect(details('terra')).toBe('Context 400K from providers.dev Output 128K from providers.dev');
    expect(details('deepseek')).toBe(
      'Context 262K from providers.dev Output 33K from providers.dev'
    );
    for (const key of ['swe-2-flash', 'gpt-6.2-sol', 'terra']) {
      expect(details(key)).not.toMatch(/list|default/);
    }
  });
});

describe('editing', () => {
  test('a new name: shown at once with the order its routes will be tried in, then saved in one action', () => {
    let draft = startDraft(ownerState());
    draft = addToName(draft, candidate(draft, 'fast', 'login/codex\ngpt-6.1-codex-mini'), 'fast');
    draft = addToName(draft, candidate(draft, 'fast', 'claude/0/0\nclaude-haiku-5-5'), 'fast');
    const fast = nameOf(ownerNames(draft), 'fast');
    expect(fast).toMatchObject({ virtual: true, fresh: true, edited: true, accounts: 2 });
    expect(fast.lines.map((l) => [l.state, l.rank, l.provider, l.upstream])).toEqual([
      ['new', 1, 'codex', 'gpt-6.1-codex-mini'],
      ['new', 2, 'claude', 'claude-haiku-5-5'],
    ]);
    expect(sections(ownerNames(draft)).virtual[0].key).toBe('fast');
    // The same writes as the Aliases page: the family and the login map, nothing else.
    expect(planWrites(draft).map((w) => w.path)).toEqual([
      '/config/api-keys/claude',
      '/config/oauth/model-alias',
    ]);
    const map = planWrites(draft)[1].body as Record<string, unknown[]>;
    expect(map.codex.at(-1)).toEqual({ name: 'gpt-6.1-codex-mini', alias: 'fast', fork: true });
    const claude = planWrites(draft)[0].body as Array<{ keys: Array<{ models: unknown[] }> }>;
    expect(claude[0].keys[0].models.at(-1)).toEqual({ name: 'claude-haiku-5-5', alias: 'fast' });
  });

  test('removing a name: its routes stay, marked, until the save; a key keeps the model under its own name', () => {
    const draft = removeName(startDraft(ownerState()), 'grok');
    const items = ownerNames(draft);
    const grok = nameOf(items, 'grok');
    expect(grok.lines.map((l) => l.state)).toEqual(['removed']);
    expect(grok.accounts).toBe(0);
    expect(draft.rows.find((r) => r.id === 'openai-compatibility/0/g#6')?.alias).toBeNull();
    expect(nameOf(items, 'x-ai/grok-5').lines[0].state).toBe('new');
    expect(planCommit(draft).map((u) => u.store)).toEqual(['api-key']);
  });

  test('renaming moves the alias rows; routes under the model’s own name keep the old name', () => {
    const draft = renameName(startDraft(ownerState()), 'claude-opus-5-5', 'opus55');
    const items = ownerNames(draft);
    expect(nameOf(items, 'opus55').lines.map((l) => [l.provider, l.state])).toEqual([
      ['devin', 'new'],
      ['openai-compatible-openrouter', 'new'],
    ]);
    expect(nameOf(items, 'claude-opus-5-5').lines.map((l) => [l.provider, l.state])).toEqual([
      ['claude', 'live'],
      ['claude', 'live'],
      ['devin', 'removed'],
      ['openai-compatible-openrouter', 'removed'],
    ]);
  });

  test('what can go under a name, and why not when it cannot', () => {
    const draft = startDraft(ownerState());
    const offered = (target: string) =>
      Object.fromEntries(
        candidatesFor(draft, ownerRoutes(), target).map((c) => [c.key, c.blocked])
      );
    const opus = offered('opus');
    // The Claude login type already answers "opus" with claude-opus-5-5: a second row would be ignored.
    expect(opus['login/claude\nclaude-opus-4-5']).toBe('taken');
    expect(opus['login/claude\nclaude-opus-5-5']).toBe('in-name');
    expect(opus['login/devin\ndevin/claude-opus-5-5']).toBeNull();
    expect(opus['claude/0/0\nclaude-opus-5-5']).toBeNull();
    // A login offers its models, not its aliases.
    expect(Object.keys(opus)).not.toContain('login/claude\nopus');
    expect(offered('claude-opus-5-5')['login/claude\nclaude-opus-5-5']).toBe('own-name');
    // An OpenAI-compatible entry pools several models under one name: allowed.
    const kimi = offered('kimi');
    expect(kimi['openai-compatibility/0/g\ndeepseek/deepseek-v4']).toBeNull();
    expect(kimi['openai-compatibility/0/g\nmoonshotai/kimi-k3']).toBe('in-name');
    // A key without rows offers nothing by itself; the picker names it instead.
    expect(Object.keys(opus).some((key) => key.startsWith('gemini/'))).toBe(false);
    expect(listlessKeys(draft).map((entry) => entry.id)).toEqual(['gemini/0/0']);
    // Where its own list is held and in use, it offers that list's models and leaves the note.
    const pickable = new Map([['gemini/0/0', ['gemini-3-pro']]]);
    expect(
      candidatesFor(draft, ownerRoutes(), 'opus', null, pickable).filter((c) =>
        c.key.startsWith('gemini/')
      )
    ).toEqual([
      {
        key: 'gemini/0/0\ngemini-3-pro',
        entryId: 'gemini/0/0',
        store: 'api-key',
        upstream: 'gemini-3-pro',
        blocked: null,
        learned: true,
      },
    ]);
    expect(listlessKeys(draft, pickable)).toEqual([]);
  });

  test('held-back subscription models from virtual-models others stay pickable when routes omit them', () => {
    const emptyLogin = { name: null, email: null, label: null };
    const account = (provider: string, kind: ProvimuxOtherModel['accounts'][number]['kind']) => ({
      auth_index: `idx-${provider}-${kind ?? 'null'}`,
      provider,
      kind,
      priority: 10,
      host: null,
      login: emptyLogin,
    });
    const emptyRoutes = { ...ownerRoutes(), models: [] };

    // Credentials-only login channels with empty routes.models and no prior alias rows.
    const baseDoc = structuredClone(ownerFixture('config')) as Record<string, unknown>;
    baseDoc.oauth = { 'model-alias': {} };
    const credsOnly = startDraft({
      ...readAliasState(baseDoc, [{ type: 'codex' }, { type: 'antigravity' }]),
      etag: '"c1"',
    });
    const others: ProvimuxOtherModel[] = [
      { name: 'gpt-6.2-sol', accounts: [account('Codex', 'oauth')] },
      { name: 'ag-preview', accounts: [account('anti_gravity', 'oauth')] },
      { name: '', accounts: [account('codex', 'oauth')] },
      { name: '   ', accounts: [account('codex', 'oauth')] },
    ];
    const fromEmpty = candidatesFor(credsOnly, emptyRoutes, 'sol', others);
    expect(fromEmpty.filter((c) => c.store === 'login').map((c) => [c.key, c.blocked])).toEqual([
      ['login/antigravity\nag-preview', null],
      ['login/codex\ngpt-6.2-sol', null],
    ]);
    const solCandidate = fromEmpty.find((c) => c.key === 'login/codex\ngpt-6.2-sol')!;
    const mapped = addToName(credsOnly, solCandidate, 'sol');
    const loginWrite = planWrites(mapped).find((w) => w.path === '/config/oauth/model-alias');
    expect((loginWrite?.body as Record<string, unknown[]>)?.codex).toEqual([
      { name: 'gpt-6.2-sol', alias: 'sol', fork: true },
    ]);

    // Deduplicates across routes.models, others (including duplicates in others), and draft.rows.
    const draft = startDraft(ownerState());
    const routes = ownerRoutes();
    const mixedOthers: ProvimuxOtherModel[] = [
      { name: 'gpt-6.2-sol', accounts: [account('codex', 'oauth')] },
      { name: 'gpt-6.2-sol', accounts: [account('codex', 'oauth')] },
      { name: 'gpt-6.1-codex', accounts: [account('codex', 'oauth')] },
      { name: 'claude-opus-5-5', accounts: [account('claude', 'oauth')] },
      { name: 'claude-opus-4-5', accounts: [account('claude', 'oauth')] },
      { name: 'opus', accounts: [account('claude', 'oauth')] },
      { name: ' opus ', accounts: [account('claude', 'oauth')] },
      // Non-oauth accounts are ignored inside the login branch; listless API keys stay excluded.
      { name: 'gemini-only-key', accounts: [account('gemini', 'apikey')] },
      { name: 'codex-only-key', accounts: [account('codex', 'apikey')] },
      { name: 'codex-plugin-model', accounts: [account('codex', 'plugin')] },
      { name: 'codex-null-kind', accounts: [account('codex', null)] },
    ];
    const withOverlap = candidatesFor(draft, routes, 'sol', mixedOthers);
    const solMatches = withOverlap.filter((c) => c.key === 'login/codex\ngpt-6.2-sol');
    const draftMatches = withOverlap.filter((c) => c.key === 'login/claude\nclaude-opus-5-5');
    expect(solMatches).toHaveLength(1);
    expect(draftMatches).toHaveLength(1);
    const keysOnly = withOverlap.map((c) => c.key);
    expect(keysOnly).not.toContain('login/claude\nopus');
    expect(keysOnly).not.toContain('login/claude\n opus ');
    expect(keysOnly).not.toContain('login/codex\ncodex-only-key');
    expect(keysOnly).not.toContain('login/codex\ncodex-plugin-model');
    expect(keysOnly).not.toContain('login/codex\ncodex-null-kind');
    expect(keysOnly.some((key) => key.startsWith('gemini/'))).toBe(false);

    // Non-oauth accounts are ignored inside the login branch; listless and disabled API keys stay excluded.
    const disabledDoc = structuredClone(ownerFixture('config')) as {
      'api-keys': { claude: Array<{ keys: Array<Record<string, unknown>> }> };
    };
    disabledDoc['api-keys'].claude[0].keys[0]['excluded-models'] = ['*'];
    const disabledDraft = startDraft({
      ...readAliasState(
        disabledDoc,
        normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files
      ),
      etag: '"d1"',
    });
    expect(
      candidatesFor(disabledDraft, emptyRoutes, 'sol', [
        { name: 'claude-opus-5-5', accounts: [account('claude', 'apikey')] },
      ]).some((c) => c.entryId === 'claude/0/0')
    ).toBe(false);

    // Blocked statuses match routes.models (own-name, in-name, taken — case-insensitive for login own-name/taken).
    const forOpus = Object.fromEntries(
      candidatesFor(draft, emptyRoutes, 'OPUS', mixedOthers).map((c) => [c.key, c.blocked])
    );
    expect(forOpus['login/claude\nclaude-opus-4-5']).toBe('taken');
    expect(forOpus['login/codex\ngpt-6.2-sol']).toBeNull();
    const forExactOpus = Object.fromEntries(
      candidatesFor(draft, emptyRoutes, 'opus', mixedOthers).map((c) => [c.key, c.blocked])
    );
    expect(forExactOpus['login/claude\nclaude-opus-5-5']).toBe('in-name');
    const forOwnName = Object.fromEntries(
      candidatesFor(draft, emptyRoutes, 'GPT-6.2-SOL', mixedOthers).map((c) => [c.key, c.blocked])
    );
    expect(forOwnName['login/codex\ngpt-6.2-sol']).toBe('own-name');

    // Locked login channels and unreadable oauth.model-alias map still emit no login candidates.
    const unreadChannelDoc = structuredClone(ownerFixture('config')) as {
      oauth: Record<string, Record<string, unknown>>;
    };
    unreadChannelDoc.oauth['model-alias'].codex = 'not-a-list';
    const unreadChannel = startDraft({
      ...readAliasState(
        unreadChannelDoc,
        normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files
      ),
      etag: '"u1"',
    });
    expect(
      candidatesFor(unreadChannel, emptyRoutes, 'sol', others).some(
        (c) => c.entryId === 'login/codex'
      )
    ).toBe(false);

    const unreadMapDoc = structuredClone(ownerFixture('config')) as Record<string, unknown>;
    unreadMapDoc.oauth = { 'model-alias': 'not-a-map' };
    const unreadMap = startDraft({
      ...readAliasState(
        unreadMapDoc,
        normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files
      ),
      etag: '"u2"',
    });
    expect(
      candidatesFor(unreadMap, emptyRoutes, 'sol', others).some((c) => c.store === 'login')
    ).toBe(false);

    // Omitting others, passing null, or passing [] leaves output unchanged.
    const baseline = candidatesFor(draft, routes, 'sol');
    expect(candidatesFor(draft, routes, 'sol', null)).toEqual(baseline);
    expect(candidatesFor(draft, routes, 'sol', [])).toEqual(baseline);
  });

  test('a key’s model under its own name is not taken out here: that is its list, on AI Providers', () => {
    const draft = startDraft(ownerState());
    const opus = nameOf(ownerNames(draft), 'claude-opus-5-5');
    expect(opus.lines.map((line) => removable(draft, line))).toEqual([false, true, false, true]);
  });
});

describe('API keys’ priority (stored in api-keys.<family>, which the page already writes)', () => {
  const withPriorities = (): AliasState => {
    const document = ownerFixture('config') as {
      'api-keys': Record<string, Array<Record<string, unknown>>>;
    };
    const claude = document['api-keys'].claude[0];
    claude.priority = 7;
    claude.models = [{ name: 'claude-opus-5-5' }];
    // The key inherits the group's list and its priority (null inherits).
    const key = (claude.keys as Array<Record<string, unknown>>)[0];
    delete key.models;
    key.priority = null;
    document['api-keys'].gemini[0].keys = [
      { 'api-key': 'fixture-key-gemini-1', auth_index: 'ak-gemini-1', priority: 3 },
    ];
    return { ...readAliasState(document, []), etag: '"p1"' };
  };
  const entry = (state: AliasState, id: string) =>
    state.entries.find((e) => e.id === id) as KeyEntry;

  test('read as the proxy reads it: the key’s own, else its group’s, else 0', () => {
    const state = withPriorities();
    expect(storedPriority(state, entry(state, 'claude/0/0'))).toEqual({ value: 7, from: 'group' });
    expect(storedPriority(state, entry(state, 'gemini/0/0'))).toEqual({ value: 3, from: 'key' });
    const owner = ownerState();
    expect(storedPriority(owner, entry(owner, 'openai-compatibility/0/g'))).toEqual({
      value: 0,
      from: 'none',
    });
  });

  test('a change is set on the key; its model list stays where it is stored', () => {
    const state = withPriorities();
    const draft = setKeyPriority(startDraft(state), 'claude/0/0', 20);
    expect(changeCount(draft)).toBe(1);
    const [write] = planWrites(draft);
    expect(write.path).toBe('/config/api-keys/claude');
    const groups = write.body as Array<Record<string, unknown>>;
    const stored = familyGroups(state.document, 'claude') as Array<Record<string, unknown>>;
    const key = (groups[0].keys as Array<Record<string, unknown>>)[0];
    expect(key.priority).toBe(20);
    expect('models' in key).toBe(false);
    expect(groups[0].priority).toBe(7);
    expect({ ...groups[0], keys: null }).toEqual({ ...stored[0], keys: null });
  });

  test('an OpenAI-compatible entry’s priority is its own; the same value as stored is no edit', () => {
    const owner = ownerState();
    const draft = setKeyPriority(startDraft(owner), 'openai-compatibility/0/g', 20);
    const groups = planWrites(draft)[0].body as Array<Record<string, unknown>>;
    expect(groups[0].priority).toBe(20);
    expect(setKeyPriority(draft, 'openai-compatibility/0/g', 0).priorities).toEqual({});
    expect(planCommit(setKeyPriority(draft, 'openai-compatibility/0/g', 0))).toEqual([]);
    // A login's priority is in its file: not here.
    expect(setKeyPriority(startDraft(owner), 'login/claude', 3)).toEqual(startDraft(owner));
    expect(setKeyPriority(startDraft(owner), 'claude/0/0', 1.5)).toEqual(startDraft(owner));
  });

  test('the list shows the new order at once, the edited priority marked', () => {
    const draft = setKeyPriority(startDraft(ownerState()), 'openai-compatibility/0/g', 20);
    const opus = nameOf(ownerNames(draft), 'claude-opus-5-5');
    expect(opus.lines.map((l) => [l.rank, l.provider, l.priority, l.priorityEdited])).toEqual([
      [1, 'openai-compatible-openrouter', 20, true],
      [2, 'claude', 10, false],
      [3, 'devin', 5, false],
      [4, 'claude', 0, false],
    ]);
  });

  test('a priority the save did not confirm is listed to type again', () => {
    let page = pageStep(INITIAL_PAGE, { type: 'read-answered', state: ownerState() });
    page = pageStep(page, {
      type: 'edited',
      change: (d) => setKeyPriority(d, 'openai-compatibility/0/g', 20),
    });
    page = pageStep(page, { type: 'save-started' });
    page = pageStep(page, {
      type: 'save-answered',
      outcome: {
        confirmed: [],
        unconfirmed: ['openai-compatibility/0/g'],
        failure: { reason: 'changed', message: '' },
      },
    });
    expect(page.lost).toHaveLength(1);
    expect(page.lost[0].priority).toEqual({ before: 0, after: 20 });
    expect(page.lost[0].edits).toEqual([]);
  });
});

describe('the filter', () => {
  const items = ownerNames();
  const draft = startDraft(ownerState());
  const shown = (patch: Partial<ModelsFilter>) =>
    keys(
      items.filter((item) =>
        matches(item, { ...EMPTY_MODELS_FILTER, ...patch }, draft.base.entries)
      )
    );

  test('by what serves a name, by view, and by words', () => {
    expect(shown({ provider: 'login:devin' })).toContain('claude-opus-5-5');
    expect(shown({ provider: 'login:devin' })).not.toContain('terra');
    expect(shown({ provider: 'openrouter' }).sort()).toEqual(
      ['claude-opus-5-5', 'deepseek', 'glm', 'gpt-6.1-terra', 'grok', 'kimi', 'qwen-coder'].sort()
    );
    expect(shown({ provider: 'keys' })).toContain('gemini-3-flash');
    expect(shown({ provider: 'id:codex' })).toContain('terra');
    expect(shown({ view: 'several' })).toEqual(
      expect.arrayContaining(['claude-opus-5-5', 'gpt-6.1-terra', 'kimi'])
    );
    expect(shown({ view: 'cooling' }).sort()).toEqual(['claude-opus-5-5', 'devin/claude-opus-5-5']);
    expect(shown({ view: 'problems' })).toEqual(['sonnet']);
    expect(shown({ query: 'openrouter grok' })).toEqual(['grok']);
  });

  test('the old pages’ addresses open the list on what they showed', () => {
    const filter = (search: string) => initialModelsFilter(new URLSearchParams(search));
    expect(filter('family=claude').provider).toBe('family:claude');
    expect(filter('channel=Anti_Gravity').provider).toBe('login:antigravity');
    expect(filter('store=login').provider).toBe('logins');
    expect(filter('provider=openrouter').provider).toBe('openrouter');
    expect(filter('provider=claude').provider).toBe('id:claude');
    expect(filter('q=opus&view=cooling')).toEqual({
      query: 'opus',
      provider: 'all',
      view: 'cooling',
    });
    expect(filter('family=nonsense&view=x')).toEqual(EMPTY_MODELS_FILTER);
  });
});

describe('addresses and the menu', () => {
  test('the old pages lead to Models with their filter', () => {
    expect(modelsAddressFor('/provimux/aliases', '?family=claude&view=x')).toBe(
      '/provimux/models?family=claude'
    );
    expect(modelsAddressFor('/provimux/model-routes', '?provider=openrouter')).toBe(
      '/provimux/models?provider=openrouter'
    );
    expect(modelsAddressFor('/auth-files/oauth-model-alias', '?provider=claude')).toBe(
      '/provimux/models?channel=claude'
    );
    expect(modelsAddressFor('/auth-files/oauth-model-alias', '')).toBe(
      '/provimux/models?store=login'
    );
    // The Auth Files tile and the exclusions page's switch still arrive there.
    const tile = buildModelRulesPath('alias', 'claude');
    expect(modelsAddressFor(tile.split('?')[0], tile.slice(tile.indexOf('?')))).toBe(
      '/provimux/models?channel=claude'
    );
  });

  test('Models is the page, not behind an endpoint gate; the old paths are redirects that win; retired live-lists alias is gone', () => {
    const models = PROVIMUX_ROUTES.find((route) => route.path === '/provimux/models');
    expect(models?.element.type).toBe(ModelsPage);
    for (const path of [
      '/provimux/aliases',
      '/provimux/model-routes',
      '/auth-files/oauth-model-alias',
    ]) {
      const matched = matchRoutes([...PROVIMUX_ROUTES, { path, element: null }], path);
      expect(matched?.[0].route.element?.type).toBe(ModelsRedirect);
    }
    expect(PROVIMUX_ROUTES.map((route) => route.path)).toEqual([
      '/provimux/accounts',
      '/provimux/models',
      '/provimux/aliases',
      '/provimux/model-routes',
      '/auth-files/oauth-model-alias',
      '/provimux/savings',
      '/provimux/restarts',
    ]);
    expect(PROVIMUX_PAGES.map((page) => [page.path, page.endpoint])).toEqual([
      ['/provimux/accounts', null],
      ['/provimux/models', null],
      ['/provimux/savings', 'savings'],
      // Restarts: listed while the server is Provimux (restarts.test.ts).
      ['/provimux/restarts', 'provimux'],
    ]);
  });
});

// --- what the page draws -------------------------------------------------------------------------

const noop = () => undefined;
const devin = (logins: DevinCooling['logins']): DevinCooling => ({
  value: false,
  readError: null,
  logins,
  saving: false,
  read: async () => undefined,
  set: async () => ({ ok: true }),
});

function renderBody(
  page: PageState,
  options: { routesKnown?: boolean | null; filter?: ModelsFilter } = {}
) {
  const known = options.routesKnown === undefined ? true : options.routesKnown;
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ModelsBody, {
        page,
        routes: known ? ownerRoutes() : null,
        routesKnown: known,
        routesError: null,
        routesOffsetMs: OWNER_NOW - Date.now(),
        lists: ownerLists(),
        usage: null,
        nowMs: OWNER_NOW,
        filter: options.filter ?? EMPTY_MODELS_FILTER,
        onFilter: noop,
        edit: noop,
        devin: devin({ enabled: 1, disabled: 0 }),
        onRoutesChanged: noop,
        onRetry: noop,
        onDismiss: noop,
      })
    )
  );
}
const pageWith = (state: AliasState): PageState =>
  pageStep(INITIAL_PAGE, { type: 'read-answered', state });

describe('the page', () => {
  test('virtual models, then the other models folded with their count, then the settings and the order note', async () => {
    await i18n.changeLanguage('en');
    const text = textOf(renderBody(pageWith(ownerState())));
    expect(text).toContain('Virtual models 13');
    expect(text).toContain('Show 28 other models');
    expect(text).toContain('Settings');
    expect(text).toContain('Devin: quota pause per model');
    expect(text).toContain('OpenRouter, built in');
    expect(text).toContain("Each login's own model list");
    expect(text).toContain('among the routes that can take a new request');
    // The stored groups hold the keys: none is rendered.
    expect(renderBody(pageWith(ownerState()))).not.toContain('fixture-key-');
  });

  test('a search shows every part it matches, the other models unfolded', async () => {
    await i18n.changeLanguage('en');
    const text = textOf(
      renderBody(pageWith(ownerState()), { filter: { ...EMPTY_MODELS_FILTER, query: 'gemini' } })
    );
    expect(text).toContain('gemini-2.5-pro');
    expect(text).not.toMatch(/Show \d+ other model/);
  });

  test('not editable while reading or without a tag; the line that the page cannot save', async () => {
    await i18n.changeLanguage('en');
    const reading = pageStep(pageWith(ownerState()), { type: 'read-started' });
    expect(renderBody(reading)).toMatch(/<fieldset[^>]*disabled=""/);
    expect(textOf(renderBody(reading))).toContain('Reading the configuration');
    const untagged = renderBody(pageWith(ownerState(null)));
    expect(untagged).toMatch(/<fieldset[^>]*disabled=""/);
    expect(textOf(untagged)).toContain('This page cannot save');
    expect(renderBody(pageWith(ownerState()))).not.toMatch(/<fieldset[^>]*disabled/);
  });

  test('on a proxy without the endpoints, one line says what is missing', async () => {
    await i18n.changeLanguage('en');
    const text = textOf(renderBody(pageWith(ownerState()), { routesKnown: false }));
    expect(text).toContain("This proxy doesn't report what it serves");
    expect(text).not.toContain('Devin: quota pause per model');
  });

  test('a route: sub or API key, the account (a login opens on Accounts), what it sends, its priority', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const html = renderCard(nameOf(ownerNames(draft), 'claude-opus-5-5'), draft);
    const text = textOf(html);
    expect(html).toContain('data-access="sub"');
    expect(html).toContain('data-access="api"');
    expect(html).toContain('title="Open office@providers.dev on Accounts"');
    // Only logins open on Accounts; a key's priority is a button that edits it here.
    expect(html.match(/title="Open [^"]* on Accounts/g)).toHaveLength(2);
    expect(html.match(/title="This API key[^"]*"/g)).toHaveLength(2);
    expect(text).toContain('devin/claude-opus-5-5');
    expect(text).toContain('priority 10');
    expect(text).toContain("Claude's model list, 2 hours ago");
    expect(text).toMatch(/cooling down, [^,(]+ left \(quota\)/);
    expect(html).toContain('quota · HTTP 429 · this model · retry step 3');
    expect(text).not.toMatch(/\b(available|unavailable)\b/i);
  });

  test('the editor of a name: rename, what is under it, and what can be added', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const text = textOf(
      renderCard(nameOf(ownerNames(draft), 'claude-opus-5-5'), draft, undefined, { open: true })
    );
    expect(text).toContain('Rename');
    expect(text).toContain("Routes that serve the model's own name keep claude-opus-5-5.");
    expect(text).toContain('Under claude-opus-5-5');
    expect(text).toContain("in the key's list");
    expect(text).toContain('Add a model to claude-opus-5-5');
    expect(text).toContain('Remove this virtual model');
    expect(text).toContain('Gemini API key');
    // The Claude subscription serves the name by itself: plain words, no "built in".
    expect(text).toContain("can't be taken out here");
  });

  test('ModelsBoard threads virtual-models others into both NameComposer and NameEditor when only-virtual-models is on', async () => {
    await i18n.changeLanguage('en');
    const dom = createMiniDom();
    const docWithIds = dom.document as unknown as {
      getElementById: (id: string) => FakeNode | null;
      createElement: (tag: string) => FakeNode;
    };
    const origCreateElement = dom.document.createElement.bind(dom.document);
    docWithIds.createElement = (tag: string) => {
      const node = origCreateElement(tag) as FakeNode & {
        focus?: () => void;
        scrollIntoView?: () => void;
      };
      node.focus = noop;
      node.scrollIntoView = noop;
      return node;
    };
    docWithIds.getElementById = (id: string) =>
      dom.container.findAll((node) => node.getAttribute('id') === id)[0] ?? null;

    const reactProps = (node: FakeNode): Record<string, unknown> => {
      const key = Object.keys(node).find((k) => k.startsWith('__reactProps$'));
      if (!key) throw new Error(`missing React props on <${node.tagName}>`);
      return (node as unknown as Record<string, Record<string, unknown>>)[key];
    };
    const fire = async (fn: () => void) =>
      dom.actAsync(() => {
        flushSync(fn);
      });

    const rawAnswer = structuredClone(ownerFixture('virtual-models')) as {
      only_virtual_models: { enabled: boolean };
      others: ProvimuxOtherModel[];
    };
    rawAnswer.only_virtual_models.enabled = true;
    const answer = readVirtualModels(rawAnswer);
    const virtualSet = new Set(answer.virtual_models.map((item) => item.name));
    const gatedRoutes = {
      ...ownerRoutes(),
      models: ownerRoutes().models.filter((model) => virtualSet.has(model.id)),
    };
    expect(gatedRoutes.models.some((model) => model.id === 'gpt-6.2-sol')).toBe(false);

    let latestDraft: AliasDraft = startDraft(ownerState());
    function Harness({ vm }: { vm: ProvimuxVirtualModelsResponse }) {
      const [draft, setDraft] = useState(latestDraft);
      latestDraft = draft;
      const names: BoardNames = {
        answer: vm,
        error: null,
        usage: 'known',
        write: async () => true,
      };
      return createElement(
        MemoryRouter,
        null,
        createElement(ModelsBoard, {
          draft,
          locked: false,
          busy: false,
          routes: gatedRoutes,
          routesKnown: true,
          routesError: null,
          routesOffsetMs: 0,
          lists: ownerLists(),
          usage: null,
          nowMs: OWNER_NOW,
          filter: EMPTY_MODELS_FILTER,
          onFilter: noop,
          edit: (change) => setDraft(change),
          devin: devin({ enabled: 1, disabled: 0 }),
          onRoutesChanged: noop,
          names,
        })
      );
    }

    try {
      dom.render(createElement(Harness, { vm: answer }));

      // 1. NameComposer ("New virtual model"): pick held-back OAuth model gpt-6.2-sol under "sol".
      const newButton = dom.container.findAll(
        (node) => node.tagName === 'BUTTON' && node.textContent.includes('New virtual model')
      )[0];
      expect(newButton).toBeDefined();
      await fire(() => (reactProps(newButton).onClick as () => void)());

      const composer = dom.container.findAll(
        (node) => node.tagName === 'FORM' && node.getAttribute('aria-label') === 'New virtual model'
      )[0];
      expect(composer).toBeDefined();
      const nameInput = composer.findAll(
        (node) => node.tagName === 'INPUT' && node.getAttribute('aria-label') !== 'Search models'
      )[0];
      await fire(() =>
        (reactProps(nameInput).onChange as (event: { target: { value: string } }) => void)({
          target: { value: 'sol' },
        })
      );
      const addSol = composer.findAll(
        (node) =>
          node.tagName === 'BUTTON' &&
          node.getAttribute('aria-label') === 'Add gpt-6.2-sol under sol'
      )[0];
      expect(addSol).toBeDefined();
      await fire(() => (reactProps(addSol).onClick as () => void)());
      await fire(() =>
        (reactProps(composer).onSubmit as (event: { preventDefault: () => void }) => void)({
          preventDefault: noop,
        })
      );
      expect(
        latestDraft.rows.some(
          (row) =>
            row.entryId === 'login/codex' &&
            row.upstream === 'gpt-6.2-sol' &&
            row.alias === 'sol' &&
            row.fork === true
        )
      ).toBe(true);

      // 2. NameEditor on an existing virtual model card ("opus"): pick held-back gpt-6.2-sol,
      //    and confirm later updates to names.answer.others flow through the memoized NameCard.
      const opusCard = dom.container.findAll(
        (node) => node.tagName === 'ARTICLE' && node.getAttribute('aria-label') === 'opus'
      )[0];
      expect(opusCard).toBeDefined();
      const editButton = opusCard.findAll(
        (node) => node.tagName === 'BUTTON' && node.textContent.trim() === 'Edit'
      )[0];
      await fire(() => (reactProps(editButton).onClick as () => void)());

      const editorSearch = () =>
        opusCard.findAll(
          (node) => node.tagName === 'INPUT' && node.getAttribute('aria-label') === 'Search models'
        )[0];
      await fire(() =>
        (reactProps(editorSearch()).onChange as (event: { target: { value: string } }) => void)({
          target: { value: 'gpt-6.2-sol' },
        })
      );
      const addToOpus = opusCard.findAll(
        (node) =>
          node.tagName === 'BUTTON' &&
          node.getAttribute('aria-label') === 'Add gpt-6.2-sol under opus'
      )[0];
      expect(addToOpus).toBeDefined();
      await fire(() => (reactProps(addToOpus).onClick as () => void)());
      expect(
        latestDraft.rows.some(
          (row) =>
            row.entryId === 'login/codex' &&
            row.upstream === 'gpt-6.2-sol' &&
            row.alias === 'opus' &&
            row.fork === true
        )
      ).toBe(true);

      const updatedAnswer: ProvimuxVirtualModelsResponse = {
        ...answer,
        others: [
          ...answer.others,
          {
            name: 'gpt-6.3-nova',
            accounts: [
              {
                auth_index: 'li-codex-1',
                provider: 'codex',
                kind: 'oauth',
                priority: 10,
                host: null,
                login: { name: null, email: null, label: null },
              },
            ],
          },
        ],
      };
      dom.render(createElement(Harness, { vm: updatedAnswer }));
      await fire(() =>
        (reactProps(editorSearch()).onChange as (event: { target: { value: string } }) => void)({
          target: { value: 'gpt-6.3-nova' },
        })
      );
      expect(opusCard.textContent).toContain('gpt-6.3-nova');
    } finally {
      dom.teardown();
    }
  });
});

describe('the settings cards (Devin and OpenRouter only when configured)', () => {
  const render = (withDevin: boolean, withOpenRouter: boolean, lists = true) =>
    textOf(
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(ModelsSettings, {
            models: ownerRoutes().models,
            offsetMs: 0,
            nowMs: OWNER_NOW,
            devin: devin({ enabled: withDevin ? 1 : 0, disabled: 0 }),
            withDevin,
            withOpenRouter,
            lists: lists ? ownerLists() : null,
            onRoutesChanged: noop,
            onListsChanged: noop,
            onShowOpenRouter: noop,
          })
        )
      )
    );

  test('both, only Devin, none', async () => {
    await i18n.changeLanguage('en');
    const both = render(true, true);
    expect(both).toContain('Devin: quota pause per model');
    expect(both).toContain('OpenRouter, built in');
    const onlyDevin = render(true, false);
    expect(onlyDevin).toContain('Devin: quota pause per model');
    expect(onlyDevin).not.toContain('OpenRouter, built in');
    const none = render(false, false);
    expect(none).not.toContain('Devin');
    expect(none).not.toContain('OpenRouter');
    expect(none).toContain("Each login's own model list");
    expect(render(false, false, false)).toBe('');
  });
});
