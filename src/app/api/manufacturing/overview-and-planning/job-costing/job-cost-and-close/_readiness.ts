import type {
    CloseReadinessData,
    ClosureBlocker,
    MaterialReservationWipRow,
    ProgressStageSummary,
    ReadinessStatus,
} from "./_types";

const WIP_TOLERANCE = 0.000001;

function roundHalfUp2(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const sign = value < 0 ? -1 : 1;
    const abs = Math.abs(value);
    return sign * (Math.floor(abs * 100 + 0.5 + 1e-12) / 100);
}

export interface ReadinessEvaluationInput {
    status: string;
    targetQuantity: number;
    releasedUnits: number;
    committedYieldCount: number;
    hasManualFinalCheck?: boolean;
    pendingQaYieldCount: number;
    allocationsLookupFailed: boolean;
    unresolvedDispositionCount: number;
    wipRows: MaterialReservationWipRow[];
}

export function isReservationBalanced(
    issued: number,
    consumed: number,
    returned: number,
    remainingWip: number
): boolean {
    const diff = Math.abs(issued - (consumed + returned + remainingWip));
    return diff <= WIP_TOLERANCE;
}

export function evaluateCloseReadiness(
    input: ReadinessEvaluationInput
): CloseReadinessData {
    const blockers: ClosureBlocker[] = [];
    const normalizedStatus = input.status.trim();
    const isClosed = normalizedStatus === "Closed";
    const isEligibleStatus = normalizedStatus === "For Closing" || isClosed;

    if (!isEligibleStatus) {
        blockers.push({
            code: "INVALID_LIFECYCLE_STATUS",
            title: "Job Not Ready for Closing",
            message: `Current status is "${normalizedStatus}". Complete Production Inspection so the job order reaches "For Closing" before closure.`,
            remediation:
                "Complete Final Check in Production Inspection so the job order transitions to For Closing.",
        });
    }

    const hasManualFinalCheck = Boolean(input.hasManualFinalCheck);
    const hasCommittedYield = input.committedYieldCount > 0 || hasManualFinalCheck;
    if (!hasCommittedYield && !isClosed) {
        blockers.push({
            code: "QA_YIELD_REQUIRED",
            title: "Committed Production Yield or Manual Final Check Required",
            message:
                "No committed shift production yield or manual-quantity Final Check has been recorded for this job order.",
            remediation:
                "Log shift production yield in Shop Floor Execution or record a manual-quantity Final Check in Production Inspection.",
        });
    }

    const qaOutcomeComplete =
        hasCommittedYield && input.pendingQaYieldCount === 0;
    if (hasCommittedYield && input.pendingQaYieldCount > 0 && !isClosed) {
        blockers.push({
            code: "QA_OUTCOME_INCOMPLETE",
            title: "Production Inspection Final Check Incomplete",
            message: `${input.pendingQaYieldCount} committed shift output record(s) do not yet have a completed Final Check in Production Inspection.`,
            remediation:
                "Complete Final Check (Accept or Reject disposition) for every committed shift output in Production Inspection.",
        });
    }

    if (input.allocationsLookupFailed && !isClosed) {
        blockers.push({
            code: "YIELD_ALLOCATIONS_UNAVAILABLE",
            title: "Output Allocation Lookup Unavailable",
            message:
                "Unable to verify sales-order output allocations for this job order.",
            remediation:
                "Restore or retry the output allocation lookup before closing.",
        });
    }

    const dispositionsResolved = input.unresolvedDispositionCount === 0;
    if (!dispositionsResolved && !isClosed) {
        blockers.push({
            code: "QA_DISPOSITIONS_UNRESOLVED",
            title: "Open QA Hold / Rework Runs",
            message: `${input.unresolvedDispositionCount} Final Check inspection run(s) remain on Hold or Rework and re-inspect.`,
            remediation:
                "Re-inspect and resolve all Hold or Rework runs in Production Inspection before closing.",
        });
    }

    const unbalancedWip = input.wipRows.filter((row) => !row.isBalanced);
    const openWipRows = input.wipRows.filter(
        (row) => row.remainingWipQuantity > WIP_TOLERANCE
    );
    const wipResolved =
        unbalancedWip.length === 0 && openWipRows.length === 0;

    if (!wipResolved && !isClosed) {
        const totalOpenWip = roundHalfUp2(
            openWipRows.reduce((s, r) => s + r.remainingWipQuantity, 0)
        );
        blockers.push({
            code: "MATERIAL_WIP_UNRESOLVED",
            title: "Material WIP Unresolved",
            message:
                unbalancedWip.length > 0
                    ? `${unbalancedWip.length} material reservation(s) do not balance within ${WIP_TOLERANCE} units.`
                    : `${openWipRows.length} material reservation(s) still hold ${totalOpenWip} unit(s) in open WIP.`,
            remediation:
                "Reconcile issued, consumed, returned, and remaining quantities. Consume or return unused material to Main Store until remaining WIP is effectively zero.",
            canInlineReturn: openWipRows.length > 0,
        });
    }

    const readiness: ReadinessStatus = isClosed
        ? "Closed"
        : blockers.length === 0
          ? "Ready to close"
          : "Needs review";

    const shortfallUnits = roundHalfUp2(
        Math.max(0, input.targetQuantity - input.releasedUnits)
    );
    const isShortClose =
        !isClosed && readiness === "Ready to close" && shortfallUnits > 0;

    const gates = [
        {
            key: "lifecycle",
            label: "Lifecycle Stage",
            passed: isEligibleStatus,
            detail: isClosed
                ? "Job order is Closed."
                : isEligibleStatus
                  ? "Reached For Closing."
                  : `Currently ${normalizedStatus}.`,
        },
        {
            key: "yield",
            label: "Committed Yields",
            passed: hasCommittedYield || isClosed,
            detail:
                input.committedYieldCount > 0
                    ? `${input.committedYieldCount} committed yield record(s).`
                    : hasManualFinalCheck
                      ? "Verified via manual-quantity Final Check."
                      : "0 committed yield records.",
        },
        {
            key: "qa",
            label: "Production Inspection",
            passed: qaOutcomeComplete || isClosed,
            detail:
                qaOutcomeComplete || isClosed
                    ? "All Final Checks completed."
                    : input.pendingQaYieldCount > 0
                      ? `${input.pendingQaYieldCount} shift output(s) pending Final Check.`
                      : "Final Check not yet completed.",
        },
        {
            key: "allocations",
            label: "Output Allocations",
            passed: !input.allocationsLookupFailed || isClosed,
            detail: input.allocationsLookupFailed
                ? "Allocation lookup unavailable (503)."
                : "Output allocations verified.",
        },
        {
            key: "dispositions",
            label: "QA Hold / Rework",
            passed: dispositionsResolved || isClosed,
            detail: dispositionsResolved
                ? "No open Hold or Rework runs."
                : `${input.unresolvedDispositionCount} open Hold / Rework run(s).`,
        },
        {
            key: "wip",
            label: "Material WIP Reconciliation",
            passed: wipResolved || isClosed,
            detail: wipResolved
                ? "All live reservations balanced with zero remaining WIP."
                : `${openWipRows.length} open WIP line(s), ${unbalancedWip.length} unbalanced.`,
        },
    ];

    return {
        readiness,
        canClose: !isClosed && readiness === "Ready to close",
        isShortClose,
        shortfallUnits,
        gates,
        blockers,
        wipRows: input.wipRows,
    };
}

