// Model lists (Provimux model-lists.md 5.5): reading the answer, and what the Models page shows of it on a
// login's routes (its source and age).
// Fixtures: the contract's example responses, Provimux branch model-lists-live,
// .github/provimux/design/pui13/examples/model-lists{,-login,-live}.json, copied verbatim.
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { apiClient } from '../../src/services/api/client';
import { PROVIMUX_PATHS, provimuxApi } from '../../src/provimux/api/provimuxApi';
import { readModelLists } from '../../src/provimux/api/normalize';
import type { ProvimuxModelListLogin, ProvimuxModelListsResponse } from '../../src/provimux/api/types';
import { ModelsSettings } from '../../src/provimux/pages/models/ModelsSettings';
import type { DevinCooling } from '../../src/provimux/pages/modelRoutes/useDevinCooling';
import {
  LIVE_LIST_MAX_AGE_MS,
  listAge,
  sourceKind,
} from '../../src/provimux/pages/modelLists/logic';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(`tests/provimux/fixtures/${name}.json`, 'utf8'));
const lists = readModelLists(fixture('model-lists'));
const one = readModelLists(fixture('model-lists-login'));
const at = (iso: string) => Date.parse(iso);
const NOW = at('2026-11-22T18:04:11.482Z');

const initialLanguage = i18n.language;
beforeAll(async () => {
  await i18n.changeLanguage('en');
});
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

const login = (
  patch: Partial<ProvimuxModelListLogin> = {},
  live: Partial<ProvimuxModelListLogin['live']> = {}
) => {
  const base = lists.logins[0];
  return { ...base, ...patch, live: { ...base.live, ...live } };
};

describe('reading the answer', () => {
  test('the contract example, every field', () => {
    expect(lists.options).toEqual({ live_lists: true, published_lists: false });
    expect(lists.readings).toEqual({
      state: 'off',
      dataset_version: null,
      generated_at: null,
      fetched_at: null,
      from_cache: false,
      last_failure: null,
    });
    expect(lists.login_types).toContain('devin');
    const devin = lists.logins[0];
    expect(devin.provider).toBe('devin');
    expect(devin.source).toBe('live');
    expect(devin.live).toMatchObject({
      supported: true,
      held: true,
      expired: false,
      listed_models: 53,
    });
    expect(devin.learned_models).toBe(1);
    expect(devin.models).toBeNull();
    const geminiKey = lists.logins[1];
    expect(geminiKey.provider).toBe('gemini');
    expect(geminiKey.live.from_cache).toBe(true);
    expect(geminiKey.live.last_failure).toEqual({
      at: '2026-11-22T17:58:02Z',
      category: 'http_status',
      http_status: 401,
    });
    expect(lists.logins[2].live.supported).toBe(false);
  });

  test("one login's models, with the source of each value", () => {
    const models = one.logins[0].models!;
    expect(models.map((model) => model.id)).toEqual([
      'devin/gemini-4-neon',
      'devin/swe-1-6-slow',
      'devin/swe-2',
    ]);
    expect(models[0]).toMatchObject({
      learned: true,
      source: 'live',
      reasoning_levels: ['low', 'medium', 'high'],
    });
    expect(models[2].sources.reasoning_levels).toBe('built-in');
    // Each says its values are the ones requests are sent upstream with: not providers.dev's, not the model's limits.
    expect(models.every((model) => model.values_for === 'requests_sent_upstream')).toBe(true);
    expect(models[1].sources.context).toBeNull();
  });

  test('a newer or broken answer degrades to unknowns, never to an error', () => {
    const answer = readModelLists({
      options: { live_lists: 'yes' },
      readings: {
        state: 'syncing',
        dataset_version: 'ds-2026-12',
        generated_at: '2026-12-01T00:00:00Z',
        fetched_at: '2026-12-01T01:00:00Z',
        from_cache: true,
        last_failure: { at: '2026-12-01T02:00:00Z', category: 'http_status', http_status: 503 },
      },
      logins: [
        {
          provider: 'devin',
          source: 'vendor-v2',
          live: { held: 1, fetched_at: 'not a time' },
          extra: true,
        },
        'not a row',
        {
          source: 'live',
          models: [{ display_name: 'no id' }, { id: 'x', sources: { context: 'groundtruth' } }],
        },
      ],
    });
    expect(answer.options.live_lists).toBeNull();
    expect(answer.readings).toEqual({
      state: 'syncing',
      dataset_version: 'ds-2026-12',
      generated_at: '2026-12-01T00:00:00Z',
      fetched_at: '2026-12-01T01:00:00Z',
      from_cache: true,
      last_failure: { at: '2026-12-01T02:00:00Z', category: 'http_status', http_status: 503 },
    });
    // A retired top-level `published` field is ignored: `readings` is the sole status decode.
    expect(readModelLists({ published: { state: 'held', dataset_version: 'old' } }).readings).toEqual(
      {
        state: 'unknown',
        dataset_version: null,
        generated_at: null,
        fetched_at: null,
        from_cache: false,
        last_failure: null,
      }
    );
    expect(answer.logins).toHaveLength(2);
    expect(answer.logins[0].source).toBe('vendor-v2');
    expect(answer.logins[0].live).toMatchObject({
      held: false,
      fetched_at: null,
      supported: false,
    });
    expect(answer.logins[1].provider).toBe('unknown');
    expect(answer.logins[1].models!.map((model) => model.id)).toEqual(['x']);
    expect(answer.logins[1].models![0].sources.context).toBe('groundtruth');
    expect(sourceKind(answer.logins[0].source)).toBe('unknown');
    expect(readModelLists(null).logins).toEqual([]);
  });

  test('the client: the whole list, and one login by its auth index', async () => {
    const get = spyOn(apiClient, 'get').mockResolvedValue(fixture('model-lists'));
    try {
      await provimuxApi.modelLists();
      expect(get).toHaveBeenLastCalledWith('/provimux/model-lists');
      await provimuxApi.modelLists(apiClient, 'a8d1 67');
      expect(get).toHaveBeenLastCalledWith('/provimux/model-lists?auth_index=a8d1%2067');
      expect(PROVIMUX_PATHS.modelLists).toBe('/provimux/model-lists');
    } finally {
      get.mockRestore();
    }
  });
});

