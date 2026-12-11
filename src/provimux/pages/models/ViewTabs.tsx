import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { MODELS_VIEWS, type ModelsView } from './address';
import { VIEW_PANEL_ID, viewTabId } from './viewRows';
import styles from './ModelsPage.module.scss';

export interface ViewTabsProps {
  /** The view shown; null while the page still waits to know where a link's results are. */
  view: ModelsView | null;
  /**
   * How many rows each view lists under the page's search and filters; a view's is null while a read that
   * decides it has not answered.
   */
  counts: { [view in ModelsView]: number | null };
  /** The page's search or filters narrow the counts: each says so to a screen reader. */
  narrowed: boolean;
  onView: (view: ModelsView) => void;
}

/**
 * The page's three views, each with how many rows it lists now: the counts follow the search and "Served by"
 * as they are typed, so a search that finds nothing here shows at once where it does.
 */
export function ViewTabs({ view, counts, narrowed, onView }: ViewTabsProps) {
  const { t } = useTranslation();
  const list = useRef<HTMLDivElement | null>(null);
  const tabs = useRef(new Map<ModelsView, HTMLButtonElement>());
  // A phone, or a language with longer names: the list scrolls sideways, and the view shown is never left
  // out of sight in it. Only the list moves, never the page.
  useEffect(() => {
    const box = list.current;
    const tab = view ? tabs.current.get(view) : undefined;
    if (!box || !tab) return;
    const left = tab.offsetLeft;
    const right = left + tab.offsetWidth;
    if (left < box.scrollLeft) box.scrollLeft = left;
    else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth;
  }, [view]);
  // The arrows move between the tabs, as in any tab list; Home and End go to the first and the last.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = MODELS_VIEWS.indexOf(view ?? MODELS_VIEWS[0]);
    const last = MODELS_VIEWS.length - 1;
    const to =
      event.key === 'ArrowRight'
        ? at === last
          ? 0
          : at + 1
        : event.key === 'ArrowLeft'
          ? at === 0
            ? last
            : at - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : -1;
    if (to < 0) return;
    event.preventDefault();
    const next = MODELS_VIEWS[to];
    onView(next);
    tabs.current.get(next)?.focus();
  };
  const selected = view ?? MODELS_VIEWS[0];
  return (
    <div
      ref={list}
      className={styles.tabs}
      role="tablist"
      aria-label={t('provimux.models.tabs_label')}
      onKeyDown={onKeyDown}
    >
      {MODELS_VIEWS.map((item) => {
        const count = counts[item];
        return (
          <button
            key={item}
            type="button"
            role="tab"
            id={viewTabId(item)}
            ref={(node) => {
              if (node) tabs.current.set(item, node);
              else tabs.current.delete(item);
            }}
            aria-selected={view === item}
            aria-controls={VIEW_PANEL_ID}
            tabIndex={item === selected ? 0 : -1}
            className={styles.tab}
            onClick={() => onView(item)}
          >
            {t(`provimux.models.tab_${item}`)}
            {count !== null ? (
              <span
                className={styles.tabCount}
                data-none={count === 0 || undefined}
                data-narrowed={narrowed || undefined}
                title={narrowed ? t('provimux.models.tab_count_narrowed') : undefined}
              >
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
