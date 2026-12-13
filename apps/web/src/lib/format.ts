/** Minor units (halalas / cents) → "SAR 1,150.00". */
export function money(minor: number, currency = "SAR", opts: { compact?: boolean } = {}) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: "code",
    notation: opts.compact ? "compact" : "standard",
    minimumFractionDigits: opts.compact ? 0 : 2,
    maximumFractionDigits: opts.compact ? 1 : 2,
  })
    .format(minor / 100)
    .replace(/^([A-Z]{3})\s?/, "$1 ");
}

/** "2026-12-14" or ISO timestamp → "14 Dec 2026". */
export function date(value: string | Date) {
  const d = typeof value === "string" && value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(d);
}

export function dateTime(value: string | Date) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

/** Local calendar date as YYYY-MM-DD (not toISOString, which is UTC). */
export function localDay(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function daysBetween(fromDay: string, toDay: string) {
  return Math.round((new Date(`${toDay}T00:00:00`).getTime() - new Date(`${fromDay}T00:00:00`).getTime()) / 86_400_000);
}
