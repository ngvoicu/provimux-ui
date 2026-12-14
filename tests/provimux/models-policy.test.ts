// The Models page above its three views: the header's actions, "Serve only virtual models" as one line, and
// the sheets everything heavier opens in (the switch's preview, the refused names, the settings with how the
// order is decided). Also the bar's one "Show" select and its one chip, drawn only when something needs
// attention. Pure parts first, then what is drawn in each state, then the page pressed through.
import { afterAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFilesResponse } from '@/types/authFile';
import { readModelRoutes } from '@/provimux/api/normalize';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type {
  ProvimuxModelRoutesResponse,
  ProvimuxVirtualModelsResponse,
} from '@/provimux/api/types';
import { draftEntries, startDraft } from '@/provimux/pages/aliases/draft';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasState } from '@/provimux/pages/aliases/types';
import {
  MODELS_LISTS_SETTINGS_ADDRESS,
  MODELS_PATH,
  settingsOf,
  viewAddress,
  withoutSettings,
  type ModelsView,
} from '@/provimux/pages/models/address';
import { buildNames } from '@/provimux/pages/models/catalogBuild';
import { EMPTY_MODELS_FILTER, type ModelsFilter } from '@/provimux/pages/models/catalogFilter';
import { ModelsBoard, type BoardNames } from '@/provimux/pages/models/ModelsBoard';
import { ModelsPage } from '@/provimux/pages/models/ModelsPage';
import { learnedNamesOf } from '@/provimux/pages/models/notServedFilter';
import type { VirtualModelsWrite } from '@/provimux/pages/models/OnlyVirtualModels';
import { copyKeysOf, othersOf } from '@/provimux/pages/models/onlyVirtualModelsAnswer';
import {
  readSetting,
  setNamesOf,
  virtualModelKeys,
} from '@/provimux/pages/models/onlyVirtualModelsSetting';
import { policyOf } from '@/provimux/pages/models/policyState';
import {
  ATTENTION_VIEWS,
  SHOW_VIEWS,
  attentionOf,
  showCounts,
  type ShowCounts,
} from '@/provimux/pages/models/showViews';
import { viewRows, type ViewRowsInput } from '@/provimux/pages/models/viewRows';
import type { DevinCooling } from '@/provimux/pages/modelRoutes/useDevinCooling';
import {
  BoardUnderHeader,
  OWNER_NOW,
  ownerFixture,
  ownerLists,
  ownerRoutes,
  ownerState,
  ownerUsage,
  panelOf,
  sheetOf,
  tabsOf,
  textOf,
} from './support/models';
import { mountModelsPage } from './support/modelsPage';
import { createSheetDom } from './support/sheetDom';

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

type Doc = Record<string, unknown>;
const noop = () => undefined;
const params = (query: string) => new URLSearchParams(query);
/** Longer than a sheet takes to slide out and hand over (the Sheet's 280 ms, the board's 340). */
const SHEET_OUT = 420;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const credentials = () =>
  normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files;
/** The owner's configuration with a change, read as the page reads it. */
const stateWith = (
  change: (config: Doc) => void,
  etag: string | null = '"owner-1"'
): AliasState => {
  const config = structuredClone(ownerFixture('config')) as Doc;
  change(config);
  return { ...readAliasState(config, credentials()), etag };
};
/** The file's setting: on or off, with what it keeps. */
const withSetting = (enabled: boolean, keep: string[] = []) =>
  stateWith((config) => {
    config.models = { ...(config.models as Doc), 'only-virtual-models': { enabled, keep } };
  });
/** The owner's configuration without the row Provimux ignores: no virtual model needs a look. */
const withoutProblem = () =>
  stateWith((config) => {
    const aliases = (config.oauth as Doc)['model-alias'] as Record<string, Doc[]>;
    aliases.claude = aliases.claude.filter((row) => row.name !== 'claude-sonnet-4-5');
  });

/** The gateway's answer; with only virtual models served when asked, and the names it refused. */
const answerOf = (on: boolean, change?: (raw: Doc) => void): ProvimuxVirtualModelsResponse => {
  const raw = structuredClone(ownerFixture('virtual-models')) as Doc;
  if (on) raw.only_virtual_models = { enabled: true, applies: true, not_applied: null };
  change?.(raw);
  return readVirtualModels(raw);
};
const refusing =
  (...names: string[]) =>
  (raw: Doc) => {
    raw.refused = {
      since: '2026-11-24T13:00:00Z',
      names: names.map((name, at) => ({
        name,
        requests: 14 - at,
        last_at: '2026-11-24T13:58:00Z',
      })),
      truncated: false,
    };
  };
/** The routes the gateway reports: all of them, or only what it serves with the switch on. */
const routesOf = (
  answer: ProvimuxVirtualModelsResponse | null,
  change?: (raw: { models: Array<{ id: string; routes: Doc[] }> }) => void
): ProvimuxModelRoutesResponse => {
  const raw = structuredClone(ownerFixture('model-routes')) as {
    models: Array<{ id: string; routes: Doc[] }>;
  };
  if (answer) {
    const served = new Set(answer.virtual_models.map((model) => model.name.toLowerCase()));
    raw.models = raw.models.filter((model) => served.has(model.id.toLowerCase()));
  }
  change?.(raw);
  return readModelRoutes(raw);
};
/** No route is cooling down. */
const calm = (raw: { models: Array<{ routes: Doc[] }> }) => {
  for (const model of raw.models) {
    for (const route of model.routes) route.recorded_cooldown = null;
  }
};

const devin = (): DevinCooling => ({
  value: false,
  readError: null,
  logins: { enabled: 1, disabled: 0 },
  saving: false,
  read: async () => undefined,
  set: async () => ({ ok: true }),
});
const namesOf = (
  answer: ProvimuxVirtualModelsResponse | null,
  extra: Partial<BoardNames> = {}
): BoardNames => ({
  answer,
  error: null,
  usage: 'known',
  write: async () => true,
  ...extra,
});

