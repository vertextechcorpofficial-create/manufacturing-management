import type {
    CostCardElement,
    DowntimeBreakdown,
    JournalLinePreview,
    MaterialVarianceSplit,
    Pas2JobCostCard,
    SpoilageBreakdown,
} from "../types";

export const ENGINE_JOURNAL_LINE_DEFS = {
    FG_INVENTORY: {
        line_code: "FG_INVENTORY",
        account_label: "Finished Goods Inventory",
        cost_category: "INVENTORY" as const,
        side: "debit" as const,
    },
    ABNORMAL_SPOILAGE_EXPENSE: {
        line_code: "ABNORMAL_SPOILAGE_EXPENSE",
        account_label: "Abnormal Spoilage Expense (IAS 2 ¶16)",
        cost_category: "EXPENSE" as const,
        side: "debit" as const,
    },
    IDLE_CAPACITY_EXPENSE: {
        line_code: "IDLE_CAPACITY_EXPENSE",
        account_label: "Idle Capacity / Downtime Expense (IAS 2 ¶13)",
        cost_category: "EXPENSE" as const,
        side: "debit" as const,
    },
    WIP_MATERIALS: {
        line_code: "WIP_MATERIALS",
        account_label: "Work In Process — Direct Materials",
        cost_category: "WIP" as const,
        side: "credit" as const,
    },
    WIP_LABOR: {
        line_code: "WIP_LABOR",
        account_label: "Work In Process — Direct Labor",
        cost_category: "WIP" as const,
        side: "credit" as const,
    },
    WIP_OVERHEAD: {
        line_code: "WIP_OVERHEAD",
        account_label: "Work In Process — Manufacturing Overhead",
        cost_category: "WIP" as const,
        side: "credit" as const,
    },
    OVERHEAD_UNABSORBED: {
        line_code: "OVERHEAD_UNABSORBED",
        account_label: "Unabsorbed Manufacturing Overhead",
        cost_category: "WIP" as const,
        side: "credit" as const,
    },
} as const;

export const WIP_TOLERANCE = 0.0001;
const QTY_SCALE = 10_000;

export function round2(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const sign = value < 0 ? -1 : 1;
    const abs = Math.abs(value);
    return sign * (Math.floor(abs * 100 + 0.5 + 1e-12) / 100);
}

export function round4(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const sign = value < 0 ? -1 : 1;
    const abs = Math.abs(value);
    return sign * (Math.floor(abs * 10_000 + 0.5 + 1e-12) / 10_000);
}

export function round6(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const sign = value < 0 ? -1 : 1;
    const abs = Math.abs(value);
    return sign * (Math.floor(abs * 1_000_000 + 0.5 + 1e-12) / 1_000_000);
}

export function toScaledQty(value: number): number {
    return Math.round(value * QTY_SCALE);
}

export function allocationsMatchGoodQty(quantities: number[], verifiedGoodQty: number): boolean {
    if (!Number.isFinite(verifiedGoodQty) || verifiedGoodQty < 0) return false;
    if (verifiedGoodQty === 0) return quantities.length === 0;
    if (quantities.length === 0) return false;
    let totalScaled = 0;
    for (const q of quantities) {
        if (!Number.isFinite(q) || q <= 0) return false;
        totalScaled += toScaledQty(q);
    }
    return totalScaled === toScaledQty(verifiedGoodQty);
}

export function isReservationBalanced(
    issued: number,
    consumed: number,
    returned: number,
    remaining: number
): boolean {
    return Math.abs(issued - (consumed + returned + remaining)) <= WIP_TOLERANCE;
}

export function formatPeso(value: number | null | undefined, decimals = 2): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "-";
    const sign = value < 0 ? "-" : "";
    const abs = Math.abs(value);
    return `${sign}₱${abs.toLocaleString("en-PH", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    })}`;
}

export function formatQty(value: number | null | undefined): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "-";
    if (Number.isInteger(value)) return value.toLocaleString("en-US");
    return value.toLocaleString("en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 4,
    });
}

