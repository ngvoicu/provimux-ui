export type Translate = (key: string, options?: Record<string, unknown>) => string;

/* ---------- dates ---------- */

/** A calendar day of the answer (YYYY-MM-DD), as the page shows it. */
export function formatDay(day: string, language: string, withYear = true): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  try {
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(language, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
    });
  } catch {
    return day;
  }
}

/** A moment (the price list's fetch), as the page shows it: date and time in the reader's zone. */
export function formatDate(ms: number, language: string): string {
  try {
    return new Date(ms).toLocaleString(language, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ms).toISOString();
  }
}

/* ---------- numbers ---------- */

/** Money in the page's language; amounts under a cent are "under $0.01", never $0.00. */
export function formatMoney(amount: number, language: string, t: Translate): string {
  const format = (value: number) => {
    try {
      return new Intl.NumberFormat(language, { style: 'currency', currency: 'USD' }).format(value);
    } catch {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
    }
  };
  if (amount > 0 && amount < 0.01)
    return t('provimux.savings.under_cent', { amount: format(0.01) });
  if (amount < 0 && amount > -0.01)
    return t('provimux.savings.under_cent_negative', { amount: format(0.01) });
  return format(amount);
}

/** Token counts shortened for reading (1.2M); the exact number goes in a title. */
export function formatCompact(value: number, language: string): string {
  try {
    return new Intl.NumberFormat(language, {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return String(value);
  }
}

export function formatCount(value: number, language: string): string {
  try {
    return new Intl.NumberFormat(language).format(value);
  } catch {
    return String(value);
  }
}

export function formatRate(rate: number, language: string): string {
  try {
    return new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 }).format(
      rate
    );
  } catch {
    return `${Math.round(rate * 1000) / 10}%`;
  }
}

/** Dollars per million tokens, as the price list publishes them. */
export function formatPerMtok(value: number | null, language: string): string | null {
  if (value === null) return null;
  try {
    return new Intl.NumberFormat(language, {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 4,
    }).format(value);
  } catch {
    return `$${value}`;
  }
}
