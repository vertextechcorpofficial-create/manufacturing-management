
import { formatInZone, nowUtcSql, parseUtc } from "@/lib/datetime";

/**
 * Returns the current UTC timestamp (YYYY-MM-DD HH:mm:ss) for persistence or export.
 */
export function getPhilippineTimestamp(timeZone?: string | null): string {
  if (timeZone) {
    return formatInZone(new Date(), timeZone);
  }
  return nowUtcSql();
}

/**
 * Formats a timestamp into the configured timezone (or UTC if no timezone is provided).
 */
export function formatPhilippineTimestamp(
  timestamp: string | Date,
  timeZone?: string | null
): string {
  if (timeZone) {
    return formatInZone(timestamp, timeZone);
  }
  const d = parseUtc(timestamp);
  return d ? nowUtcSql(d) : "-";
}
