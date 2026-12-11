import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconLock, IconX } from '@/components/ui/icons';
import type { ProvimuxModelRoutesResponse, ProvimuxOtherModel } from '../../api/types';
import { changeRow, removeRow } from '../aliases/draft';
import type { AliasDraft, AliasEntry, AliasRow } from '../aliases/types';
import { nameKey, type NameItem, type RouteLine } from './catalog';
import { addToName, removable, removeName, rowEditable, renameName } from './catalogEdits';
import { providerName, sourceName } from './labels';
import { ModelPicker } from './ModelPicker';
import styles from './ModelsPage.module.scss';

type Edit = (change: (draft: AliasDraft) => AliasDraft) => void;

/** A login row's options (and an API-key row's one): what each alias row also stores. */
function RowOptions({ row, name, edit }: { row: AliasRow; name: string; edit: Edit }) {
  const { t } = useTranslation();
  const login = row.store === 'login';
  return (
    <div className={styles.options}>
      {login ? (
        <label className={styles.option}>
          <input
            type="checkbox"
            checked={row.fork === true}
            onChange={(event) => edit((d) => changeRow(d, row.id, { fork: event.target.checked }))}
          />
          <span>{t('provimux.models.option_fork', { model: row.upstream.trim() })}</span>
        </label>
      ) : null}
      <label className={styles.option}>
        <input
          type="checkbox"
          checked={row.forceMapping === true}
          onChange={(event) =>
            edit((d) => changeRow(d, row.id, { forceMapping: event.target.checked }))
          }
        />
        <span>{t('provimux.models.option_force', { name, model: row.upstream.trim() })}</span>
      </label>
      {login ? (
        <label className={styles.optionText}>
          <span>{t('provimux.models.option_display')}</span>
          <input
            className={styles.input}
            value={row.displayName ?? ''}
            placeholder={t('provimux.models.option_display_placeholder')}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) =>
              edit((d) => changeRow(d, row.id, { displayName: event.target.value }))
            }
          />
        </label>
      ) : null}
    </div>
  );
}

/** One route of the name in the editor: where it comes from, and what can be done with it here. */
function Member({
  line,
  item,
  draft,
  entry,
  edit,
}: {
  line: RouteLine;
  item: NameItem;
  draft: AliasDraft;
  entry: AliasEntry | undefined;
  edit: Edit;
}) {
  const { t } = useTranslation();
  const [options, setOptions] = useState(false);
  const editable = line.rowId !== null && rowEditable(draft, line.rowId);
  const row = editable ? draft.rows.find((r) => r.id === line.rowId) : undefined;
  const label = entry ? sourceName(t, entry) : providerName(t, line.provider, line.host);
  return (
    <li className={styles.member} data-state={line.state}>
      <div className={styles.memberLine}>
        <span className={styles.sourceLine}>
          <span className={styles.sourceName}>{label}</span>
          <code className={styles.sourceModel}>{line.upstream}</code>
        </span>
        {line.state === 'removed' ? (
          <span className={styles.tag} data-tone="removed">
            {t('provimux.models.tag_removed')}
          </span>
        ) : line.rowId === null ? (
          <span className={styles.memberFixed} title={t('provimux.models.built_in_hint')}>
            <IconLock size={12} />
            {t('provimux.models.member_built_in')}
          </span>
        ) : (
          <span className={styles.memberActions}>
            {row ? (
              <button
                type="button"
                className={styles.ghost}
                aria-expanded={options}
                onClick={() => setOptions((open) => !open)}
              >
                {t('provimux.models.options')}
              </button>
            ) : null}
            {removable(draft, line) ? (
              <button
                type="button"
                className={styles.ghost}
                data-danger
                onClick={() => edit((d) => removeRow(d, line.rowId!))}
                aria-label={t('provimux.models.member_remove_label', {
                  model: line.upstream,
                  name: item.name,
                })}
              >
                <IconX size={13} />
                {t('provimux.models.member_remove')}
              </button>
            ) : !editable ? (
              <span className={styles.memberFixed} title={t('provimux.models.member_unread_hint')}>
                <IconLock size={12} />
                {t('provimux.models.member_unread')}
              </span>
            ) : (
              <span className={styles.memberFixed} title={t('provimux.models.member_listed_hint')}>
                <IconLock size={12} />
                {t('provimux.models.member_listed')}
              </span>
            )}
          </span>
        )}
      </div>
      {options && row ? <RowOptions row={row} name={item.name} edit={edit} /> : null}
    </li>
  );
}

