/**
 * Models: a row is one line while it is closed (its name, its marks, who serves it, one action at most) and
 * holds its routes, its details and its other actions once it is opened.
 *
 * "One action" counts the buttons that do something to the name: Edit, Make a virtual model, Keep. What only
 * opens the row is not an action and is told apart by `aria-expanded`: its chevron, and its "Excluded in N
 * places" mark, which opens the same row.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { readModelRoutes } from '@/provimux/api/normalize';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type {
  ProvimuxModelRoutesResponse,
  ProvimuxVirtualModelsResponse,
} from '@/provimux/api/types';
import { startDraft } from '@/provimux/pages/aliases/draft';
import type { AliasState } from '@/provimux/pages/aliases/types';
import type { ModelsView } from '@/provimux/pages/models/address';
import type { NameItem } from '@/provimux/pages/models/catalog';
import { EMPTY_MODELS_FILTER, type ModelsFilter } from '@/provimux/pages/models/catalogFilter';
import { ModelsBoard, type BoardNames } from '@/provimux/pages/models/ModelsBoard';
import { NameCard } from '@/provimux/pages/models/NameCard';
import { Rows } from '@/provimux/pages/models/OnlyVirtualModelsRows';
import { lineGroups } from '@/provimux/pages/models/rowGroups';
import type { DevinCooling } from '@/provimux/pages/models/useDevinCooling';
import { createSheetDom } from './support/sheetDom';
import {
  OWNER_NOW,
  lockOf,
  nameOf,
  ownerFixture,
  ownerLists,
  ownerNames,
  ownerRoutes,
  ownerState,
  ownerUsage,
  renderCard,
  textOf,
} from './support/models';

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

type Doc = Record<string, unknown>;
const noop = () => undefined;
const devin = (): DevinCooling => ({
  value: false,
  readError: null,
  logins: { enabled: 1, disabled: 0 },
  saving: false,
  read: async () => undefined,
  set: async () => ({ ok: true }),
});

/** The gateway's answer; with the switch on when asked. */
const answerOf = (on: boolean, change?: (raw: Doc) => void): ProvimuxVirtualModelsResponse => {
  const raw = structuredClone(ownerFixture('virtual-models')) as Doc;
  if (on) raw.only_virtual_models = { enabled: true, applies: true, not_applied: null };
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

interface BoardOptions {
  on?: boolean;
  tab: ModelsView;
  /** Every row drawn open; closed, as the page starts them, when not given. */
  open?: boolean;
  locked?: boolean;
  state?: AliasState;
  filter?: Partial<ModelsFilter>;
  answer?: ProvimuxVirtualModelsResponse;
  /** The routes the gateway reports; the owner's, narrowed to what is served, unless given. */
  routes?: ProvimuxModelRoutesResponse;
}

const boardProps = (options: BoardOptions) => {
  const answer = options.answer ?? answerOf(options.on === true);
  const names: BoardNames = { answer, error: null, usage: 'known', write: async () => true };
  return {
    draft: startDraft(options.state ?? ownerState()),
    locked: options.locked === true,
    busy: false,
    view: options.tab,
    routes: options.routes ?? (options.on ? routesServing(answer) : ownerRoutes()),
    routesKnown: true,
    routesError: null,
    routesOffsetMs: OWNER_NOW - Date.now(),
    lists: ownerLists(),
    usage: ownerUsage(),
    nowMs: OWNER_NOW,
    filter: { ...EMPTY_MODELS_FILTER, ...options.filter },
    onFilter: noop,
    onCommit: async () => 'saved' as const,
    devin: devin(),
    onRoutesChanged: noop,
    onWriteExclusion: async () => true,
    onWriteExclusions: async () => 'all' as const,
    names,
    rowsOpen: options.open,
  };
};

/** The view's list as the board draws it: what follows its tabs. */
function renderBoard(options: BoardOptions): string {
  const html = renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(ModelsBoard, boardProps(options)))
  );
  return html.slice(html.indexOf('<div id="pmx-models-panel"'));
}

interface Row {
  name: string;
  /** The buttons that do something to the name, by their accessible name. */
  actions: string[];
  /** What opens the row, and whether it is open: its chevron, and its "Excluded in N places" mark. */
  openers: Array<{ name: string; expanded: boolean }>;
  routeLines: number;
  switches: number;
  html: string;
}

