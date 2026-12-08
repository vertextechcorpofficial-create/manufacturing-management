import type {
    ComboboxOption,
    CompareMode,
    KpiCardResult,
    KpiHealthSummary,
    KpiSectionError,
    KpiTrendPoint,
    PeriodPreset,
} from "@/modules/shared/kpi/types";

export type RndTabKey = "summary" | "qa" | "qc" | "trends" | "exceptions";

export interface RndKpiFilters {
    periodPreset: PeriodPreset;
    dateFrom: string;
    dateTo: string;
    compareMode: CompareMode;
    branchId: string;
    productId: string;
    supplierId: string;
}

export interface RndFilterCatalog {
    branches: ComboboxOption[];
    products: ComboboxOption[];
    suppliers: ComboboxOption[];
}

export interface RndGroupScore {
    group: string;
    achieved: number;
    warning: number;
    missed: number;
    notConfigured: number;
    noData: number;
    total: number;
}

export interface RndPassStageComparison {
    stage: string;
    passRatePct: number | null;
    passedCount: number;
    totalCount: number;
}

export interface RndDefectParetoItem {
    reason: string;
    occurrences: number;
    rejectedQty: number;
    cumulativePct: number;
}

export interface RndLabStatusSummary {
    dailyLabPending: number;
    dailyLabCompleted: number;
    finalMicroPending: number;
    finalMicroCompleted: number;
}

export interface RndExceptionRow {
    id: string;
    source: string;
    kpiCode: string;
    referenceNo: string;
    description: string;
    severity: "Critical" | "Warning" | "Info";
    occurredAt: string | null;
    status: string;
}

export interface RndScorecardRow {
    calculationKey: string;
    kpiCode: string;
    displayName: string;
    departmentGroup: string;
    actualValue: number | null;
    formattedActual: string;
    targetValue: number | null;
    formattedTarget: string;
    varianceValue: number | null;
    formattedVariance: string;
    previousValue: number | null;
    formattedPrevious: string;
    status: KpiCardResult["status"];
    statusLabel: string;
    ownerName: string;
    frequency: string;
    scopeNote: string;
}

export interface RndKpiPayload {
    section: RndTabKey;
    filters: RndKpiFilters;
    timeZone: string | null;
    dataFreshnessUtc: string;
    configError: string | null;
    sectionErrors: KpiSectionError[];
    motherKpi: KpiCardResult;
    healthSummary: KpiHealthSummary;
    groupScores: RndGroupScore[];
    cards: KpiCardResult[];
    qaCards: KpiCardResult[];
    qcCards: KpiCardResult[];
    fpbrTrend: KpiTrendPoint[];
    passStageComparison: RndPassStageComparison[];
    defectPareto: RndDefectParetoItem[];
    labStatusSummary: RndLabStatusSummary;
    exceptions: RndExceptionRow[];
    scorecardRows: RndScorecardRow[];
}
