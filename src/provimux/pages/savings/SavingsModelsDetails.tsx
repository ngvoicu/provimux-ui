import { useTranslation } from 'react-i18next';
import type {
  ProvimuxSavingsModel,
  ProvimuxSavingsRegime,
  ProvimuxSavingsResponse,
  ProvimuxSavingsUnitRates,
} from '../../api/types';
import { ProviderPill } from '../shared/ProviderPill';
import { formatCompact, formatCount, formatPerMtok } from './format';
import { hostOfProvider, modelIsPriced, regimeDisplayRates } from './prices';
import { Details, UnpricedReasons } from './parts';
import shared from '../shared/Shared.module.scss';
import styles from './SavingsPage.module.scss';

function priceWords(
  model: ProvimuxSavingsModel,
  t: (key: string, o?: Record<string, unknown>) => string
) {
  const price = model.price;
  if (!price) return null;
  const known = (value: string, set: string[]) => (set.includes(value) ? value : 'other');
  // `providers.dev` holds the key separator: its string is under providers_dev.
  const source = price.source === 'providers.dev' ? 'providers_dev' : price.source;
  return {
    source: t(`provimux.savings.models.source.${known(source, ['providers_dev'])}`, {
      source: price.source,
    }),
    match: t(`provimux.savings.models.match.${known(price.match, ['entry'])}`, {
      match: price.match,
    }),
    basis: t(
      `provimux.savings.models.basis.${known(price.basis, ['recorded', 'current', 'mixed'])}`,
      {
        basis: price.basis,
      }
    ),
  };
}

function formatUnitRates(
  rates: ProvimuxSavingsUnitRates,
  lang: string,
  none: string
): string {
  const base = [rates.input, rates.output, rates.cache_read].map(
    (value) => formatPerMtok(value, lang) ?? none
  );
  const writes = Object.entries(rates.cache_write)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([ttl, value]) => {
      const formatted = formatPerMtok(value, lang);
      return formatted ? `${ttl}: ${formatted}` : null;
    })
    .filter((item): item is string => item !== null);
  return [...base, ...(writes.length > 0 ? writes : [none])].join(' · ');
}

function regimeSummary(
  regime: ProvimuxSavingsRegime,
  t: (key: string, o?: Record<string, unknown>) => string
): string {
  const parts: string[] = [];
  const knownBasis = ['included', 'per_use', 'listed', 'unknown'];
  parts.push(
    t(
      `provimux.savings.models.regime_basis.${knownBasis.includes(regime.basis) ? regime.basis : 'other'}`,
      { basis: regime.basis }
    )
  );
  const mode = regime.billing_mode ?? regime.billing;
  if (mode) parts.push(mode);
  if (regime.snapshot?.dataset_version) parts.push(regime.snapshot.dataset_version);
  if (regime.reference?.ref && regime.reference.status === 'known') {
    parts.push(t('provimux.savings.models.regime_ref', { ref: regime.reference.ref }));
  }
  return parts.join(' · ');
}

export function ModelsDetails({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  if (data.models.length === 0) return null;
  const none = t('provimux.savings.models.rate_none');
  return (
    <Details
      title={t('provimux.savings.models.title')}
      summary={t('provimux.savings.models.summary', { count: data.models.length })}
    >
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t('provimux.savings.models.col_model')}</th>
              <th scope="col">{t('provimux.savings.models.col_requests')}</th>
              <th scope="col">{t('provimux.savings.models.col_tokens')}</th>
              <th scope="col">{t('provimux.savings.models.col_price')}</th>
              <th scope="col">{t('provimux.savings.models.col_rates')}</th>
            </tr>
          </thead>
          <tbody>
            {data.models.map((model) => {
              const priced = modelIsPriced(model);
              const words = priceWords(model, t);
              const price = model.price;
              const regime = model.regime;
              const regimeRates = regime ? regimeDisplayRates(regime) : null;
              const legacyRates = price
                ? [
                    price.input_per_mtok,
                    price.output_per_mtok,
                    price.cache_read_per_mtok,
                    price.cache_write_per_mtok,
                    price.cache_write_1h_per_mtok,
                    ...(price.cache_write_30m_per_mtok !== null
                      ? [price.cache_write_30m_per_mtok]
                      : []),
                    ...(price.cache_write_12h_per_mtok !== null
                      ? [price.cache_write_12h_per_mtok]
                      : []),
                  ].map((value) => formatPerMtok(value, lang) ?? none)
                : null;
              return (
                <tr
                  key={model.row_id}
                  data-row-id={model.row_id}
                  data-unpriced={priced ? undefined : 'true'}
                >
                  <td data-label={t('provimux.savings.models.col_model')}>
                    <div className={styles.modelCell}>
                      <ProviderPill
                        provider={model.provider}
                        host={hostOfProvider(model.provider)}
                      />
                      <code>{model.model}</code>
                    </div>
                  </td>
                  <td data-label={t('provimux.savings.models.col_requests')}>
                    {formatCount(model.requests, lang)}
                  </td>
                  <td data-label={t('provimux.savings.models.col_tokens')}>
                    <span
                      title={t('provimux.savings.tokens.exact', {
                        value: formatCount(model.tokens, lang),
                      })}
                    >
                      {formatCompact(model.tokens, lang)}
                    </span>
                  </td>
                  <td data-label={t('provimux.savings.models.col_price')}>
                    {regime ? (
                      <div className={styles.priceCell}>
                        {regime.entry ? <code>{regime.entry}</code> : null}
                        <span className={styles.muted}>{regimeSummary(regime, t)}</span>
                        {!priced && model.unpriced_reasons.length > 0 ? (
                          <span className={styles.unpricedTag}>
                            <UnpricedReasons model={model} />
                          </span>
                        ) : null}
                      </div>
                    ) : price && words ? (
                      <div className={styles.priceCell}>
                        <code>{price.id}</code>
                        <span className={styles.muted}>
                          {words.source} · {words.match} · {words.basis}
                        </span>
                      </div>
                    ) : (
                      <span
                        className={styles.unpricedTag}
                        title={
                          model.model !== '~other'
                            ? t('provimux.savings.models.unpriced_entry_title')
                            : undefined
                        }
                      >
                        {model.model === '~other' ? (
                          t('provimux.savings.models.folded')
                        ) : (
                          <UnpricedReasons model={model} />
                        )}
                      </span>
                    )}
                  </td>
                  <td data-label={t('provimux.savings.models.col_rates')}>
                    {regimeRates ? (
                      <span className={styles.rates}>
                        {formatUnitRates(regimeRates.rates, lang, none)}
                        {regimeRates.fromReference ? (
                          <>
                            {' '}
                            <span className={styles.estimate}>
                              {t('provimux.savings.models.rate_reference')}
                            </span>
                          </>
                        ) : null}
                      </span>
                    ) : legacyRates ? (
                      <span className={styles.rates}>{legacyRates.join(' · ')}</span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data.models_truncated ? (
        <p className={shared.featureNote}>{t('provimux.savings.models.truncated')}</p>
      ) : null}
    </Details>
  );
}
