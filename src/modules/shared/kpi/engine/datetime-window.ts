import { formatInZone, isValidTimeZone, nowUtcSql, parseUtc } from "@/lib/datetime";
import type { PeriodPreset } from "../types";

export interface TimeIntervalMs {
    startMs: number;
    endMs: number;
}

export interface DateRangeBounds {
    dateFrom: string; // YYYY-MM-DD
    dateTo: string; // YYYY-MM-DD
    dateFromUtcSql: string; // YYYY-MM-DD HH:mm:ss
    dateToUtcSql: string; // YYYY-MM-DD HH:mm:ss
    startMs: number;
    endMs: number;
    prevDateFrom: string;
    prevDateTo: string;
    prevDateFromUtcSql: string;
    prevDateToUtcSql: string;
    prevStartMs: number;
    prevEndMs: number;
}

export interface TrendBucket {
    bucketKey: string;
    label: string;
    startDate: string;
    endDate: string;
    startMs: number;
    endMs: number;
}

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidYmd(value: string | null | undefined): value is string {
    if (typeof value !== "string") return false;
    const match = YMD_RE.exec(value.trim());
    if (!match) return false;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
    const match = YMD_RE.exec(ymd.trim());
    if (!match) return ymd;
    const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
    return nowUtcSql(dt).slice(0, 10);
}

export function diffDaysInclusive(dateFrom: string, dateTo: string): number {
    const start = parseUtc(`${dateFrom}T00:00:00Z`)?.getTime();
    const end = parseUtc(`${dateTo}T00:00:00Z`)?.getTime();
    if (start === undefined || end === undefined || end < start) return 1;
    return Math.round((end - start) / 86_400_000) + 1;
}

export function todayInZoneYmd(timeZone: string | null | undefined, now: Date = new Date()): string {
    const formatted = formatInZone(now, timeZone);
    if (formatted !== "-") return formatted.slice(0, 10);
    return nowUtcSql(now).slice(0, 10);
}

/**
 * Converts a local calendar date + wall-clock HH:mm:ss in `timeZone`
 * into a UTC SQL timestamp (`YYYY-MM-DD HH:mm:ss`).
 */
export function zonedWallClockToUtcSql(
    ymd: string,
    hms: string,
    timeZone: string | null | undefined
): string {
    if (!timeZone || !isValidTimeZone(timeZone)) return `${ymd} ${hms}`;
    const dm = YMD_RE.exec(ymd.trim());
    const tm = /^(\d{2}):(\d{2}):(\d{2})$/.exec(hms.trim());
    if (!dm || !tm) return `${ymd} ${hms}`;

    const targetAsUtc = Date.UTC(
        Number(dm[1]),
        Number(dm[2]) - 1,
        Number(dm[3]),
        Number(tm[1]),
        Number(tm[2]),
        Number(tm[3])
    );

    const toOffsetMs = (utcMs: number): number | null => {
        const zonedStr = formatInZone(new Date(utcMs), timeZone);
        const zm = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(zonedStr);
        if (!zm) return null;
        const zonedAsUtc = Date.UTC(
            Number(zm[1]),
            Number(zm[2]) - 1,
            Number(zm[3]),
            Number(zm[4]),
            Number(zm[5]),
            Number(zm[6])
        );
        return zonedAsUtc - utcMs;
    };

    const offset1 = toOffsetMs(targetAsUtc);
    if (offset1 === null) return `${ymd} ${hms}`;
    let candidateMs = targetAsUtc - offset1;
    const offset2 = toOffsetMs(candidateMs);
    if (offset2 !== null && offset2 !== offset1) {
        candidateMs = targetAsUtc - offset2;
    }
    return nowUtcSql(new Date(candidateMs)) || `${ymd} ${hms}`;
}

