/**
 * Minimal in-memory DOM shim for mounting React 19 trees with `createRoot` + `flushSync` in Bun
 * tests without adding a DOM package. Restores every touched global in `teardown()`.
 */
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

export class FakeNode {
  nodeType: number;
  nodeName: string;
  tagName: string;
  ownerDocument: FakeDocument;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  attrs = new Map<string, string>();
  style: Record<string, unknown> = {
    setProperty(name: string, value: string) {
      this[name] = value;
    },
    removeProperty(name: string) {
      delete this[name];
      return '';
    },
  };
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  private listeners = new Map<string, Set<() => void>>();
  private textValue = '';

  constructor(nodeType: number, name: string, doc: FakeDocument) {
    this.nodeType = nodeType;
    this.nodeName = name;
    this.tagName = name;
    this.ownerDocument = doc;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const index = this.parentNode.childNodes.indexOf(this);
    return index >= 0 ? (this.parentNode.childNodes[index + 1] ?? null) : null;
  }

  get nodeValue(): string {
    return this.textValue;
  }

  set nodeValue(value: string) {
    this.textValue = String(value ?? '');
  }

  get textContent(): string {
    if (this.nodeType === 3) return this.textValue;
    return this.childNodes.map((child) => child.textContent).join('');
  }

  set textContent(value: string) {
    const text = String(value ?? '');
    if (this.nodeType === 3) {
      this.textValue = text;
      return;
    }
    this.childNodes = [];
    this.textValue = '';
    if (text !== '') this.appendChild(this.ownerDocument.createTextNode(text));
  }

  appendChild(child: FakeNode): FakeNode {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child: FakeNode, ref: FakeNode | null): FakeNode {
    if (!ref) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const index = this.childNodes.indexOf(ref);
    child.parentNode = this;
    if (index < 0) this.childNodes.push(child);
    else this.childNodes.splice(index, 0, child);
    return child;
  }

  removeChild(child: FakeNode): FakeNode {
    const index = this.childNodes.indexOf(child);
    if (index >= 0) this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  addEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set<() => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }

  findAll(predicate: (node: FakeNode) => boolean): FakeNode[] {
    const out: FakeNode[] = [];
    const visit = (node: FakeNode) => {
      if (predicate(node)) out.push(node);
      for (const child of node.childNodes) visit(child);
    };
    visit(this);
    return out;
  }
}

export class FakeDocument extends FakeNode {
  defaultView: unknown = globalThis;
  visibilityState: 'visible' | 'hidden' = 'visible';
  documentElement: FakeNode;
  head: FakeNode;
  body: FakeNode;
  activeElement: FakeNode | null = null;

  constructor() {
    super(9, '#document', null as unknown as FakeDocument);
    this.ownerDocument = this;
    this.documentElement = this.createElement('html');
    this.head = this.createElement('head');
    this.body = this.createElement('body');
  }

  createElement(tag: string): FakeNode {
    return new FakeNode(1, tag.toUpperCase(), this);
  }

  createElementNS(namespace: string, tag: string): FakeNode {
    const node = new FakeNode(1, tag.toUpperCase(), this);
    node.namespaceURI = namespace;
    return node;
  }

  createTextNode(text: string): FakeNode {
    const node = new FakeNode(3, '#text', this);
    node.nodeValue = String(text);
    return node;
  }

  createComment(text: string): FakeNode {
    const node = new FakeNode(8, '#comment', this);
    node.nodeValue = String(text);
    return node;
  }
}

class FakeIFrameElement extends FakeNode {}

interface ScheduledInterval {
  id: number;
  ms: number;
  fn: () => void;
  cleared: boolean;
}

export interface MiniDom {
  document: FakeDocument;
  container: FakeNode;
  intervals: ScheduledInterval[];
  render: (element: ReactNode) => void;
  actAsync: (fn: () => Promise<void> | void) => Promise<void>;
  unmount: () => void;
  setVisibility: (state: 'visible' | 'hidden') => void;
  fireIntervals: (ms?: number) => void;
  teardown: () => void;
}

const GLOBAL_KEYS = [
  'document',
  'window',
  'Node',
  'Element',
  'HTMLElement',
  'SVGElement',
  'HTMLIFrameElement',
  'IS_REACT_ACT_ENVIRONMENT',
  'setInterval',
  'clearInterval',
] as const;

export function createMiniDom(): MiniDom {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const g = globalThis as Record<string, unknown>;
  for (const key of GLOBAL_KEYS) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  const doc = new FakeDocument();
  const intervals: ScheduledInterval[] = [];
  let nextId = 1;
  const fakeSetInterval = (fn: () => void, ms = 0) => {
    const entry: ScheduledInterval = { id: nextId++, ms, fn, cleared: false };
    intervals.push(entry);
    return entry.id as unknown as ReturnType<typeof setInterval>;
  };
  const fakeClearInterval = (id: unknown) => {
    const entry = intervals.find((item) => item.id === id);
    if (entry) entry.cleared = true;
  };

  Object.assign(g, {
    document: doc,
    window: globalThis,
    Node: FakeNode,
    Element: FakeNode,
    HTMLElement: FakeNode,
    SVGElement: FakeNode,
    HTMLIFrameElement: FakeIFrameElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    setInterval: fakeSetInterval,
    clearInterval: fakeClearInterval,
  });

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const root = createRoot(container as unknown as Element);

  return {
    document: doc,
    container,
    intervals,
    render(element: ReactNode) {
      act(() => {
        flushSync(() => {
          root.render(element);
        });
      });
    },
    async actAsync(fn: () => Promise<void> | void) {
      await act(async () => {
        await fn();
      });
    },
    unmount() {
      act(() => {
        flushSync(() => {
          root.unmount();
        });
      });
    },
    setVisibility(state: 'visible' | 'hidden') {
      doc.visibilityState = state;
      doc.dispatch('visibilitychange');
    },
    fireIntervals(ms?: number) {
      for (const entry of [...intervals]) {
        if (!entry.cleared && (ms === undefined || entry.ms === ms)) entry.fn();
      }
    },
    teardown() {
      try {
        act(() => {
          flushSync(() => {
            root.unmount();
          });
        });
      } catch {
        // Already unmounted.
      }
      for (const [key, desc] of saved) {
        if (desc) Object.defineProperty(globalThis, key, desc);
        else delete g[key];
      }
    },
  };
}
