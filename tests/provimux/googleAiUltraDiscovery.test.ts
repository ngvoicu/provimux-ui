// Google AI Ultra (Sign in with Google) discovery via Provimux's i18n overlay, 7-locale parity,
// searchable aliases, internal (`google-ultra`) vs public (`google-ai-ultra`) key preservation,
// visual separation from Gemini API keys, CSS-module wrapping overrides, and OAuth setup states
// (empty / partial / complete). Upstream protected `src/features/oauth/` and `src/i18n/locales/`
// remain untouched on disk.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import { parseDocument } from 'yaml';
import {
  getTypeColor,
  getTypeLabel,
  OAUTH_PROVIDER_PRESETS,
  QUOTA_PROVIDER_TYPES,
} from '@/features/authFiles/constants';
import { SectionOAuthBehavior } from '@/features/config/components/sections/SectionOAuthBehavior';
import { searchConfigFields } from '@/features/config/searchIndex';
import { providerLabel } from '@/features/dashboard/utils';
import { OAuthFlowDialog, type OAuthFlowDialogProps } from '@/features/oauth/components/OAuthFlowDialog';
import { resolveFlowView } from '@/features/oauth/flowView';
import type { ProviderFlowState } from '@/features/oauth/hooks/useOAuthFlows';
import { CALLBACK_SUPPORTED, OAUTH_PROVIDERS } from '@/features/oauth/providers';
import { registerProvimuxStrings } from '@/provimux/i18n';
import { serviceOfKey, serviceOfLogin } from '@/provimux/pages/accounts/services';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import { runVisualConfig } from '../helpers/visualConfig';

const LOCALE_IDS = ['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr'] as const;
type LocaleId = (typeof LOCALE_IDS)[number];

const EXPECTED_LABELS: Record<LocaleId, string> = {
  en: 'Google AI Ultra (Sign in with Google)',
  'zh-CN': 'Google AI Ultra（使用 Google 登录）',
  'zh-TW': 'Google AI Ultra（使用 Google 登入）',
  ru: 'Google AI Ultra (Вход через Google)',
  vi: 'Google AI Ultra (Đăng nhập bằng Google)',
  ko: 'Google AI Ultra (Google로 로그인)',
  tr: 'Google AI Ultra (Google ile Oturum Aç)',
};

const GOOGLE_ULTRA_FIELDS = [
  'googleUltraClientId',
  'googleUltraClientSecret',
  'googleUltraClientVersion',
];

const OVERLAY_KEYS = [
  'auth_files.filter_google-ultra',
  'google_ultra_quota.empty_title',
  'google_ultra_quota.empty_desc',
  'auth_login.google_ultra_config_required',
  'auth_login.google_ultra_oauth_title',
  'auth_login.google_ultra_oauth_button',
  'auth_login.google_ultra_oauth_start_error',
] as const;

const readUpstreamLocale = (lng: LocaleId) =>
  JSON.parse(readFileSync(`src/i18n/locales/${lng}.json`, 'utf8')) as Record<string, unknown>;

const makeProvimuxI18n = async (lng: LocaleId) => {
  const instance = createInstance();
  await instance.init({
    lng,
    resources: { [lng]: { translation: readUpstreamLocale(lng) } },
  });
  registerProvimuxStrings(instance);
  return instance;
};