export function resolvePresetDates(
    preset: PeriodPreset,
    timeZone: string | null | undefined,
    now: Date = new Date()
): { dateFrom: string; dateTo: string } {
    const today = todayInZoneYmd(timeZone, now);
    const [y, m] = today.split("-").map(Number);

    switch (preset) {
        case "daily":
            return { dateFrom: today, dateTo: today };
        case "weekly":
            return { dateFrom: addDaysYmd(today, -6), dateTo: today };
        case "quarterly": {
            const qStartMonth = Math.floor((m - 1) / 3) * 3;
            const start = nowUtcSql(new Date(Date.UTC(y, qStartMonth, 1))).slice(0, 10);
            const end = nowUtcSql(new Date(Date.UTC(y, qStartMonth + 3, 0))).slice(0, 10);
            return { dateFrom: start, dateTo: end };
        }
        case "ytd":
            return { dateFrom: `${String(y).padStart(4, "0")}-01-01`, dateTo: today };
        case "monthly":
        default: {
            const start = nowUtcSql(new Date(Date.UTC(y, m - 1, 1))).slice(0, 10);
            const end = nowUtcSql(new Date(Date.UTC(y, m, 0))).slice(0, 10);
            return { dateFrom: start, dateTo: end };
        }
    }
}

export function buildDateRangeBounds(
    rawDateFrom: string | null | undefined,
    rawDateTo: string | null | undefined,
    preset: PeriodPreset,
    timeZone: string | null | undefined,
    now: Date = new Date()
): DateRangeBounds {
    const fallback = resolvePresetDates(preset === "custom" ? "monthly" : preset, timeZone, now);
    const dateFrom = isValidYmd(rawDateFrom) ? rawDateFrom.trim() : fallback.dateFrom;
    const dateToCandidate = isValidYmd(rawDateTo) ? rawDateTo.trim() : fallback.dateTo;
    const dateTo = dateToCandidate < dateFrom ? dateFrom : dateToCandidate;

    const spanDays = diffDaysInclusive(dateFrom, dateTo);
    const prevDateTo = addDaysYmd(dateFrom, -1);
    const prevDateFrom = addDaysYmd(prevDateTo, -(spanDays - 1));

    const dateFromUtcSql = zonedWallClockToUtcSql(dateFrom, "00:00:00", timeZone);
    const dateToUtcSql = zonedWallClockToUtcSql(dateTo, "23:59:59", timeZone);
    const prevDateFromUtcSql = zonedWallClockToUtcSql(prevDateFrom, "00:00:00", timeZone);
    const prevDateToUtcSql = zonedWallClockToUtcSql(prevDateTo, "23:59:59", timeZone);

    const startMs = parseUtc(dateFromUtcSql)?.getTime() ?? Date.now();
    const endMs = (parseUtc(dateToUtcSql)?.getTime() ?? startMs) + 999;
    const prevStartMs = parseUtc(prevDateFromUtcSql)?.getTime() ?? startMs;
    const prevEndMs = (parseUtc(prevDateToUtcSql)?.getTime() ?? prevStartMs) + 999;

    return {
        dateFrom,
        dateTo,
        dateFromUtcSql,
        dateToUtcSql,
        startMs,
        endMs,
        prevDateFrom,
        prevDateTo,
        prevDateFromUtcSql,
        prevDateToUtcSql,
        prevStartMs,
        prevEndMs,
    };
}

/**
 * Generates clean trend buckets (daily for <= 35 days, weekly for <= 120 days, monthly otherwise).
 */
