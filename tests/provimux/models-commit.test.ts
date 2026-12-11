// The Models page's one write (`runCommit`): a change is put on the page's read and saved at once, with the
// requests of the Aliases save (one per key family, one for the logins, each with If-Match). The virtual model
// sheet and the two priority controls all go through it, so the page never holds an edit that waits for a
// page-wide Save. Over the canned management API: no request leaves the process.
import { afterEach, describe, expect, test } from 'bun:test';
import { fixture, httpError, loginMap, restoreClient, server } from '../helpers/aliasesStore';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFilesResponse } from '@/types/authFile';
import { provimuxApi } from '@/provimux/api/provimuxApi';
import { aliasesApi } from '@/provimux/pages/aliases/aliasesApi';
import { changeRow } from '@/provimux/pages/aliases/draft';
import {
  INITIAL_PAGE,
  canEdit,
  isDirty,
  leaveGuarded,
  pageStep,
  type PageEvent,
  type PageState,
} from '@/provimux/pages/aliases/pageLogic';
import { setKeyPriority } from '@/provimux/pages/aliases/priority';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasDraft, AliasState } from '@/provimux/pages/aliases/types';
import { runCommit, type CommitPage } from '@/provimux/pages/models/commit';
import {
  setSheetOption,
  sheetDraft,
  startSheet,
  takeOut,
  type SheetReads,
} from '@/provimux/pages/models/sheetForm';
import { fakeProxy } from './support/fakeProxy';
import { OWNER_NOW, ownerFixture, ownerRoutes } from './support/models';

afterEach(restoreClient);

/** The page's state over a read, and every event a commit sends it. */
function pageOver(state: AliasState, write = (draft: AliasDraft) => aliasesApi.commit(draft)) {
  let page: PageState = pageStep(INITIAL_PAGE, { type: 'read-answered', state });
  const events: string[] = [];
  const api: CommitPage = {
    state: () => page,
    send: (event: PageEvent) => {
      events.push(event.type);
      page = pageStep(page, event);
      return page;
    },
    write,
    messageOf: (error) => (error as Error).message,
  };
  return {
    api,
    events,
    now: () => page,
    /** An event from elsewhere on the page (a read, another write). */
    step: (event: PageEvent) => {
      page = pageStep(page, event);
    },
  };
}

const rename = (draft: AliasDraft) => changeRow(draft, 'claude/0/0#2', { alias: 'haiku' });
/** A key's alias and a login's alias: two stores, so two requests. */
const twoStores = (draft: AliasDraft) =>
  changeRow(rename(draft), 'login/codex#0', { alias: 'codex-fast' });