const labelOf = (tag: string, inner: string) =>
  /\saria-label="([^"]*)"/.exec(tag)?.[1] ?? textOf(inner);

function readRow(name: string, html: string): Row {
  const actions: string[] = [];
  const openers: Row['openers'] = [];
  for (const [, tag, inner] of html.matchAll(/(<button\b[^>]*>)(.*?)<\/button>/gs)) {
    const expanded = /\saria-expanded="(true|false)"/.exec(tag)?.[1];
    if (expanded) openers.push({ name: labelOf(tag, inner), expanded: expanded === 'true' });
    else actions.push(labelOf(tag, inner));
  }
  return {
    name,
    actions,
    openers,
    routeLines: (/<ol\b.*?<\/ol>/s.exec(html)?.[0].match(/<li\b/g) ?? []).length,
    switches: (html.match(/<input[^>]*type="checkbox"/g) ?? []).length,
    html,
  };
}

/** The rows of a list drawn closed: a name's row is an article, a model that is not served a list item. */
function closedRows(html: string): Row[] {
  const rows: Row[] = [];
  for (const [article, name] of html.matchAll(
    /<article\b[^>]*aria-label="([^"]*)"[^>]*>.*?<\/article>/gs
  )) {
    rows.push(readRow(name, article));
  }
  // Closed, a row holds no list of its own, so no item is inside another.
  for (const [item] of html
    .replace(/<article\b.*?<\/article>/gs, '')
    .matchAll(/<li\b[^>]*>.*?<\/li>/gs)) {
    const name = /<code[^>]*>([^<]*)<\/code>/.exec(item)?.[1];
    if (name) rows.push(readRow(name, item));
  }
  return rows;
}

const card = (item: NameItem, more: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(NameCard, {
        id: 'row',
        item,
        routesKnown: true,
        offsetMs: OWNER_NOW - Date.now(),
        locked: false,
        onNewName: noop,
        onEdit: noop,
        onCommit: async () => 'saved' as const,
        ...more,
      })
    )
  );

describe('a closed row', () => {
  test('beside its name, only what acts on the whole row: Edit, or Exclude with the row’s way to serve it; no route line and no switch', async () => {
    await i18n.changeLanguage('en');
    const seen: Record<string, number> = {};
    for (const on of [false, true]) {
      for (const tab of ['virtual', 'provider'] as const) {
        // As the view opens, and under a search, which folds nothing away.
        const rows = [
          ...closedRows(renderBoard({ on, tab })),
          ...closedRows(renderBoard({ on, tab, filter: { query: 'claude' } })),
        ];
        seen[`${on ? 'on' : 'off'} ${tab}`] = rows.length;
        for (const row of rows) {
          // A virtual model: Edit. A provider model: Exclude, then Make a virtual model while it is served and
          // Keep while it is not. Each button names its row.
          expect({ row: row.name, actions: row.actions }).toEqual({
            row: row.name,
            actions:
              tab === 'virtual'
                ? [`Edit ${row.name}`]
                : [
                    `Exclude ${row.name}`,
                    on ? `Keep ${row.name}` : `Make a virtual model with ${row.name}`,
                  ],
          });
          // Its chevron, closed; the row says what it opens.
          expect(row.openers[0]).toEqual({
            name: expect.stringMatching(
              new RegExp(
                `^(Routes and details of|Accounts that offer) ${row.name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`
              )
            ),
            expanded: false,
          });
          expect(row.openers.every((opener) => !opener.expanded)).toBe(true);
          expect([row.name, row.routeLines, row.switches]).toEqual([row.name, 0, 0]);
          expect(row.html).not.toContain('Add models under this name');
        }
      }
    }
    // Every row of the owner's install was looked at: a view without rows would pass the checks above.
    expect(seen).toEqual({
      'off virtual': 17,
      'off provider': 13,
      'on virtual': 17,
      'on provider': 13,
    });
  });

  test('says who serves the name, and counts its accounts only where they are more than one', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const items = ownerNames(draft);
    const closed = (key: string) =>
      textOf(renderCard(nameOf(items, key), draft, undefined, { closed: true }));
    expect(closed('opus')).toBe(
      'opus Virtual model Served by: Claude subscription 1840 requests in 30 days Edit'
    );
    expect(closed('claude-opus-5-5')).toBe(
      'claude-opus-5-5 Virtual model Cooling down Served by: Claude subscription Devin subscription Claude API key paid per token OpenRouter paid per token 4 accounts · 960 requests in 30 days Edit'
    );
    // The groups are the accounts the name counts: they add up to it, for every name.
    for (const item of items) {
      const groups = lineGroups(item.lines, true);
      expect([item.key, groups.reduce((sum, group) => sum + group.count, 0)]).toEqual([
        item.key,
        item.accounts,
      ]);
    }
  });

  test('carries the marks its routes would show: needs a look, also paid per token, learned, cooling down, kept', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const items = ownerNames(draft);
    const opus = nameOf(items, 'claude-opus-5-5');
    // Cooling down: one of its routes is, which only the open row's line said before.
    expect(opus.lines.some((line) => line.cooldown !== null)).toBe(true);
    const cooling = card(opus);
    expect(textOf(cooling)).toContain('Cooling down');
    expect(cooling).toContain(
      'title="A route of this name is cooling down. Open the row to see which one, and for how long."'
    );
    expect(textOf(card(nameOf(items, 'opus')))).not.toContain('Cooling down');

    const sonnet = nameOf(items, 'claude-sonnet-5-5');
    expect(textOf(card({ ...sonnet, problems: ['mixed'] }))).toContain('Needs a look');
    expect(textOf(card(sonnet))).not.toContain('Needs a look');

    // Learned: a key serves it from its service's list. The mark names the service.
    const learnedLines = sonnet.lines.map((line, index) =>
      index === sonnet.lines.length - 1 ? { ...line, learned: true } : line
    );
    const learned = card({ ...sonnet, learned: true, lines: learnedLines });
    expect(textOf(learned)).toContain('claude-sonnet-5-5 learned Served by:');
    // A subscription serves it too, and the key is tried first: the warning takes the mark's place.
    const paid = textOf(
      card({ ...sonnet, learned: true, lines: learnedLines, paid: 'key-first' as NameItem['paid'] })
    );
    expect(paid).toContain('also paid per token');
    expect(paid).not.toContain(' learned ');

    const kept = textOf(
      card({ ...sonnet, virtual: true, kept: true, aliased: false }, { onUnkeep: noop })
    );
    expect(kept).toContain('claude-sonnet-5-5 kept under its own name Served by:');
    // Its one action is Edit; Stop keeping waits in the open row.
    expect(kept).toContain('Edit');
    expect(kept).not.toContain('Stop keeping');
  });
});

