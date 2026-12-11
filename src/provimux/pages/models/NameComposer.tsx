import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconX } from '@/components/ui/icons';
import type { ProvimuxModelRoutesResponse, ProvimuxOtherModel } from '../../api/types';
import { draftEntries } from '../aliases/draft';
import type { AliasDraft } from '../aliases/types';
import { nameKey } from './catalog';
import { addToName, candidatesFor, type Candidate } from './catalogEdits';
import { BLOCKED_TEXT } from './labels';
import { ModelPicker, SourceLine } from './ModelPicker';
import styles from './ModelsPage.module.scss';

/**
 * "New name": a name and the models that go under it, kept here until Create puts them into the draft
 * in one edit. A name that exists already takes the models in.
 */
export function NameComposer({
  draft,
  routes,
  others,
  seed,
  existing,
  onCancel,
  onCreate,
}: {
  draft: AliasDraft;
  routes: ProvimuxModelRoutesResponse | null;
  /** Registered models from `/provimux/virtual-models` `others` (includes held-back login models). */
  others?: readonly ProvimuxOtherModel[] | null;
  /** The names on the page (`nameKey`): a name typed that is among them takes the models in. */
  existing: ReadonlySet<string>;
  /** A candidate's key to start with ("Name it" on a model). */
  seed: string | null;
  onCancel: () => void;
  onCreate: (name: string, change: (draft: AliasDraft) => AliasDraft) => void;
}) {
  const { t } = useTranslation();
  const nameId = useId();
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>(seed ? [seed] : []);
  const entries = useMemo(() => new Map(draftEntries(draft).map((e) => [e.id, e])), [draft]);
  const key = nameKey(name);
  const all = useMemo(
    () => candidatesFor(draft, routes, key, others),
    [draft, routes, key, others]
  );
  const byKey = new Map(all.map((candidate) => [candidate.key, candidate]));
  const chosen = picked.map((k) => byKey.get(k)).filter((c): c is Candidate => c !== undefined);
  const blocked = chosen.filter((candidate) => candidate.blocked);
  const exists = key !== '' && existing.has(key);
  const canCreate = key !== '' && chosen.length > 0 && blocked.length === 0;

  return (
    <form
      className={styles.composer}
      aria-label={t('provimux.models.new_virtual')}
      onSubmit={(event) => {
        event.preventDefault();
        if (!canCreate) return;
        const target = name.trim();
        onCreate(target, (current) =>
          chosen.reduce((next, candidate) => addToName(next, candidate, target), current)
        );
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
      }}
    >
      <div className={styles.composerHead}>
        <h3 className={styles.composerTitle}>{t('provimux.models.new_virtual')}</h3>
        <p className={styles.composerLede}>{t('provimux.models.new_virtual_lede')}</p>
      </div>
      <div className={styles.composerName}>
        <label htmlFor={nameId}>{t('provimux.models.name_label')}</label>
        <input
          id={nameId}
          className={styles.input}
          value={name}
          placeholder={t('provimux.models.name_placeholder')}
          spellCheck={false}
          autoComplete="off"
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
        {exists ? (
          <p className={styles.editorHint}>
            {t('provimux.models.name_exists', { name: name.trim() })}
          </p>
        ) : null}
      </div>

      <div className={styles.editorPart}>
        <h4 className={styles.editorTitle}>
          {t('provimux.models.picked_title', { count: chosen.length })}
        </h4>
        {chosen.length ? (
          <ul className={styles.members}>
            {chosen.map((candidate) => (
              <li key={candidate.key} className={styles.member}>
                <div className={styles.memberLine}>
                  <SourceLine
                    entry={entries.get(candidate.entryId)}
                    upstream={candidate.upstream}
                  />
                  {candidate.blocked ? (
                    <span className={styles.pickBlocked}>{t(BLOCKED_TEXT[candidate.blocked])}</span>
                  ) : null}
                  <button
                    type="button"
                    className={`${styles.ghost} ${styles.memberEnd}`}
                    onClick={() => setPicked((prev) => prev.filter((k) => k !== candidate.key))}
                    aria-label={t('provimux.models.picked_remove', { model: candidate.upstream })}
                  >
                    <IconX size={13} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.sectionEmpty}>{t('provimux.models.picked_none')}</p>
        )}
        <p className={styles.editorHint}>{t('provimux.models.picked_order')}</p>
      </div>

      <div className={styles.editorPart}>
        <h4 className={styles.editorTitle}>{t('provimux.models.pick_title')}</h4>
        <ModelPicker
          draft={draft}
          routes={routes}
          others={others}
          name={name}
          exclude={new Set(picked)}
          requireName={false}
          onPick={(candidate) => setPicked((prev) => [...prev, candidate.key])}
        />
      </div>

      <div className={styles.editorFoot}>
        <span className={styles.editorFootNote}>{t('provimux.models.editor_note')}</span>
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          {t('provimux.models.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!canCreate}>
          {t('provimux.models.create')}
        </Button>
      </div>
    </form>
  );
}
