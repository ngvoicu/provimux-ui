import { afterAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { SystemPage } from '../../src/pages/SystemPage';
import { explicitViewOf, landingView } from '@/provimux/pages/models/address';
import type { ProvimuxModelListsResponse } from '@/provimux/api/types';
import type { DevinCooling } from '@/provimux/pages/modelRoutes/useDevinCooling';
import { ModelsSettings } from '@/provimux/pages/models/ModelsSettings';
import { ownerLists } from './support/models';

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

// Vite supplies this in the browser.
(globalThis as { __APP_VERSION__?: string }).__APP_VERSION__ = '0.0.0-test';

const read = (path: string) => readFileSync(path, 'utf8');
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ');

describe('System links to Models in place of its own catalog', () => {
  const renderSystem = () =>
    renderToStaticMarkup(createElement(MemoryRouter, null, createElement(SystemPage)));

  test('only the duplicate catalog is hidden, leaving both shortcuts and the sidebar visible', async () => {
    await i18n.changeLanguage('en');
    const html = renderSystem();
    const hidden = html.match(/<section\b[^>]* hidden=""[^>]*>[\s\S]*?<\/section>/g) ?? [];
    expect(hidden).toHaveLength(1);
    expect(hidden[0]).toContain(i18n.t('system_info.models_title'));
    expect(hidden[0]).toContain(i18n.t('system_info.models_catalog_refresh_button'));

    const visible = html.replace(hidden[0], '');
    expect(visible).not.toContain(i18n.t('system_info.models_title'));
    expect(visible).toContain(i18n.t('provimux.system.models_line'));
    expect(visible).toContain('href="/config?field=modelCatalog"');
    expect(visible).toContain(i18n.t('system_info.quick_links_title'));
    expect(visible).toContain(i18n.t('system_info.clear_login_title'));
    expect(visible).toContain(i18n.t('provimux.built_on'));
  });

  test('the Models shortcut opens Provider models', async () => {
    await i18n.changeLanguage('en');
    const html = renderSystem();
    const href = /<a[^>]*href="([^"]*)"[^>]*>Open Models<\/a>/.exec(html)?.[1];
    expect(href).toBe('/provimux/models?tab=provider');
    const params = new URLSearchParams(href!.split('?')[1]);
    expect(explicitViewOf(params)).toBe('provider');
    expect(landingView(params, { virtual: 13, provider: 28, excluded: 0 })).toBe('provider');
  });

  test('the line in seven languages', () => {
    for (const language of ['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr']) {
      const own = JSON.parse(read(`src/provimux/locales/${language}.json`)).provimux;
      expect(own.system.models_line).toBeTruthy();
      expect(own.system.models_link).toBeTruthy();
      expect(own.link_console).toBeTruthy();
      expect(own.models.lists_off_hint).toBeTruthy();
    }
  });
});

describe("Models: the catalog update stays reachable", () => {
  const devin = {
    value: false,
    readError: null,
    logins: { enabled: 0, disabled: 0 },
    saving: false,
    read: async () => undefined,
    set: async () => ({ ok: true }),
  } as unknown as DevinCooling;
  const render = (liveLists: boolean) => {
    const lists = ownerLists() as ProvimuxModelListsResponse;
    return textOf(
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(ModelsSettings, {
            models: [],
            offsetMs: 0,
            nowMs: 0,
            devin,
            withDevin: false,
            withOpenRouter: false,
            lists: { ...lists, options: { ...lists.options, live_lists: liveLists } },
            onRoutesChanged: () => undefined,
            onListsChanged: () => undefined,
            onShowOpenRouter: () => undefined,
          })
        )
      )
    );
  };

  test('live lists on: "Refresh lists now" updates the catalog too, and says so', async () => {
    await i18n.changeLanguage('en');
    const text = render(true);
    expect(text).toContain('Refresh lists now');
    expect(text).not.toContain('Sync model catalog');
    expect(text).toContain('It updates the shared model catalog too.');
  });

  test('live lists off: "Sync model catalog" beside it, Auth Files\' own action', async () => {
    await i18n.changeLanguage('en');
    const text = render(false);
    expect(text).toContain('Refresh lists now');
    expect(text).toContain('Sync model catalog');
    expect(text).toContain('Sync model catalog updates the shared model catalog alone.');
    const source = read('src/provimux/pages/models/ModelsSettings.tsx');
    expect(source).toContain(
      "import { useModelCatalogSync } from '@/features/authFiles/hooks/useModelCatalogSync';"
    );
    expect(read('src/features/authFiles/hooks/useModelCatalogSync.ts')).toContain(
      'refreshCatalog: () => modelsApi.refreshCatalog()'
    );
  });
});