export function buildTrendBuckets(
    dateFrom: string,
    dateTo: string,
    timeZone: string | null | undefined
): TrendBucket[] {
    const days = diffDaysInclusive(dateFrom, dateTo);
    const buckets: TrendBucket[] = [];

    if (days <= 35) {
        let cur = dateFrom;
        while (cur <= dateTo) {
            const startSql = zonedWallClockToUtcSql(cur, "00:00:00", timeZone);
            const endSql = zonedWallClockToUtcSql(cur, "23:59:59", timeZone);
            buckets.push({
                bucketKey: cur,
                label: formatShortDate(cur),
                startDate: cur,
                endDate: cur,
                startMs: parseUtc(startSql)?.getTime() ?? 0,
                endMs: (parseUtc(endSql)?.getTime() ?? 0) + 999,
            });
            cur = addDaysYmd(cur, 1);
        }
        return buckets;
    }

    if (days <= 120) {
        let cur = dateFrom;
        let idx = 1;
        while (cur <= dateTo) {
            const rawEnd = addDaysYmd(cur, 6);
            const endDate = rawEnd > dateTo ? dateTo : rawEnd;
            const startSql = zonedWallClockToUtcSql(cur, "00:00:00", timeZone);
            const endSql = zonedWallClockToUtcSql(endDate, "23:59:59", timeZone);
            buckets.push({
                bucketKey: `${cur}_${endDate}`,
                label: `W${idx} (${formatShortDate(cur)})`,
                startDate: cur,
                endDate,
                startMs: parseUtc(startSql)?.getTime() ?? 0,
                endMs: (parseUtc(endSql)?.getTime() ?? 0) + 999,
            });
            cur = addDaysYmd(endDate, 1);
            idx += 1;
        }
        return buckets;
    }

    // Monthly buckets
    let [y, m] = dateFrom.split("-").map(Number);
    const [endY, endM] = dateTo.split("-").map(Number);
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    while (y < endY || (y === endY && m <= endM)) {
        const monthStart = nowUtcSql(new Date(Date.UTC(y, m - 1, 1))).slice(0, 10);
        const monthEnd = nowUtcSql(new Date(Date.UTC(y, m, 0))).slice(0, 10);
        const startDate = monthStart < dateFrom ? dateFrom : monthStart;
        const endDate = monthEnd > dateTo ? dateTo : monthEnd;
        const startSql = zonedWallClockToUtcSql(startDate, "00:00:00", timeZone);
        const endSql = zonedWallClockToUtcSql(endDate, "23:59:59", timeZone);
        buckets.push({
            bucketKey: `${y}-${String(m).padStart(2, "0")}`,
            label: `${monthNames[m - 1]} ${y}`,
            startDate,
            endDate,
            startMs: parseUtc(startSql)?.getTime() ?? 0,
            endMs: (parseUtc(endSql)?.getTime() ?? 0) + 999,
        });
        m += 1;
        if (m > 12) {
            m = 1;
            y += 1;
        }
    }
    return buckets;
}

function formatShortDate(ymd: string): string {
    const parts = ymd.split("-");
    if (parts.length !== 3) return ymd;
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const mIdx = Number(parts[1]) - 1;
    const day = Number(parts[2]);
    if (mIdx < 0 || mIdx > 11 || !Number.isFinite(day)) return ymd;
    return `${monthNames[mIdx]} ${day}`;
}

/**
 * Merges overlapping [startMs, endMs] intervals so concurrent downtime entries
 * for the same asset are never double-counted.
 */
export function mergeIntervals(intervals: readonly TimeIntervalMs[]): TimeIntervalMs[] {
    const valid = intervals
        .filter((item) => Number.isFinite(item.startMs) && Number.isFinite(item.endMs) && item.endMs > item.startMs)
        .sort((a, b) => a.startMs - b.startMs);
    if (valid.length === 0) return [];

    const merged: TimeIntervalMs[] = [{ ...valid[0] }];
    for (let i = 1; i < valid.length; i += 1) {
        const prev = merged[merged.length - 1];
        const curr = valid[i];
        if (curr.startMs <= prev.endMs) {
            prev.endMs = Math.max(prev.endMs, curr.endMs);
        } else {
            merged.push({ ...curr });
        }
    }
    return merged;
}

/**
 * Clips merged intervals against one or more allowed windows (e.g. reporting period
 * and asset production windows), returning total clipped hours.
 */
