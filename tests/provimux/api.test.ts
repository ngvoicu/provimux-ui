// Provimux's console endpoints (PUI-15/16): the API clients and how answers are read.
// Fixtures: the contract's example responses copied verbatim.
import { describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { apiClient } from '../../src/services/api/client';
import { PROVIMUX_PATHS, errorStatus, provimuxApi } from '../../src/provimux/api/provimuxApi';
import { readModelRoutes } from '../../src/provimux/api/normalize';
import { readVirtualModels } from '../../src/provimux/api/normalizeVirtualModels';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(`tests/provimux/fixtures/${name}.json`, 'utf8'));

const apiError = (status: number | undefined, message = `HTTP ${status}`) =>
  Object.assign(new Error(message), { name: 'ApiError', status });

describe('API clients', () => {
  test('savings: one call for the page, `group` repeated (never group[]), the period as given', async () => {
    const get = spyOn(apiClient, 'get').mockResolvedValue(fixture('savings-month'));
    try {
      const answer = await provimuxApi.savings(apiClient, 'last_month');
      expect(get).toHaveBeenLastCalledWith(
        '/provimux/savings?period=last_month&group=kind&group=key&group=day&group=kind,provider,host'
      );
      expect(get.mock.calls.at(-1)?.[0]).not.toContain('group[]');
      expect(answer.totals.estimate.saved_by_caching_usd).toBe(1429.74);

      await provimuxApi.savings(apiClient, '7d');
      expect(String(get.mock.calls.at(-1)?.[0])).toStartWith('/provimux/savings?period=7d&');

      // The presence probe: totals only, small.
      await provimuxApi.probeSavings();
      expect(get).toHaveBeenLastCalledWith('/provimux/savings?period=today');
      expect(PROVIMUX_PATHS.savings).toBe('/provimux/savings');
    } finally {
      get.mockRestore();
    }
  });

  test('model routes: the whole list, a narrowed one, and the cheap probe', async () => {
    const get = spyOn(apiClient, 'get').mockResolvedValue(fixture('model-routes'));
    try {
      const all = await provimuxApi.modelRoutes();
      expect(get).toHaveBeenLastCalledWith('/provimux/model-routes');
      expect(all.models.map((model) => model.id)).toEqual([
        'anthropic/claude-opus-5.5',
        'claude-opus-5-5',
        'devin-opus-5-5',
        'gpt-6.1-terra',
      ]);

      // The contract's repeatable parameter, not axios's model[]=
      await provimuxApi.modelRoutes(apiClient, ['claude-opus-5-5', 'anthropic/claude-opus-5.5']);
      expect(get).toHaveBeenLastCalledWith(
        '/provimux/model-routes?model=claude-opus-5-5&model=anthropic%2Fclaude-opus-5.5'
      );

      await provimuxApi.probeModelRoutes();
      expect(get).toHaveBeenLastCalledWith('/provimux/model-routes?model=');
    } finally {
      get.mockRestore();
    }
  });

  test('virtual models, the refresh and the switches use the paths upstream and Provimux define', async () => {
    const get = spyOn(apiClient, 'get').mockResolvedValue(
      fixture('models/gateway-virtual-models')
    );
    const post = spyOn(apiClient, 'post').mockResolvedValue({ changed_providers: null });
    const put = spyOn(apiClient, 'put').mockResolvedValue({ status: 'ok' });
    try {
      const vm = await provimuxApi.virtualModels();
      expect(get).toHaveBeenLastCalledWith('/provimux/virtual-models');
      expect(PROVIMUX_PATHS.virtualModels).toBe('/provimux/virtual-models');
      expect(vm.only_virtual_models.enabled).toBe(true);
      expect(vm.virtual_models).toHaveLength(3);
      expect(vm.applied).toEqual({
        generation: 7,
        config_etag: '"3f1c0e5d9a6b47c2a1f0e8d7c6b5a4938271605f4e3d2c1b0a99887766554433"',
      });

      await provimuxApi.refreshModels();
      expect(post).toHaveBeenCalledWith('/models/refresh');

      await provimuxApi.setLiveLists(false);
      expect(put).toHaveBeenLastCalledWith('/config/models/live-lists', false);

      await provimuxApi.setDevinModelLevelCooling(true);
      expect(put).toHaveBeenLastCalledWith(
        '/config/oauth/providers/devin/model-level-cooling',
        true
      );

      // The retired live-lists GET is gone from the client.
      expect('liveLists' in PROVIMUX_PATHS).toBe(false);
      expect('liveLists' in provimuxApi).toBe(false);
    } finally {
      get.mockRestore();
      post.mockRestore();
      put.mockRestore();
    }
  });

  test('a config key the file does not set (404) reads as unset; other errors are thrown', async () => {
    const get = spyOn(apiClient, 'get');
    try {
      get.mockResolvedValueOnce(true);
      expect(await provimuxApi.devinModelLevelCooling()).toBe(true);
      expect(get).toHaveBeenLastCalledWith(PROVIMUX_PATHS.devinModelLevelCooling);

      get.mockRejectedValueOnce(apiError(404));
      expect(await provimuxApi.devinModelLevelCooling()).toBeNull();

      get.mockRejectedValueOnce(apiError(500, 'read_failed'));
      await expect(provimuxApi.devinModelLevelCooling()).rejects.toThrow('read_failed');
    } finally {
      get.mockRestore();
    }
  });

  test('the console source comes from the management section', async () => {
    const get = spyOn(apiClient, 'get');
    try {
      get.mockResolvedValueOnce({
        'panel-github-repository': ' https://github.com/ngvoicu/provimux-ui ',
        'disable-auto-update-panel': true,
        'secret-key': '$2a$…',
      });
      expect(await provimuxApi.consoleSource()).toEqual({
        repository: 'https://github.com/ngvoicu/provimux-ui',
        autoUpdateOff: true,
      });
      expect(get).toHaveBeenLastCalledWith('/config/management');

      get.mockRejectedValueOnce(apiError(404));
      expect(await provimuxApi.consoleSource()).toEqual({ repository: null, autoUpdateOff: null });
    } finally {
      get.mockRestore();
    }
  });

  test('errorStatus reads the status an apiClient error carries', () => {
    expect(errorStatus(apiError(404))).toBe(404);
    expect(errorStatus(new Error('network'))).toBeNull();
    expect(errorStatus('nope')).toBeNull();
  });
});

