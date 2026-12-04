import { formatInZone, nowUtcSql, parseUtc } from "@/lib/datetime";

/**
 * Date formatting utilities for Dispatch Plan module
 * Formats dates to standard 24h format: "YYYY-MM-DD HH:mm" (e.g. 2026-11-19 13:25)
 */

export function formatDateTime24h(
  value: Date | string | null | undefined,
  timeZone?: string | null
): string {
  if (!value) return "-";
  if (timeZone) {
    const formatted = formatInZone(value, timeZone);
    return formatted === "-" ? "-" : formatted.slice(0, 16);
  }
  const d = value instanceof Date ? value : parseUtc(value);
  if (!d || Number.isNaN(d.getTime())) return "-";
  return nowUtcSql(d).slice(0, 16);
}

export function formatDateTime(
  value: Date | string | null | undefined,
  timeZone?: string | null
): string {
  return formatDateTime24h(value, timeZone);
}