describe('one change, written at once', () => {
  test('saved: the change is on the page only from the press to the answer, and its request carries If-Match', async () => {
    const s = server(fixture('config-full.json'));
    const page = pageOver(await aliasesApi.load());
    const run = await runCommit(page.api, rename);
    expect(run.result).toBe('saved');
    expect(run.outcome).toEqual({ confirmed: ['claude/0/0'], unconfirmed: [], failure: null });
    expect(s.puts.map((put) => [put.path, put.ifMatch])).toEqual([
      ['/config/api-keys/claude', '"v1"'],
    ]);
    expect(page.events).toEqual(['edited', 'save-started', 'save-answered']);
    // Nothing is left to save or to ask about before leaving.
    expect(isDirty(page.now())).toBe(false);
    expect(leaveGuarded(page.now())).toBe(false);
    expect(page.now().lost).toEqual([]);
    // The draft that was sent is the read with that one change.
    expect(run.sent?.base.etag).toBe('"v1"');
    expect(run.sent?.rows.find((row) => row.id === 'claude/0/0#2')?.alias).toBe('haiku');
  });

  test('a key’s priority is the same write: one request to its family, with If-Match', async () => {
    const s = server(fixture('config-full.json'));
    const page = pageOver(await aliasesApi.load());
    const run = await runCommit(page.api, (draft) => setKeyPriority(draft, 'xai/0/0', 7));
    expect(run.result).toBe('saved');
    expect(s.puts.map((put) => [put.path, put.ifMatch])).toEqual([
      ['/config/api-keys/xai', '"v1"'],
    ]);
    expect(isDirty(page.now())).toBe(false);
  });

  test('a priority change waits through the Settings write and the following tag refresh', async () => {
    const proxy = fakeProxy(ownerFixture('config'));
    const page = pageOver(await aliasesApi.load());
    const priority = () => runCommit(page.api, (draft) => setKeyPriority(draft, 'claude/0/0', 7));
    page.step({ type: 'write-started' });
    const pending = provimuxApi.setLiveLists(false);
    expect((await priority()).result).toBe('busy');
    await pending;
    page.step({ type: 'write-ended' });
    page.step({ type: 'read-started' });
    expect((await priority()).result).toBe('busy');
    page.step({ type: 'read-answered', state: await aliasesApi.load() });
    expect((await priority()).result).toBe('saved');
    expect(proxy.puts().map(({ path, ifMatch, status }) => [path, ifMatch, status])).toEqual([
      ['/config/models/live-lists', undefined, 200],
      ['/config/api-keys/claude', '"t2"', 200],
    ]);
  });

  test('a change over two stores: two requests, the second with the tag the first answered', async () => {
    const s = server(fixture('config-full.json'));
    const page = pageOver(await aliasesApi.load());
    const run = await runCommit(page.api, twoStores);
    expect(run.result).toBe('saved');
    expect(s.puts.map((put) => [put.path, put.ifMatch])).toEqual([
      ['/config/api-keys/claude', '"v1"'],
      ['/config/oauth/model-alias', '"v2"'],
    ]);
  });

  test('partial: what a request did not confirm is listed, and the page holds no draft', async () => {
    const s = server(fixture('config-full.json'));
    s.failPut = (put) => {
      if (put.path === '/config/oauth/model-alias') throw httpError(500, 'boom');
    };
    const page = pageOver(await aliasesApi.load());
    const run = await runCommit(page.api, twoStores);
    expect(run.result).toBe('partial');
    expect(run.outcome?.confirmed).toEqual(['claude/0/0']);
    expect(run.outcome?.unconfirmed).toEqual(['login/codex']);
    expect(page.now().draft).toBeNull();
    expect(page.now().lost.length).toBeGreaterThan(0);
    // What was not saved is named until it is dismissed: leaving asks first.
    expect(leaveGuarded(page.now())).toBe(true);
    // No edit waits on the page: after the read that follows a save, the next change is sent.
    expect(isDirty(page.now())).toBe(false);
    s.failPut = undefined;
    page.step({ type: 'read-answered', state: await aliasesApi.load() });
    expect(isDirty(page.now())).toBe(false);
    expect(canEdit(page.now())).toBe(true);
    expect((await runCommit(page.api, twoStores)).result).toBe('saved');
  });

  test('failed: the configuration changed elsewhere since the read (412): nothing is written, every edit is listed', async () => {
    const s = server(fixture('config-full.json'));
    const page = pageOver(await aliasesApi.load());
    s.edit((doc) => {
      doc['request-retry'] = 9;
    });
    const before = structuredClone(s.stored());
    const run = await runCommit(page.api, rename);
    expect(run.result).toBe('failed');
    expect(s.puts.map((put) => put.ifMatch)).toEqual(['"v1"']);
    expect(s.stored()).toEqual(before);
    expect(run.outcome?.confirmed).toEqual([]);
    expect(run.outcome?.unconfirmed).toEqual(['claude/0/0']);
    expect(page.now().lost.length).toBeGreaterThan(0);
    // The edit is not kept on the page; on the read that follows, the same press goes through.
    expect(page.now().draft).toBeNull();
    expect(isDirty(page.now())).toBe(false);
    page.step({ type: 'read-answered', state: await aliasesApi.load() });
    expect(isDirty(page.now())).toBe(false);
    const again = await runCommit(page.api, rename);
    expect(again.result).toBe('saved');
    expect(s.puts.map((put) => put.ifMatch)).toEqual(['"v1"', '"v2"']);
  });

  test('a save that throws before a request: every changed entry is unconfirmed', async () => {
    const s = server(fixture('config-full.json'));
    const page = pageOver(await aliasesApi.load(), async () => {
      throw new Error('connection changed');
    });
    const run = await runCommit(page.api, twoStores);
    expect(run.result).toBe('failed');
    expect(run.outcome).toEqual({
      confirmed: [],
      unconfirmed: ['claude/0/0', 'login/codex'],
      failure: { reason: 'error', message: 'connection changed' },
    });
    expect(s.puts).toEqual([]);
    expect(page.now().draft).toBeNull();
    expect(isDirty(page.now())).toBe(false);
    page.step({ type: 'read-answered', state: await aliasesApi.load() });
    expect(isDirty(page.now())).toBe(false);
    expect(canEdit(page.now())).toBe(true);
  });
});

