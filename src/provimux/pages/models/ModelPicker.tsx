import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IconInfo, IconPlus, IconSearch } from '@/components/ui/icons';
import type { ProvimuxModelRoutesResponse, ProvimuxOtherModel } from '../../api/types';
import { draftEntries } from '../aliases/draft';
import type { AliasDraft, AliasEntry } from '../aliases/types';
import { nameKey } from './catalog';
import { candidatesFor, listlessKeys, type Candidate } from './catalogEdits';
import { BLOCKED_TEXT, sourceName } from './labels';
import styles from './ModelsPage.module.scss';

/** How many matches the picker lists before "type to narrow". */
const PICKS_SHOWN = 8;

/** The words of a name worth matching models on: "claude-opus-5-5" -> claude, opus. */
const wordsOf = (name: string) =>
  name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !/^\d+$/.test(word));

/** A source's label and a model, as one line of the picker or of the editor. */
export function SourceLine({ entry, upstream }: { entry: AliasEntry | undefined; upstream: string }) {
  const { t } = useTranslation();
  return (
    <span className={styles.sourceLine}>
      <span className={styles.sourceName}>{entry ? sourceName(t, entry) : '?'}</span>
      <code className={styles.sourceModel}>{upstream}</code>
    </span>
  );
}

/**
 * The models a name can take: a search over every login type's models and every model an API key lists.
 * With no search, the models that look like the name come first.
 */
export function ModelPicker({
  draft,
  routes,
  others,
  name,
  exclude,
  onPick,
  requireName = true,
}: {
  draft: AliasDraft;
  routes: ProvimuxModelRoutesResponse | null;
  /** Registered models from `/provimux/virtual-models` `others` (includes held-back login models). */
  others?: readonly ProvimuxOtherModel[] | null;
  /** The name the models go under (decides what is already under it). */
  name: string;
  exclude: ReadonlySet<string>;
  onPick: (candidate: Candidate) => void;
  /** Adding needs a name (the editor); the composer collects models before one is typed. */
  requireName?: boolean;
}) {
  const { t } = useTranslation();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const entries = useMemo(() => new Map(draftEntries(draft).map((e) => [e.id, e])), [draft]);
  // What is under the name already is not offered: the list above shows it. What cannot go under it
  // is offered last, with why.
  const candidates = useMemo(
    () =>
      candidatesFor(draft, routes, nameKey(name), others).filter(
        (c) => !exclude.has(c.key) && c.blocked !== 'in-name'
      ),
    [draft, routes, name, others, exclude]
  );
  const listless = useMemo(() => listlessKeys(draft), [draft]);
  const words = query.trim() ? query.toLowerCase().split(/\s+/).filter(Boolean) : null;
  const hints = wordsOf(name);
  const scored = candidates
    .map((candidate) => {
      const entry = entries.get(candidate.entryId);
      const text = `${candidate.upstream} ${entry ? sourceName(t, entry) : ''}`.toLowerCase();
      const score = words
        ? words.every((word) => text.includes(word))
          ? 1
          : 0
        : hints.filter((word) => candidate.upstream.toLowerCase().includes(word)).length;
      return { candidate, score };
    })
    .filter(({ score }) => (words ? score > 0 : true))
    .sort(
      (a, b) =>
        Number(a.candidate.blocked !== null) - Number(b.candidate.blocked !== null) ||
        b.score - a.score
    );
  const shown = scored.slice(0, PICKS_SHOWN);

  return (
    <div className={styles.picker}>
      <label className={styles.pickerSearch} htmlFor={searchId}>
        <IconSearch size={14} />
        <input
          id={searchId}
          type="search"
          value={query}
          placeholder={t('provimux.models.pick_placeholder')}
          aria-label={t('provimux.models.pick_placeholder')}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {shown.length ? (
        <ul className={styles.pickList}>
          {shown.map(({ candidate }) => (
            <li key={candidate.key} className={styles.pickItem}>
              <SourceLine entry={entries.get(candidate.entryId)} upstream={candidate.upstream} />
              {candidate.blocked ? (
                <span className={styles.pickBlocked}>{t(BLOCKED_TEXT[candidate.blocked])}</span>
              ) : (
                <button
                  type="button"
                  className={styles.ghost}
                  disabled={requireName && !name.trim()}
                  onClick={() => onPick(candidate)}
                  aria-label={t('provimux.models.pick_add_label', {
                    model: candidate.upstream,
                    name: name.trim() || '…',
                  })}
                >
                  <IconPlus size={13} />
                  {t('provimux.models.pick_add')}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.pickNone}>{t('provimux.models.pick_none')}</p>
      )}
      {scored.length > shown.length ? (
        <p className={styles.pickMore}>
          {t('provimux.models.pick_more', { count: scored.length - shown.length })}
        </p>
      ) : null}
      {listless.length ? (
        <p className={styles.pickNote}>
          <IconInfo size={13} />
          <span>
            {t('provimux.models.pick_listless', {
              keys: listless.map((entry) => sourceName(t, entry)).join(', '),
            })}{' '}
            <Link to="/ai-providers" className={styles.link}>
              {t('provimux.models.open_providers')}
            </Link>
          </span>
        </p>
      ) : null}
    </div>
  );
}
