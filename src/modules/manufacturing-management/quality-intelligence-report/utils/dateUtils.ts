import { formatInZone, nowUtcSql } from "@/lib/datetime";

/**
 * Returns date boundary strings (YYYY-MM-DD) for the current month in the configured timezone
 * (falling back to UTC only before timezone is loaded for initial filter state).
 */
export function getThisMonthDates(timeZone?: string | null) {
    const formattedToday = formatInZone(new Date(), timeZone);
    const todayStr = formattedToday !== "-" ? formattedToday.slice(0, 10) : nowUtcSql().slice(0, 10);
    const [y, mOneBased] = todayStr.split("-").map(Number);
    const m = mOneBased - 1;

    const start = nowUtcSql(new Date(Date.UTC(y, m, 1))).slice(0, 10);
    const end = nowUtcSql(new Date(Date.UTC(y, m + 1, 0))).slice(0, 10);

    return { start, end };
}

export function formatDisplayDate(dateStr: string | null | undefined, timeZone?: string | null): string {
    if (!dateStr) return "-";
    const trimmed = dateStr.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const formatted = formatInZone(trimmed, timeZone);
    return formatted === "-" ? "-" : formatted.slice(0, 10);
}

export function formatDisplayDateTime(dateStr: string | null | undefined, timeZone?: string | null): string {
    if (!dateStr) return "-";
    return formatInZone(dateStr, timeZone);
}
