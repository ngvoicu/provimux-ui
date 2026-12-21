// Read-only status of `routing.retry.same-account-retry` (`GET /v8/management/provimux/same-account-retry`).
// Covers the released management contract fixture, HTTP 404 stock-v8 graceful hiding, Home mode distinction,
// executor-call counter semantics, raw YAML preservation in useVisualConfig, and all 7 locales.
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parse as parseYaml } from 'yaml';
import i18n from '../../src/i18n/index';
import { useConfigDocument } from '@/features/config/hooks/useConfigDocument';
import { PolicyPanel } from '@/features/routing/components/PolicyPanel';
import { SectionNetwork } from '@/features/config/components/sections/SectionNetwork';
import {
  ProvimuxSameAccountRetry,
  SameAccountRetryView,
  type SameAccountRetryVariant,
} from '@/provimux/routing/SameAccountRetry';
import {
  SAME_ACCOUNT_RETRY_SETTING,
  SAME_ACCOUNT_RETRY_STATE_PATH,
  sameAccountRetryApi,
  type Client,
} from '@/provimux/routing/sameAccountRetryApi';
import {
  formatWaitMs,
  formatWaitRange,
  normalizeSameAccountRetry,
  sameAccountRetryMode,
  type SameAccountRetryLoad,
  type SameAccountRetryState,
} from '@/provimux/routing/sameAccountRetryLogic';
import { useSameAccountRetry } from '@/provimux/routing/useSameAccountRetry';
import { apiClient } from '@/services/api/client';
import { configFileApi } from '@/services/api/configFile';
import { buildConfigPatch } from '@/services/api/configPatch';
import { useAuthStore } from '@/stores';
import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import { runVisualConfig } from '../helpers/visualConfig';
import { createMiniDom } from './support/miniDom';

const contractFixture = JSON.parse(
  readFileSync('tests/provimux/fixtures/same-account-retry.json', 'utf8')
) as Record<string, unknown>;

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});
await i18n.changeLanguage('en');

const plainText = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const noop = () => undefined;

const renderView = (
  load: SameAccountRetryLoad,
  variant: SameAccountRetryVariant = 'policy',
  disabled = false
) =>
  renderToStaticMarkup(
    createElement(SameAccountRetryView, {
      id: 'sar',
      load,
      variant,
      disabled,
      onRead: noop,
    })
  );

const stateOf = (overrides: Partial<SameAccountRetryState> = {}): SameAccountRetryState => ({
  ...normalizeSameAccountRetry(contractFixture)!,
  ...overrides,
});

const apiError = (status: number | undefined, message = `HTTP ${status}`) =>
  Object.assign(new Error(message), { name: 'ApiError', status });

describe('same-account-retry management contract fixture', () => {
  test('matches Provimux released handler fields and types exactly', () => {
    expect(Object.keys(contractFixture).sort()).toEqual([
      'applies',
      'default',
      'enabled',
      'left_during_wait',
      'observed_at',
      'retry_after_max_ms',
      'second_calls',
      'second_calls_with_error',
      'second_calls_without_error',
      'set_in_file',
      'since',
      'wait_max_ms',
      'wait_min_ms',
    ]);
    expect(normalizeSameAccountRetry(contractFixture)).toEqual({
      observedAt: '2026-12-21T10:15:30Z',
      enabled: true,
      setInFile: false,
      defaultEnabled: true,
      applies: true,
      waitMinMs: 500,
      waitMaxMs: 1000,
      retryAfterMaxMs: 2000,
      since: '2026-12-21T08:00:00Z',
      secondCalls: 14,
      secondCallsWithoutError: 11,
      secondCallsWithError: 3,
      leftDuringWait: 2,
    });
  });

  test('rejects malformed or partial payloads instead of pretending the rule is off', () => {
    for (const bad of [
      null,
      'ok',
      {},
      { ...contractFixture, enabled: 'true' },
      { ...contractFixture, applies: undefined },
      { ...contractFixture, wait_min_ms: -1 },
      { ...contractFixture, second_calls: null },
      { ...contractFixture, left_during_wait: Number.NaN },
    ]) {
      expect(normalizeSameAccountRetry(bad)).toBeNull();
    }
  });

  test('API client reads GET /provimux/same-account-retry and distinguishes 200, 404, errors, and AbortError', async () => {
    const requested: string[] = [];
    const client = (impl: (url: string) => Promise<unknown>) =>
      ({
        get: async (url: string) => {
          requested.push(url);
          return impl(url);
        },
      }) as unknown as Client;

    const ok = await sameAccountRetryApi.state(client(async () => contractFixture));
    expect(requested).toEqual([SAME_ACCOUNT_RETRY_STATE_PATH]);
    expect(ok).toEqual({ kind: 'ready', state: stateOf() });

    // Stock CLIProxyAPI v8 answers 404 -> absent (hidden).
    const stockV8 = await sameAccountRetryApi.state(
      client(async () => {
        throw apiError(404);
      })
    );
    expect(stockV8).toEqual({ kind: 'absent' });

    // Non-404 errors and malformed answers surface as errors, never hidden or "off".
    const serviceDown = await sameAccountRetryApi.state(
      client(async () => {
        throw apiError(503, 'service unavailable');
      })
    );
    expect(serviceDown).toEqual({ kind: 'error', message: 'service unavailable' });

    const malformed = await sameAccountRetryApi.state(client(async () => ({ enabled: true })));
    expect(malformed).toEqual({ kind: 'error', message: 'unexpected answer' });

    await expect(
      sameAccountRetryApi.state(
        client(async () => {
          throw new DOMException('aborted', 'AbortError');
        })
      )
    ).rejects.toThrow();
  });
});

