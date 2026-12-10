import type {
    BatchProfitabilityData,
    BatchProfitabilityRow,
    CostElementLine,
    DowntimeReview,
    JobCostCardData,
    SpoilageReview,
} from "./_types";

export const WIP_TOLERANCE = 0.000001;
export const NORMAL_LOSS_ALLOWANCE_PCT = 3;

/**
 * Half-up rounding to 2 decimal places (per Job Cost & Close Technical Specification).
 */
export function roundHalfUp2(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const sign = value < 0 ? -1 : 1;
    const abs = Math.abs(value);
    const scaled = Math.floor(abs * 100 + 0.5 + 1e-12) / 100;
    return sign * scaled;
}

export function computeVariance(
    standardCost: number | null,
    actualCost: number | null
): { variance: number | null; variancePct: number | null } {
    if (standardCost === null || actualCost === null) {
        return { variance: null, variancePct: null };
    }
    const variance = roundHalfUp2(actualCost - standardCost);
    const variancePct =
        standardCost !== 0
            ? roundHalfUp2((variance / standardCost) * 100)
            : null;
    return { variance, variancePct };
}

export function computeSpoilageReview(
    producedUnits: number,
    rejectedUnits: number,
    normalLossPct: number = NORMAL_LOSS_ALLOWANCE_PCT
): SpoilageReview {
    const safeProduced = Math.max(0, producedUnits);
    const safeRejected = Math.max(0, rejectedUnits);
    const allowance = roundHalfUp2((safeProduced * normalLossPct) / 100);
    const abnormal = roundHalfUp2(Math.max(0, safeRejected - allowance));
    return {
        producedUnits: safeProduced,
        rejectedUnits: safeRejected,
        normalLossAllowancePct: normalLossPct,
        normalLossAllowanceUnits: allowance,
        abnormalSpoilageUnits: abnormal,
        note: "Review figure only (3% normal-loss allowance); no accounting journal is posted.",
    };
}

export function computeDowntimeReview(
    postedBreakdownMinutes: number,
    stationHourlyRate: number | null,
    incidentsCount: number
): DowntimeReview {
    const safeMinutes = Math.max(0, postedBreakdownMinutes);
    const expense =
        stationHourlyRate !== null && Number.isFinite(stationHourlyRate)
            ? roundHalfUp2((safeMinutes / 60) * stationHourlyRate)
            : null;
    return {
        postedBreakdownMinutes: roundHalfUp2(safeMinutes),
        stationHourlyRate:
            stationHourlyRate !== null ? roundHalfUp2(stationHourlyRate) : null,
        estimatedIdleCapacityExpense: expense,
        incidentsCount,
        note: "Estimated idle capacity expense (posted breakdown minutes ÷ 60 × station hourly rate); review figure only.",
    };
}

export interface CostCardInputs {
    targetQuantity: number;
    producedUnits: number;
    releasedUnits: number;
    rejectedUnits: number;
    openWipQuantity: number;
    materialsStandardUnitCost: number | null;
    materialsActualCost: number | null;
    materialsMissingInputs: string[];
    laborStandardUnitCost: number | null;
    laborActualCost: number | null;
    laborMissingInputs: string[];
    overheadStandardUnitCost: number | null;
    overheadActualCost: number | null;
    overheadMissingInputs: string[];
    postedBreakdownMinutes: number;
    stationHourlyRate: number | null;
    downtimeIncidentsCount: number;
}

