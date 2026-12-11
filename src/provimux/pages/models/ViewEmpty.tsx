import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconX } from '@/components/ui/icons';
import type { ModelsView } from './address';
import type { ViewEmptyState } from './viewRows';
import shared from '../shared/Shared.module.scss';
import styles from './ModelsPage.module.scss';

export interface ViewEmptyProps {
  /** The view that has no row. */
  view: ModelsView;
  /** Why (`viewEmptyState`): nothing matches the filters, or the view has nothing yet; and who has rows. */
  state: ViewEmptyState;
  onView: (view: ModelsView) => void;
  /** "Clear filters", while a search or a filter narrows the page. */
  onClear?: () => void;
  /** What an empty view says of itself when nothing narrows it; the title alone otherwise. */
  title?: string;
  text?: string;
  /** The view's own way forward ("New virtual model"), before the jumps. */
  action?: ReactNode;
}

/**
 * A view with no row never ends the search: it says what found nothing, and each other view that lists rows
 * now is one press away, with how many it holds.
 */
export function ViewEmpty({ view, state, onView, onClear, title, text, action }: ViewEmptyProps) {
  const { t } = useTranslation();
  const filtered = state.kind === 'no-match';
  return (
    <div className={styles.viewEmpty} role="status" data-kind={state.kind}>
      <p className={styles.viewEmptyTitle}>
        {filtered ? t(`provimux.models.none_${view}`) : title}
      </p>
      {filtered && state.elsewhere.length === 0 ? (
        <p className={styles.viewEmptyText}>{t('provimux.models.none_elsewhere')}</p>
      ) : !filtered && text ? (
        <p className={styles.viewEmptyText}>{text}</p>
      ) : null}
      {action || state.elsewhere.length || (filtered && onClear) ? (
        <div className={styles.viewEmptyActions}>
          {action}
          {state.elsewhere.map((other) => (
            <Button
              key={other.view}
              variant="secondary"
              size="sm"
              onClick={() => onView(other.view)}
            >
              {filtered
                ? t(`provimux.models.jump_${other.view}`, { count: other.count })
                : t(`provimux.models.see_${other.view}`)}
            </Button>
          ))}
          {filtered && onClear ? (
            <button type="button" className={shared.clear} onClick={onClear}>
              <IconX size={12} />
              {t('provimux.common.clear_filters')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
