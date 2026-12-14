// "Serve only virtual models" on upstream's Routing page: the page shows what an account offers,
// so with the switch on it says that a model that isn't a virtual model is refused before routing,
// plainly for a typed model, and beside every tier line that says the tier serves; for a virtual
// model it says it is served. Off, absent (stock 404) or Home: the page is upstream's.
import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type { ProvimuxVirtualModelsResponse } from '@/provimux/api/types';
import { useProvimuxPresence } from '@/provimux/presence';
import {
  routingModelsAddress,
  routingNameVerdict,
  type RoutingNameVerdict,
} from '@/provimux/routing/nameVerdict';
import { ProvimuxRoutingNamesNote, ProvimuxRoutingTierNote } from '@/provimux/routing/RoutingNames';
import { useProvimuxRoutingNames } from '@/provimux/routing/useRoutingNames';
import { buildRoutingBoard } from '@/services/api/routing';
import { draftFromBoard, resolveRoute } from '@/features/routing/logic';
import { TierLadder } from '@/features/routing/components/TierLadder';
import type { AuthFileItem } from '@/types/authFile';
import { createMiniDom } from './support/miniDom';
import { ownerFixture } from './support/models';

type Raw = Record<string, unknown>;

/** The owner's virtual-models answer (owner-virtual-models.json), changed by `change`, read as the page reads it. */
function rawAnswerWith(change: (raw: Raw) => void = () => undefined): Raw {
  const raw = structuredClone(ownerFixture('virtual-models')) as Raw;
  change(raw);
  return raw;
}
function answerWith(change: (raw: Raw) => void = () => undefined): ProvimuxVirtualModelsResponse {
  return readVirtualModels(rawAnswerWith(change));
}
const on = (raw: Raw) => {
  raw.only_virtual_models = { enabled: true, applies: true, not_applied: null };
};
const withCopy = (raw: Raw) => {
  on(raw);
  const vm = (raw.virtual_models as Raw[]).find((item) => item.name === 'opus')!;
  vm.copies = [{ id: 'team/opus', accounts: 1 }];
};

const render = (element: ReactElement) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, element));
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const initialLanguage = i18n.language;
const initialAuth = useAuthStore.getState();
afterEach(() => {
  useProvimuxPresence.getState().reset();
  useAuthStore.setState(initialAuth);
  apiClient.setConfig({ apiBase: '', managementKey: '' });
});
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

