import type {
    FinishedGoodOption,
    SalesOrderOption,
    ScheduledRun,
    WorkCenterOption
} from "../types";

export const DAILY_CAPACITY_HOURS = 16;

/**
 * Auto-Sync hours: divide target units by standard units/hr,
 * round to nearest 0.5h, minimum 0.5h.
 */
export function calculateAutoSyncHours(targetQty: number, stdUnitsPerHour: number): number {
    if (!Number.isFinite(targetQty) || targetQty <= 0) return 0.5;
    const rate = stdUnitsPerHour > 0 ? stdUnitsPerHour : 100;
    const raw = targetQty / rate;
    const rounded = Math.round(raw * 2) / 2;
    return Math.max(0.5, rounded);
}

/**
 * Throughput: divide target units by planned hours, round to nearest whole unit/hr.
 * Returns 0 when hours <= 0.
 */
export function calculateThroughput(targetQty: number, plannedHours: number): number {
    if (!Number.isFinite(plannedHours) || plannedHours <= 0) return 0;
    return Math.round(targetQty / plannedHours);
}

/**
 * Monthly capacity utilization: totalScheduledHours / (activeDates * 16) * 100, rounded.
 * May exceed 100% for the monthly KPI.
 */
export function calculateMonthlyUtilization(runs: ScheduledRun[]): number {
    if (runs.length === 0) return 0;
    const activeDates = new Set(runs.map((r) => r.date).filter(Boolean)).size;
    if (activeDates === 0) return 0;
    const totalHours = runs.reduce((sum, r) => sum + (Number(r.plannedHours) || 0), 0);
    return Math.round((totalHours / (activeDates * DAILY_CAPACITY_HOURS)) * 100);
}

/**
 * Daily capacity indicator: fill capped at 100%, remaining hours floored at 0.
 */
export function calculateDailyCapacity(dayRuns: ScheduledRun[]) {
    const scheduledHours = dayRuns.reduce((sum, r) => sum + (Number(r.plannedHours) || 0), 0);
    const rawPct = Math.round((scheduledHours / DAILY_CAPACITY_HOURS) * 100);
    const fillPct = Math.min(100, Math.max(0, rawPct));
    const remainingHours = Math.max(0, Number((DAILY_CAPACITY_HOURS - scheduledHours).toFixed(1)));
    return {
        scheduledHours: Number(scheduledHours.toFixed(1)),
        rawPct,
        fillPct,
        remainingHours,
        isOverCapacity: scheduledHours > DAILY_CAPACITY_HOURS
    };
}

/**
 * Material requirement: targetQty * materialRatio, rounded to nearest kg.
 */
export function calculateRequiredMaterialKg(
    targetQty: number,
    product: FinishedGoodOption | undefined
): number {
    const ratio = product?.materialRatioKgPerUnit ?? 0.5;
    return Math.round(Math.max(0, targetQty) * ratio);
}

export function getRunAllocationStatus(
    run: ScheduledRun,
    product: FinishedGoodOption | undefined
) {
    const requiredKg = calculateRequiredMaterialKg(run.targetQty, product);
    const allocatedKg = Math.max(0, Math.round(run.allocatedKg || 0));
    const shortfallKg = Math.max(0, requiredKg - allocatedKg);
    const isFullyAllocated = allocatedKg >= requiredKg;
    return {
        requiredKg,
        allocatedKg,
        shortfallKg,
        isFullyAllocated,
        label: isFullyAllocated ? "Fully Allocated" : "Partial",
        summaryLabel: isFullyAllocated ? "Allocated" : "Partial"
    };
}

/**
 * Readiness: weighted material coverage across all runs (sum(min(allocated, required)) / sum(required) * 100).
 * Updates dynamically on any partial or full allocation edit. Returns 100 when run list is empty.
 */
export function calculateAllocationReadiness(
    runs: ScheduledRun[],
    productMap: Map<number, FinishedGoodOption>
): number {
    if (runs.length === 0) return 100;
    let totalRequired = 0;
    let effectiveAllocated = 0;
    for (const run of runs) {
        const status = getRunAllocationStatus(run, productMap.get(run.productId));
        totalRequired += status.requiredKg;
        effectiveAllocated += Math.min(status.allocatedKg, status.requiredKg);
    }
    if (totalRequired <= 0) return 100;
    return Math.round((effectiveAllocated / totalRequired) * 100);
}

/**
 * Sales Order pegging status: Pegged to Run whenever >= 1 run references it.
 */
export function isSalesOrderPegged(soId: string, runs: ScheduledRun[]): boolean {
    return runs.some((r) => r.linkedSoId === soId);
}

function escapeCsvCell(value: string | number): string {
    const str = String(value ?? "");
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

/**
 * Export CSV columns per spec:
 * Date, Product Code, Product Name, Target Qty, Target Hours, Machine Line, Linked SO
 */
export function buildScheduleSummaryCsv(
    runs: ScheduledRun[],
    workCenterMap: Map<number, WorkCenterOption>,
    soMap: Map<string, SalesOrderOption>
): string {
    const header = [
        "Date",
        "Product Code",
        "Product Name",
        "Target Qty",
        "Target Hours",
        "Machine Line",
        "Linked SO"
    ];

    const rows = runs.map((run) => {
        const wcName = workCenterMap.get(run.workCenterId)?.name ?? `Line #${run.workCenterId}`;
        const soLabel = run.linkedSoId
            ? soMap.get(run.linkedSoId)?.orderNo ?? run.linkedSoId
            : "Buffer Stock";

        return [
            run.date,
            run.productCode,
            run.productName,
            run.targetQty,
            run.plannedHours,
            wcName,
            soLabel
        ]
            .map(escapeCsvCell)
            .join(",");
    });

    return [header.join(","), ...rows].join("\n");
}
