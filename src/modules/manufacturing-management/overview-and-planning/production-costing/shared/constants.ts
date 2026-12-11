export const PRODUCTION_COSTING_BASE_ROUTE =
    "/mm/overview-and-planning/production-costing";

export const JOB_CLOSE_OUT_ROUTE = `${PRODUCTION_COSTING_BASE_ROUTE}/job-close-out`;
export const COSTING_JOURNAL_ROUTE = `${PRODUCTION_COSTING_BASE_ROUTE}/costing-journal`;
export const CLOSE_OUT_HISTORY_ROUTE = `${PRODUCTION_COSTING_BASE_ROUTE}/close-out-history`;
export const PRODUCTION_INSPECTION_ROUTE =
    "/mm/shop-floor-and-quality/production-inspection";

export const PRODUCTION_COSTING_API_BASE =
    "/api/manufacturing/overview-and-planning/production-costing";

export const JOB_CLOSE_OUT_API = `${PRODUCTION_COSTING_API_BASE}/job-close-out`;
export const COSTING_JOURNAL_API = `${PRODUCTION_COSTING_API_BASE}/costing-journal`;
export const CLOSE_OUT_HISTORY_API = `${PRODUCTION_COSTING_API_BASE}/close-out-history`;

export const FOR_CLOSING_STATUS = "For Closing";
export const CLOSED_STATUS = "Closed";
export const IN_PRODUCTION_STATUS = "In Production";
export const FOR_QA_STATUS = "For QA and Reconciliation";

export const ALL_JOB_ORDER_STATUSES = [
    "Draft",
    "For Picking",
    "Picked",
    "In Production",
    "On Hold",
    "QA Hold",
    "Production Completed",
    "For QA and Reconciliation",
    "For Closing",
    "Closed",
    "Cancelled",
] as const;

export const JOURNAL_SETTING_CODE = "JOB_CLOSE";

export const JOURNAL_LINE_DEFS = {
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

export const DEFAULT_PAGE_SIZE = 10;
export const PAGE_SIZE_OPTIONS = [10, 25, 50] as const;
export const MIN_REVERSAL_REASON_LENGTH = 10;
