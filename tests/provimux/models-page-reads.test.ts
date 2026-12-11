/**
 * What the Models page reads again after its writes, and what it decides on reads that failed, pressed through on
 * the mounted page (its header, its sheets, its reads) with a fake proxy that moves its tag on every write:
 *
 * - a model beyond a key's rows is offered only on the lists' latest answer and the configuration read now: a
 *   Reload whose lists answer 503 offers nothing beyond a key's rows (models-page.md 4.4);
 * - a save re-reads the lists, and a name a key serves by itself stays refused after its first row (rule 2);
 * - a setting written from the settings sheet re-reads the configuration, so the next write carries its new tag;
 * - "Exclude a model" is a sheet that asks before a model typed there is dropped.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import i18n from '../../src/i18n/index';
import { useNotificationStore } from '@/stores';
import { MODELS_PATH } from '@/provimux/pages/models/address';
import { httpError } from '../helpers/aliasesStore';
import { geminiLoginRow, keyListRow } from './support/keyLists';
import type { FakeNode } from './support/miniDom';
import { ownerFixture } from './support/models';
import { mountModelsPage } from './support/modelsPage';
import type { SheetDom } from './support/sheetDom';

type Doc = Record<string, unknown>;
type Families = Record<string, Array<Doc & { keys: Doc[] }>>;

afterAll(async () => {
  await i18n.changeLanguage('en');
});
afterEach(() => {
  useNotificationStore.setState({
    confirmation: { isOpen: false, isLoading: false, options: null },
  });
});

/** The owner's model lists on a server with key lists: its logins, the Gemini key's `logins` row, `keys`. */
const listsWith = (keys: Doc[] = [], logins: Doc[] = [geminiLoginRow()]): Doc => {
  const raw = structuredClone(ownerFixture('model-lists')) as Doc & { logins: Doc[] };
  return { ...raw, logins: [...raw.logins, ...logins], keys };
};

/** GET /provimux/model-lists as the test sets it: each read of the whole list counted, and able to fail. */
function listsRead(initial: Doc) {
  const read = { answer: initial as Doc | 'fail', count: 0 };
  return {
    read,
    handler: (path: string) => {
      if (!path.includes('auth_index')) read.count += 1;
      if (read.answer === 'fail') throw httpError(503, 'model lists unavailable');
      return structuredClone(read.answer);
    },
  };
}

/** Lets the page's reads, writes and a sheet's slide settle. */
const settle = (dom: SheetDom, ms = 30) =>
  dom.actAsync(() => new Promise((resolve) => setTimeout(resolve, ms)));

const dialog = (dom: SheetDom): FakeNode | undefined =>
  dom.findAll((node) => node.getAttribute('role') === 'dialog').at(-1);

/** A node's text, one space between pieces. */
const textOf = (node: FakeNode) => node.textContent.replace(/\s+/g, ' ').trim();

/** The picker's groups in the open sheet, by their account's name. */
const groupsOf = (dom: SheetDom): string[] =>
  (
    dialog(dom)?.findAll(
      (node) => node.tagName === 'SECTION' && !!node.getAttribute('aria-label')
    ) ?? []
  ).map((node) => node.getAttribute('aria-label')!);

/** A model of a group of the open sheet's picker: its box, whether it takes a click, and what it says. */
function pickOf(dom: SheetDom, group: RegExp, model: string) {
  const section = dialog(dom)!.findAll(
    (node) => node.tagName === 'SECTION' && group.test(node.getAttribute('aria-label') ?? '')
  )[0];
  if (!section) throw new Error(`no group ${group} in ${groupsOf(dom).join(' | ')}`);
  const item = section.findAll(
    (node) =>
      node.tagName === 'LI' &&
      node.findAll((code) => code.tagName === 'CODE' && code.textContent === model).length > 0
  )[0];
  if (!item) throw new Error(`no ${model} in ${group}`);
  const input = item.findAll((node) => node.tagName === 'INPUT')[0];
  return {
    input,
    disabled: dom.props(input).disabled === true,
    text: textOf(item),
    tick: () =>
      dom.fire(() =>
        (dom.props(input).onChange as (event: { target: { checked: boolean } }) => void)({
          target: { checked: true },
        })
      ),
  };
}

