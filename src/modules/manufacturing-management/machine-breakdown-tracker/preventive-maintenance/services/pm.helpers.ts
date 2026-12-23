import type { BreakdownTicket } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type {
    PmChecklistGroup,
    PmHoliday,
    PmOccurrence,
    PmOccurrenceDisplayStatus,
    PmRegistration,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import { getDowntimeMs, parseTs } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";

const DAY_MS = 24 * 60 * 60 * 1000;

export function parseYmdLocal(ymd: string): Date {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function formatYmdLocal(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

export function addDaysYmdLocal(ymd: string, days: number): string {
    const d = parseYmdLocal(ymd);
    d.setDate(d.getDate() + days);
    return formatYmdLocal(d);
}

export function addMonthsYmdLocal(ymd: string, months: number): string {
    const d = parseYmdLocal(ymd);
    const targetDay = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(targetDay, maxDay));
    return formatYmdLocal(d);
}

export function diffDaysYmd(fromYmd: string, toYmd: string): number {
    const a = parseYmdLocal(fromYmd).getTime();
    const b = parseYmdLocal(toYmd).getTime();
    return Math.round((b - a) / DAY_MS);
}

export function normalizeChecklists(groups: PmChecklistGroup[]): PmChecklistGroup[] {
    if (groups.length === 0) return [{ name: "General", items: [] }];
    if (groups.length === 1) {
        return [
            {
                name: groups[0].name.trim() || "General",
                items: groups[0].items.map((x) => x.trim()).filter(Boolean),
            },
        ];
    }
    return groups.map((g, idx) => ({
        name: g.name.trim() || `Checklist ${idx + 1}`,
        items: g.items.map((x) => x.trim()).filter(Boolean),
    }));
}

export function flattenChecklistItems(groups: PmChecklistGroup[]): Array<{ checklist: string; item: string }> {
    const out: Array<{ checklist: string; item: string }> = [];
    for (const g of groups) {
        for (const item of g.items) {
            out.push({ checklist: g.name || "General", item });
        }
    }
    return out;
}

export function formatPmFrequency(reg: Pick<
    PmRegistration,
    | "mode"
    | "timesPerPeriod"
    | "periodUnit"
    | "everyN"
    | "intervalUnit"
    | "specificDays"
    | "usageEvery"
    | "meterUnit"
>): string {
    if (reg.mode === "count") {
        return `${reg.timesPerPeriod ?? 1}× per ${reg.periodUnit ?? "year"}`;
    }
    if (reg.mode === "usage") {
        return `Every ${(reg.usageEvery ?? 0).toLocaleString()} ${reg.meterUnit ?? "units"}`;
    }
    if (reg.mode === "specific_days") {
        const days = (reg.specificDays ?? []).slice().sort((a, b) => a - b);
        const n = Math.max(1, reg.everyN ?? 1);
        const cycle = n === 1 ? "Every month" : `Every ${n} months`;
        return days.length > 0 ? `Days ${days.join(", ")} · ${cycle}` : cycle;
    }
    const n = reg.everyN ?? 1;
    const unit = reg.intervalUnit ?? "months";
    const singular = unit.endsWith("s") ? unit.slice(0, -1) : unit;
    return n === 1 ? `Every ${singular}` : `Every ${n} ${unit}`;
}

/**
 * Generates planned YYYY-MM-DD schedule dates from `fromYmd` up to `untilYmd` (inclusive).
 * Supports `count`, `interval`, `specific_days`, and `usage`.
 */
export function generateScheduleDates(
    reg: Pick<
        PmRegistration,
        | "mode"
        | "timesPerPeriod"
        | "periodUnit"
        | "everyN"
        | "intervalUnit"
        | "specificDays"
        | "clampToMonthEnd"
        | "usageEvery"
        | "meterPerDay"
    >,
    fromYmd: string,
    untilYmd: string,
    skipFirst = false
): string[] {
    if (reg.mode === "usage") {
        if (skipFirst && reg.usageEvery && reg.meterPerDay && reg.meterPerDay > 0) {
            const estDays = Math.max(1, Math.round(reg.usageEvery / reg.meterPerDay));
            return [addDaysYmdLocal(fromYmd, estDays)];
        }
        return [fromYmd];
    }

    const dates: string[] = [];
    const maxCount = 400;

    if (reg.mode === "specific_days") {
        const selectedDays = Array.from(
            new Set((reg.specificDays ?? []).filter((d) => Number.isInteger(d) && d >= 1 && d <= 31))
        ).sort((a, b) => a - b);
        if (selectedDays.length === 0) return [];
        const everyMonths = Math.max(1, reg.everyN ?? 1);
        const clamp = reg.clampToMonthEnd !== false;
        const startDate = parseYmdLocal(fromYmd);
        const endDate = parseYmdLocal(untilYmd);
        let cur = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
        while (cur <= endDate && dates.length < maxCount) {
            const y = cur.getFullYear();
            const m = cur.getMonth();
            const daysInMonth = new Date(y, m + 1, 0).getDate();
            for (const day of selectedDays) {
                if (!clamp && day > daysInMonth) continue;
                const actualDay = clamp ? Math.min(day, daysInMonth) : day;
                const ymd = formatYmdLocal(new Date(y, m, actualDay));
                if (ymd >= fromYmd && ymd <= untilYmd) {
                    dates.push(ymd);
                }
            }
            cur = new Date(y, m + everyMonths, 1);
        }
        const uniqueSorted = Array.from(new Set(dates)).sort();
        return skipFirst && uniqueSorted[0] === fromYmd ? uniqueSorted.slice(1) : uniqueSorted;
    }

    if (reg.mode === "interval") {
        const every = Math.max(1, reg.everyN ?? 1);
        const unit = reg.intervalUnit ?? "months";
        let cur = fromYmd;
        let idx = 0;
        while (cur <= untilYmd && dates.length < maxCount) {
            if (!skipFirst || idx > 0) {
                dates.push(cur);
            }
            idx += 1;
            if (unit === "days") cur = addDaysYmdLocal(fromYmd, idx * every);
            else if (unit === "weeks") cur = addDaysYmdLocal(fromYmd, idx * every * 7);
            else if (unit === "months") cur = addMonthsYmdLocal(fromYmd, idx * every);
            else cur = addMonthsYmdLocal(fromYmd, idx * every * 12);
        }
        return dates;
    }

    // mode === "count": N times evenly distributed inside each week / month / year, restarting each period
    const times = Math.max(1, reg.timesPerPeriod ?? 1);
    const period = reg.periodUnit ?? "year";
    const startDate = parseYmdLocal(fromYmd);
    const endDate = parseYmdLocal(untilYmd);

    if (period === "year") {
        for (let y = startDate.getFullYear(); y <= endDate.getFullYear(); y++) {
            const yearStart = new Date(y, 0, 1);
            const yearEnd = new Date(y + 1, 0, 1);
            const spanDays = Math.round((yearEnd.getTime() - yearStart.getTime()) / DAY_MS);
            for (let k = 0; k < times; k++) {
                const offset = Math.round((k * spanDays) / times);
                const d = new Date(y, 0, 1 + offset);
                const ymd = formatYmdLocal(d);
                if (ymd >= fromYmd && ymd <= untilYmd) dates.push(ymd);
            }
        }
    } else if (period === "month") {
        let cur = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
        while (cur <= endDate && dates.length < maxCount) {
            const y = cur.getFullYear();
            const m = cur.getMonth();
            const daysInMonth = new Date(y, m + 1, 0).getDate();
            for (let k = 0; k < times; k++) {
                const dayNum = Math.min(daysInMonth, 1 + Math.floor((k * daysInMonth) / times));
                const ymd = formatYmdLocal(new Date(y, m, dayNum));
                if (ymd >= fromYmd && ymd <= untilYmd) dates.push(ymd);
            }
            cur = new Date(y, m + 1, 1);
        }
    } else {
        // week: Monday-aligned buckets
        const dow = (startDate.getDay() + 6) % 7; // Mon = 0
        let weekStart = new Date(startDate.getTime() - dow * DAY_MS);
        while (weekStart <= endDate && dates.length < maxCount) {
            for (let k = 0; k < times; k++) {
                const offset = Math.min(6, Math.floor((k * 7) / times));
                const d = new Date(weekStart.getTime() + offset * DAY_MS);
                const ymd = formatYmdLocal(d);
                if (ymd >= fromYmd && ymd <= untilYmd) dates.push(ymd);
            }
            weekStart = new Date(weekStart.getTime() + 7 * DAY_MS);
        }
    }

    const uniqueSorted = Array.from(new Set(dates)).sort();
    return skipFirst && uniqueSorted[0] === fromYmd ? uniqueSorted.slice(1) : uniqueSorted;
}

export function getPmOccurrenceStatus(
    occ: Pick<PmOccurrence, "status" | "dueDate">,
    nowMs = Date.now()
): PmOccurrenceDisplayStatus {
    if (occ.status !== "planned") return occ.status;
    const today = todayYmd(new Date(nowMs));
    const delta = diffDaysYmd(today, occ.dueDate);
    if (delta < 0) return "overdue";
    if (delta === 0) return "today";
    if (delta <= 7) return "soon";
    return "scheduled";
}

export function formatDueRelative(dueDate: string, nowMs = Date.now()): string {
    const today = todayYmd(new Date(nowMs));
    const delta = diffDaysYmd(today, dueDate);
    if (delta < 0) return `${-delta} day${delta === -1 ? "" : "s"} overdue`;
    if (delta === 0) return "today";
    if (delta === 1) return "tomorrow";
    return `in ${delta} days`;
}

export function isPmCompletedOnTime(occ: Pick<PmOccurrence, "dueDate" | "completedAt">): boolean | null {
    if (!occ.completedAt) return null;
    const completedYmd = occ.completedAt.slice(0, 10);
    return completedYmd <= occ.dueDate;
}

export function pmDaysLate(occ: Pick<PmOccurrence, "dueDate" | "completedAt">): number {
    if (!occ.completedAt) return 0;
    const completedYmd = occ.completedAt.slice(0, 10);
    return Math.max(0, diffDaysYmd(occ.dueDate, completedYmd));
}

export function findHolidayOnDate(ymd: string, holidays: PmHoliday[]): PmHoliday | undefined {
    return holidays.find((h) => h.date === ymd);
}

export function computeRevisionDiff(prev: PmRegistration, next: PmRegistration): string[] {
    const changes: string[] = [];
    if (prev.title !== next.title) {
        changes.push(`Task renamed: "${prev.title}" → "${next.title}"`);
    }
    const prevFreq = formatPmFrequency(prev);
    const nextFreq = formatPmFrequency(next);
    if (prevFreq !== nextFreq) {
        changes.push(`Frequency: ${prevFreq} → ${nextFreq}`);
    }
    if ((prev.defaultTechName || "") !== (next.defaultTechName || "")) {
        changes.push(
            `Default technician: ${prev.defaultTechName || "Unassigned"} → ${next.defaultTechName || "Unassigned"}`
        );
    }
    if (prev.estMinutes !== next.estMinutes) {
        changes.push(`Estimated time: ${prev.estMinutes} min → ${next.estMinutes} min`);
    }
    if (prev.lateBasis !== next.lateBasis) {
        changes.push(
            `If done late: ${prev.lateBasis === "fixed" ? "Keep planned dates" : "Shift from completion"} → ${
                next.lateBasis === "fixed" ? "Keep planned dates" : "Shift from completion"
            }`
        );
    }
    const prevChecks = new Set(
        flattenChecklistItems(prev.checklists).map((c) => `${c.checklist}: ${c.item}`)
    );
    const nextChecks = new Set(
        flattenChecklistItems(next.checklists).map((c) => `${c.checklist}: ${c.item}`)
    );
    for (const c of nextChecks) {
        if (!prevChecks.has(c)) changes.push(`+ Check added: ${c}`);
    }
    for (const c of prevChecks) {
        if (!nextChecks.has(c)) changes.push(`− Check removed: ${c}`);
    }
    const prevPartsKey = prev.plannedParts
        .map((p) => `${p.partId}:${p.qty}`)
        .sort()
        .join(",");
    const nextPartsKey = next.plannedParts
        .map((p) => `${p.partId}:${p.qty}`)
        .sort()
        .join(",");
    if (prevPartsKey !== nextPartsKey) {
        changes.push(
            `Planned spare parts updated (${prev.plannedParts.length} → ${next.plannedParts.length} line(s))`
        );
    }
    return changes;
}

/**
 * Spec rule: Condition review flag (⚑) triggers when a machine has:
 * - 8+ breakdowns in 30 days, OR
 * - >8h downtime in 30 days, OR
 * - any checklist issue found during PM in the last 60 days.
 */
export function computePmConditionReviewReasons(
    assetId: number,
    tickets: BreakdownTicket[],
    occurrences: PmOccurrence[],
    nowMs = Date.now()
): string[] {
    const reasons: string[] = [];
    const cutoff30 = nowMs - 30 * DAY_MS;
    const cutoff60 = nowMs - 60 * DAY_MS;

    const recentTickets = tickets.filter(
        (t) => t.assetId === assetId && parseTs(t.reportedAt) >= cutoff30
    );
    if (recentTickets.length >= 8) {
        reasons.push(`${recentTickets.length} breakdowns in 30 days`);
    }
    const totalDownMs = recentTickets.reduce((s, t) => s + getDowntimeMs(t, nowMs), 0);
    if (totalDownMs >= 8 * 60 * 60 * 1000) {
        reasons.push(`${(totalDownMs / 3_600_000).toFixed(1)} h downtime in 30 days`);
    }

    const recentPmIssues = occurrences.filter(
        (o) =>
            o.assetId === assetId &&
            o.status === "done" &&
            o.completedAt &&
            parseTs(o.completedAt) >= cutoff60 &&
            o.checklistResults.some((c) => !c.ok)
    );
    if (recentPmIssues.length > 0) {
        reasons.push(`${recentPmIssues.length} PM with checklist issue in 60 days`);
    }
    return reasons;
}
