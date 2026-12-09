import type {
    ComboboxOption,
    CompareMode,
    KpiCardResult,
    KpiHealthSummary,
    KpiSectionError,
    KpiTrendPoint,
    PeriodPreset,
} from "@/modules/shared/kpi/types";

export type ManufacturingTabKey =
    | "summary"
    | "production"
    | "engineering"
    | "admin"
    | "warehouse"
    | "trends"
    | "exceptions";

export type PppaCohortScope = "completed" | "all_active";

export interface ManufacturingKpiFilters {
    periodPreset: PeriodPreset;
    dateFrom: string;
    dateTo: string;
    compareMode: CompareMode;
    branchId: string;
    productionLineId: string;
    workCenterId: string;
    productId: string;
    shift: string;
    pppaScope: PppaCohortScope;
}

export interface ManufacturingFilterCatalog {
    branches: ComboboxOption[];
    productionLines: ComboboxOption[];
    workCenters: ComboboxOption[];
    products: ComboboxOption[];
    shifts: ComboboxOption[];
}

export interface ManufacturingDepartmentScore {
    department: string;
    achieved: number;
    warning: number;
    missed: number;
    notConfigured: number;
    noData: number;
    total: number;
}

export interface ManufacturingParetoItem {
    category: string;
    count: number;
    hoursOrQty: number;
    cumulativePct: number;
}

export interface ManufacturingOutputComparisonPoint {
    label: string;
    plannedQty: number;
    goodQty: number;
    rejectedQty: number;
}

export interface ManufacturingExceptionRow {
    id: string;
    category: string;
    kpiCode: string;
    referenceNo: string;
    description: string;
    severity: "Critical" | "Warning" | "Info";
    occurredAt: string | null;
    status: string;
}

export interface ManufacturingScorecardRow {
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

export interface ManufacturingKpiPayload {
    section: ManufacturingTabKey;
    filters: ManufacturingKpiFilters;
    timeZone: string | null;
    dataFreshnessUtc: string;
    configError: string | null;
    sectionErrors: KpiSectionError[];
    motherKpi: KpiCardResult;
    healthSummary: KpiHealthSummary;
    departmentScores: ManufacturingDepartmentScore[];
    cards: KpiCardResult[];
    productionCards: KpiCardResult[];
    engineeringCards: KpiCardResult[];
    adminCards: KpiCardResult[];
    warehouseCards: KpiCardResult[];
    pppaTrend: KpiTrendPoint[];
    outputComparison: ManufacturingOutputComparisonPoint[];
    downtimePareto: ManufacturingParetoItem[];
    rejectionPareto: ManufacturingParetoItem[];
    exceptions: ManufacturingExceptionRow[];
    scorecardRows: ManufacturingScorecardRow[];
}
