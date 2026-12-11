import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconAlertTriangle, IconInfo, IconSearch, IconX } from '@/components/ui/icons';
import { Sheet } from '@/components/ui/Sheet';
import { previewOf, type OtherItem, type Preview } from './onlyVirtualModelsAnswer';
import { keepBody, switchBody, unkeepBody } from './onlyVirtualModelsSetting';
import { formatDay } from '../savings/format';
import type { SwitchProps, VirtualModelsState } from './OnlyVirtualModels';
import { Rows } from './OnlyVirtualModelsRows';
import shared from '../shared/Shared.module.scss';
import page from './ModelsPage.module.scss';
import styles from './OnlyVirtualModels.module.scss';

/**
 * The preview, in a sheet opened by turning the switch on: what stays served, what tools used that would stop,
 * and the rest, folded with a search. Keep writes at once, while the switch is still off, so the list shrinks
 * as you go. The sheet's footer is the confirming row: it says what will happen, and its button turns the
 * switch on. Closing the sheet leaves the switch off.
 */
export function PreviewSheet({
  open,
  state,
  virtualModels,
  onClose,
}: {
  open: boolean;
  state: VirtualModelsState;
  virtualModels: SwitchProps['virtualModels'];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { setting, others } = state;
  const preview = useMemo(
    () => previewOf(others, virtualModels.length),
    [others, virtualModels.length]
  );
  const usedLeft = preview.used.length;
  const switching = state.writing === 'switch';

  const turnOn = async () => {
    const done = await state.write({
      body: switchBody(setting, true),
      kind: 'on',
      names: [],
      id: 'switch',
    });
    if (done) onClose();
  };

  const confirm =
    preview.served === 0
      ? { label: t('provimux.only_virtual_models.turn_on'), variant: 'primary' as const }
      : usedLeft > 0
        ? {
            label: t('provimux.only_virtual_models.turn_on_refusing', { count: usedLeft }),
            variant: 'danger' as const,
          }
        : {
            label: t('provimux.only_virtual_models.turn_on_count', { count: preview.served }),
            variant: 'primary' as const,
          };

  const footNote =
    preview.served === 0
      ? { tone: 'warning', text: t('provimux.only_virtual_models.foot_none') }
      : usedLeft > 0
        ? { tone: 'warning', text: t('provimux.only_virtual_models.foot_used', { count: usedLeft }) }
        : { tone: undefined, text: t('provimux.only_virtual_models.foot_ready') };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="lg"
      eyebrow={t('provimux.only_virtual_models.preview_label')}
      title={t('provimux.only_virtual_models.title')}
      description={t('provimux.only_virtual_models.lede')}
      closeDisabled={switching}
      className={styles.sheet}
      footer={
        <div className={styles.previewFoot}>
          <p className={styles.footNote} data-tone={footNote.tone} role="status">
            {footNote.tone ? <IconAlertTriangle size={13} /> : null}
            <span>{footNote.text}</span>
          </p>
          <div className={styles.footActions}>
            <Button variant="secondary" onClick={onClose} disabled={switching}>
              {t('provimux.only_virtual_models.cancel')}
            </Button>
            <Button
              variant={confirm.variant}
              loading={switching}
              disabled={
                preview.served === 0 || state.blocked !== null || (state.busy && !switching)
              }
              title={state.blocked ?? undefined}
              onClick={() => void turnOn()}
            >
              {confirm.label}
            </Button>
          </div>
        </div>
      }
    >
      <PreviewBody state={state} virtualModels={virtualModels} preview={preview} />
    </Sheet>
  );
}

