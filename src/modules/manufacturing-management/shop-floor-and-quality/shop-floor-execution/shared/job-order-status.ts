/**
 * Self-contained Job Order status contract for Shop Floor Execution.
 */
export const JOB_ORDER_STATUS = {
    DRAFT: "Draft",
    FOR_PICKING: "For Picking",
    PICKED: "Picked",
    IN_PRODUCTION: "In Production",
    PRODUCTION_COMPLETED: "Production Completed",
    FOR_QA_RECONCILIATION: "For QA and Reconciliation",
    FOR_CLOSING: "For Closing",

    // Historical aliases normalized to canonical values
    PLANNED: "Draft",
    PLANNING: "Draft",
    RELEASED: "For Picking",
    PROCEED: "For Picking",
    ONGOING: "In Production",
    IN_PROGRESS: "In Production",
    RESERVED: "Picked",
    ON_HOLD: "On Hold",
    QA_HOLD: "QA Hold",
    FINISHED: "Production Completed",
    COMPLETED: "For QA and Reconciliation",
    CLOSED: "Closed",
    CANCELLED: "Cancelled",
    SHORTAGE: "Draft",
} as const;

export type CanonicalJobOrderStatus = (typeof JOB_ORDER_STATUS)[keyof typeof JOB_ORDER_STATUS];

export const SHOP_FLOOR_QUEUE_STATUSES: CanonicalJobOrderStatus[] = [
    JOB_ORDER_STATUS.PICKED,
    JOB_ORDER_STATUS.IN_PRODUCTION,
    JOB_ORDER_STATUS.ON_HOLD,
    JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
    JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
    JOB_ORDER_STATUS.FOR_CLOSING,
    JOB_ORDER_STATUS.QA_HOLD,
    JOB_ORDER_STATUS.CLOSED,
    JOB_ORDER_STATUS.CANCELLED,
];

export const SHOP_FLOOR_QUEUE_STATUS_VALUES = [
    ...SHOP_FLOOR_QUEUE_STATUSES,
    "Reserved",
    "Ongoing",
    "In Progress",
    "Finished",
    "Completed",
    "Canceled",
] as const;

const STATUS_BY_KEY = new Map<string, CanonicalJobOrderStatus>([
    ["draft", JOB_ORDER_STATUS.DRAFT],
    ["planned", JOB_ORDER_STATUS.DRAFT],
    ["planning", JOB_ORDER_STATUS.DRAFT],
    ["shortage", JOB_ORDER_STATUS.DRAFT],
    ["for picking", JOB_ORDER_STATUS.FOR_PICKING],
    ["released", JOB_ORDER_STATUS.FOR_PICKING],
    ["proceed", JOB_ORDER_STATUS.FOR_PICKING],
    ["picked", JOB_ORDER_STATUS.PICKED],
    ["reserved", JOB_ORDER_STATUS.PICKED],
    ["in production", JOB_ORDER_STATUS.IN_PRODUCTION],
    ["ongoing", JOB_ORDER_STATUS.IN_PRODUCTION],
    ["in progress", JOB_ORDER_STATUS.IN_PRODUCTION],
    ["on hold", JOB_ORDER_STATUS.ON_HOLD],
    ["qa hold", JOB_ORDER_STATUS.QA_HOLD],
    ["production completed", JOB_ORDER_STATUS.PRODUCTION_COMPLETED],
    ["finished", JOB_ORDER_STATUS.PRODUCTION_COMPLETED],
    ["for qa and reconciliation", JOB_ORDER_STATUS.FOR_QA_RECONCILIATION],
    ["completed", JOB_ORDER_STATUS.FOR_QA_RECONCILIATION],
    ["for closing", JOB_ORDER_STATUS.FOR_CLOSING],
    ["closed", JOB_ORDER_STATUS.CLOSED],
    ["cancelled", JOB_ORDER_STATUS.CANCELLED],
    ["canceled", JOB_ORDER_STATUS.CANCELLED],
]);

function statusKey(value: unknown): string {
    return String(value ?? "")
        .trim()
        .replace(/[\\_-]+/g, " ")
        .replace(/\s+/g, " ")
        .toLowerCase();
}

export function normalizeJobOrderStatus(value: unknown): CanonicalJobOrderStatus | null {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    return STATUS_BY_KEY.get(statusKey(value)) || null;
}

export function isJobOrderStatus(
    value: unknown,
    ...expected: CanonicalJobOrderStatus[]
): boolean {
    const normalized = normalizeJobOrderStatus(value);
    return normalized !== null && expected.includes(normalized);
}

export function canChangeJobOrderOperatorRoster(value: unknown): boolean {
    return isJobOrderStatus(
        value,
        JOB_ORDER_STATUS.FOR_PICKING,
        JOB_ORDER_STATUS.PICKED,
        JOB_ORDER_STATUS.IN_PRODUCTION
    );
}

export function isTerminalJobOrderStatus(value: unknown): boolean {
    return isJobOrderStatus(value, JOB_ORDER_STATUS.CLOSED, JOB_ORDER_STATUS.CANCELLED);
}

export function isCancelledJobOrderStatus(value: unknown): boolean {
    return isJobOrderStatus(value, JOB_ORDER_STATUS.CANCELLED);
}

export const CANCELLABLE_JOB_ORDER_STATUSES: CanonicalJobOrderStatus[] = [
    JOB_ORDER_STATUS.DRAFT,
    JOB_ORDER_STATUS.FOR_PICKING,
    JOB_ORDER_STATUS.PICKED,
];

export function isCancellableJobOrderStatus(value: unknown): boolean {
    return isJobOrderStatus(value, ...CANCELLABLE_JOB_ORDER_STATUSES);
}

export function displayJobOrderStatus(value: unknown): string {
    return normalizeJobOrderStatus(value) || String(value ?? "-");
}

export function jobOrderStatusDescription(value: unknown): string {
    const normalized = normalizeJobOrderStatus(value);
    switch (normalized) {
        case JOB_ORDER_STATUS.DRAFT:
            return "Planned order not yet released for material picking.";
        case JOB_ORDER_STATUS.FOR_PICKING:
            return "Released for warehouse picking and floor staging.";
        case JOB_ORDER_STATUS.PICKED:
            return "Materials staged on the floor; ready to assign crew and start production.";
        case JOB_ORDER_STATUS.IN_PRODUCTION:
            return "Actively running on the shop floor.";
        case JOB_ORDER_STATUS.ON_HOLD:
            return "Paused due to a floor issue or machine breakdown.";
        case JOB_ORDER_STATUS.QA_HOLD:
            return "Held by Quality Assurance pending review.";
        case JOB_ORDER_STATUS.PRODUCTION_COMPLETED:
            return "Floor steps finished; pending handoff to QA inspection.";
        case JOB_ORDER_STATUS.FOR_QA_RECONCILIATION:
            return "Awaiting Quality Assurance final checks and reconciliation.";
        case JOB_ORDER_STATUS.FOR_CLOSING:
            return "QA checks passed; ready for warehouse receipt and closing.";
        case JOB_ORDER_STATUS.CLOSED:
            return "Finished goods received and order closed.";
        case JOB_ORDER_STATUS.CANCELLED:
            return "Order cancelled or terminated.";
        default:
            return "Current production order status.";
    }
}
