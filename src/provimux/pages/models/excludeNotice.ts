/**
 * What the page says after an exclusion write, from what became of its requests.
 *
 * A row's Exclude sends one request per part of the file (`exclusionsApi.writeAll`), so it can end with only some
 * of its places excluded. The notice then counts places, never requests, and says what to do about the rest.
 */
import type { TFunction } from 'i18next';
import type { NotificationType } from '@/types';
import type { ExclusionFailure, ExclusionsOutcome } from '../excluded/exclusionsApi';
import type { ExcludeAllRequest } from './serveLines';

export interface WriteNotice {
  text: string;
  type: NotificationType;
}

/** Nothing was written, and why. */
export function notWrittenNotice(
  t: TFunction,
  reason: ExclusionFailure,
  message: string
): WriteNotice {
  if (reason === 'changed') return { text: t('provimux.excluded.write_changed'), type: 'warning' };
  const text =
    reason === 'no-tag'
      ? t('provimux.excluded.write_no_tag')
      : reason === 'refused'
        ? t('provimux.excluded.write_refused', { message })
        : t('provimux.excluded.write_failed', { message });
  return { text, type: 'error' };
}

/** A row's Exclude: every place written, none, or some of them. */
export function excludeNotice(
  t: TFunction,
  { model, changes }: ExcludeAllRequest,
  { written, failure }: ExclusionsOutcome
): WriteNotice {
  const done = written.length;
  if (failure === null) {
    // One place reads as its switch would have said it.
    const text =
      changes.length === 1
        ? t('provimux.excluded.added', { model, place: changes[0].place })
        : t('provimux.models.exclude_done', { model, count: done });
    return { text, type: 'success' };
  }
  if (done === 0) return notWrittenNotice(t, failure.reason, failure.message);
  const counts = { model, done, total: changes.length };
  if (failure.reason === 'changed') {
    return { text: t('provimux.models.exclude_part_changed', counts), type: 'warning' };
  }
  const message =
    failure.reason === 'no-tag' ? t('provimux.excluded.write_no_tag') : failure.message;
  return { text: t('provimux.models.exclude_part_failed', { ...counts, message }), type: 'error' };
}