/** A name's editor: rename it, take models out, put models in, remove it. Edits go to the draft at once. */
export function NameEditor({
  item,
  draft,
  entries,
  routes,
  others,
  edit,
  onRenamed,
  onClose,
}: {
  item: NameItem;
  draft: AliasDraft;
  entries: readonly AliasEntry[];
  routes: ProvimuxModelRoutesResponse | null;
  /** Registered models from `/provimux/virtual-models` `others` (includes held-back login models). */
  others?: readonly ProvimuxOtherModel[] | null;
  edit: Edit;
  onRenamed: (to: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const renameId = useId();
  const [to, setTo] = useState(item.name);
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const builtIn = item.lines.some((line) => line.rowId === null && line.state !== 'removed');
  const ownNameRows = item.lines.some(
    (line) =>
      line.rowId !== null &&
      line.state !== 'removed' &&
      draft.rows.find((row) => row.id === line.rowId)?.alias === null
  );
  const target = to.trim();
  const renameTaken = target !== '' && nameKey(target) !== item.key;
  const members = item.lines.filter(
    (line, index, all) =>
      // One member per row: a login type with several accounts has several routes for one row.
      line.rowId === null || all.findIndex((other) => other.rowId === line.rowId) === index
  );

  return (
    <div
      className={styles.editor}
      role="group"
      aria-label={t('provimux.models.editor_label', { name: item.name })}
    >
      {item.aliased ? (
        <form
          className={styles.rename}
          onSubmit={(event) => {
            event.preventDefault();
            if (!renameTaken) return;
            edit((d) => renameName(d, item.key, target));
            onRenamed(target);
          }}
        >
          <label htmlFor={renameId}>{t('provimux.models.rename_label')}</label>
          <input
            id={renameId}
            className={styles.input}
            value={to}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setTo(event.target.value)}
          />
          <Button type="submit" variant="secondary" size="sm" disabled={!renameTaken}>
            {t('provimux.models.rename')}
          </Button>
          {builtIn || ownNameRows ? (
            <p className={styles.editorHint}>
              {t('provimux.models.rename_keeps', { name: item.name })}
            </p>
          ) : null}
        </form>
      ) : null}

      <div className={styles.editorPart}>
        <h4 className={styles.editorTitle}>
          {t('provimux.models.members_title', { name: item.name })}
        </h4>
        <ul className={styles.members}>
          {members.map((line) => (
            <Member
              key={line.key}
              line={line}
              item={item}
              draft={draft}
              entry={line.entryId ? entryById.get(line.entryId) : undefined}
              edit={edit}
            />
          ))}
        </ul>
      </div>

      <div className={styles.editorPart}>
        <h4 className={styles.editorTitle}>
          {t('provimux.models.add_title', { name: item.name })}
        </h4>
        <ModelPicker
          draft={draft}
          routes={routes}
          others={others}
          name={item.name}
          exclude={new Set()}
          onPick={(candidate) => edit((d) => addToName(d, candidate, item.name))}
        />
      </div>

      <div className={styles.editorFoot}>
        {item.aliased ? (
          <button
            type="button"
            className={styles.ghost}
            data-danger
            onClick={() => edit((d) => removeName(d, item.key))}
          >
            <IconX size={13} />
            {t('provimux.models.remove_virtual')}
          </button>
        ) : null}
        <span className={styles.editorFootNote}>{t('provimux.models.editor_note')}</span>
        <Button variant="secondary" size="sm" onClick={onClose}>
          {t('provimux.models.done')}
        </Button>
      </div>
    </div>
  );
}