/** The open sheet's name field, typed into. */
async function typeName(dom: SheetDom, name: string) {
  const input = dialog(dom)!.findAll(
    (node) => node.tagName === 'INPUT' && node.getAttribute('placeholder') === 'e.g. opus'
  )[0];
  await dom.type(input, name);
}

/** The open sheet's button (Create or Save), as its form submits it. */
async function submit(dom: SheetDom) {
  const form = dialog(dom)!.findAll((node) => node.tagName === 'FORM')[0];
  await dom.fire(() =>
    (dom.props(form).onSubmit as (event: { preventDefault: () => void }) => void)({
      preventDefault: () => undefined,
    })
  );
  await settle(dom, 60);
}

/** Whether the open sheet's Create or Save can be pressed. */
const saveDisabled = (dom: SheetDom): boolean => {
  const button = dialog(dom)!.findAll(
    (node) => node.tagName === 'BUTTON' && node.getAttribute('type') === 'submit'
  )[0];
  return dom.props(button).disabled === true;
};

async function openNew(dom: SheetDom) {
  await dom.click(dom.button('New virtual model'));
  await settle(dom);
  expect(dialog(dom)).toBeDefined();
}

async function closeSheet(dom: SheetDom) {
  await dom.click(dialog(dom)!.findAll((node) => node.getAttribute('aria-label') === 'Close')[0]);
  await settle(dom, 400);
  expect(dialog(dom)).toBeUndefined();
}

// --- a Reload whose lists fail offers nothing beyond a key's rows ---------------------------------------------

describe('a Reload whose model lists fail: no key is offered a first row', () => {
  test('the Gemini key set to a fixed list elsewhere, and GET model-lists 503: its models leave the picker', async () => {
    await i18n.changeLanguage('en');
    const lists = listsRead(listsWith());
    const { dom, proxy, teardown } = await mountModelsPage(MODELS_PATH, {
      reads: { '/provimux/model-lists': lists.handler },
    });
    try {
      // Healthy: the row-less Gemini key on Google's host offers its models.
      await openNew(dom);
      expect(pickOf(dom, /^Gemini API key/, 'gemini-2.5-flash').disabled).toBe(false);
      await closeSheet(dom);

      // Elsewhere: the key is set to a fixed list. The lists fail on the Reload; the configuration answers.
      proxy.foreign((doc) => {
        (doc['api-keys'] as Families).gemini[0].keys[0]['fixed-models'] = true;
      });
      lists.read.answer = 'fail';
      await dom.click(dom.button('Reload'));
      await settle(dom, 60);
      expect(proxy.gets().at(-1)).toMatchObject({ path: '/config', tag: proxy.tag() });

      await openNew(dom);
      expect(groupsOf(dom).filter((label) => /^Gemini API key/.test(label))).toEqual([]);
      expect(textOf(dialog(dom)!)).toContain('no model list is set');
      // Nothing to tick, so nothing to create: no write left the page.
      expect(proxy.puts()).toEqual([]);
    } finally {
      teardown();
    }
  });

  test('the lists fail with nothing changed: the answer before is not decided on either', async () => {
    await i18n.changeLanguage('en');
    const lists = listsRead(listsWith());
    const { dom, teardown } = await mountModelsPage(MODELS_PATH, {
      reads: { '/provimux/model-lists': lists.handler },
    });
    try {
      lists.read.answer = 'fail';
      await dom.click(dom.button('Reload'));
      await settle(dom, 60);
      await openNew(dom);
      expect(groupsOf(dom).filter((label) => /^Gemini API key/.test(label))).toEqual([]);
      // Once the lists answer again, the key is offered again.
      await closeSheet(dom);
      lists.read.answer = listsWith();
      await dom.click(dom.button('Reload'));
      await settle(dom, 60);
      await openNew(dom);
      expect(pickOf(dom, /^Gemini API key/, 'gemini-2.5-flash').disabled).toBe(false);
    } finally {
      teardown();
    }
  });

  test('a Claude key whose rows were taken out elsewhere, lists 503: offered nothing, never a first row', async () => {
    await i18n.changeLanguage('en');
    const lists = listsRead(
      listsWith([keyListRow('ak-anthropic-1', 'claude', ['claude-fable-5-2'])])
    );
    const { dom, proxy, teardown } = await mountModelsPage(MODELS_PATH, {
      reads: { '/provimux/model-lists': lists.handler },
    });
    try {
      // With its rows, the key offers what it learned beyond them.
      await openNew(dom);
      expect(pickOf(dom, /^Claude API key/, 'claude-fable-5-2').disabled).toBe(false);
      await closeSheet(dom);

      proxy.foreign((doc) => {
        delete (doc['api-keys'] as Families).claude[0].keys[0].models;
      });
      lists.read.answer = 'fail';
      await dom.click(dom.button('Reload'));
      await settle(dom, 60);

      await openNew(dom);
      expect(groupsOf(dom).filter((label) => /^Claude API key/.test(label))).toEqual([]);
      expect(textOf(dialog(dom)!)).not.toContain('claude-fable-5-2');
      expect(proxy.puts()).toEqual([]);
    } finally {
      teardown();
    }
  });
});

