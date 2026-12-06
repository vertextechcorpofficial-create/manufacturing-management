export {
    ELIGIBLE_PRODUCT_TYPE_IDS,
    PACKAGING_PRODUCT_TYPE_ID,
    RAW_MATERIAL_PRODUCT_TYPE_ID,
    SHEET_STATUSES,
    type ComponentAnalysisPayload,
    type ComponentAnalysisRow,
    type CurrencyOption,
    type ExcludedSummary,
    type ExclusionReasonCode,
    type ExclusionRecordRow,
    type FilterOptionsPayload,
    type ItemMedianRow,
    type ItemMediansPayload,
    type ItemTrendPoint,
    type KpiSummary,
    type LiveForexCurrencyMeta,
    type LiveForexPayload,
    type PreviewItemPayload,
    type RegisterAttachmentLine,
    type RegisterAuditJournalLine,
    type RegisterAuditPayload,
    type RegisterAuditValuationRow,
    type RegisterComputationMetadata,
    type RegisterDetailPayload,
    type RegisterExclusionHistoryRow,
    type RegisterExpenseLine,
    type RegisterPoApprovalHistoryRow,
    type RegisterRow,
    type RegisterSampleLine,
    type SheetAction,
    type SheetAttachmentItem,
    type SheetDetailItem,
    type SheetDetailPayload,
    type SheetHistoryItem,
    type SheetPreviewPayload,
    type SheetStatus,
    type SheetSummaryRow,
} from "@/app/api/manufacturing/financials-and-costing/raw-materials-landed-cost/_types";

export type ModuleTabKey = "register" | "items" | "sheets" | "reports";

export interface ComboboxOption {
    value: string;
    label: string;
    hint?: string;
}