/** The board's props on the owner's install: every model served, the switch off, unless told otherwise. */
const boardProps = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
  draft: startDraft(ownerState()),
  locked: false,
  busy: false,
  // Virtual models unless a test names another view (a bare address opens Provider models).
  view: 'virtual',
  routes: ownerRoutes(),
  routesKnown: true,
  routesError: null,
  routesOffsetMs: OWNER_NOW - Date.now(),
  lists: ownerLists(),
  usage: ownerUsage(),
  nowMs: OWNER_NOW,
  filter: EMPTY_MODELS_FILTER,
  onFilter: noop,
  onCommit: async () => 'saved' as const,
  devin: devin(),
  onRoutesChanged: noop,
  names: namesOf(answerOf(false)),
  ...change,
});
/** The same with only virtual models served, in the file and at the gateway. */
const onProps = (answer: ProvimuxVirtualModelsResponse, change: Record<string, unknown> = {}) =>
  boardProps({
    draft: startDraft(withSetting(true)),
    routes: routesOf(answer),
    names: namesOf(answer),
    ...change,
  });
/** The board as drawn, without the icons React asks the document to load ahead of it. */
const renderBoard = (props: Record<string, unknown>) =>
  renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(ModelsBoard, props as never))
  ).replace(/^(<link [^>]*\/>)+/, '');

/** The policy line as drawn: the one section above the tabs. Null when none is drawn. */
const lineOf = (html: string): string | null => {
  const from = html.indexOf('<section data-state=');
  const tabs = html.indexOf('role="tablist"');
  if (from < 0 || (tabs >= 0 && from > tabs)) return null;
  return html.slice(from, html.indexOf('</section>', from) + '</section>'.length);
};
const switchOf = (html: string) => html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? null;
/** The bar under the tabs: the search, "Served by", "Show" and the chip. */
const barOf = (html: string) => {
  const from = html.lastIndexOf('<div', html.indexOf('role="search"'));
  return html.slice(from, html.indexOf('<div id="pmx-models-panel"', from));
};
const chipsOf = (html: string) =>
  [...barOf(html).matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>.*?<\/button>/gs)].map(
    (chip): [string, boolean] => [textOf(chip[0]), chip[1] === 'true']
  );

// --- the settings' address ------------------------------------------------------------------------------------

describe('the address that opens the settings', () => {
  test('closing a deep-linked sheet returns focus to Settings without a prior button press', async () => {
    await i18n.changeLanguage('en');
    const { dom, router, teardown } = await mountModelsPage(MODELS_LISTS_SETTINGS_ADDRESS);
    const previous = globalThis.requestAnimationFrame;
    const frames: FrameRequestCallback[] = [];
    try {
      globalThis.requestAnimationFrame = (callback) => frames.push(callback);
      const settings = dom.button('Settings');
      Object.assign(settings, { focus: () => (dom.document.activeElement = settings) });
      await dom.click(dom.button('Close'));
      await dom.actAsync(() => wait(SHEET_OUT));
      expect(dom.findAll((node) => node.getAttribute('role') === 'dialog')).toHaveLength(0);
      expect(router.state.location.search).toBe('');
      for (const frame of frames) frame(0);
      expect(dom.document.activeElement === settings).toBe(true);
    } finally {
      if (previous) globalThis.requestAnimationFrame = previous;
      else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
      teardown();
    }
  });

  test('?settings=lists names them; any other value, or none, does not', () => {
    expect(settingsOf(params('settings=lists'))).toBe('lists');
    expect(settingsOf(params('tab=provider&settings=lists&q=opus'))).toBe('lists');
    expect(settingsOf(params(''))).toBeNull();
    expect(settingsOf(params('settings='))).toBeNull();
    expect(settingsOf(params('settings=devin'))).toBeNull();
    expect(settingsOf(params('tab=virtual'))).toBeNull();
  });

  test('Accounts links to it; closing the sheet takes it out of the address and keeps the rest', () => {
    expect(MODELS_LISTS_SETTINGS_ADDRESS).toBe(`${MODELS_PATH}?settings=lists`);
    const landed = params(MODELS_LISTS_SETTINGS_ADDRESS.split('?')[1]);
    expect(settingsOf(landed)).toBe('lists');
    expect(withoutSettings(landed).toString()).toBe('');
    expect(withoutSettings(params('tab=provider&settings=lists&q=opus')).toString()).toBe(
      'tab=provider&q=opus'
    );
    // Nothing to take out: the same address, and the one handed in is never changed.
    const plain = params('tab=excluded&model=gpt-5.5');
    expect(withoutSettings(plain).toString()).toBe('tab=excluded&model=gpt-5.5');
    expect(landed.toString()).toBe('settings=lists');
    // A tab pressed while the settings are named keeps them until they are closed, and no longer after.
    expect(viewAddress(landed, 'provider').toString()).toBe('settings=lists&tab=provider');
    expect(viewAddress(withoutSettings(landed), 'provider').toString()).toBe('tab=provider');
  });

  test('the page opens its settings on that address, and closing writes the address without it', () => {
    const page = readFileSync('src/provimux/pages/models/ModelsPage.tsx', 'utf8');
    expect(page).toContain('useState(() => settingsOf(searchParams) !== null)');
    expect(page).toContain('writeAddress(withoutSettings)');
    expect(page).toMatch(/settings=\{settingsOpen\}\s+onSettings=\{showSettings\}/);
    const link = readFileSync('src/provimux/pages/accounts/KeyListStatus.tsx', 'utf8');
    expect(link).toContain('<Link to={MODELS_LISTS_SETTINGS_ADDRESS}');
    expect(link).not.toContain('MODELS_PATH');
  });
});

// --- where the switch stands ------------------------------------------------------------------------------------

