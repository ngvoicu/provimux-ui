import { useTranslation } from 'react-i18next';
import { describeServerVersion } from '../version';
import { ProvimuxConsoleSource } from './ProvimuxConsoleSource';
import { ProvimuxTagline } from './ProvimuxTagline';

interface ProvimuxAboutProps {
  /** The server's version as it sent it (`X-CPA-Version`). */
  serverVersion?: string | null;
}

/** System's signature, server and console versions, update source and upstream credits. */
export function ProvimuxAbout({ serverVersion }: ProvimuxAboutProps) {
  const { t } = useTranslation();
  const server = describeServerVersion(serverVersion);
  return (
    <div className="pmx-about">
      <h2 className="pmx-about-title">
        {t('system_info.about_title')} <ProvimuxTagline className="pmx-about-tagline" link />
      </h2>
      {server ? (
        <p className="pmx-about-version">
          {server.kind === 'provimux'
            ? t('provimux.version_line', { version: server.version, base: server.base })
            : t('provimux.version_line_other', { version: server.version })}
        </p>
      ) : null}
      <ProvimuxConsoleSource serverVersion={serverVersion} />
      <p className="pmx-about-built-on">{t('provimux.built_on')}</p>
    </div>
  );
}