describe('read-only status presentation and stock-v8 404 hiding', () => {
  test('hides completely on HTTP 404 and while loading in both policy and config variants', async () => {
    await i18n.changeLanguage('en');
    for (const variant of ['policy', 'config'] as const) {
      expect(renderView({ kind: 'absent' }, variant)).toBe('');
      expect(renderView({ kind: 'loading' }, variant)).toBe('');
    }

    // Mounted in Routing PolicyPanel with 404 absent: adjacent retry controls remain untouched.
    const policyMarkup = renderToStaticMarkup(
      createElement(PolicyPanel, {
        settings: {
          strategy: 'round-robin',
          sessionAffinity: true,
          requestRetry: 3,
          maxRetryCredentials: 0,
        },
        onChange: noop,
        afterRetry: createElement(SameAccountRetryView, {
          id: 'sar',
          load: { kind: 'absent' },
          variant: 'policy',
          onRead: noop,
        }),
      })
    );
    expect(plainText(policyMarkup)).toContain('Failover');
    expect(plainText(policyMarkup)).not.toContain('Same-account retry');
    expect(policyMarkup.match(/type="number"/g)?.length).toBe(2);

    // Before gateway responds, ProvimuxSameAccountRetry renders nothing in Routing or Config.
    expect(renderToStaticMarkup(createElement(ProvimuxSameAccountRetry))).toBe('');
    const networkMarkup = renderToStaticMarkup(
      createElement(SectionNetwork, {
        values: DEFAULT_VISUAL_VALUES,
        disabled: false,
        onChange: noop,
      })
    );
    expect(plainText(networkMarkup)).not.toContain('Same-account retry');
  });

  test('renders enabled default-on state with scope, wait bounds, executor-call counters, and honest billing note', async () => {
    await i18n.changeLanguage('en');
    const markup = renderView({ kind: 'ready', state: stateOf() }, 'config');
    const shown = plainText(markup);

    expect(markup).toContain('data-mode="on"');
    expect(markup).toContain('data-variant="config"');
    expect(shown).toContain('Same-account retry');
    expect(shown).toContain('In effect');
    expect(shown).toContain('Default');
    expect(shown).toContain('Read-only');
    expect(shown).toContain("Anthropic's or OpenAI's own API");
    expect(shown).toContain('500 ms–1 s');
    expect(shown).toContain('Up to 2 s');
    expect(shown).toContain('Second executor calls 14');
    expect(shown).toContain('Returned without error 11');
    expect(shown).toContain('Returned with error 3');
    expect(shown).toContain('Client left during wait 2');
    expect(shown).toContain('not vendor-billed requests');
    expect(markup).toContain(`<code>${SAME_ACCOUNT_RETRY_SETTING}</code>`);
    // Closed disclosure by default; read-only (no form inputs or write buttons).
    expect(markup).toContain('<details');
    expect(markup).not.toContain('open=""');
    expect(markup).not.toContain('<input');
    expect(markup).not.toContain('<button');
  });

  test('distinguishes configured-in-file vs default and renders Home mode clearly', async () => {
    await i18n.changeLanguage('en');

    // Configured true + Home mode (applies === false): warning state, never "In effect" or "Off".
    const homeState = stateOf({ enabled: true, setInFile: true, defaultEnabled: true, applies: false });
    expect(sameAccountRetryMode(homeState)).toBe('home');
    const homeMarkup = renderView({ kind: 'ready', state: homeState }, 'policy');
    const homeText = plainText(homeMarkup);
    expect(homeMarkup).toContain('data-mode="home"');
    expect(homeMarkup).toContain('data-tone="warning"');
    expect(homeText).toContain('Not in effect');
    expect(homeText).toContain('Set in the configuration');
    expect(homeText).toContain('Home mode');
    expect(homeText).toContain('Home owns the accounts');

    // Configured off while gateway default is on.
    const offConfigured = stateOf({
      enabled: false,
      setInFile: true,
      defaultEnabled: true,
      applies: false,
    });
    expect(sameAccountRetryMode(offConfigured)).toBe('off');
    const offText = plainText(renderView({ kind: 'ready', state: offConfigured }));
    expect(offText).toContain('Off');
    expect(offText).toContain('Set in the configuration');
    expect(offText).toContain('the gateway default is on');

    // Process default off (e.g. unset when default is false).
    const offDefault = stateOf({
      enabled: false,
      setInFile: false,
      defaultEnabled: false,
      applies: false,
    });
    const offDefaultText = plainText(renderView({ kind: 'ready', state: offDefault }));
    expect(offDefaultText).toContain('Default');
    expect(offDefaultText).toContain('Off by default');
  });

  test('renders non-404 read failure with alert role and disabled-aware Read again button', async () => {
    await i18n.changeLanguage('en');
    const active = renderView({ kind: 'error', message: 'gateway timeout' }, 'config', false);
    expect(active).toContain('role="alert"');
    expect(plainText(active)).toContain(
      'Could not read same-account retry status from the gateway: gateway timeout'
    );
    expect(active).toContain('Read again');
    expect(active).not.toContain('disabled=""');

    const disabledMarkup = renderView({ kind: 'error', message: 'gateway timeout' }, 'config', true);
    expect(disabledMarkup).toContain('disabled=""');
  });

  test('mounts right under Failover retry controls in Routing PolicyPanel', async () => {
    await i18n.changeLanguage('en');
    const markup = renderToStaticMarkup(
      createElement(PolicyPanel, {
        settings: {
          strategy: 'round-robin',
          sessionAffinity: true,
          requestRetry: 3,
          maxRetryCredentials: 0,
        },
        onChange: noop,
        afterRetry: createElement(SameAccountRetryView, {
          id: 'sar',
          load: { kind: 'ready', state: stateOf() },
          variant: 'policy',
          onRead: noop,
        }),
      })
    );
    const shown = plainText(markup);
    expect(shown.indexOf('Failover')).toBeLessThan(shown.indexOf('Same-account retry'));
    expect(shown.indexOf('Credentials per round')).toBeLessThan(
      shown.indexOf('Same-account retry')
    );
  });

  test('formats wait bounds cleanly for milliseconds, whole seconds, and equal bounds', async () => {
    await i18n.changeLanguage('en');
    const t = i18n.t.bind(i18n);
    expect(formatWaitMs(t, 500)).toBe('500 ms');
    expect(formatWaitMs(t, 1000)).toBe('1 s');
    expect(formatWaitMs(t, 1500)).toBe('1.5 s');
    expect(formatWaitRange(t, 500, 1000)).toBe('500 ms–1 s');
    expect(formatWaitRange(t, 750, 750)).toBe('750 ms');
  });
});