export function buildProgressStrip(params: {
    status: string;
    targetQuantity: number;
    releasedUnits: number;
    openWipQuantity: number;
    committedYieldCount: number;
    pendingQaYieldCount: number;
    isCostComplete: boolean;
    readiness: ReadinessStatus;
}): ProgressStageSummary[] {
    const isClosed = params.status === "Closed";
    const isDraft = params.status === "Draft";
    const isPicking =
        params.status === "For Picking" || params.status === "Picked";
    const isInProd = params.status === "In Production";
    const isQa =
        params.status === "Production Completed" ||
        params.status === "For QA and Reconciliation";
    const isForClosing = params.status === "For Closing";

    return [
        {
            key: "planning",
            label: "Planning",
            status: isDraft ? "active" : "completed",
            summary: `Target ${params.targetQuantity.toLocaleString()} units`,
        },
        {
            key: "allocation",
            label: "Material Allocation",
            status: isDraft
                ? "pending"
                : isPicking
                  ? "active"
                  : params.openWipQuantity > WIP_TOLERANCE && !isClosed
                    ? "blocked"
                    : "completed",
            summary:
                params.openWipQuantity > WIP_TOLERANCE
                    ? `${roundHalfUp2(params.openWipQuantity)} open WIP`
                    : "WIP reconciled",
        },
        {
            key: "shop_floor",
            label: "Shop Floor",
            status:
                isDraft || isPicking
                    ? "pending"
                    : isInProd
                      ? "active"
                      : "completed",
            summary: `${params.committedYieldCount} committed yield(s)`,
        },
        {
            key: "qa",
            label: "QA Inspection",
            status:
                isDraft || isPicking || isInProd
                    ? "pending"
                    : isClosed || (isForClosing && params.pendingQaYieldCount === 0)
                      ? "completed"
                      : params.pendingQaYieldCount > 0
                        ? "blocked"
                        : isQa
                          ? "active"
                          : "completed",
            summary: `${params.releasedUnits.toLocaleString()} good verified`,
        },
        {
            key: "costing",
            label: "Costing & Close",
            status: isClosed
                ? "completed"
                : params.readiness === "Ready to close"
                  ? "active"
                  : isForClosing
                    ? "blocked"
                    : "pending",
            summary: isClosed
                ? "Closed"
                : params.isCostComplete
                  ? params.readiness
                  : "Incomplete costing",
        },
    ];
}