describe('what the routes of a login say of its list', () => {
  test('a list is marked once it is a day old, and expired after 7 days', () => {
    expect(listAge(login({}, { fetched_at: '2026-11-22T16:10:44Z' }), NOW)).toBe('fresh');
    expect(listAge(login({}, { fetched_at: '2026-11-21T18:04:11.482Z' }), NOW)).toBe('old');
    expect(listAge(login({}, { expired: true }), NOW)).toBe('expired');
    expect(listAge(login({}, { fetched_at: null }), NOW)).toBe('none');
    expect(LIVE_LIST_MAX_AGE_MS).toBe(7 * 24 * 3600 * 1000);
  });

  test('a source this console does not know stays unknown', () => {
    expect(sourceKind('published')).toBe('published');
    expect(sourceKind('built-in')).toBe('built-in');
    expect(sourceKind('vendor-v2')).toBe('unknown');
  });

  test('Models settings displays the readings status when held, cached, or failing', () => {
    const devin = {
      value: false,
      readError: null,
      logins: { enabled: 0, disabled: 0 },
      saving: false,
      read: async () => undefined,
      set: async () => ({ ok: true }),
    } as unknown as DevinCooling;
    const renderSettings = (readings: ProvimuxModelListsResponse['readings']) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(ModelsSettings, {
            models: [],
            offsetMs: 0,
            nowMs: NOW,
            devin,
            withDevin: false,
            withOpenRouter: false,
            lists: { ...lists, readings },
            onRoutesChanged: () => undefined,
            onListsChanged: () => undefined,
            onShowOpenRouter: () => undefined,
          })
        )
      )
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ');

    const held = renderSettings({
      state: 'held',
      dataset_version: 'ds-2026-12-01',
      generated_at: '2026-11-22T15:00:00Z',
      fetched_at: '2026-11-22T16:00:00Z',
      from_cache: true,
      last_failure: null,
    });
    expect(held).toContain('providers.dev readings: dataset ds-2026-12-01');
    expect(held).toContain('Read from the disk cache.');

    const failing = renderSettings({
      state: 'none',
      dataset_version: null,
      generated_at: null,
      fetched_at: null,
      from_cache: false,
      last_failure: { at: '2026-11-22T17:58:02Z', category: 'http_status', http_status: 503 },
    });
    expect(failing).toContain('providers.dev readings have not been fetched yet');
    expect(failing).toContain('providers.dev has not been reached since');
  });
});
