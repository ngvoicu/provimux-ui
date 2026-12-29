/**
 * Reads the two endpoints' answers leniently (05-console-contract.md, section 4): unknown fields are dropped, a
 * missing or mistyped field becomes null (or an empty list), an unknown enum value is kept as it came. A row
 * without the one thing that identifies it (a model's id, a cooldown's time) is left out rather than invented.
 */

export type Rec = Record<string, unknown>;

export const isRec = (value: unknown): value is Rec =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const str = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

export const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/** A time the console can compare: a string Date.parse understands. */
export const time = (value: unknown): string | null => {
  const text = str(value);
  return text !== null && Number.isFinite(Date.parse(text)) ? text : null;
};

export const list = <T>(value: unknown, read: (item: unknown) => T | null): T[] =>
  Array.isArray(value) ? value.map(read).filter((item): item is T => item !== null) : [];

export const zero = (value: unknown): number => num(value) ?? 0;

/** A calendar day, YYYY-MM-DD, or null. */
export const day = (value: unknown): string | null => {
  const text = str(value);
  return text !== null && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
};

/** A calendar day, or a month (YYYY-MM) where its source states no day; or null. Never padded to a day. */
export const dayOrMonth = (value: unknown): string | null => {
  const text = str(value);
  return text !== null && /^\d{4}-\d{2}(-\d{2})?$/.test(text) ? text : null;
};