// --- after a key's first row, its own models stay refused as names -------------------------------------------

describe('a save reads the lists again, and a key keeps its models’ names', () => {
  for (const after of ['its keys row', 'the lists as before'] as const) {
    test(`Flash → qa-first, then Flash → gemini-3-pro is refused (lists after the save: ${after})`, async () => {
      await i18n.changeLanguage('en');
      const lists = listsRead(listsWith());
      const { dom, proxy, teardown } = await mountModelsPage(MODELS_PATH, {
        reads: { '/provimux/model-lists': lists.handler },
      });
      try {
        await openNew(dom);
        await typeName(dom, 'qa-first');
        await pickOf(dom, /^Gemini API key/, 'gemini-2.5-flash').tick();
        // The gateway's answer once the key has rows: a keys row with what it learned beyond them.
        if (after === 'its keys row') {
          lists.read.answer = listsWith(
            [
              keyListRow('ak-gemini-1', 'gemini', [
                'gemini-2.5-pro',
                'gemini-3-flash',
                'gemini-3-flash-lite',
                'gemini-3-pro',
              ]),
            ],
            []
          );
        }
        const before = lists.read.count;
        await submit(dom);
        expect(proxy.puts().map((put) => [put.path, put.status])).toEqual([
          ['/config/api-keys/gemini', 200],
        ]);
        const gemini = (proxy.doc()['api-keys'] as Families).gemini[0].keys[0];
        expect(gemini.models).toEqual([
          { name: 'gemini-2.5-flash' },
          { name: 'gemini-2.5-flash', alias: 'qa-first' },
        ]);
        // The lists were read again after the save.
        expect(lists.read.count).toBeGreaterThan(before);
        await settle(dom, 400);

        await openNew(dom);
        await typeName(dom, 'gemini-3-pro');
        const flash = pickOf(dom, /^Gemini API key/, 'gemini-2.5-flash');
        expect(flash.disabled).toBe(true);
        expect(flash.text).toContain('uses this name for another model');
        expect(saveDisabled(dom)).toBe(true);
        expect(proxy.puts()).toHaveLength(1);
      } finally {
        teardown();
      }
    });
  }
});

// --- a setting written from the sheet moves the tag: the page reads it before its next write --------------

describe('the settings sheet’s write of live model lists', () => {
  test('the next priority save carries the tag the setting left, and lands (no 412)', async () => {
    await i18n.changeLanguage('en');
    const { dom, proxy, teardown } = await mountModelsPage(MODELS_PATH);
    // The settings sheet gives the header its focus back on the next frame.
    const previous = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (callback) => setTimeout(() => callback(0), 0) as never;
    try {
      await dom.click(dom.button('Settings'));
      await settle(dom);
      const live = dialog(dom)!.findAll(
        (node) =>
          node.tagName === 'INPUT' &&
          node.getAttribute('aria-label') === "Each login's own model list"
      )[0];
      const tagBefore = proxy.tag();
      await dom.fire(() =>
        (dom.props(live).onChange as (event: { target: { checked: boolean } }) => void)({
          target: { checked: false },
        })
      );
      await settle(dom, 60);
      expect(proxy.puts().map((put) => [put.path, put.body, put.status])).toEqual([
        ['/config/models/live-lists', false, 200],
      ]);
      expect(proxy.tag()).not.toBe(tagBefore);
      // The page read the configuration again, with the tag the setting left.
      expect(
        proxy
          .gets()
          .filter((get) => get.path === '/config')
          .at(-1)?.tag
      ).toBe(proxy.tag());
      await closeSheet(dom);

      // The next write: an API key's priority, from the virtual model's sheet.
      await dom.click(dom.button('Edit haiku'));
      await settle(dom);
      const raise = dialog(dom)!.findAll(
        (node) =>
          node.tagName === 'BUTTON' &&
          (node.getAttribute('aria-label') ?? '').startsWith('Raise the priority of')
      )[0];
      await dom.click(raise);
      const tagNow = proxy.tag();
      await submit(dom);
      expect(proxy.puts().slice(1)).toMatchObject([
        { path: '/config/api-keys/claude', ifMatch: tagNow, status: 200 },
      ]);
      expect(proxy.puts().some((put) => put.status === 412)).toBe(false);
    } finally {
      if (previous) globalThis.requestAnimationFrame = previous;
      else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
      teardown();
    }
  });
});

