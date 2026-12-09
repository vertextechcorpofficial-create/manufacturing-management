import type {
    CompareMode,
    KpiCardResult,
    KpiCardStatus,
    KpiDefinitionRecord,
    KpiDirection,
    KpiFilterDimension,
    KpiHealthSummary,
    KpiRegistryEntry,
    KpiSubMetric,
    KpiTargetVersionRecord,
    KpiTrendPoint,
} from "../types";
import { addDaysYmd } from "./datetime-window";

/**
 * Attaches implicit derivedEffectiveTo to APPROVED versions without mutating DB rows:
 * Each approved version's window ends at (next approved effectiveFrom - 1 day).
 */
export function attachDerivedEffectiveEndDates(
    versions: readonly KpiTargetVersionRecord[]
): KpiTargetVersionRecord[] {
    const approvedByKpi = new Map<number, KpiTargetVersionRecord[]>();
    for (const v of versions) {
        if (v.status !== "APPROVED") continue;
        const list = approvedByKpi.get(v.kpiId) ?? [];
        list.push(v);
        approvedByKpi.set(v.kpiId, list);
    }

    const derivedEndByVersionId = new Map<number, string | null>();
    for (const list of approvedByKpi.values()) {
        const sorted = [...list].sort((a, b) =>
            a.effectiveFrom === b.effectiveFrom
                ? a.versionNo - b.versionNo
                : a.effectiveFrom.localeCompare(b.effectiveFrom)
        );
        for (let i = 0; i < sorted.length; i += 1) {
            const next = sorted[i + 1];
            derivedEndByVersionId.set(
                sorted[i].versionId,
                next ? addDaysYmd(next.effectiveFrom, -1) : null
            );
        }
    }

    return versions.map((v) => ({
        ...v,
        derivedEffectiveTo:
            v.status === "APPROVED" ? (derivedEndByVersionId.get(v.versionId) ?? null) : null,
    }));
}

/**
 * Resolves the single authoritative APPROVED target version effective on `asOfDate` (YYYY-MM-DD).
 * Picks the latest APPROVED version whose effectiveFrom <= asOfDate.
 * Never returns DRAFT, FOR_APPROVAL, REJECTED, or SUPERSEDED rows.
 */
export function resolveApprovedTargetAsOf(
    versions: readonly KpiTargetVersionRecord[],
    asOfDate: string
): KpiTargetVersionRecord | null {
    const eligible = versions
        .filter((v) => v.status === "APPROVED" && v.effectiveFrom <= asOfDate)
        .sort((a, b) => {
            const cmp = b.effectiveFrom.localeCompare(a.effectiveFrom);
            return cmp !== 0 ? cmp : b.versionNo - a.versionNo;
        });
    return eligible[0] ?? null;
}

export function formatMetricValue(
    value: number | null | undefined,
    unit: string,
    decimalPlaces: number
): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "-";
    const fixed = Number(value.toFixed(decimalPlaces));
    const formattedNum = fixed.toLocaleString("en-US", {
        minimumFractionDigits: decimalPlaces > 0 && unit === "%" ? Math.min(decimalPlaces, 2) : 0,
        maximumFractionDigits: decimalPlaces,
    });
    if (unit === "%") return `${formattedNum}%`;
    if (unit === "PHP/unit") return `PHP ${formattedNum}`;
    return `${formattedNum} ${unit}`;
}

export function formatVarianceValue(
    variance: number | null | undefined,
    unit: string,
    decimalPlaces: number
): string {
    if (variance === null || variance === undefined || !Number.isFinite(variance)) return "-";
    const sign = variance > 0 ? "+" : "";
    const formattedNum = Math.abs(variance).toLocaleString("en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: decimalPlaces,
    });
    const signed = variance < 0 ? `-${formattedNum}` : `${sign}${formattedNum}`;
    if (unit === "%") return `${signed} pp`;
    if (unit === "PHP/unit") return `${variance < 0 ? "-PHP " : `${sign}PHP `}${formattedNum}`;
    return `${signed} ${unit}`;
}

/**
 * Evaluates KPI card status strictly against the approved target version & target type.
 * Baseline / Standard / Improve / Decrease KPIs stay `not_configured` until their
 * comparison value (targetValue or baselineValue) is approved.
 */