describe('Google AI Ultra (Sign in with Google) via Provimux i18n overlay across all 7 locales', () => {
  test('overlays all 7 Google AI Ultra i18n keys cleanly while leaving upstream locale files untouched on disk', async () => {
    for (const lng of LOCALE_IDS) {
      const upstream = readUpstreamLocale(lng);
      expect((upstream.auth_files as Record<string, string>)['filter_google-ultra']).toBe(
        'Google(SIWG)'
      );

      const i18n = await makeProvimuxI18n(lng);
      const t = i18n.t.bind(i18n);
      const expected = EXPECTED_LABELS[lng];

      expect(t('auth_files.filter_google-ultra')).toBe(expected);
      expect(getTypeLabel(t, 'google-ultra')).toBe(expected);
      expect(getTypeLabel(t, 'google-ai-ultra')).toBe(expected);
      expect(providerLabel('google-ultra', 'Unknown', t)).toBe(expected);
      expect(providerLabel('google-ai-ultra', 'Unknown', t)).toBe(expected);

      for (const key of OVERLAY_KEYS) {
        const value = t(key);
        expect(value, `${lng} ${key}`).toContain(expected);
        expect(value, `${lng} ${key}`).not.toContain('Google(SIWG)');
      }

      // Config OAuth behavior group header uses the overlaid localized label.
      const configMarkup = renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(SectionOAuthBehavior, {
            values: DEFAULT_VISUAL_VALUES,
            disabled: false,
            onChange: () => {},
          })
        )
      );
      expect(configMarkup).toContain(expected);
      expect(configMarkup).not.toContain('Google(SIWG)');
    }
  });

  test('keeps searchable aliases working across all 7 locales', async () => {
    const aliases = [
      'Google AI Ultra',
      'SIWG',
      'Sign in with Google',
      'google-ultra',
      'google-ai-ultra',
      'Google(SIWG)',
    ];

    for (const lng of LOCALE_IDS) {
      const i18n = await makeProvimuxI18n(lng);
      const t = (key: string) => i18n.t(key);
      for (const query of aliases) {
        const matched = searchConfigFields(query, t).map((entry) => entry.fieldId);
        expect(matched.sort(), `${lng} query "${query}"`).toEqual([...GOOGLE_ULTRA_FIELDS].sort());
      }
    }
  });
});

describe('protected upstream OAuth boundary, key preservation, and Gemini API key separation', () => {
  test('keeps upstream protected OAuth provider tile untouched and applies wrapping via Provimux theme overrides', () => {
    const card = OAUTH_PROVIDERS.find((provider) => provider.id === 'google-ultra');
    expect(card).toBeDefined();
    expect(card?.id).toBe('google-ultra');
    // Upstream src/features/oauth/providers.ts is guard-protected and retains its upstream tile constant.
    expect(card?.label).toBe('Google(SIWG)');
    expect(card?.titleKey).toBe('auth_login.google_ultra_oauth_title');
    expect(CALLBACK_SUPPORTED.has('google-ultra')).toBe(true);
    expect(OAUTH_PROVIDER_PRESETS).toContain('google-ultra');
    expect(QUOTA_PROVIDER_TYPES.has('google-ultra')).toBe(true);

    const overridesCss = readFileSync('src/provimux/theme/_overrides.scss', 'utf8');
    expect(overridesCss).toContain("[class*='OAuthFlowDialog-module__headingTitle___']");
    expect(overridesCss).toContain("[class*='ProviderTile-module__main___']");
    expect(overridesCss).toContain('white-space: normal;');
  });

  test('preserves internal google-ultra key and public google-ai-ultra key distinctly', () => {
    expect(normalizeOAuthProviderKey('google-ultra')).toBe('google-ultra');
    expect(normalizeOAuthProviderKey('google-ai-ultra')).toBe('google-ai-ultra');

    expect(providerLabel('google-ultra', 'Unknown')).toBe('Google AI Ultra (Sign in with Google)');
    expect(providerLabel('google-ai-ultra', 'Unknown')).toBe(
      'Google AI Ultra (Sign in with Google)'
    );
    expect(providerLabel('gemini', 'Unknown')).toBe('Gemini');
  });

  test('keeps Google AI Ultra visually and structurally separate from Gemini API keys', () => {
    for (const theme of ['light', 'dark'] as const) {
      expect(getTypeColor('google-ultra', theme)).not.toEqual(getTypeColor('gemini', theme));
    }

    expect(serviceOfKey('gemini', null, null)).toBe('gemini');
    expect(serviceOfLogin('google-ultra')).toBeNull();
  });
});

