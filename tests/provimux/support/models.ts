// The Models page's fixtures: an owner-like install (tests/provimux/fixtures/models), read as the page reads it.
import { readFileSync } from 'node:fs';
import { Fragment, createElement, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFilesResponse } from '@/types/authFile';
import { readModelLists, readModelRoutes } from '@/provimux/api/normalize';
import { readSavings } from '@/provimux/api/normalizeSavings';
import type { ProvimuxModelRoutesResponse } from '@/provimux/api/types';
import { startDraft } from '@/provimux/pages/aliases/draft';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasDraft, AliasState } from '@/provimux/pages/aliases/types';
import type { NameItem } from '@/provimux/pages/models/catalog';
import { buildNames } from '@/provimux/pages/models/catalogBuild';
import { usageByName } from '@/provimux/pages/models/catalogReads';
import { ModelsBoard, type ModelsBoardProps } from '@/provimux/pages/models/ModelsBoard';
import { NameCard } from '@/provimux/pages/models/NameCard';
import type { SheetReads, SheetRequest, SheetState } from '@/provimux/pages/models/sheetForm';
import { VirtualModelSheet } from '@/provimux/pages/models/VirtualModelSheet';

export const ownerFixture = (name: string): unknown =>
  JSON.parse(readFileSync(`tests/provimux/fixtures/models/owner-${name}.json`, 'utf8'));

/** The fixtures' clock: the answers were observed then. */
export const OWNER_NOW = Date.parse('2026-11-24T14:00:00Z');

export const ownerState = (etag: string | null = '"owner-1"'): AliasState => ({
  ...readAliasState(
    ownerFixture('config'),
    normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files
  ),
  etag,
});
export const ownerRoutes = () => readModelRoutes(ownerFixture('model-routes'));
export const ownerLists = () => readModelLists(ownerFixture('model-lists'));
export const ownerUsage = () => usageByName(readSavings(ownerFixture('usage')));

/** The names of a draft, with the owner's routes, lists and usage unless told otherwise. */
export function ownerNames(
  draft: AliasDraft = startDraft(ownerState()),
  routes: ProvimuxModelRoutesResponse | null = ownerRoutes(),
  usage: Record<string, number> | null = ownerUsage()
): NameItem[] {
  return buildNames({ draft, routes, lists: ownerLists(), usage, nowMs: OWNER_NOW });
}

export const nameOf = (items: readonly NameItem[], key: string): NameItem => {
  const found = items.find((item) => item.key === key);
  if (!found) throw new Error(`no name ${key}`);
  return found;
};

const noop = () => undefined;

/**
 * One name's row, as the page draws it once it is opened: its routes, its details and what needs a look. A row
 * starts closed on the page (`closed: true` draws that). Its edits are made in the virtual model sheet
 * (`renderSheet`).
 */
export function renderCard(
  item: NameItem,
  _draft: AliasDraft,
  routes: ProvimuxModelRoutesResponse | null = ownerRoutes(),
  options: { locked?: boolean; offsetMs?: number; closed?: boolean } = {}
): string {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(NameCard, {
        id: 'card',
        item,
        routesKnown: routes !== null,
        offsetMs: options.offsetMs ?? OWNER_NOW - Date.now(),
        locked: options.locked ?? false,
        open: options.closed !== true,
        onNewName: noop,
        onEdit: noop,
        onCommit: async () => 'saved' as const,
      })
    )
  );
}

export interface SheetOptions {
  draft?: AliasDraft;
  routes?: ProvimuxModelRoutesResponse | null;
  /** More of what the sheet reads: held-back models, the gate's map, the kept names. */
  reads?: Partial<SheetReads>;
  /** "Serve only virtual models" is on. */
  onlyVirtual?: boolean;
  locked?: boolean;
  /** What the sheet holds beyond its request: models taken out, options, priorities, "remove" armed. */
  initial?: Partial<SheetState>;
}

/** What the sheet reads on the owner's install, unless told otherwise. */
export const sheetReads = (options: SheetOptions = {}): SheetReads => ({
  routes: options.routes === undefined ? ownerRoutes() : options.routes,
  lists: ownerLists(),
  nowMs: OWNER_NOW,
  ...options.reads,
});

/** Every name on the page (served, on the owner's install): what a typed name is checked against. */
export const existingNames = (draft: AliasDraft, routes = ownerRoutes()): Set<string> =>
  new Set(ownerNames(draft, routes).map((item) => item.key));

