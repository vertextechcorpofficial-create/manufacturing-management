import { formatInZone, nowUtcSql, parseUtc } from "@/lib/datetime";

/**
 * Returns UTC timestamp formatted for database storage:
 * 'YYYY-MM-DD HH:mm:ss'
 */
export function getPhDbTimestamp(dateInput?: Date | string | number | null): string {
  const parsed = dateInput != null ? parseUtc(dateInput) : new Date();
  if (!parsed) {
    throw new Error("Invalid timestamp value; cannot generate UTC DB timestamp.");
  }
  const utc = nowUtcSql(parsed);
  if (!utc) {
    throw new Error("Failed to generate UTC DB timestamp.");
  }
  return utc;
}

/**
 * Returns current UTC SQL timestamp ('YYYY-MM-DD HH:mm:ss').
 */
export function getPhCurrentTimestamp(): string {
  const utc = nowUtcSql();
  if (!utc) {
    throw new Error("Failed to generate UTC timestamp.");
  }
  return utc;
}

/**
 * Formats any persisted UTC date string or Date object into the configured General Settings timezone.
 * Strictly returns "-" when value or timezone is missing/invalid.
 */
export function formatPhDateTime(
  dateInput: string | Date | null | undefined,
  options?: {
    formatType?: "full" | "short" | "dateOnly" | "timeOnly" | "isoDate";
    timeZone?: string | null;
  }
): string {
  if (!dateInput) return "-";
  const formatted = formatInZone(dateInput, options?.timeZone);
  if (formatted === "-") return "-";

  const formatType = options?.formatType || "full";
  if (formatType === "dateOnly" || formatType === "isoDate") {
    return formatted.slice(0, 10);
  }
  if (formatType === "timeOnly") {
    return formatted.slice(11);
  }
  return formatted;
}