describe('raw YAML preservation in useVisualConfig', () => {
  test('preserves routing.retry.same-account-retry and comments when editing or clearing adjacent retry fields', () => {
    const baseline = [
      'config-version: 8',
      'routing:',
      '  retry:',
      '    request-retry: 3',
      '    max-retry-credentials: 2',
      '    max-retry-interval: 30',
      '    # keep explicit operator override',
      '    same-account-retry: false',
      '',
    ].join('\n');

    // Edit adjacent retry fields: same-account-retry stays false with its comment intact.
    const edited = runVisualConfig(baseline, [
      { requestRetry: '5', maxRetryCredentials: '1', maxRetryInterval: '15' },
    ]);
    const editedYaml = edited.applyVisualChangesToYaml(baseline);
    expect(parseYaml(editedYaml).routing.retry).toEqual({
      'request-retry': 5,
      'max-retry-credentials': 1,
      'max-retry-interval': 15,
      'same-account-retry': false,
    });
    expect(editedYaml).toContain('# keep explicit operator override');
    const patch = buildConfigPatch(baseline, editedYaml);
    expect(patch.patch).toEqual({
      routing: {
        retry: {
          'request-retry': 5,
          'max-retry-credentials': 1,
          'max-retry-interval': 15,
        },
      },
    });
    expect(patch.deletions).toEqual([]);

    // Clear all three visual retry fields: routing.retry is NOT pruned because same-account-retry stays.
    const cleared = runVisualConfig(baseline, [
      { requestRetry: '', maxRetryCredentials: '', maxRetryInterval: '' },
    ]);
    const clearedYaml = cleared.applyVisualChangesToYaml(baseline);
    expect(parseYaml(clearedYaml).routing.retry).toEqual({ 'same-account-retry': false });
    expect(clearedYaml).toContain('# keep explicit operator override');
  });

  test('adopts concurrent raw YAML edits to routing.retry.same-account-retry during visual save rebase', () => {
    const loaded = 'config-version: 8\nrouting:\n  retry:\n    request-retry: 3\n';
    const latestFromServer = [
      'config-version: 8',
      'routing:',
      '  retry:',
      '    request-retry: 3',
      '    same-account-retry: "yes"',
      '',
    ].join('\n');
    const visual = runVisualConfig(loaded, [{ requestRetry: '4' }]);
    const mergedYaml = visual.applyVisualChangesToYaml(latestFromServer);
    expect(parseYaml(mergedYaml).routing.retry).toEqual({
      'request-retry': 4,
      'same-account-retry': 'yes',
    });
  });
});

