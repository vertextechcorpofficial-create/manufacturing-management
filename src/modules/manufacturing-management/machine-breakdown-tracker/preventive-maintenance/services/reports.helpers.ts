import { SLA_TARGETS } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.constants";
import type {
    BreakdownTicket,
    MachineItem,
    TicketSeverity,
    TicketSource,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type {
    PmOccurrence,
    PmRegistration,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import type {
    SparePart,
    SparePartMovement,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import {
    computeEstimatedLoss,
    getDowntimeMs,
    parseTs,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";
import {
    computePmConditionReviewReasons,
    isPmCompletedOnTime,
    parseYmdLocal,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";

const DAY_MS = 24 * 60 * 60 * 1000;

export type ReportPeriodKey = "7d" | "30d" | "90d" | "year" | "custom";
export type ReportsSubTab = "overview" | "machines" | "log" | "pm" | "parts";

export interface ReportFilterState {
    period: ReportPeriodKey;
    customFrom: string; // YYYY-MM-DD
    customTo: string; // YYYY-MM-DD
    department: string;
    classification: string;
    severity: "" | TicketSeverity;
    source: "" | TicketSource;
    technician: string;
}

export interface ReportWindow {
    fromMs: number;
    toMs: number;
    prevFromMs: number;
    prevToMs: number;
    spanDays: number;
    label: string;
    fromYmd: string;
    toYmd: string;
}

export function resolveReportWindow(filters: ReportFilterState, nowMs = Date.now()): ReportWindow {
    const today = todayYmd(new Date(nowMs));
    const endOfToday = parseYmdLocal(today).getTime() + DAY_MS - 1;

    let fromMs: number;
    let toMs = endOfToday;
    let label: string;

    if (filters.period === "7d") {
        fromMs = endOfToday - 7 * DAY_MS + 1;
        label = "Last 7 days";
    } else if (filters.period === "30d") {
        fromMs = endOfToday - 30 * DAY_MS + 1;
        label = "Last 30 days";
    } else if (filters.period === "90d") {
        fromMs = endOfToday - 90 * DAY_MS + 1;
        label = "Last 90 days";
    } else if (filters.period === "year") {
        const y = new Date(nowMs).getFullYear();
        fromMs = new Date(y, 0, 1, 0, 0, 0, 0).getTime();
        label = `This year (${y})`;
    } else {
        const f = filters.customFrom || today;
        const t = filters.customTo || today;
        const a = parseYmdLocal(f).getTime();
        const b = parseYmdLocal(t).getTime() + DAY_MS - 1;
        fromMs = Math.min(a, b);
        toMs = Math.max(a, b);
        label = `${f} to ${t}`;
    }

    const duration = Math.max(DAY_MS, toMs - fromMs + 1);
    const prevToMs = fromMs - 1;
    const prevFromMs = prevToMs - duration + 1;
    const spanDays = Math.max(1, Math.round(duration / DAY_MS));

    return {
        fromMs,
        toMs,
        prevFromMs,
        prevToMs,
        spanDays,
        label,
        fromYmd: todayYmd(new Date(fromMs)),
        toYmd: todayYmd(new Date(toMs)),
    };
}

export function filterMachinesForReport(
    machines: MachineItem[],
    filters: ReportFilterState
): MachineItem[] {
    return machines.filter((m) => {
        if (filters.department && m.departmentName !== filters.department) return false;
        if (filters.classification && m.classification !== filters.classification) return false;
        return true;
    });
}

export function filterTicketsInWindow(
    tickets: BreakdownTicket[],
    machineById: Map<number, MachineItem>,
    filters: ReportFilterState,
    fromMs: number,
    toMs: number
): BreakdownTicket[] {
    return tickets.filter((t) => {
        const ts = parseTs(t.reportedAt);
        if (ts < fromMs || ts > toMs) return false;
        const m = machineById.get(t.assetId);
        if (filters.department && (m?.departmentName ?? "") !== filters.department) return false;
        if (filters.classification && (m?.classification ?? "") !== filters.classification)
            return false;
        if (filters.severity && t.severity !== filters.severity) return false;
        if (filters.source && t.source !== filters.source) return false;
        if (filters.technician && (t.technicianName ?? "") !== filters.technician) return false;
        return true;
    });
}

export interface OverviewMetrics {
    breakdowns: number;
    downtimeMs: number;
    mttrMs: number | null;
    mtbfHours: number | null;
    ackOnTimePct: number | null;
    ackChecked: number;
    repeats: number;
}

export function computeOverviewMetrics(
    tickets: BreakdownTicket[],
    allTickets: BreakdownTicket[],
    machineCount: number,
    spanDays: number,
    nowMs: number
): OverviewMetrics {
    const breakdowns = tickets.length;
    const downtimeMs = tickets.reduce((s, t) => s + getDowntimeMs(t, nowMs), 0);

    const resolved = tickets.filter((t) => t.stage === "resolved" && t.resolvedAt);
    const mttrMs =
        resolved.length > 0
            ? resolved.reduce((s, t) => s + getDowntimeMs(t, nowMs), 0) / resolved.length
            : null;

    const totalMachineHours = Math.max(1, machineCount) * spanDays * 24;
    const mtbfHours = breakdowns > 0 ? totalMachineHours / breakdowns : null;

    let ackChecked = 0;
    let ackOnTime = 0;
    for (const t of tickets) {
        if (t.acknowledgedAt) {
            ackChecked += 1;
            const respMs = Math.max(0, parseTs(t.acknowledgedAt) - parseTs(t.reportedAt));
            if (respMs <= SLA_TARGETS[t.severity].ackMinutes * 60_000) ackOnTime += 1;
        }
    }
    const ackOnTimePct = ackChecked > 0 ? Math.round((ackOnTime / ackChecked) * 100) : null;

    let repeats = 0;
    for (const t of tickets) {
        const ts = parseTs(t.reportedAt);
        const hasPrev = allTickets.some(
            (other) =>
                other.id !== t.id &&
                other.assetId === t.assetId &&
                parseTs(other.reportedAt) < ts &&
                ts - parseTs(other.reportedAt) <= 7 * DAY_MS
        );
        if (hasPrev) repeats += 1;
    }

    return {
        breakdowns,
        downtimeMs,
        mttrMs,
        mtbfHours,
        ackOnTimePct,
        ackChecked,
        repeats,
    };
}

export interface TimelineBucket {
    label: string;
    count: number;
    downtimeHours: number;
}

export function buildBreakdownTimeline(
    tickets: BreakdownTicket[],
    window: ReportWindow,
    nowMs: number
): TimelineBucket[] {
    const byWeek = window.spanDays > 62;
    const bucketMs = byWeek ? 7 * DAY_MS : DAY_MS;
    const buckets: TimelineBucket[] = [];

    for (let cursor = window.fromMs; cursor <= window.toMs; cursor += bucketMs) {
        const bucketEnd = Math.min(window.toMs, cursor + bucketMs - 1);
        const inBucket = tickets.filter((t) => {
            const ts = parseTs(t.reportedAt);
            return ts >= cursor && ts <= bucketEnd;
        });
        const d = new Date(cursor);
        const label = d.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
        const downtimeHours =
            inBucket.reduce((s, t) => s + getDowntimeMs(t, nowMs), 0) / 3_600_000;
        buckets.push({
            label,
            count: inBucket.length,
            downtimeHours: Number(downtimeHours.toFixed(2)),
        });
    }
    return buckets;
}

export interface MachineReportRow {
    machine: MachineItem;
    breakdowns: number;
    downtimeMs: number;
    overheadLost: number;
    mttrMs: number | null;
    mtbfHours: number | null;
    repeats: number;
    partsCost: number;
    reviewReasons: string[];
}

export function buildMachineReportRows(
    machines: MachineItem[],
    windowTickets: BreakdownTicket[],
    allTickets: BreakdownTicket[],
    movements: SparePartMovement[],
    pmOccurrences: PmOccurrence[],
    window: ReportWindow,
    nowMs: number
): MachineReportRow[] {
    return machines.map((m) => {
        const mTickets = windowTickets.filter((t) => t.assetId === m.id);
        const downtimeMs = mTickets.reduce((s, t) => s + getDowntimeMs(t, nowMs), 0);
        const overheadLost = mTickets.reduce((s, t) => {
            const loss = computeEstimatedLoss(t, m, nowMs);
            return s + (loss ? loss.overheadCost : 0);
        }, 0);
        const resolved = mTickets.filter((t) => t.stage === "resolved" && t.resolvedAt);
        const mttrMs =
            resolved.length > 0
                ? resolved.reduce((s, t) => s + getDowntimeMs(t, nowMs), 0) / resolved.length
                : null;
        const mtbfHours = mTickets.length > 0 ? (window.spanDays * 24) / mTickets.length : null;
        const repeats = mTickets.filter((t) => {
            const ts = parseTs(t.reportedAt);
            return allTickets.some(
                (o) =>
                    o.id !== t.id &&
                    o.assetId === m.id &&
                    parseTs(o.reportedAt) < ts &&
                    ts - parseTs(o.reportedAt) <= 7 * DAY_MS
            );
        }).length;

        const partsCost = movements
            .filter(
                (mv) =>
                    mv.movementKind === "used" &&
                    mv.assetId === m.id &&
                    parseTs(mv.movedAt) >= window.fromMs &&
                    parseTs(mv.movedAt) <= window.toMs
            )
            .reduce((s, mv) => s + mv.qty * (mv.unitCost ?? 0), 0);

        const reviewReasons = computePmConditionReviewReasons(
            m.id,
            allTickets,
            pmOccurrences,
            nowMs
        );

        return {
            machine: m,
            breakdowns: mTickets.length,
            downtimeMs,
            overheadLost,
            mttrMs,
            mtbfHours,
            repeats,
            partsCost,
            reviewReasons,
        };
    });
}

export interface PmComplianceRow {
    machine: MachineItem;
    activePlans: number;
    scheduled: number;
    completed: number;
    onTime: number;
    late: number;
    overdue: number;
    skipped: number;
    issuesFound: number;
    compliancePct: number | null;
}

export function buildPmComplianceRows(
    machines: MachineItem[],
    registrations: PmRegistration[],
    occurrences: PmOccurrence[],
    window: ReportWindow,
    nowMs: number
): PmComplianceRow[] {
    const today = todayYmd(new Date(nowMs));
    return machines
        .map((m) => {
            const activePlans = registrations.filter(
                (r) => r.assetId === m.id && r.status === "active"
            ).length;
            const inWindow = occurrences.filter(
                (o) =>
                    o.assetId === m.id &&
                    o.dueDate >= window.fromYmd &&
                    o.dueDate <= window.toYmd
            );
            const completed = inWindow.filter((o) => o.status === "done");
            const onTime = completed.filter((o) => isPmCompletedOnTime(o) === true).length;
            const late = completed.length - onTime;
            const skipped = inWindow.filter((o) => o.status === "skipped").length;
            const overdue = inWindow.filter(
                (o) => o.status === "planned" && o.dueDate < today
            ).length;
            const issuesFound = completed.reduce(
                (s, o) => s + o.checklistResults.filter((c) => !c.ok).length,
                0
            );
            const dueByNow = inWindow.filter(
                (o) => o.status === "done" || o.status === "skipped" || o.dueDate <= today
            ).length;
            const compliancePct =
                dueByNow > 0 ? Math.round((completed.length / dueByNow) * 100) : null;

            return {
                machine: m,
                activePlans,
                scheduled: inWindow.length,
                completed: completed.length,
                onTime,
                late,
                overdue,
                skipped,
                issuesFound,
                compliancePct,
            };
        })
        .filter((r) => r.activePlans > 0 || r.scheduled > 0);
}

export interface PartsReportSummary {
    repairCost: number;
    pmCost: number;
    totalCost: number;
    byMachine: Array<{ assetId: number; name: string; repairCost: number; pmCost: number; qty: number }>;
    byTechnician: Array<{ technician: string; repairCost: number; pmCost: number; qty: number }>;
    byPart: Array<{
        partId: number;
        itemCode: string;
        name: string;
        unit: string;
        repairQty: number;
        pmQty: number;
        totalCost: number;
    }>;
}

export function buildPartsReportSummary(
    parts: SparePart[],
    movements: SparePartMovement[],
    machineById: Map<number, MachineItem>,
    filters: ReportFilterState,
    window: ReportWindow
): PartsReportSummary {
    const partById = new Map(parts.map((p) => [p.id, p]));
    const filtered = movements.filter((mv) => {
        if (mv.movementKind !== "used") return false;
        const ts = parseTs(mv.movedAt);
        if (ts < window.fromMs || ts > window.toMs) return false;
        if (filters.technician && mv.actorName !== filters.technician) return false;
        const m = mv.assetId ? machineById.get(mv.assetId) : undefined;
        if (filters.department && (m?.departmentName ?? "") !== filters.department) return false;
        if (filters.classification && (m?.classification ?? "") !== filters.classification)
            return false;
        return true;
    });

    let repairCost = 0;
    let pmCost = 0;
    const machineMap = new Map<
        number,
        { assetId: number; name: string; repairCost: number; pmCost: number; qty: number }
    >();
    const techMap = new Map<
        string,
        { technician: string; repairCost: number; pmCost: number; qty: number }
    >();
    const partMap = new Map<
        number,
        {
            partId: number;
            itemCode: string;
            name: string;
            unit: string;
            repairQty: number;
            pmQty: number;
            totalCost: number;
        }
    >();

    for (const mv of filtered) {
        const isPm = /^PMS-/i.test(mv.refCode);
        const p = partById.get(mv.partId);
        const cost = mv.qty * (mv.unitCost ?? p?.unitCost ?? 0);
        if (isPm) pmCost += cost;
        else repairCost += cost;

        if (mv.assetId) {
            const mName = machineById.get(mv.assetId)?.name ?? `Asset #${mv.assetId}`;
            const cur = machineMap.get(mv.assetId) ?? {
                assetId: mv.assetId,
                name: mName,
                repairCost: 0,
                pmCost: 0,
                qty: 0,
            };
            if (isPm) cur.pmCost += cost;
            else cur.repairCost += cost;
            cur.qty += mv.qty;
            machineMap.set(mv.assetId, cur);
        }

        const techKey = mv.actorName || "Unknown";
        const curT = techMap.get(techKey) ?? {
            technician: techKey,
            repairCost: 0,
            pmCost: 0,
            qty: 0,
        };
        if (isPm) curT.pmCost += cost;
        else curT.repairCost += cost;
        curT.qty += mv.qty;
        techMap.set(techKey, curT);

        const curP = partMap.get(mv.partId) ?? {
            partId: mv.partId,
            itemCode: p?.itemCode ?? `#${mv.partId}`,
            name: p?.name ?? `Part #${mv.partId}`,
            unit: p?.unit ?? "pcs",
            repairQty: 0,
            pmQty: 0,
            totalCost: 0,
        };
        if (isPm) curP.pmQty += mv.qty;
        else curP.repairQty += mv.qty;
        curP.totalCost += cost;
        partMap.set(mv.partId, curP);
    }

    return {
        repairCost,
        pmCost,
        totalCost: repairCost + pmCost,
        byMachine: Array.from(machineMap.values()).sort(
            (a, b) => b.repairCost + b.pmCost - (a.repairCost + a.pmCost)
        ),
        byTechnician: Array.from(techMap.values()).sort(
            (a, b) => b.repairCost + b.pmCost - (a.repairCost + a.pmCost)
        ),
        byPart: Array.from(partMap.values()).sort((a, b) => b.totalCost - a.totalCost),
    };
}
