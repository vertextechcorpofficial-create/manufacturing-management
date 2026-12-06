import { formatInZone, nowUtcSql, parseUtc } from "@/lib/datetime";

/**
 * Formats a persisted UTC timestamp into the configured General Settings timezone.
 * Strictly returns "-" when value or timezone is missing/invalid.
 */
export const formatPhDateTime = (
  dateStr?: string | Date | null,
  options?: {
    formatType?: "long" | "short" | "pdf" | "timeOnly" | "dateOnly" | "db";
    timeZone?: string | null;
  }
): string => {
  if (!dateStr) return "-";
  if (options?.formatType === "db") {
    const parsed = parseUtc(dateStr);
    return parsed ? nowUtcSql(parsed) : "-";
  }
  const formatted = formatInZone(dateStr, options?.timeZone);
  if (formatted === "-") return "-";
  if (options?.formatType === "dateOnly") return formatted.slice(0, 10);
  if (options?.formatType === "timeOnly") return formatted.slice(11);
  return formatted;
};

/**
 * Returns timestamp formatted for database posting in UTC SQL format (YYYY-MM-DD HH:mm:ss).
 */
export const getPhDbTimestamp = (date?: Date | string | null): string => {
  const parsed = date ? parseUtc(date) : new Date();
  if (!parsed) {
    throw new Error("Invalid timestamp value; cannot generate UTC DB timestamp.");
  }
  const utc = nowUtcSql(parsed);
  if (!utc) {
    throw new Error("Failed to generate UTC DB timestamp.");
  }
  return utc;
};

/**
 * Returns current UTC SQL timestamp (YYYY-MM-DD HH:mm:ss).
 */
export const getPhCurrentTimestamp = (): string => {
  const utc = nowUtcSql();
  if (!utc) {
    throw new Error("Failed to generate UTC timestamp.");
  }
  return utc;
};