export function computeVariance(
    standardCost: number | null,
    actualCost: number | null
): { variance: number | null; variancePct: number | null } {
    if (standardCost === null || actualCost === null) {
        return { variance: null, variancePct: null };
    }
    const variance = round2(actualCost - standardCost);
    const variancePct = standardCost !== 0 ? round2((variance / standardCost) * 100) : null;
    return { variance, variancePct };
}

export interface MaterialConsumptionLineInput {
    actualConsumedQty: number;
    theoreticalQty: number;
    actualLotUnitCost: number | null;
    standardBomUnitCost: number | null;
}

export interface Pas2CostCardInput {
    targetQty: number;
    producedQty: number;
    verifiedGoodQty: number;
    verifiedBadQty: number;
    shiftScrapQty: number;
    allocatedGoodQty: number;
    expectedYieldPct: number;
    openWipBalance: number;
    materialsStandardUnitCost: number | null;
    materialsActualCost: number | null;
    materialsMissingInputs: string[];
    materialConsumptionLines: MaterialConsumptionLineInput[];
    laborStandardUnitCost: number | null;
    laborActualCost: number | null;
    laborMissingInputs: string[];
    overheadStandardUnitCost: number | null;
    overheadActualCost: number | null;
    overheadMissingInputs: string[];
    postedBreakdownMinutes: number;
    openBreakdownsCount: number;
    downtimeIncidentsCount: number;
    stationHourlyRate: number | null;
}

/**
 * Computes the PAS 2 / IAS 2 Job Cost Card:
 * - Standard cost evaluated for good output
 * - Direct Materials 3-way variance split (Price, Usage, Yield)
 * - Normal vs Abnormal spoilage (IAS 2 ¶16)
 * - Idle capacity expense from breakdown downtime (IAS 2 ¶13)
 * - Capitalized FG cost = Total Actual Cost - Abnormal Spoilage Cost (with Idle Capacity expensed separately)
 */