describe('where the switch stands', () => {
  const setting = (enabled: boolean) => readSetting(withSetting(enabled).document);
  const home = answerOf(true, (raw) => {
    raw.only_virtual_models = { enabled: true, applies: false, not_applied: 'home' };
  });

  test('off and on, as the gateway applies them; only off asks before it is turned on', () => {
    expect(policyOf({ answer: answerOf(false), setting: setting(false) })).toEqual({
      applied: 'off',
      pending: null,
      where: 'off',
      previews: true,
    });
    expect(policyOf({ answer: answerOf(true), setting: setting(true) })).toEqual({
      applied: 'on',
      pending: null,
      where: 'on',
      previews: false,
    });
  });

  test('a write the gateway has not applied: the switch stands where the file puts it, and asks nothing', () => {
    // Turned on a moment ago: the file says on, the gateway still applies off.
    expect(
      policyOf({ answer: answerOf(false), setting: setting(true), applying: 'applying' })
    ).toEqual({ applied: 'off', pending: 'applying', where: 'on', previews: false });
    expect(policyOf({ answer: answerOf(false), setting: setting(true), applying: 'late' })).toEqual(
      { applied: 'off', pending: 'late', where: 'on', previews: false }
    );
    // Turned off a moment ago: turning it on again is the gateway's own state, so no preview.
    expect(policyOf({ answer: answerOf(true), setting: setting(false), applying: 'late' })).toEqual(
      { applied: 'on', pending: 'late', where: 'off', previews: false }
    );
  });

  test('where the setting does not apply, nothing waits to be applied and nothing is previewed', () => {
    expect(policyOf({ answer: home, setting: setting(true), applying: 'applying' })).toEqual({
      applied: 'not-applied',
      pending: null,
      where: 'not-applied',
      previews: false,
    });
  });
});

// --- "Show" and the one chip ----------------------------------------------------------------------------------

/** What the board hands `viewRows` on the owner's install. */
function rowsInput(
  filter: Partial<ModelsFilter> = {},
  options: { state?: AliasState; routes?: ProvimuxModelRoutesResponse } = {}
): ViewRowsInput {
  const state = options.state ?? ownerState();
  const draft = startDraft(state);
  const answer = answerOf(false);
  const setting = readSetting(state.document);
  const entries = draftEntries(draft);
  return {
    items: buildNames({
      draft,
      routes: options.routes ?? ownerRoutes(),
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      setNames: setNamesOf(answer, setting),
    }),
    onlyVirtual: false,
    alsoServed: copyKeysOf(answer),
    levelKeys: new Set(),
    others: othersOf(answer, virtualModelKeys(answer, setting), ownerUsage()),
    filter: { ...EMPTY_MODELS_FILTER, ...filter },
    entries,
    learned: learnedNamesOf(ownerLists(), entries),
  };
}

describe('"Show": one select of every view, each counted as the tabs count', () => {
  test('six views, "Also paid per token" among them', () => {
    expect([...SHOW_VIEWS]).toEqual(['all', 'several', 'cooling', 'problems', 'learned', 'paid']);
    expect(new Set(SHOW_VIEWS).size).toBe(SHOW_VIEWS.length);
  });

  test('a view’s count is the rows the two lists then show, under the search and "Served by" as they are', () => {
    const input = rowsInput();
    const counted = showCounts(input);
    expect(counted).toEqual({ several: 4, cooling: 2, problems: 1, learned: 0, paid: 0 });
    for (const view of SHOW_VIEWS) {
      if (view === 'all') continue;
      const { shown } = viewRows({ ...input, filter: { ...input.filter, view } });
      expect(counted[view]).toBe(shown.virtual + shown.provider);
    }
    // Whichever view is chosen now, the counts are the same: each option says what choosing it would list.
    expect(showCounts(rowsInput({ view: 'cooling' }))).toEqual(counted);
    // The search narrows them, as it narrows the tabs.
    expect(showCounts(rowsInput({ query: 'sonnet' }))).toEqual({
      several: 1,
      cooling: 0,
      problems: 1,
      learned: 0,
      paid: 0,
    });
    expect(showCounts(rowsInput({ query: 'gemini' }))).toEqual({
      several: 0,
      cooling: 0,
      problems: 0,
      learned: 0,
      paid: 0,
    });
  });
});