describe('when a provider model was released, on its closed row', () => {
  // What the gateway states: a day, a month where the source gives no day, or nothing.
  // Three of the models the owner's tools used, so the view lists them without a search.
  const DATES: Record<string, string> = { 'gpt-6.1-codex': '2026-11-09', 'swe-2-flash': '2026-06' };
  const dated = <T extends { release_date?: string | null }>(name: string, model: T): T => ({
    ...model,
    release_date: DATES[name] ?? model.release_date,
  });
  const routesDated = () => {
    const routes = ownerRoutes();
    return {
      ...routes,
      models: routes.models.map((model) =>
        // A virtual model's routes carry no date of one model; one is sent here to see it is not drawn.
        dated(model.id, model.id === 'opus' ? { ...model, release_date: '2026-01-02' } : model)
      ),
    };
  };
  const answerDated = () => {
    const answer = answerOf(true);
    return { ...answer, others: answer.others.map((other) => dated(other.name, other)) };
  };
  const timeOf = (row: Row) => /<time\b[^>]*>.*?<\/time>/s.exec(row.html)?.[0] ?? null;
  const rowsOf = (options: BoardOptions) =>
    new Map(closedRows(renderBoard(options)).map((row) => [row.name, row]));

  test.each([
    ['served (the switch off)', () => rowsOf({ tab: 'provider', routes: routesDated() })],
    [
      'not served (the switch on)',
      () => rowsOf({ on: true, tab: 'provider', answer: answerDated() }),
    ],
  ])('%s: the date as the gateway states it, "Released" as its title', async (_, draw) => {
    await i18n.changeLanguage('en');
    const rows = draw();
    // A day: printed as it is, with what it is as its title and for a screen reader.
    const day = timeOf(rows.get('gpt-6.1-codex')!)!;
    expect(day).toContain('dateTime="2026-11-09"');
    expect(day).toContain('title="Released 2026-11-09"');
    expect(day).toContain('<span class="visually-hidden">Released 2026-11-09</span>');
    expect(day).toContain('<span aria-hidden="true">2026-11-09</span>');
    // A month stays a month.
    const month = timeOf(rows.get('swe-2-flash')!)!;
    expect(month).toContain('dateTime="2026-06"');
    expect(month).toContain('<span aria-hidden="true">2026-06</span>');
    // No date: nothing is drawn, no placeholder.
    expect(rows.get('gemini-3-flash')).toBeDefined();
    expect(timeOf(rows.get('gemini-3-flash')!)).toBeNull();
    // It is the last thing the row says before its actions.
    const row = rows.get('gpt-6.1-codex')!.html;
    expect(row.indexOf('<time')).toBeGreaterThan(row.indexOf('Served by:'));
    expect(row.indexOf('<time')).toBeLessThan(row.indexOf('<button', row.indexOf('<time')));
    expect(row.slice(row.indexOf('</time>')).match(/<button\b/g)!.length).toBeGreaterThan(0);
  });

  test('a virtual model has no date of its own, and a sheet’s row none', async () => {
    await i18n.changeLanguage('en');
    const virtual = closedRows(renderBoard({ tab: 'virtual', routes: routesDated() }));
    expect(virtual.find((row) => row.name === 'opus')).toBeDefined();
    expect(virtual.filter((row) => row.html.includes('<time'))).toEqual([]);
    // The preview lists the same models in its sheet: its rows stay as they were.
    const preview = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ModelsBoard, {
          ...boardProps({
            tab: 'provider',
            routes: routesDated(),
            answer: {
              ...answerDated(),
              only_virtual_models: { enabled: false, applies: true, not_applied: null },
            },
          }),
          policySheet: 'preview',
        })
      )
    );
    const sheet = preview.slice(preview.lastIndexOf('<div', preview.indexOf('role="dialog"')));
    expect(sheet).toContain('aria-label="Keep gpt-6.1-codex"');
    expect(sheet).not.toContain('<time');
  });

  test('a virtual model under a prefix is no provider model: its row has no date', async () => {
    await i18n.changeLanguage('en');
    // The gateway serves team-a/opus on an account with that prefix: it lists it under opus (copies) and among
    // the routes, where every model carries a date. The page draws it with the virtual models.
    const routes = routesDated();
    const copy = {
      ...structuredClone(routes.models.find((model) => model.id === 'opus')!),
      id: 'team-a/opus',
    };
    expect(copy.release_date).toBe('2026-01-02');
    const answer = answerOf(true, (raw) => {
      const own = (raw.virtual_models as Doc[]).find((model) => model.name === 'opus')!;
      own.copies = [{ id: copy.id, accounts: 1 }];
    });
    const html = renderBoard({
      on: true,
      tab: 'virtual',
      answer,
      routes: { ...routes, models: [...routes.models, copy] },
    });
    expect(html).toContain('Virtual models under a prefix');
    const row = closedRows(html).find((item) => item.name === 'team-a/opus')!;
    expect(row).toBeDefined();
    expect(timeOf(row)).toBeNull();
    // While every model is served it stands among the provider models, still without a date and without "Serve
    // here"; it keeps the place of the Exclude its neighbours have, so its requests stand under theirs.
    const off = rowsOf({
      tab: 'provider',
      answer: {
        ...answer,
        only_virtual_models: { enabled: false, applies: true, not_applied: null },
      },
      routes: { ...routes, models: [...routes.models, copy] },
      filter: { query: 'team-a/opus' },
    }).get('team-a/opus')!;
    expect(off).toBeDefined();
    expect(timeOf(off)).toBeNull();
    expect(off.html).not.toContain('aria-label="Exclude ');
    expect(off.html).toMatch(/<span\b[^>]*data-exclude-slot/);
    expect(timeOf(row)).toBeNull();
    expect(row.html).not.toContain('data-exclude-slot');
  });

  test('a page that cannot write exclusions still says when a provider model was released', async () => {
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ModelsBoard, {
          ...boardProps({ tab: 'provider', routes: routesDated() }),
          onWriteExclusion: undefined,
          onWriteExclusions: undefined,
        })
      )
    );
    const row = closedRows(html.slice(html.indexOf('<div id="pmx-models-panel"'))).find(
      (item) => item.name === 'gpt-6.1-codex'
    )!;
    expect(timeOf(row)).toContain('dateTime="2026-11-09"');
    expect(row.html).not.toContain('aria-label="Exclude ');
  });

  test('in another language the title is translated and the date is not', async () => {
    await i18n.changeLanguage('ru');
    const row = rowsOf({ tab: 'provider', routes: routesDated() }).get('gpt-6.1-codex')!;
    expect(timeOf(row)).toContain('title="Выпущена 2026-11-09"');
    expect(timeOf(row)).toContain('<span aria-hidden="true">2026-11-09</span>');
    await i18n.changeLanguage('en');
  });
});