describe('nothing is sent, and the page is left as it was', () => {
  test('blocked: the change leaves a row Provimux would ignore in an entry it writes', async () => {
    const s = server(fixture('config-full.json'));
    const page = pageOver(await aliasesApi.load());
    // The fixture's Claude logins hold rows Provimux ignores: an edit of that entry cannot be saved.
    const run = await runCommit(page.api, (draft) =>
      changeRow(draft, 'login/claude#0', { alias: 'opus-2' })
    );
    expect(run).toEqual({ result: 'blocked', sent: null, outcome: null });
    expect(s.puts).toEqual([]);
    expect(page.events).toEqual(['edited', 'discarded']);
    // The edit is dropped again: Keep, the switch and an exclusion are not held up by it.
    expect(isDirty(page.now())).toBe(false);
    expect(canEdit(page.now())).toBe(true);
    expect(pageStep(page.now(), { type: 'write-started' }).writing).toBe(true);
  });

  test('nothing: the change changes nothing', async () => {
    const s = server(fixture('config-full.json'));
    const page = pageOver(await aliasesApi.load());
    const run = await runCommit(page.api, (draft) => draft);
    expect(run).toEqual({ result: 'nothing', sent: null, outcome: null });
    expect(s.puts).toEqual([]);
    expect(isDirty(page.now())).toBe(false);
    expect(canEdit(page.now())).toBe(true);
  });

  test('busy: a read is running, or the read has no version tag', async () => {
    const s = server(fixture('config-full.json'));
    const state = await aliasesApi.load();
    const reading = pageOver(state);
    reading.step({ type: 'read-started' });
    expect(await runCommit(reading.api, rename)).toEqual({
      result: 'busy',
      sent: null,
      outcome: null,
    });
    expect(reading.events).toEqual([]);

    const untagged = pageOver({ ...state, etag: null });
    expect((await runCommit(untagged.api, rename)).result).toBe('busy');
    expect(untagged.events).toEqual([]);

    // An exclusion's write holds the page too.
    const writing = pageOver(state);
    writing.step({ type: 'write-started' });
    expect((await runCommit(writing.api, rename)).result).toBe('busy');
    expect(s.puts).toEqual([]);
  });

  test('busy: one change at a time: a second press while the first is being saved sends nothing', async () => {
    const s = server(fixture('config-full.json'));
    const page = pageOver(await aliasesApi.load());
    const first = runCommit(page.api, rename);
    const second = await runCommit(page.api, (draft) => setKeyPriority(draft, 'xai/0/0', 7));
    expect(second.result).toBe('busy');
    expect((await first).result).toBe('saved');
    expect(s.puts.map((put) => put.path)).toEqual(['/config/api-keys/claude']);
    expect(page.events).toEqual(['edited', 'save-started', 'save-answered']);
  });
});

// --- a row Provimux ignores, and the way out --------------------------------------------------------------

describe('an account that holds a row Provimux ignores: its saves wait until that row is taken out', () => {
  // The owner's install: the Claude subscription gives "sonnet" to two models, so Provimux ignores the second.
  const files = () =>
    normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files;
  const reads: SheetReads = { routes: ownerRoutes(), nowMs: OWNER_NOW };
  const stateOf = (doc: unknown, etag: string): AliasState => ({
    ...readAliasState(doc, files()),
    etag,
  });

  test('pressed through: an option on "opus" is held back; "sonnet"’s own sheet takes the row out; then "opus" saves', async () => {
    const s = server(ownerFixture('config') as Record<string, unknown>);
    const page = pageOver(stateOf(s.stored(), '"v1"'));

    // 1. An option on a model of that subscription, in the sheet of "opus": nothing is sent, nothing is left.
    const opus = (draft: AliasDraft) =>
      sheetDraft(
        draft,
        setSheetOption(
          startSheet({ mode: 'edit', key: 'opus', name: 'opus' }),
          draft,
          'login/claude#0',
          { displayName: 'Opus' }
        ),
        reads
      );
    expect((await runCommit(page.api, opus)).result).toBe('blocked');
    expect(s.puts).toEqual([]);
    expect(isDirty(page.now())).toBe(false);

    // 2. The sheet of "sonnet", the ignored row taken out: saved, one request to the logins.
    const fix = (draft: AliasDraft) =>
      sheetDraft(
        draft,
        takeOut(startSheet({ mode: 'edit', key: 'sonnet', name: 'sonnet' }), {
          kind: 'row',
          rowId: 'login/claude#2',
        }),
        reads
      );
    expect((await runCommit(page.api, fix)).result).toBe('saved');
    expect(s.puts.map((put) => [put.path, put.ifMatch])).toEqual([
      ['/config/oauth/model-alias', '"v1"'],
    ]);
    expect(loginMap(s.stored()).claude.map((row) => [row.name, row.alias])).toEqual([
      ['claude-opus-5-5', 'opus'],
      ['claude-sonnet-5-5', 'sonnet'],
    ]);

    // 3. Read again: the option on "opus" is saved now.
    page.step({ type: 'read-answered', state: stateOf(s.stored(), '"v2"') });
    expect((await runCommit(page.api, opus)).result).toBe('saved');
    expect(s.puts.map((put) => put.ifMatch)).toEqual(['"v1"', '"v2"']);
    expect(loginMap(s.stored()).claude[0]).toMatchObject({
      name: 'claude-opus-5-5',
      alias: 'opus',
      'display-name': 'Opus',
    });
  });
});