export function sumClippedHours(
    rawIntervals: readonly TimeIntervalMs[],
    clipWindows: readonly TimeIntervalMs[]
): number {
    if (rawIntervals.length === 0 || clipWindows.length === 0) return 0;
    const mergedSource = mergeIntervals(rawIntervals);
    const mergedWindows = mergeIntervals(clipWindows);

    let totalMs = 0;
    for (const src of mergedSource) {
        for (const win of mergedWindows) {
            const overlapStart = Math.max(src.startMs, win.startMs);
            const overlapEnd = Math.min(src.endMs, win.endMs);
            if (overlapEnd > overlapStart) {
                totalMs += overlapEnd - overlapStart;
            }
        }
    }
    return totalMs / 3_600_000;
}

/**
 * Evaluates due-date cohort timeliness:
 * - An item belongs to the cohort iff dueMs = startMs + slaHours*3600_000 falls within [periodStartMs, periodEndMs].
 * - An item is on-time iff completedMs !== null && completedMs <= dueMs.
 * - Uncompleted overdue items (completedMs === null) automatically count in denominator as late once.
 */
export function evaluateDueDateCohortItem(params: {
    startMs: number | null;
    completedMs: number | null;
    slaHours: number | null;
    periodStartMs: number;
    periodEndMs: number;
}): { inCohort: boolean; onTime: boolean; elapsedHours: number | null; dueMs: number | null } {
    const { startMs, completedMs, slaHours, periodStartMs, periodEndMs } = params;
    if (startMs === null || slaHours === null || !Number.isFinite(slaHours) || slaHours <= 0) {
        return { inCohort: false, onTime: false, elapsedHours: null, dueMs: null };
    }
    const dueMs = startMs + slaHours * 3_600_000;
    const inCohort = dueMs >= periodStartMs && dueMs <= periodEndMs;
    const elapsedHours =
        completedMs !== null && completedMs >= startMs
            ? (completedMs - startMs) / 3_600_000
            : null;
    const onTime = inCohort && completedMs !== null && completedMs <= dueMs;
    return { inCohort, onTime, elapsedHours, dueMs };
}

/**
 * Computes valid energy meter delta using bracketing readings:
 * - Opening reading: latest reading <= periodStartMs, or earliest reading inside [periodStartMs, periodEndMs].
 * - Closing reading: latest reading <= periodEndMs (must be strictly after opening reading).
 * - Meter resets (negative delta) return null so invalid readings never corrupt utility/unit.
 */
export function computeBracketingMeterDelta(
    readings: ReadonlyArray<{ readingMs: number; value: number }>,
    periodStartMs: number,
    periodEndMs: number
): { valid: boolean; delta: number | null; resetDetected: boolean } {
    const upToEnd = readings
        .filter((r) => Number.isFinite(r.readingMs) && Number.isFinite(r.value) && r.readingMs <= periodEndMs)
        .sort((a, b) => a.readingMs - b.readingMs);

    if (upToEnd.length < 2) {
        return { valid: false, delta: null, resetDetected: false };
    }

    const beforeOrAtStart = upToEnd.filter((r) => r.readingMs <= periodStartMs);
    const inPeriod = upToEnd.filter((r) => r.readingMs >= periodStartMs && r.readingMs <= periodEndMs);
    if (inPeriod.length === 0) {
        return { valid: false, delta: null, resetDetected: false };
    }

    const opening =
        beforeOrAtStart.length > 0
            ? beforeOrAtStart[beforeOrAtStart.length - 1]
            : inPeriod[0];
    const closing = inPeriod[inPeriod.length - 1];

    if (closing.readingMs <= opening.readingMs) {
        return { valid: false, delta: null, resetDetected: false };
    }

    const delta = closing.value - opening.value;
    if (delta < 0) {
        return { valid: false, delta: null, resetDetected: true };
    }

    return { valid: true, delta, resetDetected: false };
}