describe('an open row', () => {
  test('holds every route line, the details, and the actions the closed row leaves out', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const items = ownerNames(draft);
    for (const item of items) {
      const html = renderCard(item, draft);
      const row = readRow(item.name, html);
      expect([item.key, row.routeLines]).toEqual([
        item.key,
        item.lines.filter((line) => line.poolOf === null).length,
      ]);
      // The header is the closed row's, word for word: opening adds, and takes nothing away.
      const closed = textOf(renderCard(item, draft, undefined, { closed: true }));
      expect(textOf(html).startsWith(closed)).toBe(true);
      expect(row.openers[0]).toEqual({
        name: `Routes and details of ${item.name}`,
        expanded: true,
      });
      expect(html).toContain('aria-controls="card-body"');
      expect(html).toContain('<div id="card-body"');
      // A provider model can take more models under its name; a virtual model has Edit for that.
      expect([item.key, row.actions.includes(`Add a model to ${item.name}`)]).toEqual([
        item.key,
        !item.virtual,
      ]);
    }
    const opus = textOf(renderCard(nameOf(items, 'claude-opus-5-5'), draft));
    for (const piece of [
      '1 Subscription Claude office@providers.dev → sends claude-opus-5-5',
      'cooling down, 42 min left (quota)',
      '3 API key OpenRouter openrouter.ai → sends anthropic/claude-opus-5.5',
      'Context 1M from providers.dev',
      'Output 128K from providers.dev',
    ]) {
      expect(opus).toContain(piece);
    }
  });

  test('a kept name: Stop keeping; a problem: its sentence; a paid overlap: its warning with its ways out', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const sonnet = nameOf(ownerNames(draft), 'claude-sonnet-5-5');
    const kept = card(
      { ...sonnet, virtual: true, kept: true, aliased: false },
      { open: true, onUnkeep: noop, keepBlocked: null }
    );
    const actions = readRow('kept', kept).actions;
    expect(actions[0]).toBe('Edit claude-sonnet-5-5');
    expect(actions.at(-1)).toBe('Stop keeping claude-sonnet-5-5');
    // Between them, only what its route lines hold.
    expect(actions.slice(1, -1)).toEqual(['office@providers.dev', 'priority 10', 'priority 0']);
    const mixed = textOf(card({ ...sonnet, problems: ['mixed'] }, { open: true }));
    expect(mixed).toContain('Needs a look');
    expect(mixed).toContain('One provider answers claude-sonnet-5-5 with different models');
    const learnedLines = sonnet.lines.map((line, index) =>
      index === sonnet.lines.length - 1 ? { ...line, learned: true } : line
    );
    const paid = textOf(
      card(
        { ...sonnet, learned: true, lines: learnedLines, paid: 'key-first' as NameItem['paid'] },
        { open: true, onExclude: noop, excludeBlocked: null }
      )
    );
    expect(paid).toContain('also paid per token');
    expect(paid).toContain('learned claude-sonnet-5-5 by itself');
  });

  test('a provider model’s switches are in it, a press away', async () => {
    await i18n.changeLanguage('en');
    const closed = closedRows(renderBoard({ tab: 'provider' }));
    expect(closed.every((row) => row.switches === 0)).toBe(true);
    const open = renderBoard({
      tab: 'provider',
      open: true,
      filter: { query: 'claude-sonnet-5-5' },
    });
    const sonnet = /<article\b[^>]*aria-label="claude-sonnet-5-5".*?<\/article>/s.exec(open)![0];
    expect(
      [...sonnet.matchAll(/<input[^>]*type="checkbox"[^>]*aria-label="([^"]*)"/g)].map(
        ([, label]) => label.replace(/( API key) .*/, '$1')
      )
    ).toEqual([
      'Serve claude-sonnet-5-5 on every Claude subscription',
      'Serve claude-sonnet-5-5 on Claude API key',
    ]);
  });

  test('pressed: the chevron opens the row and closes it again, and nothing else of the row does', async () => {
    await i18n.changeLanguage('en');
    const dom = createSheetDom();
    try {
      dom.render(
        createElement(
          MemoryRouter,
          null,
          createElement(ModelsBoard, boardProps({ tab: 'virtual' }))
        )
      );
      const row = () =>
        dom.find(
          'the row of opus',
          (node) => node.tagName === 'ARTICLE' && node.getAttribute('aria-label') === 'opus'
        );
      const chevron = () =>
        row().findAll(
          (node) =>
            node.tagName === 'BUTTON' &&
            node.getAttribute('aria-label') === 'Routes and details of opus'
        )[0];
      const lines = () => row().findAll((node) => node.tagName === 'OL').length;
      // A real button: the keyboard reaches it and presses it as it does any other.
      expect(chevron().getAttribute('type')).toBe('button');
      expect([chevron().getAttribute('aria-expanded'), lines()]).toEqual(['false', 0]);
      await dom.click(chevron());
      expect([chevron().getAttribute('aria-expanded'), lines()]).toEqual(['true', 1]);
      expect(row().textContent).toContain('priority 10');
      // What it controls is the part that appeared.
      const body = chevron().getAttribute('aria-controls');
      expect(row().findAll((node) => node.getAttribute('id') === body)).toHaveLength(1);
      await dom.click(chevron());
      expect([chevron().getAttribute('aria-expanded'), lines()]).toEqual(['false', 0]);
    } finally {
      dom.teardown();
    }
  });
});