describe('the one chip: only what needs attention, the most pressing first', () => {
  const counts = (change: Partial<ShowCounts>): ShowCounts => ({
    several: 0,
    cooling: 0,
    problems: 0,
    learned: 0,
    paid: 0,
    ...change,
  });

  test('a name that needs a look, else a model also paid per token, else a route cooling down', () => {
    expect([...ATTENTION_VIEWS]).toEqual(['problems', 'paid', 'cooling']);
    expect(attentionOf(counts({ problems: 2, paid: 3, cooling: 4 }))).toEqual({
      view: 'problems',
      count: 2,
    });
    expect(attentionOf(counts({ paid: 3, cooling: 4 }))).toEqual({ view: 'paid', count: 3 });
    expect(attentionOf(counts({ cooling: 4 }))).toEqual({ view: 'cooling', count: 4 });
  });

  test('nothing to look at: no chip, however many names have several accounts or were learned', () => {
    expect(attentionOf(counts({}))).toBeNull();
    expect(attentionOf(counts({ several: 9, learned: 7 }))).toBeNull();
  });

  test('on the page: one chip at most, and none when nothing needs attention', async () => {
    await i18n.changeLanguage('en');
    // The owner's install: one virtual model needs a look, two names have a route cooling down. One chip.
    const html = renderBoard(boardProps());
    expect(chipsOf(html)).toEqual([['1 needs a look', false]]);
    // The view it points at is shown as chosen once it is.
    const chosen = renderBoard(
      boardProps({ filter: { ...EMPTY_MODELS_FILTER, view: 'problems' } })
    );
    expect(chipsOf(chosen)).toEqual([['1 needs a look', true]]);
    // That name put right: the routes cooling down are what is left to say.
    const cooling = renderBoard(boardProps({ draft: startDraft(withoutProblem()) }));
    expect(chipsOf(cooling)).toEqual([['2 cooling down', false]]);
    // Nothing cooling down either: no chip at all.
    const quiet = renderBoard(
      boardProps({ draft: startDraft(withoutProblem()), routes: routesOf(null, calm) })
    );
    expect(chipsOf(quiet)).toEqual([]);
    expect(textOf(barOf(quiet))).toBe('Any account Show All');
    // The chip follows the search, as the tabs do: nothing under "gemini" needs a look.
    const searched = renderBoard(
      boardProps({ filter: { ...EMPTY_MODELS_FILTER, query: 'gemini' } })
    );
    expect(chipsOf(searched)).toEqual([]);
  });

  test('no row of counts: nothing says how many virtual models, accounts or learned models there are', async () => {
    await i18n.changeLanguage('en');
    const html = renderBoard(boardProps());
    const bar = textOf(barOf(html));
    expect(bar).toBe('Any account Show All 1 needs a look');
    expect(bar).not.toMatch(/\d+ virtual models?/);
    expect(bar).not.toMatch(/more than one account/i);
    expect(bar).not.toMatch(/\d+ learned/);
    // "Show" is a select, not a row of buttons: one control that opens a list.
    expect(barOf(html).match(/aria-haspopup="listbox"/g)).toHaveLength(2);
    expect(barOf(html)).not.toContain('role="group"');
    // While the reads are out, the chip waits: no count is guessed.
    const reading = renderBoard(boardProps({ routes: null, routesKnown: null }));
    expect(chipsOf(reading)).toEqual([]);
  });
});

// --- the policy line ----------------------------------------------------------------------------------------------