// --- "Exclude a model" is a sheet that asks before dropping what was typed ------------------------------------

describe('"Exclude a model"', () => {
  test('opens a sheet; a model typed there is not dropped without asking, nor is the page left', async () => {
    await i18n.changeLanguage('en');
    const { dom, router, proxy, teardown } = await mountModelsPage(`${MODELS_PATH}?tab=excluded`);
    try {
      await settle(dom);
      expect(dialog(dom)).toBeUndefined();
      const opener = dom.button('Exclude a model');
      expect(opener.getAttribute('aria-haspopup')).toBe('dialog');
      await dom.click(opener);
      await settle(dom);
      const sheet = dialog(dom)!;
      expect(sheet.getAttribute('aria-modal')).toBe('true');
      expect(textOf(sheet)).toContain('Exclude a model');

      const model = () =>
        dialog(dom)!.findAll(
          (node) =>
            node.tagName === 'INPUT' &&
            (node.getAttribute('placeholder') ?? '').startsWith('claude-opus-4-1, or a pattern')
        )[0];
      await dom.type(model(), 'qa-unwritten-*');

      // The sheet's close asks; keeping on editing keeps it open with the model as typed.
      await dom.click(sheet.findAll((node) => node.getAttribute('aria-label') === 'Close')[0]);
      let asked = useNotificationStore.getState().confirmation;
      expect(asked.isOpen).toBe(true);
      expect(asked.options?.title).toBe('Discard unsaved changes?');
      await dom.fire(() => asked.options?.onCancel?.());
      useNotificationStore.getState().hideConfirmation();
      await settle(dom, 400);
      expect(dialog(dom)).toBeDefined();
      expect(dom.props(model()).value).toBe('qa-unwritten-*');

      // Leaving the page asks too, while the model typed is there.
      await dom.fire(() => void router.navigate('/provimux/accounts'));
      await settle(dom);
      asked = useNotificationStore.getState().confirmation;
      expect(asked.isOpen).toBe(true);
      expect(router.state.location.pathname).toBe(MODELS_PATH);
      await dom.fire(() => asked.options?.onCancel?.());
      useNotificationStore.getState().hideConfirmation();

      // The form's own Cancel asks the same; discarding closes it, and nothing was written.
      const cancel = dialog(dom)!.findAll(
        (node) => node.tagName === 'BUTTON' && node.textContent.trim() === 'Cancel'
      )[0];
      await dom.click(cancel);
      asked = useNotificationStore.getState().confirmation;
      expect(asked.isOpen).toBe(true);
      await dom.fire(() => asked.options?.onConfirm?.());
      useNotificationStore.getState().hideConfirmation();
      await settle(dom, 400);
      expect(dialog(dom)).toBeUndefined();
      expect(proxy.puts()).toEqual([]);

      // Opened again without typing, it closes at once: nothing to lose.
      await dom.click(dom.button('Exclude a model'));
      await settle(dom);
      await dom.click(
        dialog(dom)!.findAll((node) => node.getAttribute('aria-label') === 'Close')[0]
      );
      expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
      await settle(dom, 400);
      expect(dialog(dom)).toBeUndefined();
    } finally {
      teardown();
    }
  });
});
