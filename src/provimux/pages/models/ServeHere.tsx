import { useEffect, useId, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconAlertTriangle, IconLoader2 } from '@/components/ui/icons';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { getTypeLabel } from '@/features/authFiles/constants';
import { IconExcluded } from '../../components/ProvimuxIcons';
import { serviceLabel } from '../accounts/labels';
import type { AliasEntry } from '../aliases/types';
import type { ExclusionState } from '../excluded/exclusions';
import { placeDetail, placeInline, placeTitle } from '../excluded/labels';
import { useOpenAuthFilesOfType } from '../shared/authFilesLink';
import type { NameItem } from './catalog';
import { providerName } from './labels';
import type { OtherItem } from './onlyVirtualModelsAnswer';
import {
  asksFirst,
  excludedLines,
  serveImpact,
  writingIdOf,
  type ServeImpact,
  type ServeLine,
} from './serveLines';
import page from './ModelsPage.module.scss';
import styles from './ServeHere.module.scss';

/** What a row needs to draw its switches and write one: the board's, the same for every row. */
export interface ServeContext {
  /** Every place an exclusion can be, and every rule, from the page's read. */
  exclusions: ExclusionState;
  entries: readonly AliasEntry[];
  /** Every name of the page: the virtual models an account answers with a model lose it too. */
  items: readonly NameItem[];
  /** Why this page cannot write an exclusion at all (a read without a tag); null when it can. */
  blocked: string | null;
  /** A read or a write is running: the switches wait, without a word. */
  busy: boolean;
  /** The exclusion being written: its id (`writingIdOf`). */
  writing: string | null;
  /** One exclusion written, or taken out, at once; resolves once the page has read again. */
  write: (line: ServeLine, excluded: boolean) => Promise<boolean>;
  /** "Manage in Excluded": that view, searched for the model. */
  onManage?: (model: string) => void;
  /** A switch of a card or of a "Not served" row was pressed: the row stays where it is while the view is open. */
  holdCard: (item: NameItem) => void;
  holdOther: (item: OtherItem) => void;
  /** The rows held so, as they were when pressed: their accounts stay lines while the reads catch up. */
  heldCards: ReadonlyMap<string, NameItem>;
  heldOthers: ReadonlyMap<string, OtherItem>;
}

/** "Every Claude subscription", "Claude API key ••••a1b2"; an account without a place by its service. */
function titleOf(t: TFunction, line: ServeLine): string {
  if (line.place) return placeTitle(t, line.place);
  return line.access === 'sub'
    ? t('provimux.models.source_login', { name: getTypeLabel(t, line.provider) })
    : t('provimux.models.source_key', { name: providerName(t, line.provider, line.host) });
}

/** Inside a sentence: "every Claude subscription", "Claude API key ••••a1b2". */
const inlineOf = (t: TFunction, line: ServeLine): string =>
  line.place ? placeInline(t, line.place) : titleOf(t, line);

/**
 * What an excluded line says: who never serves the model. A key, or an OpenAI-compatible entry, that virtual models
 * still send the model to serves it under their names (`keeping`): the line says so instead of "under any name".
 */
function excludedSentence(
  t: TFunction,
  line: ServeLine,
  model: string,
  keeping: readonly string[]
): string {
  const { place } = line;
  if (place?.kind === 'logins') {
    return t('provimux.models.serve_excluded_logins', {
      service: serviceLabel(t, place.service),
    });
  }
  if (keeping.length) {
    return t('provimux.models.serve_excluded_own', { model, names: keeping.join(', ') });
  }
  return place?.kind === 'key' && place.entry.keyIndex === null
    ? t('provimux.models.serve_excluded_entry')
    : t('provimux.models.serve_excluded_key');
}

/**
 * What turning a line off asks, when no other account serves the model: on a login type the model goes under every
 * name; on a key only under its own, while the virtual models that send it there keep doing so.
 */