describe('"Serve only virtual models", in one line above the views', () => {
  test('off: what it is, that it is off, how many models are served, and the switch', async () => {
    await i18n.changeLanguage('en');
    const html = renderBoard(boardProps());
    const line = lineOf(html)!;
    expect(textOf(line)).toBe(
      'Serve only virtual models Off · all 41 models served Tools can ask only for your virtual models. Every other model is refused.'
    );
    expect(line).toContain('data-state="off"');
    expect(line).not.toContain('data-tone=');
    expect(line).toContain('role="status"');
    // What it does is the switch's description, kept out of sight.
    const input = switchOf(line)!;
    expect(input).toContain('aria-label="Serve only virtual models"');
    expect(input).toMatch(/aria-describedby="[^"]+"/);
    expect(input).not.toContain('checked');
    expect(input).not.toContain('disabled');
    expect(line).toMatch(/<span id="[^"]+" class="visually-hidden">Tools can ask only/);
    // No warning, no link, no sheet: nothing is refused.
    expect(line).not.toContain('<button');
    expect(html).not.toContain('role="dialog"');
    // The line is the first thing drawn, and the tabs follow it at once.
    expect(html.indexOf('<section data-state=')).toBe(0);
    expect(html.slice(line.length)).toMatch(/^<div><div role="tablist"/);
  });

  test('off: the count is every model, and says so; one model reads in the singular, and no model leaves "Off" alone', async () => {
    await i18n.changeLanguage('en');
    // An install with no virtual model: what is served is the models its accounts offer.
    const lineWith = (models: number) => {
      const answer = answerOf(false, (raw) => {
        raw.virtual_models = [];
        raw.others = (raw.others as Doc[]).slice(0, models);
      });
      return textOf(
        lineOf(
          renderBoard(
            boardProps({
              draft: startDraft({ ...readAliasState({}, []), etag: '"owner-1"' }),
              routes: readModelRoutes({ models: [] }),
              names: namesOf(answer),
            })
          )
        )!
      );
    };
    const lede = 'Tools can ask only for your virtual models. Every other model is refused.';
    // "3 served" beside this setting's name read as three virtual models: the line names what it counts.
    expect(lineWith(3)).toBe(`Serve only virtual models Off · all 3 models served ${lede}`);
    expect(lineWith(1)).toBe(`Serve only virtual models Off · 1 model served ${lede}`);
    // No account offers a model: nothing is counted, and no dot is left before nothing.
    expect(lineWith(0)).toBe(`Serve only virtual models Off ${lede}`);
  });

  test('on, nothing refused: the count of what is not served is the way to the view that lists it', async () => {
    await i18n.changeLanguage('en');
    const html = renderBoard(onProps(answerOf(true)));
    const line = lineOf(html)!;
    expect(textOf(line)).toContain('Serve only virtual models On · 13 served · 28 not served');
    expect(line).toContain('data-state="on"');
    expect(line).toContain('data-tone="on"');
    expect(switchOf(line)).toContain('checked=""');
    expect(switchOf(line)).not.toContain('disabled');
    expect(line.match(/<button[^>]*>/g)).toHaveLength(1);
    expect(line).toMatch(
      /<button type="button"[^>]*title="Show what isn(&#x27;|')t served"[^>]*>28 not served<\/button>/
    );
    expect(textOf(line)).not.toContain('refused: Review');
  });

  test('on, names refused: the line warns with their count, and "Review" opens a sheet', async () => {
    await i18n.changeLanguage('en');
    const one = lineOf(renderBoard(onProps(answerOf(true, refusing('gpt-6.2-sol')))))!;
    expect(textOf(one)).toContain('On · 13 served · 28 not served 1 name refused: Review');
    const two = lineOf(
      renderBoard(onProps(answerOf(true, refusing('gpt-6.2-sol', 'fast-model'))))
    )!;
    expect(textOf(two)).toContain('2 names refused: Review');
    expect(two).toMatch(
      /<button type="button"[^>]*aria-haspopup="dialog"[^>]*>.*2 names refused: Review.*<\/button>/s
    );
    // The names themselves are not on the page: the sheet holds them.
    expect(textOf(two)).not.toContain('fast-model');
    // Off, the gateway refuses nothing: an answer that still lists names draws no warning.
    const off = lineOf(
      renderBoard(boardProps({ names: namesOf(answerOf(false, refusing('gpt-6.2-sol'))) }))
    )!;
    expect(textOf(off)).not.toContain('refused: Review');
    expect(off).not.toContain('<button');
  });

  test('applying: said in words, the switch where the file puts it and waiting; no count of the rule before', async () => {
    await i18n.changeLanguage('en');
    const line = lineOf(
      renderBoard(
        boardProps({
          draft: startDraft(withSetting(true)),
          names: namesOf(answerOf(false), { applying: 'applying' }),
        })
      )
    )!;
    expect(textOf(line)).toContain(
      'Serve only virtual models Applying… · Applying your change. Until the gateway has, it serves the names as before.'
    );
    expect(line).toContain('data-tone="busy"');
    expect(line).toContain('aria-busy="true"');
    expect(textOf(line)).not.toMatch(/\d+ (not )?served/);
    expect(switchOf(line)).toContain('checked=""');
    expect(switchOf(line)).toContain('disabled=""');
  });

  test('not applied in time: a warning in words, and the switch can be used again', async () => {
    await i18n.changeLanguage('en');
    const line = lineOf(
      renderBoard(
        boardProps({
          draft: startDraft(withSetting(true)),
          names: namesOf(answerOf(false), { applying: 'late' }),
        })
      )
    )!;
    expect(textOf(line)).toContain(
      "Serve only virtual models Not applied yet · The gateway hasn't applied your change yet, so it still serves the names as before."
    );
    expect(line).toContain('data-tone="warning"');
    expect(textOf(line)).not.toMatch(/\d+ (not )?served/);
    expect(textOf(line)).not.toMatch(/\bOn\b/);
    expect(switchOf(line)).toContain('checked=""');
    expect(switchOf(line)).not.toContain('disabled');
  });

  test('where it does not apply (Home decides, or another reason): said, the switch disabled, no count', async () => {
    await i18n.changeLanguage('en');
    const notApplied = (reason: string) =>
      lineOf(
        renderBoard(
          boardProps({
            names: namesOf(
              answerOf(true, (raw) => {
                raw.only_virtual_models = { enabled: true, applies: false, not_applied: reason };
              })
            ),
          })
        )
      )!;
    const home = notApplied('home');
    expect(textOf(home)).toContain(
      "Serve only virtual models Doesn't apply · Home decides which names this gateway serves, so this setting doesn't apply here."
    );
    expect(home).toContain('data-state="not-applied"');
    expect(switchOf(home)).toContain('disabled=""');
    expect(textOf(home)).not.toMatch(/\d+ (not )?served/);
    const other = notApplied('later');
    expect(textOf(other)).toContain("Doesn't apply · ");
    expect(textOf(other)).not.toContain('Home decides');
    expect(switchOf(other)).toContain('disabled=""');
  });

  test('the answer could not be read: the same line says so, as an alert, without a switch', async () => {
    await i18n.changeLanguage('en');
    const html = renderBoard(
      boardProps({ names: namesOf(null, { error: 'the gateway answered 500' }) })
    );
    const line = lineOf(html)!;
    expect(line).toContain('data-state="unread"');
    expect(line).toContain('data-tone="warning"');
    expect(line).toContain('role="alert"');
    expect(textOf(line)).toContain('Serve only virtual models');
    expect(textOf(line)).toContain('the gateway answered 500');
    expect(switchOf(line)).toBeNull();
    // The views are still there under it.
    expect(tabsOf(html)).toHaveLength(3);
  });

  test('not answered yet: the line’s place without a word; a gateway without the setting: nothing', async () => {
    await i18n.changeLanguage('en');
    const waiting = renderBoard(boardProps({ names: namesOf(null) }));
    expect(lineOf(waiting)).toBeNull();
    expect(waiting).toMatch(/^<div aria-busy="true" aria-label="Loading…">/);
    expect(
      textOf(waiting.slice(0, waiting.lastIndexOf('<div', waiting.indexOf('role="tablist"'))))
    ).toBe('');
    const without = renderBoard(boardProps({ names: undefined }));
    expect(lineOf(without)).toBeNull();
    expect(without).toMatch(/^<div><div role="tablist"/);
    expect(textOf(without)).not.toContain('Serve only virtual models');
  });

  test('what keeps the page from writing is said under the line while it is on, never left out', async () => {
    await i18n.changeLanguage('en');
    const answer = answerOf(true);
    const untagged = lineOf(
      renderBoard(onProps(answer, { draft: startDraft(withSetting(true, [])), dirty: true }))
    )!;
    expect(textOf(untagged)).toContain(
      'A change to your virtual models is being saved. Wait for it to finish: this setting is written at once.'
    );
    expect(switchOf(untagged)).toContain('disabled=""');
    // Entries the gateway ignores, with the way to take them out.
    const ignored = lineOf(
      renderBoard(
        boardProps({
          names: namesOf(
            answerOf(false, (raw) => {
              raw.keep_ignored = [{ value: 'claude-*', reason: 'pattern' }];
            })
          ),
        })
      )
    )!;
    expect(textOf(ignored)).toContain('Provimux ignores 1 entry of your kept names: claude-*.');
    expect(textOf(ignored)).toContain('Remove it');
  });
});

// --- the sheets -------------------------------------------------------------------------------------------------