export function evaluateKpiStatus(params: {
    actualValue: number | null;
    direction: KpiDirection;
    targetType: KpiRegistryEntry["targetType"];
    targetVersion: KpiTargetVersionRecord | null;
    dataError: string | null;
    missingRuleLabel?: string | null;
}): {
    status: KpiCardStatus;
    statusLabel: string;
    referenceTarget: number | null;
    varianceValue: number | null;
} {
    const { actualValue, direction, targetType, targetVersion, dataError, missingRuleLabel } = params;

    if (dataError) {
        return {
            status: "no_data",
            statusLabel: "Source Error",
            referenceTarget: targetVersion?.targetValue ?? null,
            varianceValue: null,
        };
    }

    if (missingRuleLabel) {
        return {
            status: "not_configured",
            statusLabel: missingRuleLabel,
            referenceTarget: targetVersion?.targetValue ?? null,
            varianceValue: null,
        };
    }

    if (actualValue === null || !Number.isFinite(actualValue)) {
        return {
            status: "no_data",
            statusLabel: "No Data",
            referenceTarget: targetVersion?.targetValue ?? targetVersion?.baselineValue ?? null,
            varianceValue: null,
        };
    }

    if (!targetVersion) {
        return {
            status: "not_configured",
            statusLabel: "Target Not Set",
            referenceTarget: null,
            varianceValue: null,
        };
    }

    const referenceTarget =
        targetType === "COMPLIANCE_100"
            ? (targetVersion.targetValue ?? 100)
            : targetType === "BASELINE" || targetType === "IMPROVE" || targetType === "DECREASE"
              ? (targetVersion.targetValue ?? targetVersion.baselineValue)
              : targetVersion.targetValue;

    if (referenceTarget === null || !Number.isFinite(referenceTarget)) {
        return {
            status: "not_configured",
            statusLabel: "Target Not Set",
            referenceTarget: null,
            varianceValue: null,
        };
    }

    const varianceValue = actualValue - referenceTarget;
    const warn = targetVersion.warningThreshold;

    if (targetType === "COMPLIANCE_100") {
        if (actualValue >= referenceTarget - 1e-6) {
            return { status: "achieved", statusLabel: "Achieved", referenceTarget, varianceValue };
        }
        if (warn !== null && actualValue >= warn) {
            return { status: "warning", statusLabel: "Near Target", referenceTarget, varianceValue };
        }
        return { status: "missed", statusLabel: "Missed", referenceTarget, varianceValue };
    }

    if (direction === "HIGHER_IS_BETTER") {
        if (actualValue >= referenceTarget) {
            return { status: "achieved", statusLabel: "Achieved", referenceTarget, varianceValue };
        }
        if (warn !== null && actualValue >= warn) {
            return { status: "warning", statusLabel: "Near Target", referenceTarget, varianceValue };
        }
        return { status: "missed", statusLabel: "Missed", referenceTarget, varianceValue };
    }

    if (direction === "LOWER_IS_BETTER") {
        if (actualValue <= referenceTarget) {
            return { status: "achieved", statusLabel: "Achieved", referenceTarget, varianceValue };
        }
        if (warn !== null && actualValue <= warn) {
            return { status: "warning", statusLabel: "Near Target", referenceTarget, varianceValue };
        }
        return { status: "missed", statusLabel: "Missed", referenceTarget, varianceValue };
    }

    // EXACT
    const tol = warn !== null ? Math.abs(warn) : 0.0001;
    if (Math.abs(varianceValue) <= tol) {
        return { status: "achieved", statusLabel: "Achieved", referenceTarget, varianceValue };
    }
    return { status: "missed", statusLabel: "Missed", referenceTarget, varianceValue };
}

export function buildScopeNote(
    applicableFilters: readonly KpiFilterDimension[],
    activeNonDateFilters: readonly KpiFilterDimension[]
): { ignoredActiveFilters: KpiFilterDimension[]; scopeNote: string | null } {
    const ignored = activeNonDateFilters.filter((dim) => !applicableFilters.includes(dim));
    if (ignored.length === 0) {
        return { ignoredActiveFilters: [], scopeNote: null };
    }
    const labels: Record<KpiFilterDimension, string> = {
        dateRange: "Date",
        branch: "Branch",
        productionLine: "Line",
        workCenter: "Work Center",
        product: "Product",
        shift: "Shift",
        supplier: "Supplier",
        officer: "Officer",
    };
    const applicableScope = applicableFilters
        .filter((f) => f !== "dateRange")
        .map((f) => labels[f]);
    return {
        ignoredActiveFilters: ignored,
        scopeNote:
            applicableScope.length > 0
                ? `Scope: ${applicableScope.join(" / ")} only`
                : "Plant-wide scope",
    };
}

