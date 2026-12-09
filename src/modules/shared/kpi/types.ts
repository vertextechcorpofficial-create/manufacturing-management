export type KpiDashboardType = "MANUFACTURING" | "RND";

export type KpiDirection = "HIGHER_IS_BETTER" | "LOWER_IS_BETTER" | "EXACT";

export type KpiTargetType =
    | "NUMERIC_MIN"
    | "NUMERIC_MAX"
    | "COMPLIANCE_100"
    | "BASELINE"
    | "STANDARD"
    | "IMPROVE"
    | "DECREASE";

export type KpiDefinitionStatus = "DRAFT" | "ACTIVE" | "ARCHIVED";

export type KpiTargetVersionStatus =
    | "DRAFT"
    | "FOR_APPROVAL"
    | "APPROVED"
    | "REJECTED"
    | "SUPERSEDED";

export type KpiCardStatus =
    | "achieved"
    | "warning"
    | "missed"
    | "no_data"
    | "not_configured"
    | "provisional";

export type KpiFilterDimension =
    | "dateRange"
    | "branch"
    | "productionLine"
    | "workCenter"
    | "product"
    | "shift"
    | "supplier"
    | "officer";

export type PeriodPreset =
    | "daily"
    | "weekly"
    | "monthly"
    | "quarterly"
    | "ytd"
    | "custom";

export type CompareMode = "previous_period" | "baseline" | "none";

export interface KpiRegistryEntry {
    calculationKey: string;
    defaultCode: string;
    defaultName: string;
    dashboardType: KpiDashboardType;
    departmentGroup: string;
    sectionKey: string;
    isMotherKpi: boolean;
    unit: string;
    direction: KpiDirection;
    targetType: KpiTargetType;
    decimalPlaces: number;
    defaultFrequency: string;
    formulaDisplay: string;
    sourceMappingLabel: string;
    applicableFilters: readonly KpiFilterDimension[];
    requiresSlaHours?: boolean;
    requiresPerDocSla?: boolean;
    requiresRecurrenceRule?: boolean;
    displayOrder: number;
}

export interface KpiPostingSlaParameters {
    stock_adjustment_sla_hours?: number | null;
    lot_transfer_sla_hours?: number | null;
    physical_inventory_sla_hours?: number | null;
}

export interface KpiParametersJson extends KpiPostingSlaParameters {
    min_recurrence_count?: number | null;
}

export interface KpiDefinitionRecord {
    kpiId: number;
    kpiCode: string;
    fullName: string | null;
    calculationKey: string;
    frequency: string | null;
    ownerUserId: number | null;
    ownerName: string | null;
    stewardUserId: number | null;
    stewardName: string | null;
    displayOrder: number;
    status: KpiDefinitionStatus;
    createdAt: string;
    createdBy: number | null;
    updatedAt: string | null;
    updatedBy: number | null;
    deletedAt: string | null;
    deletedBy: number | null;
}

export interface KpiTargetVersionRecord {
    versionId: number;
    kpiId: number;
    versionNo: number;
    status: KpiTargetVersionStatus;
    targetValue: number | null;
    warningThreshold: number | null;
    criticalThreshold: number | null;
    baselineValue: number | null;
    slaHours: number | null;
    parametersJson: KpiParametersJson | null;
    effectiveFrom: string; // YYYY-MM-DD
    derivedEffectiveTo: string | null; // YYYY-MM-DD (implicit: next approved effectiveFrom - 1 day)
    supersedesVersionId: number | null;
    isBackdatedOverride: boolean;
    backdateJustification: string | null;
    changeReason: string;
    requestedBy: number | null;
    requestedByName: string | null;
    approvedBy: number | null;
    approvedByName: string | null;
    approvedAt: string | null;
    rejectedBy: number | null;
    rejectedByName: string | null;
    rejectedAt: string | null;
    rejectionReason: string | null;
    createdAt: string;
    createdBy: number | null;
    updatedAt: string | null;
    updatedBy: number | null;
}

export interface KpiAuditLogRecord {
    auditId: number;
    kpiId: number | null;
    kpiCode: string | null;
    versionId: number | null;
    action: string;
    oldPayloadJson: Record<string, unknown> | null;
    newPayloadJson: Record<string, unknown> | null;
    remarks: string | null;
    performedBy: number | null;
    performedByName: string | null;
    performedAt: string;
}

export interface KpiSubMetric {
    label: string;
    value: number | null;
    formattedValue: string;
    note?: string;
}

export interface KpiCardResult {
    calculationKey: string;
    kpiId: number | null;
    kpiCode: string;
    displayName: string;
    fullName: string | null;
    dashboardType: KpiDashboardType;
    departmentGroup: string;
    sectionKey: string;
    isMotherKpi: boolean;
    unit: string;
    direction: KpiDirection;
    targetType: KpiTargetType;
    decimalPlaces: number;
    formulaDisplay: string;
    sourceMappingLabel: string;
    ownerName: string | null;
    frequency: string;
    actualValue: number | null;
    formattedActual: string;
    numerator: number | null;
    denominator: number | null;
    numeratorLabel: string | null;
    denominatorLabel: string | null;
    targetValue: number | null;
    formattedTarget: string;
    warningThreshold: number | null;
    criticalThreshold: number | null;
    baselineValue: number | null;
    slaHours: number | null;
    targetVersionNo: number | null;
    targetEffectiveFrom: string | null;
    varianceValue: number | null;
    formattedVariance: string;
    previousValue: number | null;
    formattedPrevious: string;
    trendDelta: number | null;
    trendDirection: "up" | "down" | "flat" | "none";
    trendIsFavorable: boolean | null;
    status: KpiCardStatus;
    statusLabel: string;
    applicableFilters: readonly KpiFilterDimension[];
    ignoredActiveFilters: readonly KpiFilterDimension[];
    scopeNote: string | null;
    subMetrics?: KpiSubMetric[];
    dataError: string | null;
    dataFreshnessUtc: string;
    exclusionsCount?: number;
}

export interface KpiTrendPoint {
    bucketKey: string;
    label: string;
    bucketEndDate: string; // YYYY-MM-DD
    actual: number | null;
    target: number | null;
    warning: number | null;
    baseline: number | null;
    numerator?: number | null;
    denominator?: number | null;
}

export interface KpiSectionError {
    section: string;
    collection: string;
    message: string;
}

export interface KpiDrilldownColumn {
    key: string;
    label: string;
    type: "text" | "number" | "percent" | "currency" | "datetime" | "date" | "status";
}

export interface KpiDrilldownPayload {
    kpi: KpiCardResult;
    exclusions: Array<{ reason: string; count: number }>;
    trend: KpiTrendPoint[];
    breakdownTitle: string;
    breakdown: Array<{
        label: string;
        actual: number | null;
        formattedActual: string;
        numerator: number | null;
        denominator: number | null;
        secondaryValue?: number | null;
        secondaryLabel?: string;
    }>;
    columns: KpiDrilldownColumn[];
    rows: Array<Record<string, string | number | boolean | null>>;
    dataFreshnessUtc: string;
    timeZone: string | null;
}

export interface KpiHealthSummary {
    totalKpis: number;
    achieved: number;
    warning: number;
    missed: number;
    notConfigured: number;
    noData: number;
}

export interface ComboboxOption {
    value: string;
    label: string;
    subtitle?: string;
}