describe('the verdict for the typed model', () => {
  test('nothing while the switch is off, does not apply (Home), or there is no answer', () => {
    expect(routingNameVerdict(null, 'gpt-4o')).toBeNull();
    expect(routingNameVerdict(answerWith(), 'gpt-4o')).toBeNull();
    expect(routingNameVerdict(answerWith(), null)).toBeNull();
    const home = answerWith((raw) => {
      raw.only_virtual_models = { enabled: true, applies: false, not_applied: 'home' };
    });
    expect(routingNameVerdict(home, 'gpt-4o')).toBeNull();
  });

  test('on: the rule with no model typed; a model accounts offer but not virtual is refused', () => {
    const answer = answerWith(on);
    expect(routingNameVerdict(answer, null)).toEqual({ kind: 'rule' });
    expect(routingNameVerdict(answer, '  ')).toEqual({ kind: 'rule' });
    // claude-opus-4-5 is under `others`: an account offers it, it is not a virtual model.
    expect(routingNameVerdict(answer, 'claude-opus-4-5')).toEqual({
      kind: 'refused',
      name: 'claude-opus-4-5',
    });
    // A name nobody offers is refused too: the gateway answers it as an unknown model.
    expect(routingNameVerdict(answer, 'nobody-offers-this')?.kind).toBe('refused');
  });

  test('virtual models, by alias or kept, and their prefixed copies are served; compared exactly', () => {
    const answer = answerWith(withCopy);
    expect(routingNameVerdict(answer, 'opus')).toEqual({
      kind: 'virtual',
      name: 'opus',
      accounts: 1,
      copyOf: null,
    });
    expect(routingNameVerdict(answer, ' opus ')?.kind).toBe('virtual');
    expect(routingNameVerdict(answer, 'team/opus')).toEqual({
      kind: 'virtual',
      name: 'team/opus',
      accounts: 1,
      copyOf: 'opus',
    });
    // A thinking suffix: the gateway checks the name without it too; said as a level of the name.
    expect(routingNameVerdict(answer, 'opus(high)')).toEqual({
      kind: 'virtual',
      name: 'opus(high)',
      accounts: 1,
      copyOf: null,
      levelOf: 'opus',
    });
    expect(routingNameVerdict(answer, 'team/opus(high)')).toMatchObject({
      kind: 'virtual',
      copyOf: 'opus',
      levelOf: 'team/opus',
    });
    // Exactly as the config has it: another spelling is not virtual, with a level or not.
    expect(routingNameVerdict(answer, 'Opus')?.kind).toBe('refused');
    expect(routingNameVerdict(answer, 'Opus(high)')?.kind).toBe('refused');
    // auto is never a virtual model.
    expect(routingNameVerdict(answer, 'auto')?.kind).toBe('refused');
    expect(routingNameVerdict(answer, 'auto(high)')?.kind).toBe('refused');
  });

  test('what made a model virtual is not read: an answer without set_by, or with only a value that is gone', () => {
    const answer = answerWith((raw) => {
      on(raw);
      for (const item of raw.virtual_models as Raw[]) item.set_by = [];
      (raw.virtual_models as Raw[]).push({
        name: 'kept-model',
        set_by: ['keep'],
        accounts: 0,
        copies: [],
      });
    });
    expect(routingNameVerdict(answer, 'opus')?.kind).toBe('virtual');
    expect(routingNameVerdict(answer, 'kept-model')).toMatchObject({
      kind: 'virtual',
      accounts: 0,
    });
  });

  test('the link leads to Models, searched for the typed model; a virtual model in its own view', () => {
    expect(routingModelsAddress({ kind: 'rule' })).toBe('/provimux/models');
    // A refused name names no view: the search finds its row wherever it is (Provider models first).
    expect(routingModelsAddress({ kind: 'refused', name: 'team/gpt 5' })).toBe(
      '/provimux/models?q=team%2Fgpt+5'
    );
    // A virtual model's row is in Virtual models, which a link without a view no longer tries first.
    expect(
      routingModelsAddress({ kind: 'virtual', name: 'opus', accounts: 2, copyOf: null })
    ).toBe('/provimux/models?q=opus&tab=virtual');
    expect(
      routingModelsAddress({ kind: 'virtual', name: 'team-a/opus', accounts: 1, copyOf: 'opus' })
    ).toBe('/provimux/models?q=team-a%2Fopus&tab=virtual');
  });
});

describe('the words', () => {
  test('in English, as they show', async () => {
    await i18n.changeLanguage('en');
    const answer = answerWith(withCopy);
    const note = (model: string | null) =>
      textOf(
        render(
          createElement(ProvimuxRoutingNamesNote, { verdict: routingNameVerdict(answer, model) })
        )
      );
    expect(note(null)).toBe(
      "Serve only virtual models is on: a model that isn't one is refused before routing. See Models"
    );
    expect(note('claude-opus-4-5')).toBe(
      "claude-opus-4-5 isn't one of your virtual models, so the gateway refuses it before routing. The tiers below only show which accounts offer it. Keep it on Models"
    );
    expect(note('opus')).toBe(
      'opus is one of your virtual models, so it is served while Serve only virtual models is on. See which accounts answer it on Models'
    );
    expect(note('opus(high)')).toBe(
      'opus(high) is served: it is opus with a thinking level. See which accounts answer it on Models'
    );
    expect(note('team/opus')).toBe(
      "team/opus is served: it is opus, one of your virtual models, under an account's prefix. See which accounts answer it on Models"
    );
    const none = answerWith((raw) => {
      on(raw);
      (raw.virtual_models as Raw[]).push({
        name: 'kept-model',
        set_by: ['keep'],
        accounts: 0,
        copies: [],
      });
    });
    expect(
      textOf(
        render(
          createElement(ProvimuxRoutingNamesNote, {
            verdict: routingNameVerdict(none, 'kept-model'),
          })
        )
      )
    ).toBe('kept-model is one of your virtual models, but no account offers it now. See Models');
    // The refusal is an alert in the warning tone; the others are status lines.
    const refused = render(
      createElement(ProvimuxRoutingNamesNote, {
        verdict: routingNameVerdict(answer, 'claude-opus-4-5'),
      })
    );
    expect(refused).toContain('role="alert"');
    expect(refused).toContain('data-tone="refused"');
    expect(refused).toContain('href="/provimux/models?q=claude-opus-4-5"');
    expect(
      render(createElement(ProvimuxRoutingNamesNote, { verdict: routingNameVerdict(answer, null) }))
    ).toContain('role="status"');
  });

  test('off: nothing at all', async () => {
    await i18n.changeLanguage('en');
    const off = routingNameVerdict(answerWith(), 'claude-opus-4-5');
    expect(render(createElement(ProvimuxRoutingNamesNote, { verdict: off }))).toBe('');
    expect(render(createElement(ProvimuxRoutingTierNote, { verdict: off }))).toBe('');
  });

  test('every language has the strings, with the same placeholders', () => {
    const read = (language: string) =>
      JSON.parse(
        readFileSync(
          new URL(`../../src/provimux/locales/${language}.json`, import.meta.url),
          'utf8'
        )
      ) as {
        provimux: { routing: Record<string, string>; only_virtual_models: Record<string, string> };
      };
    const en = read('en').provimux;
    const tokens = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const language of ['zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr']) {
      const own = read(language).provimux;
      for (const [key, text] of Object.entries(en.routing)) {
        expect(own.routing[key], `${language} routing.${key}`).toBeString();
        expect(own.routing[key] === text, `${language} routing.${key} translated`).toBe(false);
        expect(tokens(own.routing[key])).toEqual(tokens(text));
      }
      for (const key of ['section_copies', 'section_copies_hint']) {
        expect(own.only_virtual_models[key], `${language} only_virtual_models.${key}`).toBeString();
      }
    }
  });
});

