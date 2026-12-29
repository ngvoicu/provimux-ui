import { useTranslation } from 'react-i18next';
import type { Account } from './accounts';
import type { AccountServes } from './accountServes';
import styles from './AccountsPage.module.scss';

export interface WhatItServesProps {
  account: Account;
  /**
   * What the account serves now (`accountServes`); null when it is not known: a gateway without the answer, a
   * read that has not answered or failed. The link stays; nothing is said of numbers.
   */
  serves: AccountServes | null;
  /**
   * The service whose list every model of the account comes from ("Google" for a key that asks Google and has
   * no model in its settings); null when its models are not, or not only, a service's list.
   */
  listedBy: string | null;
  /** Models, filtered to the account; `provider`: on Provider models, where its held-back models can be kept. */
  onShowModels: (account: Account, tab?: 'provider') => void;
}

/**
 * "What it serves" in an account's sheet: how many models the account offers and whether they are served now,
 * in a sentence or two, then the one link to Models filtered to it. While "Serve only virtual models" holds
 * its models back, the link says what there is to do and lands on Provider models, where each can be kept or
 * put behind a virtual model.
 */
export function WhatItServes({ account, serves, listedBy, onShowModels }: WhatItServesProps) {
  const { t } = useTranslation();
  const held = serves !== null && serves.onlyVirtual && serves.provider > 0;
  const sentences: string[] = [];
  if (serves && serves.virtual === 0 && serves.provider === 0) {
    sentences.push(t('provimux.accounts.sheet.serves_nothing'));
  } else if (serves && serves.virtual === 0) {
    sentences.push(
      listedBy
        ? t('provimux.accounts.sheet.serves_listed', { service: listedBy, count: serves.provider })
        : t('provimux.accounts.sheet.serves_offers', { count: serves.provider }),
      serves.onlyVirtual
        ? t('provimux.accounts.sheet.serves_none_on')
        : t('provimux.accounts.sheet.serves_all', { count: serves.provider })
    );
  } else if (serves) {
    sentences.push(t('provimux.accounts.sheet.serves_virtual', { count: serves.virtual }));
    if (serves.provider > 0) {
      sentences.push(
        t(
          serves.onlyVirtual
            ? 'provimux.accounts.sheet.serves_more_held'
            : 'provimux.accounts.sheet.serves_more_own',
          { count: serves.provider }
        )
      );
    }
  }
  const tone = !serves
    ? undefined
    : held
      ? 'held'
      : serves.virtual + serves.provider > 0
        ? 'served'
        : 'none';

  return (
    <>
      {sentences.length ? (
        <p className={styles.serves} data-tone={tone}>
          <span className={styles.servesDot} aria-hidden="true" />
          <span>{sentences.join(' ')}</span>
        </p>
      ) : null}
      <button
        type="button"
        className={styles.sheetLink}
        onClick={() => onShowModels(account, held ? 'provider' : undefined)}
      >
        {t(held ? 'provimux.accounts.sheet.serves_choose' : 'provimux.accounts.sheet.models_link')}
        <span aria-hidden="true">→</span>
      </button>
      <p className={styles.fieldHint}>
        {t(
          held
            ? 'provimux.accounts.sheet.serves_choose_hint'
            : 'provimux.accounts.sheet.models_hint'
        )}
      </p>
    </>
  );
}
