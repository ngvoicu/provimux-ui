/**
 * The Models page's one write of names and priorities (`ModelsPage`'s `commit`): a change is put on the page's
 * read and saved at once. The virtual model sheet and the two priority controls all go through it.
 */
import { canEdit, isDirty, type PageEvent, type PageState } from '../aliases/pageLogic';
import { blockedEntries, planCommit } from '../aliases/plan';
import type { AliasDraft, CommitOutcome } from '../aliases/types';

/**
 * How a commit ended:
 * - `saved`: every request was confirmed;
 * - `partial`: some were; what was not is listed at the top of the page;
 * - `failed`: none was; the list at the top names every edit;
 * - `blocked`: a changed entry has a row Provimux would ignore: nothing was sent;
 * - `busy`: the page was reading or writing, or cannot save (no version tag): nothing was sent;
 * - `nothing`: the change changed nothing.
 */
export type CommitResult = 'saved' | 'partial' | 'failed' | 'blocked' | 'busy' | 'nothing';

export interface CommitOptions {
  /** What the notice says when everything was saved; "Saved" otherwise. */
  saved?: string;
}

export type Commit = (
  change: (draft: AliasDraft) => AliasDraft,
  options?: CommitOptions
) => Promise<CommitResult>;

/** Whether the save was sent: the page reads again, and a sheet that asked for it closes. */
export const commitSent = (result: CommitResult): boolean =>
  result === 'saved' || result === 'partial' || result === 'failed';

/** The page, as a commit needs it. */
export interface CommitPage {
  /** The page's state now. */
  state: () => PageState;
  /** Sends the page an event; its state after it. */
  send: (event: PageEvent) => PageState;
  /** The draft's requests (`aliasesApi.commit`): one per key family, one for the logins, each with If-Match. */
  write: (draft: AliasDraft) => Promise<CommitOutcome>;
  /** What a write that threw says. */
  messageOf: (error: unknown) => string;
}

export interface CommitRun {
  result: CommitResult;
  /** The draft whose requests were sent, and what they answered; null when nothing was sent. */
  sent: AliasDraft | null;
  outcome: CommitOutcome | null;
}

const NOT_SENT = { sent: null, outcome: null };

/**
 * One change, written at once. The change is put on the page's read and saved; the page holds the edit only
 * from here to the save's answer, and never keeps one that was not sent (a change that changes nothing, or
 * that leaves a row Provimux would ignore, is dropped again). Whatever the requests answer, the page drops the
 * draft (`save-answered`) and lists what was not confirmed.
 */
export async function runCommit(
  page: CommitPage,
  change: (draft: AliasDraft) => AliasDraft
): Promise<CommitRun> {
  const before = page.state();
  // A read or a write is running, the read has no version tag, or another change is on its way.
  if (!canEdit(before) || isDirty(before)) return { result: 'busy', ...NOT_SENT };
  const edited = page.send({ type: 'edited', change });
  if (!edited.draft || !isDirty(edited)) return { result: 'nothing', ...NOT_SENT };
  if (blockedEntries(edited.draft).length) {
    page.send({ type: 'discarded' });
    return { result: 'blocked', ...NOT_SENT };
  }
  const started = page.send({ type: 'save-started' });
  if (started === edited || !started.draft) {
    page.send({ type: 'discarded' });
    return { result: 'busy', ...NOT_SENT };
  }
  const sent = started.draft;
  let outcome: CommitOutcome;
  try {
    outcome = await page.write(sent);
  } catch (error) {
    // A change of the management connection aborts the save before a write (aliases-page.md 3.4).
    outcome = {
      confirmed: [],
      unconfirmed: planCommit(sent).flatMap((unit) => unit.entryIds),
      failure: { reason: 'error', message: page.messageOf(error) },
    };
  }
  page.send({ type: 'save-answered', outcome });
  return {
    result: outcome.failure === null ? 'saved' : outcome.confirmed.length ? 'partial' : 'failed',
    sent,
    outcome,
  };
}