/** The virtual model sheet, open, as the page draws it (no document: the sheet renders in place). */
export function renderSheet(request: SheetRequest, options: SheetOptions = {}): string {
  const draft = options.draft ?? startDraft(ownerState());
  const reads = sheetReads(options);
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(VirtualModelSheet, {
        open: true,
        request,
        draft,
        reads,
        existing: existingNames(draft, reads.routes ?? undefined),
        onlyVirtual: options.onlyVirtual ?? false,
        routesKnown: reads.routes !== null,
        locked: options.locked ?? false,
        onCommit: async () => 'saved' as const,
        onClose: noop,
        initial: options.initial,
      })
    )
  );
}

/** Markup as text, one space between pieces. */
export const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The Models page's view tabs as drawn: each one's text (its name, then its count when it shows one) and
 * whether it is the view shown.
 */
export const tabsOf = (html: string): Array<[string, boolean]> =>
  [...html.matchAll(/<button[^>]*role="tab"[^>]*>.*?<\/button>/gs)].map((tab) => [
    textOf(tab[0]),
    /^<button[^>]*aria-selected="true"/.test(tab[0]),
  ]);

/** The view shown, as text: what the tabs' panel holds. Null when no panel is drawn. */
export const panelOf = (html: string): string | null => {
  const from = html.indexOf('<div id="pmx-models-panel"');
  if (from < 0) return null;
  // The panel is followed by the page's sheets when one is open: it ends at its own closing tag.
  const tags = /<div\b|<\/div>/g;
  tags.lastIndex = from;
  let depth = 0;
  for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
    depth += tag[0] === '</div>' ? -1 : 1;
    if (depth === 0) return textOf(html.slice(from, tag.index));
  }
  return textOf(html.slice(from));
};

/**
 * A locked page (`!canEdit`: a read or a write runs, or the configuration came without a tag): the list says so
 * and no control that writes can be pressed. What can still be pressed is what only shows or leads somewhere:
 * a row's chevron and its "Excluded in N places" mark (`aria-expanded`), a login's link to Accounts, and the
 * buttons that fold or lengthen a list.
 */
export function lockOf(html: string): { locked: boolean; canWrite: string[] } {
  const from = html.indexOf('<div id="pmx-models-panel"');
  const panel = from < 0 ? html : html.slice(from);
  const canWrite: string[] = [];
  for (const control of panel.matchAll(/<(button|input)\b[^>]*>(.*?<\/button>)?/gs)) {
    const tag = control[0].slice(0, control[0].indexOf('>') + 1);
    if (/\sdisabled=""/.test(tag) || /\saria-expanded="/.test(tag)) continue;
    if (/\srole="tab"/.test(tag)) continue;
    const name =
      /\saria-label="([^"]*)"/.exec(tag)?.[1] ??
      /\stitle="([^"]*)"/.exec(tag)?.[1] ??
      textOf(control[0]);
    if (/^Open .* on Accounts$/.test(name) || /Change it on Accounts\.$/.test(name)) continue;
    if (/^(Show \d+ more|Show \d+ other model|Hide the other models)/.test(name)) continue;
    canWrite.push(name);
  }
  return { locked: /<div[^>]*data-locked="true"/.test(panel), canWrite };
}

/** A row's routes as text (its numbered lines), without its header and its details. */
export const linesOf = (html: string): string =>
  textOf(/<ol\b[^>]*>.*?<\/ol>/s.exec(html)?.[0] ?? '');

/** An open sheet as text (the last one drawn); null when none is open. */
export const sheetOf = (html: string): string | null => {
  const from = html.lastIndexOf('role="dialog"');
  return from < 0 ? null : textOf(html.slice(html.lastIndexOf('<div', from)));
};

/**
 * The board under the page's header, stood in for: "Settings" and "New virtual model" are the page's buttons,
 * wired to the board as ModelsPage wires them (whether the settings are open, and how many times "New virtual
 * model" was pressed).
 */
export function BoardUnderHeader({ board }: { board: Record<string, unknown> }) {
  const [settings, setSettings] = useState(board.settings === true);
  const [asked, setAsked] = useState(0);
  return createElement(
    Fragment,
    null,
    createElement('button', { type: 'button', onClick: () => setSettings(true) }, 'Settings'),
    createElement(
      'button',
      { type: 'button', onClick: () => setAsked((presses) => presses + 1) },
      'New virtual model'
    ),
    createElement(ModelsBoard, {
      ...(board as unknown as ModelsBoardProps),
      settings,
      onSettings: setSettings,
      createAsked: asked,
    })
  );
}
