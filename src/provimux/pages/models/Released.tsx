import { useTranslation } from 'react-i18next';
import styles from './ModelsPage.module.scss';

/**
 * When a provider model was released, on its closed row: the gateway's value as it is, an ISO day or, where the
 * source states no day, a month (`2026-06`, never padded). No locale and no time zone, so a list's dates read
 * and compare at a glance. The date alone is drawn; "Released" is its title, and what a screen reader says
 * before it. Nothing where the gateway states no date (an older gateway, or a model it has no entry for).
 */
export function Released({ value }: { value: string | null | undefined }) {
  const { t } = useTranslation();
  if (!value) return null;
  const label = t('provimux.models.released', { date: value });
  return (
    <time className={styles.released} dateTime={value} title={label}>
      <span className="visually-hidden">{label}</span>
      <span aria-hidden="true">{value}</span>
    </time>
  );
}