export function buildPas2JobCostCard(input: Pas2CostCardInput): Pas2JobCostCard {
    const goodQty = Math.max(0, input.verifiedGoodQty);
    const badQty = Math.max(0, input.verifiedBadQty);
    const scrapQty = Math.max(0, input.shiftScrapQty);
    const producedQty = Math.max(input.producedQty, goodQty + badQty);

    const safeExpectedYield =
        Number.isFinite(input.expectedYieldPct) && input.expectedYieldPct > 0 && input.expectedYieldPct <= 100
            ? input.expectedYieldPct
            : 100;
    const normalLossPct = round2(Math.max(0, 100 - safeExpectedYield));
    const normalLossAllowanceQty = round4((producedQty * normalLossPct) / 100);
    const totalSpoilageQty = round4(badQty + scrapQty);
    const abnormalSpoilageQty = round4(Math.max(0, totalSpoilageQty - normalLossAllowanceQty));

    const stdMat =
        input.materialsStandardUnitCost !== null
            ? round2(input.materialsStandardUnitCost * goodQty)
            : null;
    const actMat =
        input.materialsActualCost !== null && input.materialsMissingInputs.length === 0
            ? round2(input.materialsActualCost)
            : null;
    const matComplete = input.materialsMissingInputs.length === 0 && stdMat !== null && actMat !== null;
    const matVar = matComplete ? computeVariance(stdMat, actMat) : { variance: null, variancePct: null };

    // 3-way Direct Materials variance breakdown (Price + Usage + Yield = Total Material Variance)
    let matSplit: MaterialVarianceSplit = {
        priceVariance: null,
        usageVariance: null,
        yieldVariance: null,
    };
    if (matComplete && matVar.variance !== null) {
        let priceVar = 0;
        let usageVar = 0;
        for (const line of input.materialConsumptionLines) {
            if (line.actualLotUnitCost !== null && line.standardBomUnitCost !== null) {
                priceVar += line.actualConsumedQty * (line.actualLotUnitCost - line.standardBomUnitCost);
                usageVar += (line.actualConsumedQty - line.theoreticalQty) * line.standardBomUnitCost;
            }
        }
        const roundedPrice = round2(priceVar);
        const roundedUsage = round2(usageVar);
        const roundedYield = round2(matVar.variance - roundedPrice - roundedUsage);
        matSplit = {
            priceVariance: roundedPrice,
            usageVariance: roundedUsage,
            yieldVariance: roundedYield,
        };
    }

    const stdLab =
        input.laborStandardUnitCost !== null ? round2(input.laborStandardUnitCost * goodQty) : null;
    const actLab =
        input.laborActualCost !== null && input.laborMissingInputs.length === 0
            ? round2(input.laborActualCost)
            : null;
    const labComplete = input.laborMissingInputs.length === 0 && stdLab !== null && actLab !== null;
    const labVar = labComplete ? computeVariance(stdLab, actLab) : { variance: null, variancePct: null };

    const stdOvh =
        input.overheadStandardUnitCost !== null ? round2(input.overheadStandardUnitCost * goodQty) : null;
    const actOvh =
        input.overheadActualCost !== null && input.overheadMissingInputs.length === 0
            ? round2(input.overheadActualCost)
            : null;
    const ovhComplete = input.overheadMissingInputs.length === 0 && stdOvh !== null && actOvh !== null;
    const ovhVar = ovhComplete ? computeVariance(stdOvh, actOvh) : { variance: null, variancePct: null };

    const elements: CostCardElement[] = [
        {
            key: "materials",
            label: "Direct Materials",
            subtitle: "Exact WIP consumption from shift runs",
            standardCost: stdMat,
            actualCost: actMat,
            variance: matVar.variance,
            variancePct: matVar.variancePct,
            isComplete: matComplete,
            missingInputs: input.materialsMissingInputs,
            subBreakdown: matSplit,
        },
        {
            key: "labor",
            label: "Direct Labor",
            subtitle: "Operator hours logged per production route",
            standardCost: stdLab,
            actualCost: actLab,
            variance: labVar.variance,
            variancePct: labVar.variancePct,
            isComplete: labComplete,
            missingInputs: input.laborMissingInputs,
        },
        {
            key: "overhead",
            label: "Manufacturing Overhead",
            subtitle: "Work center machine & setup hours at normal capacity",
            standardCost: stdOvh,
            actualCost: actOvh,
            variance: ovhVar.variance,
            variancePct: ovhVar.variancePct,
            isComplete: ovhComplete,
            missingInputs: input.overheadMissingInputs,
        },
    ];

    const missingInputs = [
        ...input.materialsMissingInputs,
        ...input.laborMissingInputs,
        ...input.overheadMissingInputs,
    ];
    const isCostComplete = elements.every((e) => e.isComplete);
    const totalStandardCost =
        stdMat !== null && stdLab !== null && stdOvh !== null ? round2(stdMat + stdLab + stdOvh) : null;
    const knownActualElements = [actMat, actLab, actOvh].filter((v): v is number => v !== null);
    const totalActualCost =
        knownActualElements.length > 0
            ? round2(knownActualElements.reduce((sum, v) => sum + v, 0))
            : null;
    const totalVar =
        isCostComplete ? computeVariance(totalStandardCost, totalActualCost) : { variance: null, variancePct: null };

    const effectiveCostedUnits = goodQty + abnormalSpoilageQty;
    const abnormalSpoilageCost =
        totalActualCost !== null && effectiveCostedUnits > 0 && abnormalSpoilageQty > 0
            ? round2((totalActualCost * abnormalSpoilageQty) / effectiveCostedUnits)
            : 0;

    const idleCapacityCost =
        input.stationHourlyRate !== null && input.stationHourlyRate > 0 && input.postedBreakdownMinutes > 0
            ? round2((input.postedBreakdownMinutes / 60) * input.stationHourlyRate)
            : 0;

    const capitalizedFgCost =
        totalActualCost !== null ? round2(Math.max(0, totalActualCost - abnormalSpoilageCost)) : 0;

    const standardCostPerUnit =
        input.materialsStandardUnitCost !== null &&
            input.laborStandardUnitCost !== null &&
            input.overheadStandardUnitCost !== null
            ? round6(
                input.materialsStandardUnitCost +
                input.laborStandardUnitCost +
                input.overheadStandardUnitCost
            )
            : null;

    const actualCostPerGoodUnit =
        totalActualCost !== null && goodQty > 0 ? round6(capitalizedFgCost / goodQty) : null;

    const spoilage: SpoilageBreakdown = {
        expectedYieldPct: safeExpectedYield,
        normalLossAllowancePct: normalLossPct,
        normalLossAllowanceQty,
        shiftScrapQty: scrapQty,
        qaBadQty: badQty,
        totalSpoilageQty,
        abnormalSpoilageQty,
        abnormalSpoilageCost,
    };

    const downtime: DowntimeBreakdown = {
        postedBreakdownMinutes: round2(Math.max(0, input.postedBreakdownMinutes)),
        openBreakdownsCount: Math.max(0, input.openBreakdownsCount),
        incidentsCount: Math.max(0, input.downtimeIncidentsCount),
        stationHourlyRate: input.stationHourlyRate !== null ? round2(input.stationHourlyRate) : null,
        idleCapacityCost,
    };

    return {
        targetQty: round4(Math.max(0, input.targetQty)),
        producedQty: round4(producedQty),
        verifiedGoodQty: round4(goodQty),
        verifiedBadQty: round4(badQty),
        allocatedGoodQty: round4(Math.max(0, input.allocatedGoodQty)),
        standardCostPerUnit,
        actualCostPerGoodUnit,
        openWipBalance: round2(Math.max(0, input.openWipBalance)),
        idleCapacityExpensed: idleCapacityCost,
        capitalizedFgCost,
        totalStandardCost,
        totalActualCost,
        totalVariance: totalVar.variance,
        totalVariancePct: totalVar.variancePct,
        isCostComplete,
        missingInputs,
        elements,
        spoilage,
        downtime,
    };
}

