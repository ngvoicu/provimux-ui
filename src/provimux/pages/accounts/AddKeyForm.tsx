import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import type { NativeProviderFamily } from '@/services/api/providers';
import { keyIssuerLabel, serviceLabel } from './labels';
import { type Service } from './services';
import { validBaseUrl, type NewKey } from './keyWrites';
import { AdvancedSettings } from './AdvancedSettings';
import { KeySettingsFields } from './KeySettingsFields';
import {
  draftProblem,
  joiningDraft,
  newCompatibleDraft,
  newNativeDraft,
  retargeted,
  settingsTouched,
  summaryOf,
  withTyped,
  type KeyDraft,
} from './keySettings';
import { settingsStatus } from './settingsSummary';
import styles from './AccountsPage.module.scss';

const GOOGLE_APIS: readonly NativeProviderFamily[] = ['gemini', 'interactions'];

export function KeyForm({
  service,
  document,
  listsShown,
  onSubmit,
  onCancel,
}: {
  service: Service;
  document: unknown;
  listsShown: boolean;
  onSubmit: (input: NewKey, settings: KeyDraft | null) => Promise<boolean>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const target = service.key!;
  const [apiKey, setApiKey] = useState('');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const custom = target.custom === true;

  // Built once, when the form opens (it is keyed by the service): a read of the configuration while the
  // owner types must not reset what he set.
  const [draft, setDraft] = useState<KeyDraft>(() => {
    if (target.family !== 'openai-compatibility') {
      return newNativeDraft(document, target.family, target.baseUrl);
    }
    if (custom) return newCompatibleDraft('', '');
    return (
      joiningDraft(document, target.baseUrl!) ??
      newCompatibleDraft(target.entryName ?? 'compatible', target.baseUrl!)
    );
  });

  const keyError = tried && !apiKey.trim() ? t('provimux.accounts.invalid_key') : undefined;
  const nameError = custom && tried && !name.trim() ? t('provimux.accounts.invalid_name') : undefined;
  const urlError =
    custom && tried && !validBaseUrl(baseUrl) ? t('provimux.accounts.invalid_url') : undefined;
  const googleApi =
    draft.kind === 'native' && GOOGLE_APIS.includes(draft.family) && service.id === 'gemini';
  const joining = draft.kind === 'compatible' && draft.resource !== null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!apiKey.trim() || (custom && (!name.trim() || !validBaseUrl(baseUrl)))) return;
    const typed = withTyped(draft, { apiKey, name, baseUrl });
    const ownFamily = draft.kind === 'native' && draft.family !== target.family;
    const settings = settingsTouched(typed) || ownFamily ? typed : null;
    if (settings) {
      const issue = draftProblem(settings);
      if (issue) {
        setProblem(t(issue.key, issue.values));
        return;
      }
    }
    setProblem(null);
    setSaving(true);
    try {
      await onSubmit(custom ? { apiKey, name, baseUrl } : { apiKey }, settings);
    } finally {
      setSaving(false);
    }
  };

  const note =
    service.id === 'openrouter'
      ? t('provimux.accounts.openrouter_note')
      : custom
        ? t('provimux.accounts.compatible_note')
        : null;
  const summary = settingsStatus(t, summaryOf(draft), settingsTouched(draft));

  return (
    <form className={styles.keyForm} onSubmit={(event) => void submit(event)} noValidate>
      {custom ? (
        <>
          <Input
            label={t('provimux.accounts.name_label')}
            placeholder={t('provimux.accounts.name_placeholder')}
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={nameError}
            autoComplete="off"
          />
          <Input
            label={t('provimux.accounts.base_url_label')}
            placeholder="https://api.example.com/v1"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            error={urlError}
            autoComplete="off"
            inputMode="url"
          />
        </>
      ) : null}
      <Input
        label={t('provimux.accounts.key_label')}
        placeholder={t('provimux.accounts.key_placeholder')}
        type="password"
        value={apiKey}
        onChange={(event) => setApiKey(event.target.value)}
        error={keyError}
        autoComplete="off"
        spellCheck={false}
        autoFocus
        note={t('provimux.accounts.key_note')}
      />
      {note ? <p className={styles.fieldHint}>{note}</p> : null}

      <AdvancedSettings
        caption={t(
          draft.kind === 'native' && draft.family === 'claude'
            ? 'provimux.accounts.settings.caption_claude'
            : 'provimux.accounts.settings.caption_key'
        )}
        status={summary}
      >
        {googleApi && draft.kind === 'native' ? (
          <div className={styles.googleApi}>
            <Select
              value={draft.family}
              ariaLabel={t('provimux.accounts.settings.google_api')}
              options={[
                { value: 'gemini', label: t('provimux.accounts.settings.google_api_gemini') },
                {
                  value: 'interactions',
                  label: t('provimux.accounts.settings.google_api_interactions'),
                },
              ]}
              onChange={(value) =>
                setDraft(retargeted(document, draft, value as NativeProviderFamily))
              }
            />
            <p className={styles.fieldHint}>{t('provimux.accounts.settings.google_api_hint')}</p>
          </div>
        ) : null}
        {joining ? (
          <p className={styles.sharedNote}>
            {t('provimux.accounts.settings.joining_note', { service: serviceLabel(t, service.id) })}
          </p>
        ) : null}
        <KeySettingsFields
          draft={withTyped(draft, { apiKey, name, baseUrl })}
          onChange={setDraft}
          service={
            custom ? name.trim() || t('provimux.accounts.settings.the_provider') : keyIssuerLabel(t, service.id)
          }
          mode="add"
          disabled={saving}
          listsShown={listsShown}
        />
      </AdvancedSettings>

      {problem ? (
        <div className={styles.formProblem} role="alert">
          {problem}
        </div>
      ) : null}
      <div className={styles.formActions}>
        <Button variant="secondary" size="sm" type="button" onClick={onCancel}>
          {t('provimux.accounts.cancel')}
        </Button>
        <Button size="sm" type="submit" loading={saving}>
          {t('provimux.accounts.add_key_save')}
        </Button>
      </div>
    </form>
  );
}
