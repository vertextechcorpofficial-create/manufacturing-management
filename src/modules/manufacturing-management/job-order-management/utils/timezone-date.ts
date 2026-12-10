import { formatInZone, isValidTimeZone, nowUtcSql } from "@/lib/datetime";

/**
 * Formats a timestamp in the configured `general_setting.time_zone`.
 */
export function formatTimestampInTimeZone(value: unknown, timeZone: string | null | undefined): string {
    return formatInZone(value, timeZone);
}

/**
 * Formats a Date or timestamp as `YYYY-MM-DD` in the configured `general_setting.time_zone`.
 */
export function formatDateInTimeZone(value: unknown, timeZone: string | null | undefined): string {
    const formatted = formatInZone(value, timeZone);
    if (formatted && formatted !== "-" && formatted.length >= 10) {
        return formatted.slice(0, 10);
    }
    return "-";
}

/**
 * Returns `YYYY-MM-DD` for an `<input type="date">` in the configured `general_setting.time_zone`.
 * While timezone is still loading, falls back to UTC `YYYY-MM-DD` so date inputs stay valid.
 */
export function getConfiguredDateInputValue(timeZone: string | null | undefined, date: Date = new Date()): string {
    if (isValidTimeZone(timeZone)) {
        const formatted = formatInZone(date, timeZone);
        if (formatted && formatted !== "-" && formatted.length >= 10) {
            return formatted.slice(0, 10);
        }
    }
    return nowUtcSql(date).slice(0, 10);
}

/**
 * Adds calendar days to a `YYYY-MM-DD` string without local timezone drift.
 */
export function addDaysToDateInput(dateInput: string, days: number): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateInput || "").trim());
    if (!match) return dateInput;
    const utcMs = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days);
    const next = new Date(utcMs);
    const y = String(next.getUTCFullYear()).padStart(4, "0");
    const m = String(next.getUTCMonth() + 1).padStart(2, "0");
    const d = String(next.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}
