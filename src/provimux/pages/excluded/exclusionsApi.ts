/**
 * The excluded models' requests (design models-page.md, section 6). A change is one `PUT`, built from the
 * page's read and conditional on its tag (`If-Match`), as Models and Accounts write. A file changed since the
 * read is refused (412) and nothing is written; a read without a tag writes nothing. Several changes at once (a
 * row's Exclude) are one `PUT` per part of the file, each conditional on the tag the one before it answered, as
 * the alias save chains its own (`aliasesApi.commit`). The page reads again after every write, whatever its
 * answer. No login file is ever read.
 */
import { authFilesApi } from '@/services/api/authFiles';
import { guardConfigConnection } from '@/services/api/configValue';
import { isRecord } from '@/utils/helpers';
import { NO_TAG_MESSAGE, putWithTag } from '../aliases/aliasesApi';
import type { AliasState } from '../aliases/types';
import {
  ExclusionWriteError,
  planExclusion,
  planExclusions,
  type ExclusionChange,
  type PlannedExclusionsWrite,
} from './writes';

export class ExclusionRequestError extends Error {
  constructor(
    readonly reason: 'changed' | 'no-tag' | 'refused' | 'error',
    message: string
  ) {
    super(message);
    this.name = 'ExclusionRequestError';
  }
}

/** Why a write was not confirmed: the file changed (412), no tag to write with, a refusal, anything else. */
export type ExclusionFailure = ExclusionRequestError['reason'];

/** What became of several changes sent as one chain of writes. */
export interface ExclusionsOutcome {
  /** The changes of the parts the proxy confirmed. */
  written: ExclusionChange[];
  /** The changes of the part that was not confirmed, and of every part after it (never sent). */
  unwritten: ExclusionChange[];
  /** Why the chain ended early; null when every part was written. */
  failure: { reason: ExclusionFailure; message: string } | null;
  /** The tag the last confirmed write answered; null when nothing was written, or it answered none. */
  tag: string | null;
}

/** How much of several changes was written: every one, some of them, or none. */
export type ExclusionsWritten = 'all' | 'part' | 'none';

export const writtenOf = ({ written, failure }: ExclusionsOutcome): ExclusionsWritten =>
  failure === null ? 'all' : written.length ? 'part' : 'none';

const statusOf = (error: unknown): number | null =>
  isRecord(error) && typeof error.status === 'number' ? error.status : null;

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

const reasonOf = (error: unknown): ExclusionFailure => {
  const status = statusOf(error);
  if (status === 412) return 'changed';
  return status === 400 || status === 422 ? 'refused' : 'error';
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const exclusionsApi = {
  /**
   * One exclusion added or taken out: the request of `planExclusion`, with `If-Match` set to the read's
   * tag. Resolves with the tag the proxy answered (null when it sent none).
   */
  async write(read: Pick<AliasState, 'document' | 'etag'>, change: ExclusionChange) {
    if (!read.etag) throw new ExclusionRequestError('no-tag', 'no-tag');
    const { path, body } = planExclusion(read.document, change);
    try {
      return await putWithTag(path, body, read.etag);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      const status = statusOf(error);
      const message = error instanceof Error ? error.message : String(error);
      if (status === 412) throw new ExclusionRequestError('changed', message);
      if (status === 400 || status === 422) throw new ExclusionRequestError('refused', message);
      throw new ExclusionRequestError('error', message);
    }
  },

  /**
   * Several changes at once: the requests of `planExclusions`, one after another. The first carries the read's
   * tag, each next one the tag the write before it answered, so a later part lands only on the file the earlier
   * ones left; anything saved in between ends the chain with a 412 and nothing more is written. The first part
   * not confirmed ends it: nothing is sent twice and nothing after it is sent, as when a write answers no tag
   * while another is still to send. A place that cannot be planned sends nothing. Resolves with what was written
   * and what was not; rejects only when the management connection changes (an AbortError), before the next write.
   */
  async writeAll(
    read: Pick<AliasState, 'document' | 'etag'>,
    changes: readonly ExclusionChange[]
  ): Promise<ExclusionsOutcome> {
    const written: ExclusionChange[] = [];
    let writes: PlannedExclusionsWrite[] = [];
    let tag: string | null = null;
    const ended = (from: number, reason: ExclusionFailure, message: string): ExclusionsOutcome => ({
      written,
      unwritten: from === 0 ? [...changes] : writes.slice(from).flatMap((write) => write.changes),
      failure: { reason, message },
      tag,
    });
    try {
      writes = planExclusions(read.document, changes);
    } catch (error) {
      if (!(error instanceof ExclusionWriteError)) throw error;
      // A place the read no longer holds: the file is not what the row was drawn from.
      return ended(0, error.code === 'not-found' ? 'changed' : 'refused', error.message);
    }
    const assertConnection = guardConfigConnection();
    let next = read.etag;
    for (const [index, write] of writes.entries()) {
      if (!next) return ended(index, 'no-tag', NO_TAG_MESSAGE);
      assertConnection();
      try {
        next = await putWithTag(write.path, write.body, next);
      } catch (error) {
        if (isAbort(error)) throw error;
        return ended(index, reasonOf(error), messageOf(error));
      }
      tag = next;
      written.push(...write.changes);
    }
    return { written, unwritten: [], failure: null, tag };
  },

  /** A login type's or a family's built-in model names, offered when adding (free text stays allowed). */
  async modelNames(channel: string): Promise<string[]> {
    const models = await authFilesApi.getModelDefinitions(channel);
    return models
      .map((model) => model.id)
      .filter((id) => typeof id === 'string' && id.trim() !== '');
  },
};
