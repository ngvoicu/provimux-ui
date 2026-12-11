// The mini DOM with what an open sheet touches: focus, the scroll lock's class list, and a search by id. The
// sheet is drawn through a portal into the document's body, so what is drawn is searched from `body`.
import { flushSync } from 'react-dom';
import { createMiniDom, type FakeNode, type MiniDom } from './miniDom';

const noop = () => undefined;

type Shimmed = FakeNode & {
  focus?: () => void;
  scrollIntoView?: () => void;
  querySelectorAll?: () => FakeNode[];
  hasAttribute?: (name: string) => boolean;
  classList?: { add: () => void; remove: () => void };
};

function shim(node: Shimmed): Shimmed {
  node.focus = noop;
  node.scrollIntoView = noop;
  // The sheet asks for what can take focus; none here, so it focuses itself.
  node.querySelectorAll = () => [];
  node.hasAttribute = (name) => node.getAttribute(name) !== null;
  node.classList = { add: noop, remove: noop };
  return node;
}

export interface SheetDom extends MiniDom {
  /** Everything drawn, a sheet's portal included. */
  body: FakeNode;
  /** The props React gave a node: its handlers are called through them. */
  props: (node: FakeNode) => Record<string, unknown>;
  /** Runs a handler, then lets what it started settle (a save answers a tick later). */
  fire: (fn: () => void) => Promise<void>;
  /** The first node that matches; throws with `what` when none does. */
  find: (what: string, predicate: (node: FakeNode) => boolean) => FakeNode;
  findAll: (predicate: (node: FakeNode) => boolean) => FakeNode[];
  /** A button by its accessible name (its label, or its text). */
  button: (name: string) => FakeNode;
  /** Types into an input: its change handler, with the value. */
  type: (input: FakeNode, value: string) => Promise<void>;
  click: (node: FakeNode) => Promise<void>;
}

export function createSheetDom(): SheetDom {
  const dom = createMiniDom();
  const g = globalThis as Record<string, unknown>;
  const savedScrollTo = Object.getOwnPropertyDescriptor(globalThis, 'scrollTo');
  g.scrollTo = noop;

  const doc = dom.document as unknown as {
    createElement: (tag: string) => FakeNode;
    getElementById: (id: string) => FakeNode | null;
    querySelector: () => null;
    body: Shimmed;
    documentElement: Shimmed;
  };
  const create = dom.document.createElement.bind(dom.document);
  doc.createElement = (tag) => shim(create(tag));
  shim(doc.body);
  shim(doc.documentElement);
  doc.querySelector = () => null;
  doc.getElementById = (id) =>
    doc.body.findAll((node) => node.getAttribute('id') === id)[0] ?? null;

  const props = (node: FakeNode): Record<string, unknown> => {
    const key = Object.keys(node).find((k) => k.startsWith('__reactProps$'));
    if (!key) throw new Error(`missing React props on <${node.tagName}>`);
    return (node as unknown as Record<string, Record<string, unknown>>)[key];
  };
  const fire = (fn: () => void) =>
    dom.actAsync(async () => {
      flushSync(fn);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  const findAll = (predicate: (node: FakeNode) => boolean) => doc.body.findAll(predicate);
  const find = (what: string, predicate: (node: FakeNode) => boolean) => {
    const found = findAll(predicate)[0];
    if (!found) throw new Error(`not drawn: ${what}`);
    return found;
  };

  return {
    ...dom,
    body: doc.body,
    props,
    fire,
    find,
    findAll,
    button: (name) =>
      find(
        `button "${name}"`,
        (node) =>
          node.tagName === 'BUTTON' &&
          (node.getAttribute('aria-label') === name || node.textContent.trim() === name)
      ),
    type: (input, value) =>
      fire(() =>
        (props(input).onChange as (event: { target: { value: string } }) => void)({
          target: { value },
        })
      ),
    click: (node) => fire(() => (props(node).onClick as () => void)()),
    teardown() {
      dom.teardown();
      if (savedScrollTo) Object.defineProperty(globalThis, 'scrollTo', savedScrollTo);
      else delete g.scrollTo;
    },
  };
}