describe('Google AI Ultra OAuth setup states (empty / partial / complete)', () => {
  const renderDialog = async (state: ProviderFlowState, lng: LocaleId = 'en') => {
    const i18n = await makeProvimuxI18n(lng);
    const t = i18n.t.bind(i18n);
    return {
      t,
      markup: renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(OAuthFlowDialog, {
            open: true,
            providerId: 'google-ultra',
            heading: {
              title: t('auth_login.google_ultra_oauth_title'),
              caption: t('auth_login.method_browser'),
              icon: '',
            },
            state,
            text: (suffix) => t(`auth_login.google_ultra_${suffix}`),
            supportsCallback: true,
            onStart: () => {},
            onCancel: () => {},
            onCallbackChange: () => {},
            onCallbackSubmit: () => {},
            onViewAuthFiles: () => {},
            onConfigure: () => {},
            onClose: () => {},
          } satisfies OAuthFlowDialogProps)
        )
      ),
    };
  };

  const missingFieldOf = (yaml: string) =>
    normalizeConfigResponse(parseDocument(yaml).toJS()).googleUltraMissingField;

  test('empty setup: directs to googleUltraClientId and renders overlaid setup guidance instead of login steps', async () => {
    const emptyYaml = 'config-version: 8\nserver:\n  port: 8317\n';
    const missing = missingFieldOf(emptyYaml);
    expect(missing).toBe('googleUltraClientId');
    expect(resolveFlowView({ missingConfigField: missing })).toBe('setup');

    const { t, markup } = await renderDialog({ missingConfigField: missing });
    expect(markup).toContain('Google AI Ultra (Sign in with Google) OAuth');
    expect(markup).toContain(t('auth_login.config_required_title'));
    expect(markup).toContain(t('auth_login.google_ultra_config_required'));
    expect(markup).toContain(t('auth_login.go_to_config'));
    expect(markup).not.toContain(t('auth_login.google_ultra_oauth_button'));
    expect(markup).not.toContain(t('auth_login.step_open_auth_page'));
  });

  test('partial setup: walks missing fields in order (secret, then version, including whitespace-only)', async () => {
    const base = 'config-version: 8\n';
    const withIdOnly = runVisualConfig(base, [
      { googleUltraClientId: 'fixture-client-id' },
    ]).applyVisualChangesToYaml(base);
    const missingSecret = missingFieldOf(withIdOnly);
    expect(missingSecret).toBe('googleUltraClientSecret');
    expect(resolveFlowView({ missingConfigField: missingSecret })).toBe('setup');

    const { t, markup: partialMarkup } = await renderDialog({ missingConfigField: missingSecret });
    expect(partialMarkup).toContain(t('auth_login.config_required_title'));
    expect(partialMarkup).toContain(t('auth_login.go_to_config'));

    const withIdAndSecret = runVisualConfig(withIdOnly, [
      { googleUltraClientSecret: 'fixture-secret', googleUltraClientVersion: '   ' },
    ]).applyVisualChangesToYaml(withIdOnly);
    const missingVersion = missingFieldOf(withIdAndSecret);
    expect(missingVersion).toBe('googleUltraClientVersion');
    expect(resolveFlowView({ missingConfigField: missingVersion })).toBe('setup');
  });

  test('complete setup: clears missingConfigField and renders idle, waiting flow, and success views', async () => {
    const base = 'config-version: 8\n';
    const completeYaml = runVisualConfig(base, [
      {
        googleUltraClientId: 'fixture-client-id',
        googleUltraClientSecret: 'fixture-secret',
        googleUltraClientVersion: 'app/2.1.0',
      },
    ]).applyVisualChangesToYaml(base);

    const parsed = normalizeConfigResponse(parseDocument(completeYaml).toJS());
    expect(parsed.googleUltraMissingField).toBeUndefined();
    expect(parsed.googleUltraClientVersion).toBe('app/2.1.0');
    expect(completeYaml).toContain('google-ultra:');

    expect(resolveFlowView({})).toBe('idle');
    const idle = await renderDialog({});
    expect(idle.markup).toContain('Start Google AI Ultra (Sign in with Google) Login');
    expect(idle.markup).not.toContain(idle.t('auth_login.config_required_title'));

    const waitingState: ProviderFlowState = {
      status: 'waiting',
      url: 'https://accounts.google.com/o/oauth2/v2/auth?state=fixture',
      state: 'fixture',
    };
    expect(resolveFlowView(waitingState)).toBe('flow');
    const flow = await renderDialog(waitingState);
    expect(flow.markup).toContain(flow.t('auth_login.step_open_auth_page'));
    expect(flow.markup).toContain('accounts.google.com');
    expect(flow.markup).toContain(flow.t('auth_login.oauth_callback_label'));

    expect(resolveFlowView({ status: 'success' })).toBe('success');
    const success = await renderDialog({ status: 'success' });
    expect(success.markup).toContain(success.t('auth_login.google_ultra_oauth_status_success'));
    expect(success.markup).toContain(success.t('auth_login.view_auth_files'));
  });
});