export function buildJobCostCard(input: CostCardInputs): JobCostCardData {
    const goodUnits = Math.max(0, input.releasedUnits);

    const buildElement = (
        element: CostElementLine["element"],
        standardBasis: string,
        actualBasis: string,
        stdUnitCost: number | null,
        actualCost: number | null,
        missingInputs: string[]
    ): CostElementLine => {
        const standardCost =
            stdUnitCost !== null ? roundHalfUp2(stdUnitCost * goodUnits) : null;
        const roundedActual =
            actualCost !== null && missingInputs.length === 0
                ? roundHalfUp2(actualCost)
                : null;
        const isComplete =
            missingInputs.length === 0 &&
            standardCost !== null &&
            roundedActual !== null;
        const { variance, variancePct } = isComplete
            ? computeVariance(standardCost, roundedActual)
            : { variance: null, variancePct: null };

        return {
            element,
            standardBasis,
            actualBasis,
            standardCost,
            actualCost: roundedActual,
            variance,
            variancePct,
            isComplete,
            missingInputs,
        };
    };

    const elements: CostElementLine[] = [
        buildElement(
            "Direct Materials",
            "Recipe-version BOM quantities, wastage factors, and standard unit costs",
            "Quantity consumed × inventory-lot unit cost",
            input.materialsStandardUnitCost,
            input.materialsActualCost,
            input.materialsMissingInputs
        ),
        buildElement(
            "Direct Labor",
            "Recipe staffing, planned hours, labor rates, and statutory costs",
            "Logged operator hours × hourly rate",
            input.laborStandardUnitCost,
            input.laborActualCost,
            input.laborMissingInputs
        ),
        buildElement(
            "Manufacturing Overhead",
            "Recipe overhead and planned routing time at work-center rates",
            "Actual setup and run hours × work-center overhead rate",
            input.overheadStandardUnitCost,
            input.overheadActualCost,
            input.overheadMissingInputs
        ),
    ];

    const missingInputs = elements.flatMap((e) => e.missingInputs);
    const isCostComplete = elements.every((e) => e.isComplete);

    const totalStandardCost = elements.every((e) => e.standardCost !== null)
        ? roundHalfUp2(
              elements.reduce((sum, e) => sum + (e.standardCost ?? 0), 0)
          )
        : null;

    const totalActualCost = isCostComplete
        ? roundHalfUp2(
              elements.reduce((sum, e) => sum + (e.actualCost ?? 0), 0)
          )
        : null;

    const { variance: totalVariance, variancePct: totalVariancePct } =
        isCostComplete
            ? computeVariance(totalStandardCost, totalActualCost)
            : { variance: null, variancePct: null };

    const actualCostPerGoodUnit =
        isCostComplete && totalActualCost !== null && goodUnits > 0
            ? roundHalfUp2(totalActualCost / goodUnits)
            : null;

    return {
        targetQuantity: input.targetQuantity,
        producedUnits: input.producedUnits,
        releasedUnits: goodUnits,
        rejectedUnits: input.rejectedUnits,
        openWipQuantity: roundHalfUp2(input.openWipQuantity),
        actualCostPerGoodUnit,
        totalStandardCost,
        totalActualCost,
        totalVariance,
        totalVariancePct,
        isCostComplete,
        missingInputs,
        elements,
        spoilage: computeSpoilageReview(input.producedUnits, input.rejectedUnits),
        downtime: computeDowntimeReview(
            input.postedBreakdownMinutes,
            input.stationHourlyRate,
            input.downtimeIncidentsCount
        ),
    };
}

export interface ProfitabilityAllocationInput {
    salesOrderId: number;
    salesOrderNo: string;
    salesOrderDetailId: number;
    allocatedUnits: number;
    unitSellingPrice: number;
}

export function buildBatchProfitability(
    acceptedOutputUnits: number,
    rejectedUnits: number,
    batchCogs: number | null,
    isCostComplete: boolean,
    allocationsInput: ProfitabilityAllocationInput[]
): BatchProfitabilityData {
    const safeAccepted = Math.max(0, acceptedOutputUnits);
    const safeRejected = Math.max(0, rejectedUnits);

    let remainingAccepted = safeAccepted;
    const allocations: BatchProfitabilityRow[] = allocationsInput.map((row) => {
        const cappedUnits = Math.max(
            0,
            Math.min(row.allocatedUnits, remainingAccepted)
        );
        remainingAccepted = Math.max(0, remainingAccepted - cappedUnits);

        const allocatedNetRevenue = roundHalfUp2(
            cappedUnits * row.unitSellingPrice
        );
        const allocatedCogs =
            isCostComplete && batchCogs !== null && safeAccepted > 0
                ? roundHalfUp2((batchCogs * cappedUnits) / safeAccepted)
                : null;
        const grossMargin =
            allocatedCogs !== null
                ? roundHalfUp2(allocatedNetRevenue - allocatedCogs)
                : null;

        return {
            salesOrderId: row.salesOrderId,
            salesOrderNo: row.salesOrderNo,
            salesOrderDetailId: row.salesOrderDetailId,
            allocatedUnits: cappedUnits,
            unitSellingPrice: roundHalfUp2(row.unitSellingPrice),
            allocatedNetRevenue,
            allocatedCogs,
            grossMargin,
        };
    });

    const allocatedUnits = allocations.reduce(
        (sum, r) => sum + r.allocatedUnits,
        0
    );
    const unallocatedUnits = Math.max(0, safeAccepted - allocatedUnits);
    const allocatedNetSalesRevenue = roundHalfUp2(
        allocations.reduce((sum, r) => sum + r.allocatedNetRevenue, 0)
    );

    const allocatedCogs =
        isCostComplete && batchCogs !== null && safeAccepted > 0
            ? roundHalfUp2((batchCogs * allocatedUnits) / safeAccepted)
            : null;
    const unallocatedCogs =
        isCostComplete && batchCogs !== null && allocatedCogs !== null
            ? roundHalfUp2(Math.max(0, batchCogs - allocatedCogs))
            : null;
    const grossMargin =
        allocatedCogs !== null
            ? roundHalfUp2(allocatedNetSalesRevenue - allocatedCogs)
            : null;
    const grossMarginPct =
        grossMargin !== null && allocatedNetSalesRevenue > 0
            ? roundHalfUp2((grossMargin / allocatedNetSalesRevenue) * 100)
            : null;

    return {
        acceptedOutputUnits: safeAccepted,
        rejectedUnits: safeRejected,
        allocatedUnits,
        unallocatedUnits,
        batchCogs: isCostComplete && batchCogs !== null ? roundHalfUp2(batchCogs) : null,
        allocatedCogs,
        unallocatedCogs,
        allocatedNetSalesRevenue,
        grossMargin,
        grossMarginPct,
        isCostComplete,
        allocations,
    };
}