/** The sheet's body: the three groups. Drawn only while the sheet is open, so its fold and search start closed. */
function PreviewBody({
  state,
  virtualModels,
  preview,
}: {
  state: VirtualModelsState;
  virtualModels: SwitchProps['virtualModels'];
  preview: Preview;
}) {
  const { t, i18n } = useTranslation();
  const [restOpen, setRestOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { setting } = state;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found: readonly OtherItem[] = words.length
    ? preview.unused.filter((item) => words.every((word) => item.name.toLowerCase().includes(word)))
    : preview.unused;
  const keepAllId = 'keep|used';

  return (
    <div className={styles.preview}>
      <p className={styles.previewLead}>
        <strong>
          {t('provimux.only_virtual_models.preview_stop', { count: preview.stop.length })}
        </strong>{' '}
        {state.usage !== 'known' && state.usage !== 'partial'
          ? null
          : preview.used.length
            ? t('provimux.only_virtual_models.preview_used', { count: preview.used.length })
            : t('provimux.only_virtual_models.preview_none_used')}
      </p>
      {state.usage === 'unknown' ? (
        <p className={styles.usageNote}>
          <IconInfo size={13} />
          <span>{t('provimux.only_virtual_models.usage_unknown')}</span>
        </p>
      ) : state.usage === 'partial' ? (
        <p className={styles.usageNote}>
          <IconInfo size={13} />
          <span>{t('provimux.only_virtual_models.usage_partial')}</span>
        </p>
      ) : state.usage === 'loading' ? (
        <p className={styles.usageNote}>
          <IconInfo size={13} />
          <span>{t('provimux.only_virtual_models.usage_loading')}</span>
        </p>
      ) : null}
      {state.usageSince && (state.usage === 'known' || state.usage === 'partial') ? (
        <p className={styles.usageNote}>
          <IconInfo size={13} />
          <span>
            {t('provimux.only_virtual_models.usage_since', {
              date: formatDay(state.usageSince, i18n.language, false),
            })}
          </span>
        </p>
      ) : null}
      {state.blocked !== null ? (
        <p className={styles.blocked}>
          <IconInfo size={13} />
          <span>{state.blocked}</span>
        </p>
      ) : null}

      <div className={styles.group} data-group="served">
        <div className={styles.groupHead}>
          <h3 className={styles.groupTitle}>
            {t('provimux.only_virtual_models.group_served')}
            <span className={styles.groupCount}>{virtualModels.length}</span>
          </h3>
          <p className={styles.groupHint}>
            {t('provimux.only_virtual_models.group_served_hint')}
          </p>
        </div>
        {virtualModels.length ? (
          <ul
            className={styles.chips}
            aria-label={t('provimux.only_virtual_models.group_served')}
          >
            {virtualModels.map((item) => (
              <li key={item.key} className={styles.chip} data-kept={item.kept || undefined}>
                <code>{item.name}</code>
                {item.kept ? (
                  <button
                    type="button"
                    className={styles.chipRemove}
                    disabled={state.blocked !== null || state.busy}
                    title={
                      state.blocked ??
                      t('provimux.only_virtual_models.unkeep_title', { name: item.name })
                    }
                    aria-label={t('provimux.only_virtual_models.unkeep_label', { name: item.name })}
                    onClick={() =>
                      void state.write({
                        body: unkeepBody(setting, item.name),
                        kind: 'unkeep',
                        names: [item.name],
                        id: `unkeep|${item.key}`,
                      })
                    }
                  >
                    <IconX size={12} />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.groupEmpty}>
            {t('provimux.only_virtual_models.group_served_empty')}
          </p>
        )}
      </div>

      {preview.used.length ? (
        <div className={styles.group} data-group="used">
          <div className={styles.groupHead}>
            <h3 className={styles.groupTitle}>
              {t('provimux.only_virtual_models.group_used')}
              <span className={styles.groupCount}>{preview.used.length}</span>
            </h3>
            <p className={styles.groupHint}>
              {t('provimux.only_virtual_models.group_used_hint')}
            </p>
            {preview.used.length > 1 ? (
              <Button
                variant="secondary"
                size="sm"
                className={styles.keepAll}
                loading={state.writing === keepAllId}
                disabled={state.blocked !== null || (state.busy && state.writing !== keepAllId)}
                title={state.blocked ?? undefined}
                onClick={() =>
                  void state.write({
                    body: keepBody(
                      setting,
                      preview.used.map((item) => item.name)
                    ),
                    kind: 'keep',
                    names: preview.used.map((item) => item.name),
                    id: keepAllId,
                  })
                }
              >
                {t('provimux.only_virtual_models.keep_all_used', { count: preview.used.length })}
              </Button>
            ) : null}
          </div>
          <Rows
            items={preview.used}
            state={state}
            label={t('provimux.only_virtual_models.group_used')}
          />
        </div>
      ) : null}

      {preview.unused.length ? (
        <div className={styles.group} data-group="unused">
          <div className={styles.groupHead}>
            <h3 className={styles.groupTitle}>
              {state.usage === 'unknown' || state.usage === 'loading'
                ? t('provimux.only_virtual_models.group_others')
                : t('provimux.only_virtual_models.group_unused')}
              <span className={styles.groupCount}>{preview.unused.length}</span>
            </h3>
          </div>
          {restOpen ? (
            <>
              <label className={`${shared.search} ${styles.search}`}>
                <IconSearch size={15} className={shared.searchIcon} />
                <input
                  type="search"
                  value={query}
                  placeholder={t('provimux.only_virtual_models.search_placeholder')}
                  aria-label={t('provimux.only_virtual_models.search_placeholder')}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              {found.length ? (
                <Rows
                  items={found}
                  state={state}
                  label={t('provimux.only_virtual_models.group_unused')}
                />
              ) : (
                <p className={styles.groupEmpty}>
                  {t('provimux.only_virtual_models.search_none')}
                </p>
              )}
            </>
          ) : (
            <button
              type="button"
              className={page.fold}
              aria-expanded={false}
              onClick={() => setRestOpen(true)}
            >
              <span>
                {t('provimux.only_virtual_models.unused_show', { count: preview.unused.length })}
              </span>
              <span className={page.foldSample}>
                {preview.unused
                  .slice(0, 8)
                  .map((item) => item.name)
                  .join(', ')}
                {preview.unused.length > 8 ? ', …' : ''}
              </span>
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