export function buildKpiCardResult(params: {
    registry: KpiRegistryEntry;
    definition: KpiDefinitionRecord | null;
    targetVersion: KpiTargetVersionRecord | null;
    actualValue: number | null;
    previousValue: number | null;
    compareMode: CompareMode;
    numerator: number | null;
    denominator: number | null;
    numeratorLabel: string | null;
    denominatorLabel: string | null;
    activeNonDateFilters: readonly KpiFilterDimension[];
    dataFreshnessUtc: string;
    dataError?: string | null;
    missingRuleLabel?: string | null;
    subMetrics?: KpiSubMetric[];
    exclusionsCount?: number;
    unitOverride?: string | null;
}): KpiCardResult {
    const {
        registry,
        definition,
        targetVersion,
        actualValue,
        previousValue,
        compareMode,
        numerator,
        denominator,
        numeratorLabel,
        denominatorLabel,
        activeNonDateFilters,
        dataFreshnessUtc,
        dataError = null,
        missingRuleLabel = null,
        subMetrics,
        exclusionsCount,
        unitOverride,
    } = params;

    const unit = unitOverride || registry.unit;
    const evaluation = evaluateKpiStatus({
        actualValue,
        direction: registry.direction,
        targetType: registry.targetType,
        targetVersion,
        dataError,
        missingRuleLabel,
    });

    const comparisonBase =
        compareMode === "baseline"
            ? (targetVersion?.baselineValue ?? null)
            : compareMode === "previous_period"
              ? previousValue
              : null;

    let trendDelta: number | null = null;
    let trendDirection: "up" | "down" | "flat" | "none" = "none";
    let trendIsFavorable: boolean | null = null;

    if (actualValue !== null && comparisonBase !== null && Number.isFinite(comparisonBase)) {
        trendDelta = actualValue - comparisonBase;
        if (Math.abs(trendDelta) < 1e-6) {
            trendDirection = "flat";
            trendIsFavorable = true;
        } else if (trendDelta > 0) {
            trendDirection = "up";
            trendIsFavorable =
                registry.direction === "HIGHER_IS_BETTER"
                    ? true
                    : registry.direction === "LOWER_IS_BETTER"
                      ? false
                      : null;
        } else {
            trendDirection = "down";
            trendIsFavorable =
                registry.direction === "LOWER_IS_BETTER"
                    ? true
                    : registry.direction === "HIGHER_IS_BETTER"
                      ? false
                      : null;
        }
    }

    const { ignoredActiveFilters, scopeNote } = buildScopeNote(
        registry.applicableFilters,
        activeNonDateFilters
    );

    const displayName = definition?.fullName?.trim() || registry.defaultName;

    return {
        calculationKey: registry.calculationKey,
        kpiId: definition?.kpiId ?? null,
        kpiCode: definition?.kpiCode || registry.defaultCode,
        displayName,
        fullName: definition?.fullName ?? null,
        dashboardType: registry.dashboardType,
        departmentGroup: registry.departmentGroup,
        sectionKey: registry.sectionKey,
        isMotherKpi: registry.isMotherKpi,
        unit,
        direction: registry.direction,
        targetType: registry.targetType,
        decimalPlaces: registry.decimalPlaces,
        formulaDisplay: registry.formulaDisplay,
        sourceMappingLabel: registry.sourceMappingLabel,
        ownerName: definition?.ownerName ?? null,
        frequency: definition?.frequency || registry.defaultFrequency,
        actualValue,
        formattedActual: formatMetricValue(actualValue, unit, registry.decimalPlaces),
        numerator,
        denominator,
        numeratorLabel,
        denominatorLabel,
        targetValue: evaluation.referenceTarget,
        formattedTarget: formatMetricValue(
            evaluation.referenceTarget,
            unit,
            registry.decimalPlaces
        ),
        warningThreshold: targetVersion?.warningThreshold ?? null,
        criticalThreshold: targetVersion?.criticalThreshold ?? null,
        baselineValue: targetVersion?.baselineValue ?? null,
        slaHours: targetVersion?.slaHours ?? null,
        targetVersionNo: targetVersion?.versionNo ?? null,
        targetEffectiveFrom: targetVersion?.effectiveFrom ?? null,
        varianceValue: evaluation.varianceValue,
        formattedVariance: formatVarianceValue(
            evaluation.varianceValue,
            unit,
            registry.decimalPlaces
        ),
        previousValue: comparisonBase,
        formattedPrevious: formatMetricValue(comparisonBase, unit, registry.decimalPlaces),
        trendDelta,
        trendDirection,
        trendIsFavorable,
        status: evaluation.status,
        statusLabel: evaluation.statusLabel,
        applicableFilters: registry.applicableFilters,
        ignoredActiveFilters,
        scopeNote,
        subMetrics,
        dataError,
        dataFreshnessUtc,
        exclusionsCount,
    };
}

/**
 * Applies stepped target lines to trend buckets by resolving the active approved target
 * as of each bucket's end date.
 */
export function attachSteppedTargetsToTrend(
    points: ReadonlyArray<Omit<KpiTrendPoint, "target" | "warning" | "baseline">>,
    versions: readonly KpiTargetVersionRecord[],
    targetType: KpiRegistryEntry["targetType"]
): KpiTrendPoint[] {
    return points.map((pt) => {
        const version = resolveApprovedTargetAsOf(versions, pt.bucketEndDate);
        const target = version
            ? targetType === "COMPLIANCE_100"
                ? (version.targetValue ?? 100)
                : (version.targetValue ?? version.baselineValue ?? null)
            : null;
        return {
            ...pt,
            target,
            warning: version?.warningThreshold ?? null,
            baseline: version?.baselineValue ?? null,
        };
    });
}

export function summarizeKpiHealth(cards: readonly KpiCardResult[]): KpiHealthSummary {
    const summary: KpiHealthSummary = {
        totalKpis: cards.length,
        achieved: 0,
        warning: 0,
        missed: 0,
        notConfigured: 0,
        noData: 0,
    };
    for (const card of cards) {
        switch (card.status) {
            case "achieved":
                summary.achieved += 1;
                break;
            case "warning":
                summary.warning += 1;
                break;
            case "missed":
                summary.missed += 1;
                break;
            case "not_configured":
                summary.notConfigured += 1;
                break;
            default:
                summary.noData += 1;
                break;
        }
    }
    return summary;
}
