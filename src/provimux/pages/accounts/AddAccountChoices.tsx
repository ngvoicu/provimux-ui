import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconFileText, IconKey, IconLock, IconSidebarOauth } from '@/components/ui/icons';
import { keyIssuerLabel, serviceLabel } from './labels';
import { SERVICES, type Service } from './services';
import { ServiceIcon } from './ServiceIcon';
import { waysOf, type Way } from './addSteps';
import type { PluginFlow } from './AddAccountSheet';
import styles from './AccountsPage.module.scss';

/** A service's tile caption: the ways it comes in, in a few words. */
function waysCaption(t: (key: string) => string, service: Service): string {
  if (service.id === 'compatible') return t('provimux.accounts.compatible_hint');
  return waysOf(service)
    .map((way) => t(`provimux.accounts.way.${way.replace('-', '_')}`))
    .join(' · ');
}

export function ServicePicker({
  pluginFlows,
  onChoose,
}: {
  pluginFlows: readonly PluginFlow[];
  onChoose: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.servicePicker}>
      {SERVICES.filter((service) => service.offered).map((service) => (
        <button
          key={service.id}
          type="button"
          className={styles.serviceTile}
          data-wide={service.id === 'compatible' || undefined}
          onClick={() => onChoose(service.id)}
        >
          <ServiceIcon service={service.id} />
          <span className={styles.choiceText}>
            <span className={styles.choiceTitle}>{serviceLabel(t, service.id)}</span>
            <span className={styles.choiceCaption}>{waysCaption(t, service)}</span>
          </span>
        </button>
      ))}
      {pluginFlows.map((flow) => (
        <button
          key={flow.id}
          type="button"
          className={styles.serviceTile}
          onClick={() => onChoose(flow.id)}
        >
          <ServiceIcon service={`login:${flow.id}`} provider={flow.id} />
          <span className={styles.choiceText}>
            <span className={styles.choiceTitle}>{flow.title}</span>
            <span className={styles.choiceCaption}>{t('provimux.accounts.way.sub')}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

const WAY_ICON: Record<Way, ReactNode> = {
  sub: <IconSidebarOauth size={18} />,
  key: <IconKey size={18} />,
  'service-account': <IconFileText size={18} />,
  siwc: <IconLock size={18} />,
};
const WAY_ACCESS: Record<Way, string> = {
  sub: 'sub',
  key: 'api',
  'service-account': 'sub',
  siwc: 'sub',
};

export function WayChoices({ service, onChoose }: { service: Service; onChoose: (way: Way) => void }) {
  const { t } = useTranslation();
  const name = serviceLabel(t, service.id);
  const text: Record<Way, { title: string; caption: string }> = {
    sub: {
      title: t('provimux.accounts.add_sub_title'),
      caption: t('provimux.accounts.add_sub_text', { service: name }),
    },
    key: {
      title: t('provimux.accounts.add_key_title'),
      caption: t('provimux.accounts.add_key_text', { service: keyIssuerLabel(t, service.id) }),
    },
    'service-account': {
      title: t('provimux.accounts.add_file_title'),
      caption: t('provimux.accounts.add_file_text'),
    },
    siwc: {
      title: t('provimux.accounts.add_siwc_title'),
      caption: t('provimux.accounts.add_siwc_text'),
    },
  };
  return (
    <div className={styles.choices}>
      {waysOf(service).map((way) => (
        <button key={way} type="button" className={styles.choice} onClick={() => onChoose(way)}>
          <span className={styles.choiceIcon} data-access={WAY_ACCESS[way]}>
            {WAY_ICON[way]}
          </span>
          <span className={styles.choiceText}>
            <span className={styles.choiceTitle}>{text[way].title}</span>
            <span className={styles.choiceCaption}>{text[way].caption}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