describe('useProvimuxRoutingNames lifecycle', () => {
  const clientClass = Object.getPrototypeOf(apiClient) as typeof apiClient;
  const apiError = (status: number) =>
    Object.assign(new Error(`HTTP ${status}`), { name: 'ApiError', status });
  const flushMicrotasks = async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  };

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    return { promise, resolve, reject };
  }

  test('initial load, visible 30-second refresh (paused while hidden), connection switch, and stock 404 absence', async () => {
    const dom = createMiniDom();
    let latest: RoutingNameVerdict | null = null;
    function Probe({ model }: { model: string | null }) {
      latest = useProvimuxRoutingNames(model);
      return null;
    }

    const calls: string[] = [];
    const serverA1 = rawAnswerWith(on);
    const serverA2 = rawAnswerWith((raw) => {
      on(raw);
      (raw.virtual_models as Raw[]).push({
        name: 'claude-opus-4-5',
        set_by: ['keep'],
        accounts: 1,
        copies: [],
      });
    });
    const staleFromA = deferred<Raw>();
    const serverB = rawAnswerWith(); // switch off on server B

    const get = spyOn(clientClass, 'get').mockImplementation((url: string) => {
      calls.push(url);
      if (calls.length === 1) return Promise.resolve(serverA1);
      if (calls.length === 2) return Promise.resolve(serverA2);
      if (calls.length === 3) return staleFromA.promise;
      if (calls.length === 4) return Promise.resolve(serverB);
      return Promise.reject(apiError(404));
    });

    try {
      // 1. Initial load on connected Provimux gateway A.
      apiClient.setConfig({ apiBase: 'http://127.0.0.1:18001', managementKey: 'k-a' });
      useProvimuxPresence.setState({ key: '1|http://127.0.0.1:18001|8.1.15-pmx.2' });
      useAuthStore.setState({ apiBase: 'http://127.0.0.1:18001', connectionStatus: 'connected' });
      await dom.actAsync(async () => {
        dom.render(createElement(Probe, { model: 'claude-opus-4-5' }));
        await flushMicrotasks();
      });

      expect(calls).toEqual(['/provimux/virtual-models']);
      expect(latest).toEqual({ kind: 'refused', name: 'claude-opus-4-5' });
      expect(useProvimuxPresence.getState().virtualModels.status).toBe('ready');

      // 2. Visible 30-second refresh: skipped while hidden, fires when visible.
      expect(dom.intervals.some((i) => !i.cleared && i.ms === 30_000)).toBe(true);
      await dom.actAsync(async () => {
        dom.setVisibility('hidden');
        dom.fireIntervals(30_000);
        await flushMicrotasks();
      });
      expect(calls).toHaveLength(1);

      await dom.actAsync(async () => {
        dom.setVisibility('visible');
        dom.fireIntervals(30_000);
        await flushMicrotasks();
      });
      expect(calls).toHaveLength(2);
      expect(latest).toEqual({
        kind: 'virtual',
        name: 'claude-opus-4-5',
        accounts: 1,
        copyOf: null,
      });

      // 3. Server connection switch: in-flight answer from server A is dropped; server B takes over.
      await dom.actAsync(async () => {
        dom.fireIntervals(30_000); // starts call 3 (pending on server A)
      });
      expect(calls).toHaveLength(3);

      await dom.actAsync(async () => {
        apiClient.setConfig({ apiBase: 'http://127.0.0.1:18002', managementKey: 'k-b' });
        useAuthStore.setState({ apiBase: 'http://127.0.0.1:18002', connectionStatus: 'connected' });
        dom.render(createElement(Probe, { model: 'claude-opus-4-5' }));
        await flushMicrotasks(); // call 4 resolves with server B (switch off)
      });
      expect(calls).toHaveLength(4);
      expect(latest).toBeNull();

      // Late answer from server A arrives after switching to server B: must be ignored!
      await dom.actAsync(async () => {
        staleFromA.resolve(serverA1);
        await flushMicrotasks();
      });
      expect(latest).toBeNull();

      // 4. Stock gateway returning 404 on /provimux/virtual-models: clean absence & presence unsupported.
      await dom.actAsync(async () => {
        apiClient.setConfig({ apiBase: 'http://127.0.0.1:18003', managementKey: 'k-stock' });
        useAuthStore.setState({
          apiBase: 'http://127.0.0.1:18003',
          connectionStatus: 'connected',
        });
        dom.render(createElement(Probe, { model: 'claude-opus-4-5' }));
        await flushMicrotasks();
      });
      expect(calls).toHaveLength(5);
      expect(latest).toBeNull();
      expect(useProvimuxPresence.getState().virtualModels.status).toBe('unsupported');
      // Every request went strictly to /provimux/virtual-models.
      expect(calls.every((url) => url === '/provimux/virtual-models')).toBe(true);
    } finally {
      get.mockRestore();
      dom.teardown();
    }
  });
});