describe('a model that is not served', () => {
  const others = () => {
    const answer = answerOf(true);
    return answer.others;
  };

  test('in the list: Exclude and Keep beside it; opened, it holds its accounts’ switches and "Make a virtual model"', async () => {
    await i18n.changeLanguage('en');
    const closed = closedRows(renderBoard({ on: true, tab: 'provider' }));
    expect(closed.map((row) => row.actions)).toEqual(
      closed.map((row) => [`Exclude ${row.name}`, `Keep ${row.name}`])
    );
    const open = renderBoard({ on: true, tab: 'provider', open: true });
    for (const row of closed) {
      expect(open).toContain(`aria-label="Make a virtual model with ${row.name}"`);
      expect(open).toContain(`aria-label="Keep ${row.name}"`);
    }
    expect((open.match(/<input[^>]*type="checkbox"/g) ?? []).length).toBeGreaterThanOrEqual(
      closed.length
    );
  });

  test('a row with no account to switch still opens: "Make a virtual model" is inside it', async () => {
    await i18n.changeLanguage('en');
    const rows = (open: boolean) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(Rows, {
            items: others()
              .slice(0, 2)
              .map((other) => ({ ...other, key: other.name.toLowerCase(), requests: 0 })),
            status: 'not-served',
            state: {
              answer: answerOf(true),
              setting: { enabled: true, keep: [], unreadable: false },
              virtualKeys: new Set<string>(),
              others: [],
              alsoServed: new Set<string>(),
              usage: 'known',
              usageSince: null,
              applying: null,
              blocked: null,
              busy: false,
              writing: null,
              write: async () => true,
              nowMs: OWNER_NOW,
            },
            make: { open: noop, blocked: null },
            compact: true,
            open,
          } as never)
        )
      );
    const closed = closedRows(rows(false));
    expect(closed).toHaveLength(2);
    for (const row of closed) {
      expect(row.actions).toEqual([`Keep ${row.name}`]);
      expect(row.openers).toEqual([{ name: `Accounts that offer ${row.name}`, expanded: false }]);
    }
    const open = rows(true);
    for (const row of closed) {
      expect(open).toContain(`aria-label="Make a virtual model with ${row.name}"`);
    }
  });

  test('in the preview and the refused names’ sheets a row is as it was: its buttons beside it, nothing to open', async () => {
    await i18n.changeLanguage('en');
    const dialogOf = (options: BoardOptions, policySheet: 'preview' | 'refused') => {
      const html = renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(ModelsBoard, { ...boardProps(options), policySheet })
        )
      );
      expect(html.match(/role="dialog"/g)).toHaveLength(1);
      return html.slice(html.lastIndexOf('<div', html.indexOf('role="dialog"')));
    };
    const preview = dialogOf({ tab: 'virtual' }, 'preview');
    const refusedAnswer = answerOf(true, (raw) => {
      raw.refused = {
        since: '2026-11-24T13:00:00Z',
        names: [{ name: 'gpt-6.2-sol', requests: 14, last_at: '2026-11-24T13:58:00Z' }],
        truncated: false,
      };
    });
    const refused = dialogOf({ on: true, tab: 'virtual', answer: refusedAnswer }, 'refused');
    expect(preview.match(/aria-label="Keep [^"]+"/g)).toHaveLength(5);
    expect(refused).toContain('aria-label="Keep gpt-6.2-sol"');
    expect(refused).toContain('aria-label="Make gpt-6.2-sol a virtual model"');
    for (const dialog of [preview, refused]) {
      // A sheet's row is not compacted: no chevron, and no action waiting behind one.
      expect(dialog).not.toMatch(/aria-label="Accounts that offer /);
      expect(dialog).not.toMatch(/<li[^>]*data-open/);
    }
    // Rows drawn open change the list, never a sheet.
    expect(dialogOf({ tab: 'virtual', open: true }, 'preview')).toBe(preview);
    expect(
      dialogOf({ on: true, tab: 'virtual', answer: refusedAnswer, open: true }, 'refused')
    ).toBe(refused);
  });
});