function askSentence(t: TFunction, model: string, impact: ServeImpact): string {
  if (impact.keeping.length) {
    return [
      t('provimux.models.serve_nowhere_own_name', { model }),
      t('provimux.models.serve_keeps', { names: impact.keeping.join(', ') }),
    ].join(' ');
  }
  return [
    t('provimux.excluded.composer.preview_nowhere'),
    impact.losing.length
      ? t('provimux.models.serve_losing', { names: impact.losing.join(', ') })
      : null,
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * "Excluded in 2 places" on a provider model: the places of its own lines that take it out. It opens the row,
 * where each has its switch, instead of leaving the view.
 */
export function ServeMark({
  lines,
  expanded,
  controls,
  onOpen,
}: {
  lines: readonly ServeLine[];
  expanded: boolean;
  /** The id of what it opens. */
  controls: string;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const excluded = excludedLines(lines);
  if (!excluded.length) return null;
  return (
    <button
      type="button"
      className={`${page.tag} ${page.tagLink} ${styles.mark}`}
      data-tone="excluded"
      aria-expanded={expanded}
      aria-controls={controls}
      title={t('provimux.models.serve_mark_title', {
        places: excluded.map((line) => inlineOf(t, line)).join('; '),
      })}
      onClick={onOpen}
    >
      <IconExcluded size={12} />
      {t('provimux.models.excluded_mark', { count: excluded.length })}
    </button>
  );
}

/**
 * A subscription's own list is in its login file, which this page never reads: Subscriptions shows it, as the
 * Excluded models view says and links.
 */
function LoginFilesLink({ type, service }: { type: string; service: string }) {
  const { t } = useTranslation();
  const open = useOpenAuthFilesOfType();
  return (
    <button type="button" className={styles.manage} onClick={() => open(type)}>
      {t('provimux.excluded.login_files_link_service', { service })}
    </button>
  );
}

/**
 * The accounts that offer one model, each with its "Serve here" switch. Turning one off writes the exclusion at
 * once and leaves the line where it is, dimmed; the same switch takes the exclusion out again. Turning off the
 * only account that serves the model asks first, in the line.
 */
export function ServeHerePanel({
  id,
  name,
  lines,
  serve,
  onPress,
  asking: initialAsking,
}: {
  id?: string;
  /** The row's model, as its name says it. */
  name: string;
  lines: readonly ServeLine[];
  serve: ServeContext;
  /** A switch of this row is about to write: the row asks to be held in its place. */
  onPress?: () => void;
  /** The line asking "Exclude?" from the start (a test's static render). */
  asking?: string;
}) {
  const { t } = useTranslation();
  const own = useId();
  const [asking, setAsking] = useState<string | null>(initialAsking ?? null);
  // Where a pressed switch stands until the page has read again (the write's own flag ends a moment earlier).
  const [pending, setPending] = useState<Record<string, boolean>>({});

  // A switch is disabled while its write runs, which takes the keyboard's focus from it: once it can be pressed
  // again the focus goes back, so the same key undoes what it did.
  const switches = useRef(new Map<string, HTMLElement>());
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    const key = refocus.current;
    if (key === null) return;
    const input = switches.current.get(key)?.querySelectorAll('input')[0];
    const active = document.activeElement;
    if (active && active !== document.body && active !== input) refocus.current = null;
    else if (input && !input.matches(':disabled')) {
      refocus.current = null;
      input.focus({ preventScroll: true });
    }
  });

  const write = (line: ServeLine, excluded: boolean) => {
    setAsking(null);
    onPress?.();
    setPending((current) => ({ ...current, [line.key]: !excluded }));
    void serve.write(line, excluded).finally(() => {
      refocus.current = line.key;
      setPending((current) => {
        const next = { ...current };
        delete next[line.key];
        return next;
      });
    });
  };

  return (
    <section id={id} className={styles.panel} aria-labelledby={`${own}-title`}>
      <div className={styles.head}>
        <h4 id={`${own}-title`} className={styles.headTitle}>
          {t('provimux.models.serve_title')}
        </h4>
        <span className={styles.headSwitch} aria-hidden="true">
          {t('provimux.models.serve_here')}
        </span>
      </div>
      <ul className={styles.lines}>
        {lines.map((line, index) => {
          const noteId = `${own}-note-${index}`;
          const waiting = line.key in pending;
          const busy = waiting || (serve.writing !== null && serve.writing === writingIdOf(line));
          const served = waiting
            ? pending[line.key]
            : line.status === 'on' || line.status === 'fixed';
          const impact = line.status === 'on' ? serveImpact(lines, line, serve.items) : null;
          // An excluded key still sends the model to the virtual models that name it: the line says which.
          const keeping =
            line.status === 'off' && line.place?.kind === 'key'
              ? serveImpact(lines, line, serve.items).keeping
              : [];
          const isAsking = asking === line.key && impact !== null;
          const locked = line.status === 'pattern' || line.status === 'fixed';
          const detail = line.place ? placeDetail(t, line.place) : (line.host ?? '');
          return (
            <li
              key={line.key}
              className={styles.line}
              data-access={line.access}
              data-status={line.status}
              data-excluded={!served || undefined}
              aria-busy={busy || undefined}
            >
              <div className={styles.who}>
                <span className={styles.dot} aria-hidden="true" />
                <span className={styles.title}>{titleOf(t, line)}</span>
                {detail ? <span className={styles.detail}>{detail}</span> : null}
                {line.access === 'api' ? (
                  <span className={styles.paid}>{t('provimux.only_virtual_models.paid')}</span>
                ) : null}
                {line.priority !== null && line.offered ? (
                  <span className={styles.priority}>
                    {t('provimux.models.priority', { value: line.priority })}
                  </span>
                ) : null}
              </div>
              <div
                className={styles.switch}
                ref={(node) => {
                  if (node) switches.current.set(line.key, node);
                  else switches.current.delete(line.key);
                }}
              >
                {busy ? <IconLoader2 size={14} className={styles.spin} aria-hidden="true" /> : null}
                <ToggleSwitch
                  checked={served}
                  disabled={locked || busy || serve.busy || serve.blocked !== null}
                  ariaLabel={t('provimux.models.serve_label', {
                    model: name,
                    place: inlineOf(t, line),
                  })}
                  ariaDescribedBy={noteId}
                  onChange={(next) => {
                    // Pressed again while it asks: nothing was written, and nothing is.
                    if (isAsking) setAsking(null);
                    else if (next) write(line, false);
                    else if (impact && asksFirst(impact)) setAsking(line.key);
                    else write(line, true);
                  }}
                />
              </div>
              <div id={noteId} className={styles.notes}>
                {line.status === 'off' && !waiting ? (
                  <p className={styles.note} data-tone="excluded">
                    <IconExcluded size={13} />
                    <span>
                      {excludedSentence(t, line, line.rule, keeping)}
                      {line.place?.kind === 'logins' ? (
                        <>
                          {' '}
                          <LoginFilesLink
                            type={line.place.type}
                            service={serviceLabel(t, line.place.service)}
                          />
                        </>
                      ) : null}
                    </span>
                  </p>
                ) : null}
                {line.status === 'pattern' ? (
                  <p className={styles.note} data-tone="excluded">
                    <IconExcluded size={13} />
                    <span>
                      {t('provimux.models.serve_pattern', { pattern: line.pattern })}
                      {serve.onManage ? (
                        <>
                          {' '}
                          <button
                            type="button"
                            className={styles.manage}
                            onClick={() => serve.onManage!(name)}
                          >
                            {t('provimux.models.serve_manage')}
                          </button>
                        </>
                      ) : null}
                    </span>
                  </p>
                ) : null}
                {line.status === 'fixed' ? (
                  <p className={styles.note}>
                    <span>{t(`provimux.models.serve_fixed_${line.why ?? 'missing'}`)}</span>
                  </p>
                ) : null}
                {impact?.losing.length && !isAsking ? (
                  <p className={styles.note}>
                    <span>
                      {t('provimux.models.serve_losing', { names: impact.losing.join(', ') })}
                    </span>
                  </p>
                ) : null}
                {impact?.keeping.length && !isAsking ? (
                  <p className={styles.note}>
                    <span>
                      {t('provimux.models.serve_keeps', { names: impact.keeping.join(', ') })}
                    </span>
                  </p>
                ) : null}
                {isAsking && impact ? (
                  <div
                    className={styles.ask}
                    role="group"
                    aria-label={t('provimux.models.serve_ask_label', {
                      model: name,
                      place: inlineOf(t, line),
                    })}
                  >
                    <p className={styles.askText}>
                      <IconAlertTriangle size={14} />
                      <span>{askSentence(t, name, impact)}</span>
                    </p>
                    <span className={styles.askActions}>
                      <Button variant="danger" size="sm" onClick={() => write(line, true)}>
                        {t('provimux.excluded.composer.submit')}
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => setAsking(null)}>
                        {t('provimux.excluded.composer.cancel')}
                      </Button>
                    </span>
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {serve.blocked !== null ? (
        <p className={styles.blocked} role="note">
          <IconAlertTriangle size={13} />
          <span>{serve.blocked}</span>
        </p>
      ) : null}
    </section>
  );
}