describe('same-account-retry across all 7 locales', () => {
  const locales = ['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr'] as const;

  for (const locale of locales) {
    test(`renders translated status without raw i18n keys (${locale})`, async () => {
      await i18n.changeLanguage(locale);
      const onMarkup = plainText(renderView({ kind: 'ready', state: stateOf() }, 'config'));
      const homeMarkup = plainText(
        renderView({ kind: 'ready', state: stateOf({ applies: false, setInFile: true }) }, 'policy')
      );
      expect(onMarkup).not.toContain('provimux.same_account_retry');
      expect(homeMarkup).not.toContain('provimux.same_account_retry');
      expect(onMarkup).toContain('14');
      expect(onMarkup).toContain('11');
      expect(onMarkup).toContain('3');
      expect(onMarkup).toContain('2');
      expect(homeMarkup).toContain('Home');
      if (locale !== 'en') {
        expect(onMarkup).not.toContain('Same-account retry');
      }
    });
  }
});

describe('Config Page Reload counter refresh', () => {
  test('Reload bumps reloadToken and re-fetches live same-account-retry counters even when YAML is unchanged', async () => {
    await i18n.changeLanguage('en');
    const unchangedYaml = 'config-version: 8\nrouting:\n  retry:\n    request-retry: 3\n';
    let retryReads = 0;
    const clientClass = Object.getPrototypeOf(apiClient) as typeof apiClient;
    const prevAuth = useAuthStore.getState();

    const yamlSpy = spyOn(configFileApi, 'fetchConfigYaml').mockImplementation(
      async () => unchangedYaml
    );
    const getSpy = spyOn(clientClass, 'get').mockImplementation(async (url: string) => {
      if (url === SAME_ACCOUNT_RETRY_STATE_PATH) {
        retryReads += 1;
        return {
          ...contractFixture,
          second_calls: 10 + retryReads,
          second_calls_without_error: 8 + retryReads,
        };
      }
      return {};
    });

    const dom = createMiniDom();
    let latestDoc: ReturnType<typeof useConfigDocument> | null = null;
    let latestRetry: SameAccountRetryLoad = { kind: 'loading' };

    const okLoad = () => ({ ok: true as const });
    const keepYaml = (yaml: string) => yaml;

    function Harness() {
      const doc = useConfigDocument({
        mode: 'visual',
        visualDirty: false,
        visualParseError: null,
        loadVisualValuesFromYaml: okLoad,
        rebaseVisualValuesFromYaml: okLoad,
        applyVisualChangesToYaml: keepYaml,
      });
      const retry = useSameAccountRetry(doc.reloadToken);
      latestDoc = doc;
      latestRetry = retry.load;
      return null;
    }

    try {
      useAuthStore.setState({
        connectionStatus: 'connected',
        apiBase: 'http://127.0.0.1:8317',
        managementKey: 'fixture-key',
      });
      await dom.actAsync(async () => {
        dom.render(createElement(Harness));
        await Promise.resolve();
        await Promise.resolve();
      });

      const firstToken = latestDoc!.reloadToken;
      expect(firstToken).toBeGreaterThan(0);
      expect(latestDoc!.serverYaml).toBe(unchangedYaml);
      expect(latestRetry).toMatchObject({
        kind: 'ready',
        state: { secondCalls: 10 + retryReads, secondCallsWithoutError: 8 + retryReads },
      });
      const readsBeforeReload = retryReads;

      // Trigger Reload with byte-identical server YAML: reloadToken must still advance and re-fetch counters.
      await dom.actAsync(async () => {
        latestDoc!.handleReload();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(latestDoc!.reloadToken).toBe(firstToken + 1);
      expect(latestDoc!.serverYaml).toBe(unchangedYaml);
      expect(retryReads).toBeGreaterThan(readsBeforeReload);
      expect(latestRetry).toMatchObject({
        kind: 'ready',
        state: { secondCalls: 10 + retryReads, secondCallsWithoutError: 8 + retryReads },
      });
    } finally {
      dom.teardown();
      useAuthStore.setState(prevAuth);
      yamlSpy.mockRestore();
      getSpy.mockRestore();
    }
  });
});