export interface ResolvedAccountInfo {
    accountId: number | null;
    glCode: string | null;
    accountTitle: string | null;
}

/**
 * Builds a strictly balanced double-entry journal preview for Production Finalization (PAS 2 / IAS 2):
 *   Dr Finished Goods Inventory        = capitalizedFgCost
 *   Dr Abnormal Spoilage Expense       = abnormalSpoilageCost (if > 0)
 *   Dr Idle Capacity Expense           = idleCapacityCost (if > 0)
 *   Cr WIP — Direct Materials          = actMat (if > 0)
 *   Cr WIP — Direct Labor              = actLab (if > 0)
 *   Cr WIP — Manufacturing Overhead    = actOvh (if > 0)
 *   Cr Unabsorbed Manufacturing Ovh    = idleCapacityCost (if > 0)
 *
 * Total Debits === Total Credits is mathematically guaranteed.
 */
export function buildJobCloseJournalLines(
    costCard: Pas2JobCostCard,
    accountLookup: Record<string, ResolvedAccountInfo>,
    jobOrderNo: string
): JournalLinePreview[] {
    const matEl = costCard.elements.find((e) => e.key === "materials");
    const labEl = costCard.elements.find((e) => e.key === "labor");
    const ovhEl = costCard.elements.find((e) => e.key === "overhead");

    const actMat = round2(Math.max(0, matEl?.actualCost ?? 0));
    const actLab = round2(Math.max(0, labEl?.actualCost ?? 0));
    const actOvh = round2(Math.max(0, ovhEl?.actualCost ?? 0));
    const totalWipCredit = round2(actMat + actLab + actOvh);
    const abnormalCost = round2(Math.min(totalWipCredit, Math.max(0, costCard.spoilage.abnormalSpoilageCost)));
    const fgDebit = round2(Math.max(0, totalWipCredit - abnormalCost));
    const idleCost = round2(Math.max(0, costCard.downtime.idleCapacityCost));

    const lines: JournalLinePreview[] = [];
    let lineNo = 0;

    const pushLine = (
        def: (typeof ENGINE_JOURNAL_LINE_DEFS)[keyof typeof ENGINE_JOURNAL_LINE_DEFS],
        debit: number,
        credit: number,
        remarks: string
    ) => {
        if (debit <= 0 && credit <= 0) return;
        lineNo += 1;
        const resolved = accountLookup[def.line_code];
        lines.push({
            lineNo,
            lineCode: def.line_code,
            costCategory: def.cost_category,
            accountId: resolved?.accountId ?? null,
            glCode: resolved?.glCode ?? null,
            accountLabel: resolved?.accountTitle || def.account_label,
            debit: round2(debit),
            credit: round2(credit),
            remarks,
        });
    };

    pushLine(
        ENGINE_JOURNAL_LINE_DEFS.FG_INVENTORY,
        fgDebit,
        0,
        `Capitalized FG output for ${jobOrderNo} (${formatQty(costCard.verifiedGoodQty)} good units)`
    );
    pushLine(
        ENGINE_JOURNAL_LINE_DEFS.ABNORMAL_SPOILAGE_EXPENSE,
        abnormalCost,
        0,
        `Abnormal spoilage expensed for ${jobOrderNo} (${formatQty(costCard.spoilage.abnormalSpoilageQty)} units)`
    );
    pushLine(
        ENGINE_JOURNAL_LINE_DEFS.IDLE_CAPACITY_EXPENSE,
        idleCost,
        0,
        `Unabsorbed breakdown downtime for ${jobOrderNo} (${costCard.downtime.postedBreakdownMinutes} min)`
    );
    pushLine(
        ENGINE_JOURNAL_LINE_DEFS.WIP_MATERIALS,
        0,
        actMat,
        `Clear WIP direct materials for ${jobOrderNo}`
    );
    pushLine(
        ENGINE_JOURNAL_LINE_DEFS.WIP_LABOR,
        0,
        actLab,
        `Clear WIP direct labor for ${jobOrderNo}`
    );
    pushLine(
        ENGINE_JOURNAL_LINE_DEFS.WIP_OVERHEAD,
        0,
        actOvh,
        `Clear WIP manufacturing overhead for ${jobOrderNo}`
    );
    pushLine(
        ENGINE_JOURNAL_LINE_DEFS.OVERHEAD_UNABSORBED,
        0,
        idleCost,
        `Offset idle capacity downtime expense for ${jobOrderNo}`
    );

    return lines;
}