describe('the sheets, as drawn', () => {
  test('the preview: its own sheet, with what stops being served and the button that turns it on', async () => {
    await i18n.changeLanguage('en');
    const closed = renderBoard(boardProps());
    expect(closed).not.toContain('role="dialog"');
    const html = renderBoard(boardProps({ policySheet: 'preview' }));
    expect(html.match(/role="dialog"/g)).toHaveLength(1);
    expect(html).toMatch(/role="dialog"[^>]*aria-modal="true"/);
    const sheet = sheetOf(html)!;
    expect(sheet).toContain('What turning it on changes Serve only virtual models');
    expect(sheet).toContain(
      'Tools can ask only for your virtual models. Every other model is refused.'
    );
    expect(sheet).toContain('claude-haiku-5-5');
    expect(sheet).toContain('Cancel');
    expect(html).toMatch(/<button[^>]*class="btn btn-danger[^"]*"[^>]*>/);
    // The five names used in 30 days can each be kept from here.
    expect(html.match(/aria-label="Keep [^"]+"/g)).toHaveLength(5);
    // The page under it is as it was.
    expect(panelOf(html)).toBe(panelOf(closed));
    expect(textOf(lineOf(html)!)).toContain('Off · all 41 models served');
  });

  test('the preview is only for turning it on: on, applying or not applying, it does not open', async () => {
    await i18n.changeLanguage('en');
    expect(renderBoard(onProps(answerOf(true), { policySheet: 'preview' }))).not.toContain(
      'role="dialog"'
    );
    expect(
      renderBoard(
        boardProps({
          draft: startDraft(withSetting(true)),
          names: namesOf(answerOf(false), { applying: 'applying' }),
          policySheet: 'preview',
        })
      )
    ).not.toContain('role="dialog"');
  });

  test('the refused names: their own sheet, each with "Keep" and "Make it a virtual model"', async () => {
    await i18n.changeLanguage('en');
    const answer = answerOf(true, refusing('gpt-6.2-sol', 'fast-model'));
    expect(renderBoard(onProps(answer))).not.toContain('role="dialog"');
    const html = renderBoard(onProps(answer, { policySheet: 'refused' }));
    expect(html.match(/role="dialog"/g)).toHaveLength(1);
    const dialog = html.slice(html.lastIndexOf('<div', html.indexOf('role="dialog"')));
    const sheet = textOf(dialog);
    expect(sheet).toContain('Names asked for and refused');
    expect(sheet).toContain("Tools asked for 2 names that aren't served");
    expect(sheet).toMatch(/gpt-6\.2-sol 14 times · last 2 minutes ago/);
    expect(sheet).toMatch(/fast-model 13 times/);
    // A model an account offers can be kept under its own name; a name no account offers cannot.
    expect(dialog.match(/aria-label="Keep [^"]+"/g)).toEqual(['aria-label="Keep gpt-6.2-sol"']);
    expect(dialog).toContain('aria-label="Make gpt-6.2-sol a virtual model"');
    expect(dialog).toContain('aria-label="Make fast-model a virtual model"');
    expect(dialog).toMatch(/<ul[^>]*aria-label="Names asked for and refused"/);
    // Emptied while open (the last name was kept): the sheet says so and stays.
    const emptied = sheetOf(renderBoard(onProps(answerOf(true), { policySheet: 'refused' })))!;
    expect(emptied).toContain('Names asked for and refused');
    expect(emptied).toContain('No name is refused now.');
    expect(emptied).not.toContain('times');
    // Off, nothing is refused: no sheet.
    expect(
      renderBoard(
        boardProps({
          names: namesOf(answerOf(false, refusing('gpt-6.2-sol'))),
          policySheet: 'refused',
        })
      )
    ).not.toContain('role="dialog"');
  });

  test('the settings: one sheet with the cards and how the order is decided; nothing of it on the page', async () => {
    await i18n.changeLanguage('en');
    const closed = renderBoard(boardProps());
    for (const part of [
      'Devin: quota pause per model',
      'OpenRouter, built in',
      "Each login's own model list",
      'How the order is decided',
    ]) {
      expect(textOf(closed)).not.toContain(part);
    }
    const html = renderBoard(boardProps({ settings: true }));
    expect(html.match(/role="dialog"/g)).toHaveLength(1);
    const sheet = sheetOf(html)!;
    expect(sheet).toContain('Settings');
    expect(sheet).toContain(
      'What decides the models this page lists, and the order they are tried in.'
    );
    expect(sheet).toContain('Devin: quota pause per model');
    expect(sheet).toContain('OpenRouter, built in');
    expect(sheet).toContain("Each login's own model list");
    expect(sheet).toContain('How the order is decided');
    expect(sheet).toContain('among the routes that can take a new request');
    expect(panelOf(html)).toBe(panelOf(closed));
    // The lists not read yet: the sheet opens and waits, the order note already there.
    const reading = renderBoard(boardProps({ settings: true, lists: null, listsReading: true }));
    expect(reading).toContain('role="dialog"');
    expect(sheetOf(reading)).toContain('How the order is decided');
    expect(sheetOf(reading)).not.toContain("Each login's own model list");
  });
});

// --- the header ------------------------------------------------------------------------------------------------

describe('the page’s header', () => {
  test('Reload, Settings, New virtual model, in that order; the lede is one sentence', async () => {
    await i18n.changeLanguage('en');
    const router = createMemoryRouter([{ path: MODELS_PATH, element: createElement(ModelsPage) }], {
      initialEntries: [MODELS_PATH],
    });
    const html = renderToStaticMarkup(createElement(RouterProvider, { router }));
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
    expect(textOf(header)).toBe(
      'Models Every model name your tools can send, and what serves it, in the order Provimux tries. Reload Settings New virtual model'
    );
    const buttons = header.match(/<button[^>]*>/g)!;
    expect(buttons).toHaveLength(3);
    // The two that open a sheet say so; nothing is read yet, so neither can be pressed.
    expect(buttons[0]).not.toContain('aria-haspopup');
    expect(buttons[1]).toContain('aria-haspopup="dialog"');
    expect(buttons[1]).toContain('disabled=""');
    expect(buttons[2]).toContain('aria-haspopup="dialog"');
    expect(buttons[2]).toContain('disabled=""');
    expect(buttons[2]).toContain('btn-primary');
    // Nothing below the header until the configuration is read.
    expect(html).not.toContain('role="tablist"');
  });

  test('the board draws no "New virtual model" of its own beside the tabs, in any view', async () => {
    await i18n.changeLanguage('en');
    for (const view of ['virtual', 'provider', 'excluded'] as ModelsView[]) {
      const html = renderBoard(boardProps({ view }));
      expect(textOf(html.slice(0, html.indexOf('<div id="pmx-models-panel"')))).not.toContain(
        'New virtual model'
      );
    }
  });
});

// --- pressed through ----------------------------------------------------------------------------------------------

describe('pressed through', () => {
  function stage(options: {
    on: boolean;
    answer?: ProvimuxVirtualModelsResponse;
    view?: ModelsView;
    settings?: boolean;
  }) {
    const dom = createSheetDom();
    const answer = options.answer ?? answerOf(options.on);
    const writes: VirtualModelsWrite[] = [];
    const filters: ModelsFilter[] = [];
    let refreshed = 0;
    const board = (options.on ? onProps : (_: unknown, change: Doc) => boardProps(change))(answer, {
      view: options.view ?? 'virtual',
      settings: options.settings,
      onFilter: (next: ModelsFilter) => filters.push(next),
      names: namesOf(answer, {
        write: async (write) => {
          writes.push(write);
          return true;
        },
        refreshUsage: () => {
          refreshed += 1;
        },
      }),
    });
    dom.render(createElement(MemoryRouter, null, createElement(BoardUnderHeader, { board })));
    const dialogs = () => dom.findAll((node) => node.getAttribute('role') === 'dialog');
    const inDialog = (name: string) => {
      const found = dialogs()
        .at(-1)
        ?.findAll(
          (node) =>
            node.tagName === 'BUTTON' &&
            (node.getAttribute('aria-label') === name || node.textContent.trim() === name)
        )[0];
      if (!found) throw new Error(`not in the sheet: ${name}`);
      return found;
    };
    const toggle = (checked: boolean) =>
      dom.fire(() =>
        (
          dom.props(
            dom.find(
              'the switch',
              (node) =>
                node.tagName === 'INPUT' &&
                node.getAttribute('aria-label') === 'Serve only virtual models'
            )
          ).onChange as (event: { target: { checked: boolean } }) => void
        )({ target: { checked } })
      );
    /** A sheet's close was pressed: it slides out, then is gone. */
    const settle = () => dom.actAsync(() => wait(SHEET_OUT));
    return {
      dom,
      writes,
      filters,
      refreshed: () => refreshed,
      dialogs,
      inDialog,
      toggle,
      settle,
    };
  }

  test('turned on while off: the preview opens in a sheet, reads the usage again, and its button is the one write', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ on: false });
    try {
      expect(page.dialogs()).toHaveLength(0);
      await page.toggle(true);
      // Nothing is written by the switch itself.
      expect(page.writes).toHaveLength(0);
      expect(page.refreshed()).toBe(1);
      expect(page.dialogs()).toHaveLength(1);
      expect(page.dialogs()[0].textContent).toContain('What turning it on changes');
      expect(page.dialogs()[0].textContent).toContain('claude-haiku-5-5');

      // Cancel: the sheet goes, nothing was written, and the switch opens it again.
      await page.dom.click(page.inDialog('Cancel'));
      await page.settle();
      expect(page.dialogs()).toHaveLength(0);
      expect(page.writes).toHaveLength(0);
      await page.toggle(true);
      expect(page.dialogs()).toHaveLength(1);
      expect(page.refreshed()).toBe(2);

      // A name kept from the preview is one write of `keep`; the sheet stays.
      await page.dom.click(page.inDialog('Keep claude-haiku-5-5'));
      expect(page.writes).toHaveLength(1);
      expect(page.writes[0]).toMatchObject({
        kind: 'keep',
        names: ['claude-haiku-5-5'],
        body: { enabled: false, keep: ['claude-haiku-5-5'] },
      });
      expect(page.dialogs()).toHaveLength(1);

      // The sheet's own button turns it on: the whole setting, once, and the sheet closes.
      const confirm = page
        .dialogs()[0]
        .findAll(
          (node) => node.tagName === 'BUTTON' && /^Turn on/.test(node.textContent.trim())
        )[0];
      await page.dom.click(confirm);
      expect(page.writes).toHaveLength(2);
      expect(page.writes[1]).toMatchObject({ kind: 'on', id: 'switch', body: { enabled: true } });
      await page.settle();
      expect(page.dialogs()).toHaveLength(0);
    } finally {
      page.dom.teardown();
    }
  });

  test('turned off while on: written at once, with no sheet', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ on: true });
    try {
      await page.toggle(false);
      expect(page.writes).toHaveLength(1);
      expect(page.writes[0]).toMatchObject({ kind: 'off', id: 'switch', body: { enabled: false } });
      expect(page.dialogs()).toHaveLength(0);
    } finally {
      page.dom.teardown();
    }
  });

  test('"Review": the refused names in a sheet; "Keep" writes there, "Make it a virtual model" hands over to the virtual model sheet', async () => {
    await i18n.changeLanguage('en');
    const page = stage({
      on: true,
      answer: answerOf(true, refusing('gpt-6.2-sol', 'fast-model')),
    });
    try {
      expect(page.dialogs()).toHaveLength(0);
      await page.dom.click(page.dom.button('2 names refused: Review'));
      expect(page.dialogs()).toHaveLength(1);
      expect(page.dialogs()[0].textContent).toContain("Tools asked for 2 names that aren't served");

      // Keep, straight from the sheet: one write of the name, and the sheet stays for the next one.
      await page.dom.click(page.inDialog('Keep gpt-6.2-sol'));
      expect(page.writes).toHaveLength(1);
      expect(page.writes[0]).toMatchObject({
        kind: 'keep',
        names: ['gpt-6.2-sol'],
        body: { enabled: true, keep: ['gpt-6.2-sol'] },
      });
      expect(page.dialogs()).toHaveLength(1);

      // Make it a virtual model: this sheet closes first, then the other opens with the name typed.
      await page.dom.click(page.inDialog('Make fast-model a virtual model'));
      expect(
        page.dialogs().filter((dialog) => dialog.textContent.includes('New virtual model'))
      ).toHaveLength(0);
      await page.settle();
      const open = page.dialogs();
      expect(open).toHaveLength(1);
      expect(open[0].textContent).toContain('New virtual model');
      expect(open[0].textContent).not.toContain('Names asked for and refused');
      const name = open[0].findAll(
        (node) => node.tagName === 'INPUT' && node.getAttribute('placeholder') === 'e.g. opus'
      )[0];
      expect(page.dom.props(name).value).toBe('fast-model');
      // Nothing more was written on the way.
      expect(page.writes).toHaveLength(1);
    } finally {
      page.dom.teardown();
    }
  });

  test('the header’s "Settings" opens the settings sheet, and closing it tells the page', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ on: false });
    try {
      expect(page.dialogs()).toHaveLength(0);
      await page.dom.click(page.dom.button('Settings'));
      expect(page.dialogs()).toHaveLength(1);
      expect(page.dialogs()[0].textContent).toContain('How the order is decided');
      expect(page.dialogs()[0].textContent).toContain("Each login's own model list");
      // Closed: the page is told once the sheet has slid out, and it is gone.
      await page.dom.click(page.inDialog('Close'));
      await page.settle();
      expect(page.dialogs()).toHaveLength(0);
      // And it opens again.
      await page.dom.click(page.dom.button('Settings'));
      expect(page.dialogs()).toHaveLength(1);
    } finally {
      page.dom.teardown();
    }
  });

  test('an address that names the settings: the sheet is open when the page is', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ on: false, settings: settingsOf(params('settings=lists')) !== null });
    try {
      expect(page.dialogs()).toHaveLength(1);
      expect(page.dialogs()[0].textContent).toContain("Each login's own model list");
      // The sheet has slid in (it is not closed in the instant it opens).
      await page.dom.actAsync(() => wait(0));
      await page.dom.click(page.inDialog('Close'));
      await page.settle();
      expect(page.dialogs()).toHaveLength(0);
    } finally {
      page.dom.teardown();
    }
  });

  test('the settings’ "Show its models" closes the sheet, then narrows the list to OpenRouter', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ on: false, settings: true });
    try {
      const show = page
        .dialogs()[0]
        .findAll(
          (node) =>
            node.tagName === 'BUTTON' && /^Show the 7 models OpenRouter/.test(node.textContent)
        )[0];
      expect(show).toBeDefined();
      await page.dom.actAsync(() => wait(0));
      await page.dom.click(show);
      // Not before the sheet is out: the list is narrowed once the page has its scroll back.
      expect(page.filters).toHaveLength(0);
      await page.settle();
      expect(page.dialogs()).toHaveLength(0);
      expect(page.filters.at(-1)).toEqual({ ...EMPTY_MODELS_FILTER, provider: 'openrouter' });
    } finally {
      page.dom.teardown();
    }
  });

  test('the header’s "New virtual model" opens the sheet from every view, once a press', async () => {
    await i18n.changeLanguage('en');
    for (const view of ['virtual', 'provider', 'excluded'] as ModelsView[]) {
      const page = stage({ on: false, view });
      try {
        // Drawn without a press: no sheet opens by itself.
        expect(page.dialogs()).toHaveLength(0);
        await page.dom.click(page.dom.button('New virtual model'));
        expect(page.dialogs()).toHaveLength(1);
        expect(page.dialogs()[0].textContent).toContain('Tools send this name.');
      } finally {
        page.dom.teardown();
      }
    }
  });

  test('"Show" lists every view with its count, and choosing one narrows the list; the chip is the short way', async () => {
    await i18n.changeLanguage('en');
    const page = stage({ on: false });
    // The list is placed under its button, inside the window: this DOM measures nothing, so both are given.
    const g = globalThis as Record<string, unknown>;
    const size = [g.innerWidth, g.innerHeight];
    Object.assign(g, { innerWidth: 1440, innerHeight: 1000 });
    try {
      const select = page.dom.find(
        '"Show"',
        (node) =>
          node.tagName === 'BUTTON' &&
          node.getAttribute('aria-haspopup') === 'listbox' &&
          node.textContent.trim() === 'All'
      );
      Object.assign(select.parentNode!, {
        getBoundingClientRect: () => ({
          top: 0,
          left: 0,
          right: 180,
          bottom: 32,
          width: 180,
          height: 32,
        }),
      });
      await page.dom.click(select);
      const options = page.dom.findAll((node) => node.getAttribute('role') === 'option');
      expect(options.map((node) => node.textContent.trim())).toEqual([
        'All',
        'More than one account (4)',
        'Cooling down (2)',
        'Needs a look (1)',
        'Learned (0)',
        'Also paid per token (0)',
      ]);
      await page.dom.click(options[5]);
      expect(page.filters.at(-1)).toEqual({ ...EMPTY_MODELS_FILTER, view: 'paid' });

      // The chip: the view it counts, in one press.
      await page.dom.click(page.dom.button('1 needs a look'));
      expect(page.filters.at(-1)).toEqual({ ...EMPTY_MODELS_FILTER, view: 'problems' });
    } finally {
      page.dom.teardown();
      Object.assign(g, { innerWidth: size[0], innerHeight: size[1] });
    }
  });
});
