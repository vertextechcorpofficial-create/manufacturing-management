import { formatInZone, nowUtcSql, parseUtc } from "@/lib/datetime";

export function formatDateTime(
  date: string | Date | null | undefined,
  timeZone?: string | null
): string {
  if (!date) return "-";
  if (timeZone) {
    return formatInZone(date, timeZone);
  }
  const d = parseUtc(date);
  if (!d) return "-";
  return nowUtcSql(d);
}