describe('a locked page', () => {
  test('no control that writes can be pressed, in any view, with every row open; the chevrons still can', async () => {
    await i18n.changeLanguage('en');
    for (const on of [false, true]) {
      for (const tab of ['virtual', 'provider'] as const) {
        const html = renderBoard({ on, tab, open: true, locked: true });
        expect({ on, tab, ...lockOf(html) }).toEqual({ on, tab, locked: true, canWrite: [] });
        const chevrons = [
          ...html.matchAll(
            /<button\b[^>]*aria-label="(?:Routes and details of|Accounts that offer) [^"]*"[^>]*>/g
          ),
        ].map(([tag]) => /\sdisabled=""/.test(tag));
        expect(chevrons.length).toBeGreaterThan(0);
        expect(chevrons).not.toContain(true);
      }
    }
    // The same pages unlocked can write: the check above is not passed by a page without controls.
    const free = lockOf(renderBoard({ tab: 'provider', open: true }));
    expect(free.locked).toBe(false);
    expect(free.canWrite.length).toBeGreaterThan(10);
  });
});

describe('the views that ask for a look', () => {
  test('entering each view opens a previously closed row, which can still be closed in that view', async () => {
    await i18n.changeLanguage('en');
    const dom = createSheetDom();
    try {
      const board = boardProps({ tab: 'virtual' });
      // Give the problem row a cooling route too, so both views keep the same row on screen.
      const routes = board.routes.models;
      routes.find((row) => row.id === 'sonnet')!.routes[0].recorded_cooldown = routes
        .flatMap((row) => row.routes)
        .find((route) => route.recorded_cooldown)!.recorded_cooldown;
      const show = (view: ModelsFilter['view'], query = '') =>
        dom.render(
          createElement(
            MemoryRouter,
            null,
            createElement(ModelsBoard, { ...board, filter: { ...board.filter, view, query } })
          )
        );
      const chevron = () => dom.button('Routes and details of sonnet');
      const expanded = () => chevron().getAttribute('aria-expanded');
      show('all');
      await dom.click(chevron());
      await dom.click(chevron());
      expect(expanded()).toBe('false');
      for (const view of ['problems', 'cooling', 'problems'] as const) {
        show(view);
        expect(expanded()).toBe('true');
        await dom.click(chevron());
        show(view, 'sonnet');
        expect(expanded()).toBe('false');
      }
    } finally {
      dom.teardown();
    }
  });

  test('"Cooling down", "Needs a look" and "Also paid per token" draw their rows open: what is wrong is in sight', async () => {
    await i18n.changeLanguage('en');
    const cooling = renderBoard({ tab: 'virtual', filter: { view: 'cooling' } });
    const rows = [...cooling.matchAll(/<article\b[^>]*>/g)].map(([tag]) => [
      /aria-label="([^"]*)"/.exec(tag)?.[1],
      tag.includes('data-open="true"'),
    ]);
    expect(rows).toEqual([['claude-opus-5-5', true]]);
    expect(textOf(cooling)).toContain('cooling down, 42 min left (quota)');
    // Any other view starts closed.
    for (const view of ['all', 'several', 'learned'] as const) {
      expect(renderBoard({ tab: 'virtual', filter: { view } })).not.toContain('data-open="true"');
    }
  });
});
