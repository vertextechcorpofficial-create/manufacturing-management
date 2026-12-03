import { nowUtcSql, parseUtc } from "@/lib/datetime";

/**
 * Helper to get UTC timestamps for database operations.
 * Returns formatted string: "YYYY-MM-DD HH:mm:ss"
 */
export function getPhTimestamp(date?: Date | string | null): string {
    const d = date ? (typeof date === "string" ? parseUtc(date) : date) : new Date();
    const validDate = d && !isNaN(d.getTime()) ? d : new Date();
    return nowUtcSql(validDate);
}
