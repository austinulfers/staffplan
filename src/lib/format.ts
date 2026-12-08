const oneDecimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** 1284.5 -> "1,284.5"; 32 -> "32" */
export function fmtNum(n: number): string {
  return oneDecimal.format(Math.round(n * 10) / 10);
}

/** Hours for display: whole numbers once they are large enough that decimals are noise. */
export function fmtHours(n: number): string {
  return `${Math.abs(n) >= 100 ? whole.format(n) : fmtNum(n)}h`;
}

export function fmtPct(ratio: number): string {
  if (!Number.isFinite(ratio)) return "–";
  return `${whole.format(ratio * 100)}%`;
}

export function fmtSigned(n: number, suffix = ""): string {
  const body = `${fmtNum(Math.abs(n))}${suffix}`;
  if (Math.abs(n) < 0.05) return body;
  return n > 0 ? `+${body}` : `−${body}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${whole.format(n)} ${n === 1 ? one : many}`;
}

/**
 * Parses what someone types into an hours cell: "20", "20h", "7.5", "50%".
 * Returns hours, null for "clear this cell", or undefined when it isn't a number.
 */
export function parseHoursInput(raw: string, capacity: number, percentMode: boolean): number | null | undefined {
  const s = raw.trim().toLowerCase().replace(",", ".");
  if (s === "") return null;
  const m = /^(\d+(?:\.\d*)?|\.\d+)\s*(h|%)?$/.exec(s);
  if (!m) return undefined;
  const n = Number(m[1]);
  const asPercent = m[2] === "%" || (m[2] === undefined && percentMode);
  const value = asPercent ? (n / 100) * capacity : n;
  if (!Number.isFinite(value) || value < 0 || value > 168) return undefined;
  return Math.round(value * 100) / 100;
}
