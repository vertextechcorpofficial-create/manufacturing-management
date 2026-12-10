export const PRODUCTION_INSPECTION_ROUTE =
    "/mm/shop-floor-and-quality/production-inspection";

export const PRODUCTION_INSPECTION_API_BASE =
    "/api/manufacturing/shop-floor-and-quality/production-inspection";

export const QA_TEMPLATE_CREATION_ROUTE =
    "/mm/shop-floor-and-quality/qa-template/qa-template-creation";

/**
 * Job order statuses owned/referenced by Production Inspection.
 * Kept isolated inside this module per workspace module-isolation rules.
 */
export const IN_PRODUCTION_JOB_ORDER_STATUS = "In Production";
export const PRODUCTION_COMPLETED_JOB_ORDER_STATUS = "Production Completed";
export const ACTIVE_QA_JOB_ORDER_STATUS = "For QA and Reconciliation";
export const POST_INSPECTION_JOB_ORDER_STATUS = "For Closing";
export const CLOSED_JOB_ORDER_STATUS = "Closed";

export const INSPECTABLE_JOB_ORDER_STATUSES = [
    IN_PRODUCTION_JOB_ORDER_STATUS,
    PRODUCTION_COMPLETED_JOB_ORDER_STATUS,
    ACTIVE_QA_JOB_ORDER_STATUS,
] as const;

export function isInspectableJobOrderStatus(status: string | null | undefined): boolean {
    if (!status) return false;
    return (INSPECTABLE_JOB_ORDER_STATUSES as readonly string[]).includes(status);
}

export const PRODUCTION_STAGE_CODES = ["ini", "ipqc", "fqc"] as const;
export type ProductionStageCode = (typeof PRODUCTION_STAGE_CODES)[number];

export interface StageDefinition {
    code: ProductionStageCode;
    stepNumber: number;
    title: string;
    shortLabel: string;
    description: string;
    recommendedFirst?: boolean;
}

export const PRODUCTION_STAGES: readonly StageDefinition[] = [
    {
        code: "ini",
        stepNumber: 1,
        title: "Initial Check",
        shortLabel: "Initial",
        description:
            "First pieces after set-up or shift change. Recommended before patrol and final checks.",
        recommendedFirst: true,
    },
    {
        code: "ipqc",
        stepNumber: 2,
        title: "In-Process Check",
        shortLabel: "In-Process",
        description:
            "Patrol checks taken during the production run at set intervals.",
    },
    {
        code: "fqc",
        stepNumber: 3,
        title: "Final Check",
        shortLabel: "Final",
        description:
            "Lot-level verification recording good and bad quantities per shift output.",
    },
] as const;

export const STAGE_LABEL_MAP: Record<ProductionStageCode, string> = {
    ini: "Initial Check",
    ipqc: "In-Process Check",
    fqc: "Final Check",
};

export const SHIFT_OPTIONS = [
    "Shift 1 (06:00 - 14:00)",
    "Shift 2 (14:00 - 22:00)",
    "Shift 3 (22:00 - 06:00)",
    "Day Shift",
    "Night Shift",
] as const;

export const DISPOSITION_OPTIONS = [
    "Accept",
    "Reject",
    "Hold",
    "Rework and re-inspect",
] as const;
export type InspectionDisposition = (typeof DISPOSITION_OPTIONS)[number];

export const DEVIATION_REASON_OPTIONS = [
    "Destructive test: limited units",
    "Not enough units available",
    "Customer-approved reduced sampling",
    "Other (explain in notes)",
] as const;

export const QUEUE_STATUS_VIEWS = [
    { value: "active", label: "Active Production & QA" },
    { value: "for_closing", label: "For Closing (Read-Only)" },
    { value: "closed", label: "Closed (Read-Only)" },
] as const;
export type QueueStatusView = (typeof QUEUE_STATUS_VIEWS)[number]["value"];

export const DEFAULT_PAGE_SIZE = 10;
export const PAGE_SIZE_OPTIONS = [10, 25, 50] as const;
