import { formatInZone, parseUtc } from "@/lib/datetime";

/**
 * Parses a persisted UTC timestamp or date string safely via the global UTC parser.
 */
export function parseToDate(dateStr?: string | number | Date | null): Date | null {
  return parseUtc(dateStr);
}

/**
 * Formats a persisted UTC timestamp into the configured General Settings timezone.
 * Strictly returns "-" when value or timezone is missing/invalid.
 */
export function formatPhDateTime(
  dateStr?: string | number | Date | null,
  options?: {
    formatType?: "long" | "short" | "dateOnly" | "timeOnly" | "pdf";
    timeZone?: string | null;
  }
): string {
  if (dateStr == null || dateStr === "") return "-";
  const formatted = formatInZone(dateStr, options?.timeZone);
  if (formatted === "-") return "-";

  const formatType = options?.formatType || "short";
  if (formatType === "dateOnly") return formatted.slice(0, 10);
  if (formatType === "timeOnly") return formatted.slice(11);
  return formatted;
}
