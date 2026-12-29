import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { MODELS_PROVIDER_ADDRESS } from '../pages/models/address';
import { IconModelRoutes } from './ProvimuxIcons';

/** Models owns the catalog refresh. Keep System's shortcut to the catalog settings alongside it. */
export function ProvimuxSystemModels() {
  const { t } = useTranslation();
  return (
    <p className="pmx-system-models-line" data-reveal>
      <span className="pmx-system-models-icon" aria-hidden="true">
        <IconModelRoutes size={16} />
      </span>
      <span>
        {t('provimux.system.models_line')}{' '}
        <Link to={MODELS_PROVIDER_ADDRESS}>{t('provimux.system.models_link')}</Link>
        {' · '}
        <Link to="/config?field=modelCatalog">{t('system_info.models_catalog_sources_link')}</Link>
      </span>
    </p>
  );
}
