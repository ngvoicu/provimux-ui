import { useCallback, useMemo, useState, type RefObject } from 'react';
import type { ServeContext } from './ServeHere';
import {
  excludable,
  excludeAsks,
  excludeImpact,
  rowWritingIdOf,
  type ServeImpact,
  type ServeLine,
} from './serveLines';

/** What a row's Exclude asks before it writes: shown in the open row, above its places. */
export interface ExcludeAsk {
  /** The places it would write to. */
  places: readonly ServeLine[];
  impact: ServeImpact;
  /** The model's requests in the page's 30 days; null when not known. */
  requests: number | null;
  confirm: () => void;
  cancel: () => void;
}

export interface RowExclude {
  /** The places the button writes to. None: the row has no button, only its place. */
  places: readonly ServeLine[];
  /** Its write runs, until the page has read again. */
  busy: boolean;
  /** It cannot be pressed now: the row's switches cannot either. */
  disabled: boolean;
  /** The question, while the row asks. */
  ask: ExcludeAsk | null;
  press: () => void;
  /** The row was closed by hand: a question is dropped with it. */
  dismiss: () => void;
}

/**
 * A provider model's Exclude, the same on a served model's row and on one that is not served: one press excludes
 * the model in every place of the row that serves it and can be excluded (`excludable`).
 *
 * - It asks first only where `excludeAsks` says so; the row then opens on its places with one question above
 *   them, and the focus goes to its answer.
 * - Otherwise it writes at once, and the row is left as it stands: closed stays closed, so excluding one model
 *   after another opens nothing under the pointer. Its "Excluded in N places" mark opens it on the switches that
 *   bring it back.
 * - Either way the row is held in its place, and the focus goes to its chevron: the button waits while its write
 *   runs and is gone once no place is left.
 * - A write that ends early opens the row: its switches show which places were written, and the button stays for
 *   the places that are left.
 */
export function useRowExclude(input: {
  name: string;
  /** Requests in the page's 30 days; null when not known. */
  requests: number | null;
  lines: readonly ServeLine[];
  serve: ServeContext | undefined;
  /** The row stays where it is while the view is open: its routes go with the exclusion. */
  hold: () => void;
  /** The row opens. */
  show: () => void;
  /** The button, and the row's chevron: where the focus goes when the button waits or is gone. */
  button: RefObject<HTMLButtonElement | null>;
  opener: RefObject<HTMLButtonElement | null>;
}): RowExclude {
  const { name, requests, lines, serve, hold, show, button, opener } = input;
  const [asking, setAsking] = useState(false);
  const [running, setRunning] = useState(false);
  const excludeAll = serve?.excludeAll;
  const places = useMemo(() => (excludeAll ? excludable(lines) : []), [excludeAll, lines]);

  const write = useCallback(() => {
    if (!excludeAll) return;
    setAsking(false);
    hold();
    opener.current?.focus({ preventScroll: true });
    setRunning(true);
    void excludeAll(name, lines)
      .then((written) => {
        if (written === 'part') show();
      })
      .finally(() => setRunning(false));
  }, [excludeAll, hold, lines, name, opener, show]);

  const impact = useMemo(
    () => (asking && serve ? excludeImpact(lines, serve.items) : null),
    [asking, lines, serve]
  );
  const press = useCallback(() => {
    if (!serve) return;
    // Pressed again while it asks: nothing was written, and nothing is.
    if (asking) setAsking(false);
    else if (excludeAsks(excludeImpact(lines, serve.items), requests, serve.onlyVirtual)) {
      show();
      setAsking(true);
    } else write();
  }, [asking, lines, requests, serve, show, write]);
  const cancel = useCallback(() => {
    setAsking(false);
    button.current?.focus({ preventScroll: true });
  }, [button]);
  const dismiss = useCallback(() => setAsking(false), []);

  const busy = running || (serve?.writing ?? null) === rowWritingIdOf(name);
  return {
    places,
    busy,
    disabled: busy || !serve || serve.busy || serve.blocked !== null,
    // A question about places that are gone (a read in between) is no question.
    ask:
      impact && places.length && !busy
        ? { places, impact, requests, confirm: write, cancel }
        : null,
    press,
    dismiss,
  };
}