describe('on the tiers', () => {
  const RAW = {
    routing: { strategy: 'round-robin' },
    'api-keys': {
      codex: [{ name: 'opencode', priority: 20, keys: [{ 'api-key': 'sk-codex-aaaa' }] }],
    },
  };
  const FILES: AuthFileItem[] = [
    { name: 'main.json', type: 'codex', email: 'main@example.com', priority: 0 },
  ];
  const ladder = (model: string, stateNote: ReactElement | null) => {
    const board = buildRoutingBoard(RAW, FILES);
    const draft = draftFromBoard(board);
    const catalog = { channels: { codex: [model] }, credentials: { 'main.json': [model] } };
    return renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(TierLadder, {
          members: new Map(board.members.map((member) => [member.key, member])),
          draft,
          preview: resolveRoute(board, draft, catalog, model, 0),
          priorities: {},
          model,
          nowMs: 0,
          theme: 'light',
          entryControl: null,
          stateNote,
          onMove: () => {},
          onStep: () => {},
          onEditWeights: () => {},
        })
      )
    );
  };

  test('a refused model: "Serving requests" never stands alone', async () => {
    await i18n.changeLanguage('en');
    const verdict = routingNameVerdict(answerWith(on), 'claude-opus-4-5');
    const text = textOf(
      ladder('claude-opus-4-5', createElement(ProvimuxRoutingTierNote, { verdict }))
    );
    expect(text).toContain('Serving requests Not for claude-opus-4-5: refused before routing');
    // The standby tier says it may serve too: the note is beside it as well.
    expect(text).toContain(
      'Standby, used when every tier above is unavailable Not for claude-opus-4-5: refused before routing'
    );
  });

  test("a virtual model, the switch off, or no answer: upstream's line alone", async () => {
    await i18n.changeLanguage('en');
    const vm = routingNameVerdict(answerWith(on), 'opus');
    const off = routingNameVerdict(answerWith(), 'claude-opus-4-5');
    for (const verdict of [vm, off, null]) {
      const text = textOf(ladder('opus', createElement(ProvimuxRoutingTierNote, { verdict })));
      expect(text).toContain('Serving requests');
      expect(text).not.toContain('refused before routing');
    }
    expect(textOf(ladder('opus', null))).toContain('Serving requests');
  });

  test("upstream's page takes them in three places, and nothing else of it changes", () => {
    const page = readFileSync(
      new URL('../../src/features/routing/RoutingPage.tsx', import.meta.url),
      'utf8'
    );
    expect(page).toContain('const provimuxNames = useProvimuxRoutingNames(selectedModel);');
    expect(page).toContain('<ProvimuxRoutingNamesNote verdict={provimuxNames} />');
    expect(page).toContain('stateNote={<ProvimuxRoutingTierNote verdict={provimuxNames} />}');
  });
});
