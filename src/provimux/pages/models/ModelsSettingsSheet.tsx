import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { IconInfo } from '@/components/ui/icons';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { ModelsSettings, type ModelsSettingsProps } from './ModelsSettings';
import shared from '../shared/Shared.module.scss';
import styles from './ModelsPage.module.scss';

interface ModelsSettingsSheetProps extends ModelsSettingsProps {
  open: boolean;
  onClose: () => void;
  /** The model lists have not answered yet: their card is not known to be missing, so its place is held. */
  listsReading?: boolean;
}

/**
 * The page's settings, in a sheet opened from the header (or by a link, `?settings=lists`): what decides the
 * models the list holds (the live model lists first, then Devin's quota pause and OpenRouter where the install
 * has them), and how the order of a name's routes is decided. The list keeps the page; these are set once.
 */
export function ModelsSettingsSheet({
  open,
  onClose,
  listsReading = false,
  ...settings
}: ModelsSettingsSheetProps) {
  const { t } = useTranslation();
  const orderId = useId();
  const waiting = listsReading && !settings.lists;
  const none = !waiting && !settings.withDevin && !settings.withOpenRouter && !settings.lists;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="lg"
      title={t('provimux.models.settings_title')}
      description={t('provimux.models.settings_lede')}
    >
      <div className={styles.settingsSheet}>
        {waiting ? (
          <div aria-busy="true" aria-label={t('provimux.common.loading')}>
            <Skeleton height={148} />
          </div>
        ) : null}
        <ModelsSettings {...settings} />
        {none ? (
          <p className={shared.note}>
            <IconInfo size={13} />
            <span>{t('provimux.models.settings_none')}</span>
          </p>
        ) : null}
        <section className={styles.orderNote} aria-labelledby={orderId}>
          <h3 id={orderId} className={styles.orderTitle}>
            {t('provimux.models.order_note_title')}
          </h3>
          <p className={styles.orderText}>{t('provimux.models.order_note')}</p>
        </section>
      </div>
    </Sheet>
  );
}