export function buildReversalJournalLines(
    originalLines: JournalLinePreview[],
    entryNo: string,
    reason: string
): JournalLinePreview[] {
    return originalLines.map((l, idx) => ({
        lineNo: idx + 1,
        lineCode: l.lineCode,
        costCategory: l.costCategory,
        accountId: l.accountId,
        glCode: l.glCode,
        accountLabel: l.accountLabel,
        debit: round2(l.credit),
        credit: round2(l.debit),
        remarks: `Reversal of ${entryNo}: ${reason}`,
    }));
}

export function sumJournalTotals(lines: JournalLinePreview[]): {
    totalDebit: number;
    totalCredit: number;
    isBalanced: boolean;
} {
    const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
    const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
    return {
        totalDebit,
        totalCredit,
        isBalanced: Math.abs(totalDebit - totalCredit) < 0.005,
    };
}

export function todayInZone(timeZone: string | null | undefined, date: Date = new Date()): string | null {
    if (!timeZone || typeof timeZone !== "string" || !timeZone.trim()) return null;
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
    try {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: timeZone.trim(),
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).formatToParts(date);
        let year = "";
        let month = "";
        let day = "";
        for (const p of parts) {
            if (p.type === "year") year = p.value;
            if (p.type === "month") month = p.value;
            if (p.type === "day") day = p.value;
        }
        return year && month && day ? `${year}-${month}-${day}` : null;
    } catch {
        return null;
    }
}

export function yymmInZone(timeZone: string | null | undefined, date: Date = new Date()): string | null {
    const ymd = todayInZone(timeZone, date);
    return ymd ? `${ymd.slice(2, 4)}${ymd.slice(5, 7)}` : null;
}