describe('reading answers (05-console-contract.md, section 4)', () => {
  test('the example model routes, with fractions of a second kept', () => {
    const answer = readModelRoutes(fixture('model-routes'));
    expect(answer.observed_at).toBe('2026-11-19T18:04:11.482Z');
    const opus = answer.models.find((model) => model.id === 'claude-opus-5-5')!;
    expect(opus.limits).toEqual({ context: 200000, output: 64000 });
    expect(opus.routes.map((route) => [route.kind, route.priority, route.host])).toEqual([
      ['oauth', 10, null],
      ['apikey', 0, 'api.anthropic.com'],
    ]);
    expect(opus.routes[0].login).toEqual({
      name: 'claude-ada@example.com.json',
      email: 'ada@example.com',
      label: 'ada@example.com',
    });
    expect(opus.routes[1].recorded_cooldown).toEqual({
      scope: 'model',
      model: 'claude-opus-5-5',
      reason: 'quota',
      until: '2026-11-19T18:31:00.731Z',
      http_status: 429,
      backoff_level: 2,
    });
    expect(Date.parse(opus.routes[1].recorded_cooldown!.until) % 1000).toBe(731);
    const terra = answer.models.find((model) => model.id === 'gpt-6.1-terra')!;
    expect(terra.limits.context).toBeNull();
    expect(terra.routes[1].reasoning).toBeNull();
  });

  test('unknown fields are ignored, missing ones are null, unknown enum values are kept', () => {
    const answer = readModelRoutes({
      observed_at: '2026-11-19T18:04:11.5Z',
      future_field: { x: 1 },
      models: [
        {
          id: 'm',
          routes: [
            {
              provider: 'claude',
              kind: 'sponsored',
              priority: 3,
              available: true,
              recorded_cooldown: {
                scope: 'region',
                reason: 'solar_flare',
                until: '2026-11-19T19:00:00Z',
              },
            },
            {
              provider: 'codex',
              recorded_cooldown: { scope: 'model', reason: 'quota', until: 'tomorrow' },
            },
          ],
        },
        { display_name: 'no id: left out' },
        'garbage',
      ],
    });
    expect(answer.models).toHaveLength(1);
    const [first, second] = answer.models[0].routes;
    expect(answer.models[0]).toMatchObject({ display_name: null, owned_by: null });
    expect(answer.models[0].limits).toEqual({ context: null, output: null });
    expect(first).toMatchObject({ kind: 'sponsored', priority: 3, host: null, auth_index: null });
    expect(first).not.toHaveProperty('available');
    expect(first.login).toEqual({ name: null, email: null, label: null });
    expect(first.recorded_cooldown).toMatchObject({
      scope: 'region',
      reason: 'solar_flare',
      model: null,
      http_status: null,
    });
    // A cooldown without a usable time is not shown as one.
    expect(second.recorded_cooldown).toBeNull();
    // Not reported: unknown, never priority 0 (T-74, finding 7).
    expect(second.priority).toBeNull();
  });

  test('release_date: a day or a month as sent; left out, null or anything else is no date', () => {
    const sent = [
      ['a', '2026-11-09'],
      // A source that states only the month: kept as a month, never padded to a day.
      ['b', '2026-06'],
      ['c', null],
      ['d', undefined],
      ['e', ''],
      ['f', '2026'],
      ['g', '2026-11-09T00:00:00Z'],
      ['h', 'November 2026'],
      ['i', 20261109],
    ] as const;
    const dates = [null, null, null, null, null, null, null];
    const routes = readModelRoutes({
      models: sent.map(([id, release_date]) => ({ id, release_date, routes: [] })),
    });
    expect(routes.models.map((model) => model.release_date)).toEqual([
      '2026-11-09',
      '2026-06',
      ...dates,
    ]);
    const names = readVirtualModels({
      others: sent.map(([name, release_date]) => ({ name, release_date, accounts: [] })),
    });
    expect(names.others.map((other) => other.release_date)).toEqual([
      '2026-11-09',
      '2026-06',
      ...dates,
    ]);
    // A gateway from before the field: every model reads as undated.
    const before = readModelRoutes(fixture('model-routes'));
    expect(before.models.length).toBeGreaterThan(0);
    expect(before.models.every((model) => model.release_date === null)).toBe(true);
    expect(
      readVirtualModels(fixture('models/gateway-virtual-models')).others.every(
        (other) => other.release_date === null
      )
    ).toBe(true);
  });

  test('the example virtual-models answer', () => {
    const answer = readVirtualModels(fixture('models/gateway-virtual-models'));
    expect(answer.observed_at).toBe('2026-11-25T10:04:11.482Z');
    expect(answer.only_virtual_models).toEqual({
      enabled: true,
      applies: true,
      not_applied: null,
    });
    expect(answer.applied).toEqual({
      generation: 7,
      config_etag: '"3f1c0e5d9a6b47c2a1f0e8d7c6b5a4938271605f4e3d2c1b0a99887766554433"',
    });
    expect(answer.virtual_models.map((item) => [item.name, item.set_by, item.accounts])).toEqual([
      ['claude-opus-5-5', ['keep'], 3],
      ['opus', ['alias'], 2],
      ['work-fast', ['keep'], 1],
    ]);
    expect(answer.virtual_models[1].copies).toEqual([
      { id: 'opus(high)', accounts: 1 },
      { id: 'team-a/opus', accounts: 1 },
    ]);
    expect(answer.keep_ignored).toEqual([{ value: 'claude-*', reason: 'pattern' }]);
    expect(answer.others[0].accounts).toHaveLength(2);
    expect(answer.refused.names[0]).toMatchObject({ name: 'claude-opus-4-6', requests: 14 });
  });

  test('a virtual-models answer from a newer or broken server degrades to unknowns', () => {
    const answer = readVirtualModels({
      virtual_models: [{ name: 'opus', set_by: ['alias', 'future'] }],
    });
    expect(answer.observed_at).toBeNull();
    expect(answer.only_virtual_models).toEqual({
      enabled: false,
      applies: true,
      not_applied: null,
    });
    expect(answer.applied).toBeNull();
    expect(answer.virtual_models).toEqual([
      { name: 'opus', set_by: ['alias', 'future'], accounts: 0, copies: [] },
    ]);
    expect(answer.others).toEqual([]);
    expect(answer.refused).toBeNull();
  });
});
