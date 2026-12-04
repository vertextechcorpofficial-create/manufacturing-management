"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import {
    AlertCircle,
    Boxes,
    Gauge,
    RefreshCw,
    Table2,
    TrendingUp
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ReportFilterBar } from "./components/ReportFilterBar";
import { KpiSummaryStrip } from "./components/KpiSummaryStrip";
import { ForecastTrendTab } from "./components/ForecastTrendTab";
import { ProductRegionTab } from "./components/ProductRegionTab";
import { AccuracyBiasTab } from "./components/AccuracyBiasTab";
import { PlanningScenariosTab } from "./components/PlanningScenariosTab";
import { AICommentaryDrawer } from "./components/AICommentaryDrawer";
import {
    EvidenceDrilldownModal,
    type EvidenceModalContext
} from "./components/EvidenceDrilldownModal";
import {
    DEFAULT_SCENARIO_ASSUMPTIONS,
    getManilaDateString,
    getMatrixPredictionBounds
} from "./utils/scenarioMath";
import {
    resolveAiToastFeedback,
    sanitizeUserErrorMessage
} from "@/lib/ai/user-friendly-errors";
import type {
    DemandAICommentaryPayload,
    DemandForecastFilters,
    DemandForecastReportPayload,
    FilterCatalogPayload,
    ForecastCadence,
    KpiMetricKey,
    ScenarioAssumptions,
    TabKey,
    UnitAggregationMode
} from "./types";

const INITIAL_FILTERS: DemandForecastFilters = {
    cadence: "monthly",
    period: "last6Months",
    dateFrom: "",
    dateTo: "",
    branchId: "all",
    productId: "all",
    regionKey: "all",
    forecastHorizon: "6m",
    includeUnmappedRegions: true,
    unitMode: "highest"
};

const TABS: Array<{
    key: TabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
}> = [
    { key: "forecast", label: "Forecast & Trend", icon: TrendingUp },
    { key: "matrix", label: "Product & Region", icon: Table2 },
    { key: "accuracy", label: "Accuracy & Bias", icon: Gauge },
    { key: "planning", label: "Planning & Scenarios", icon: Boxes }
];

export default function DemandForecastingAIReportModule() {
    const [draftFilters, setDraftFilters] = useState<DemandForecastFilters>(INITIAL_FILTERS);
    const [appliedFilters, setAppliedFilters] = useState<DemandForecastFilters>(INITIAL_FILTERS);
    const [assumptions, setAssumptions] = useState<ScenarioAssumptions>(
        DEFAULT_SCENARIO_ASSUMPTIONS
    );

    const [catalog, setCatalog] = useState<FilterCatalogPayload>({
        branches: [],
        products: [],
        regions: []
    });
    const [catalogLoading, setCatalogLoading] = useState(true);

    const [payload, setPayload] = useState<DemandForecastReportPayload | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [activeTab, setActiveTab] = useState<TabKey>("forecast");

    // AI Commentary state
    const [aiCommentary, setAiCommentary] = useState<DemandAICommentaryPayload | null>(null);
    const [aiLoading, setAiLoading] = useState(false);
    const [aiError, setAiError] = useState<string | null>(null);
    const [reviewedCommentaryIds, setReviewedCommentaryIds] = useState<Record<string, boolean>>({});
    const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);

    // Export state
    const [exportingFormat, setExportingFormat] = useState<"pdf" | "xlsx" | null>(null);

    // Evidence drilldown modal state
    const [evidenceModalOpen, setEvidenceModalOpen] = useState(false);
    const [evidenceContext, setEvidenceContext] = useState<EvidenceModalContext | null>(null);

    // Load filter catalogs on mount
    useEffect(() => {
        const controller = new AbortController();
        const fetchCatalog = async () => {
            setCatalogLoading(true);
            try {
                const res = await fetch(
                    "/api/manufacturing/reports/demand-forecasting-ai-report/filters",
                    { signal: controller.signal }
                );
                if (!res.ok) {
                    const errJson = await res.json().catch(() => ({}));
                    throw new Error(sanitizeUserErrorMessage(errJson.error, "filters"));
                }
                const data = (await res.json()) as FilterCatalogPayload;
                setCatalog({
                    branches: Array.isArray(data.branches) ? data.branches : [],
                    products: Array.isArray(data.products) ? data.products : [],
                    regions: Array.isArray(data.regions) ? data.regions : []
                });
            } catch (err: unknown) {
                if ((err as Error)?.name === "AbortError") return;
                toast.error(sanitizeUserErrorMessage(err, "filters"));
            } finally {
                setCatalogLoading(false);
            }
        };
        fetchCatalog();
        return () => controller.abort();
    }, []);

    // Load report data whenever appliedFilters change
    const loadReport = useCallback(
        async (signal?: AbortSignal) => {
            setIsLoading(true);
            setError(null);
            setAiCommentary(null);
            setAiError(null);
            setReviewedCommentaryIds({});

            try {
                const query = new URLSearchParams({
                    cadence: appliedFilters.cadence,
                    period: appliedFilters.period,
                    dateFrom: appliedFilters.dateFrom,
                    dateTo: appliedFilters.dateTo,
                    branchId: appliedFilters.branchId,
                    productId: appliedFilters.productId,
                    regionKey: appliedFilters.regionKey,
                    forecastHorizon: appliedFilters.forecastHorizon,
                    includeUnmappedRegions: String(appliedFilters.includeUnmappedRegions),
                    unitMode: appliedFilters.unitMode
                });

                const res = await fetch(
                    `/api/manufacturing/reports/demand-forecasting-ai-report?${query.toString()}`,
                    { signal }
                );
                if (!res.ok) {
                    const errJson = await res.json().catch(() => ({}));
                    throw new Error(sanitizeUserErrorMessage(errJson.error, "report"));
                }

                const data = (await res.json()) as DemandForecastReportPayload;
                setPayload(data);

                // Surface user-relevant notices (strictly no silent fallback)
                for (const notice of data.meta.notices || []) {
                    if (notice.severity === "error") {
                        toast.error(notice.message);
                    } else {
                        toast.warning(notice.message);
                    }
                }
            } catch (err: unknown) {
                if ((err as Error)?.name === "AbortError") return;
                const msg = sanitizeUserErrorMessage(err, "report");
                setError(msg);
                toast.error(msg);
            } finally {
                setIsLoading(false);
            }
        },
        [appliedFilters]
    );

    useEffect(() => {
        const controller = new AbortController();
        loadReport(controller.signal);
        return () => controller.abort();
    }, [loadReport]);

    const handleDraftChange = useCallback((updates: Partial<DemandForecastFilters>) => {
        setDraftFilters((prev) => ({ ...prev, ...updates }));
    }, []);

    // Pure cadence switch (no side effects inside state updater; consistent with explicit Apply or instant pure update)
    const handleCadenceSwitch = useCallback(
        (cadence: ForecastCadence) => {
            const nextPeriod =
                cadence === "weekly"
                    ? draftFilters.period === "last6Months" || draftFilters.period === "last12Months"
                        ? "last12Weeks"
                        : draftFilters.period
                    : draftFilters.period === "last8Weeks" || draftFilters.period === "last12Weeks"
                    ? "last6Months"
                    : draftFilters.period;

            const nextHorizon = cadence === "weekly" ? "8w" : "6m";

            const updated: DemandForecastFilters = {
                ...draftFilters,
                cadence,
                period: nextPeriod,
                forecastHorizon: nextHorizon
            };
            setDraftFilters(updated);
            setAppliedFilters(updated);
        },
        [draftFilters]
    );

    const handleUnitModeSwitch = useCallback(
        (unitMode: UnitAggregationMode) => {
            const updated: DemandForecastFilters = {
                ...draftFilters,
                unitMode
            };
            setDraftFilters(updated);
            setAppliedFilters(updated);
        },
        [draftFilters]
    );

    const handleApplyFilters = useCallback(() => {
        if (
            draftFilters.period === "custom" &&
            (!draftFilters.dateFrom || !draftFilters.dateTo)
        ) {
            toast.error("Please select both Start Date and End Date for a custom historical window.");
            return;
        }
        if (draftFilters.period === "custom" && draftFilters.dateFrom > draftFilters.dateTo) {
            toast.error("Start Date must be on or before End Date.");
            return;
        }
        setAppliedFilters({ ...draftFilters });
    }, [draftFilters]);

    const handleResetFilters = useCallback(() => {
        setDraftFilters(INITIAL_FILTERS);
        setAppliedFilters(INITIAL_FILTERS);
        toast.success("Filters reset to default planning scope.");
    }, []);

    // Invalidate stale AI commentary whenever scenario assumptions change so prose never contradicts recalculated planning numbers
    const handleChangeAssumptions = useCallback((updates: Partial<ScenarioAssumptions>) => {
        setAssumptions((prev) => ({ ...prev, ...updates }));
        setAiCommentary(null);
        setAiError(null);
        setReviewedCommentaryIds({});
    }, []);

    const handleResetAssumptions = useCallback(() => {
        setAssumptions(DEFAULT_SCENARIO_ASSUMPTIONS);
        setAiCommentary(null);
        setAiError(null);
        setReviewedCommentaryIds({});
        toast.success("Scenario assumptions reset to baseline.");
    }, []);

    const handleGenerateAI = useCallback(async () => {
        if (!payload) {
            toast.error("Load a demand forecast dataset before generating AI commentary.");
            return;
        }
        setAiLoading(true);
        setAiError(null);
        try {
            const res = await fetch(
                "/api/manufacturing/reports/demand-forecasting-ai-report/copilot",
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        reportPayload: payload,
                        scenarioAssumptions: assumptions
                    })
                }
            );
            if (!res.ok) {
                const errJson = await res.json().catch(() => ({}));
                throw new Error(sanitizeUserErrorMessage(errJson.error, "ai"));
            }
            const data = (await res.json()) as DemandAICommentaryPayload;
            setAiCommentary(data);
            setReviewedCommentaryIds({});
            const feedback = resolveAiToastFeedback(
                data.meta?.governance,
                "Reviewable AI demand commentary is ready."
            );
            if (feedback.level === "warning") {
                toast.warning(feedback.message);
            } else {
                toast.success(feedback.message);
            }
        } catch (err: unknown) {
            const msg = sanitizeUserErrorMessage(err, "ai");
            setAiError(msg);
            toast.error(msg);
        } finally {
            setAiLoading(false);
        }
    }, [payload, assumptions]);

    const handleOpenAICommentary = useCallback(() => {
        setIsAiDrawerOpen(true);
        if (!aiCommentary && !aiLoading) {
            void handleGenerateAI();
        }
    }, [aiCommentary, aiLoading, handleGenerateAI]);

    const handleExport = useCallback(
        async (format: "pdf" | "xlsx") => {
            if (!payload) {
                toast.error("No report data available to export.");
                return;
            }
            setExportingFormat(format);
            try {
                // Send filters + scenario assumptions so server recomputes authoritative numbers
                const res = await fetch(
                    "/api/manufacturing/reports/demand-forecasting-ai-report/export",
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            format,
                            filters: appliedFilters,
                            scenarioAssumptions: assumptions,
                            aiCommentary
                        })
                    }
                );
                if (!res.ok) {
                    const errJson = await res.json().catch(() => ({}));
                    throw new Error(sanitizeUserErrorMessage(errJson.error, "export"));
                }
                const blob = await res.blob();
                const url = window.URL.createObjectURL(blob);
                const anchor = document.createElement("a");
                const safeBranch = payload.meta.branchLabel.replace(/[^a-zA-Z0-9_-]+/g, "_");
                anchor.href = url;
                anchor.download = `Demand-Forecast-${safeBranch}-${getManilaDateString()}.${format}`;
                document.body.appendChild(anchor);
                anchor.click();
                anchor.remove();
                window.URL.revokeObjectURL(url);
                toast.success(`Exported ${format.toUpperCase()} demand forecasting report.`);
            } catch (err: unknown) {
                const msg = sanitizeUserErrorMessage(err, "export");
                toast.error(msg);
            } finally {
                setExportingFormat(null);
            }
        },
        [payload, appliedFilters, assumptions, aiCommentary]
    );

    const handleOpenEvidence = useCallback(
        (
            title: string,
            subtitle: string,
            evidenceIds: string[],
            totalEvidenceCount?: number,
            formulaNote?: string
        ) => {
            setEvidenceContext({
                title,
                subtitle,
                evidenceIds,
                totalEvidenceCount,
                formulaNote
            });
            setEvidenceModalOpen(true);
        },
        []
    );

    const handleInspectMetric = useCallback(
        (metricKey: KpiMetricKey) => {
            if (!payload) return;
            const k = payload.kpis;
            const multiplier = Math.max(0, 1 + assumptions.demandAdjustmentPct / 100);
            const hasScenarioShift = assumptions.demandAdjustmentPct !== 0;
            const unitSuffix =
                !k.isMixedUnits && k.activeUnits.length === 1 ? ` ${k.activeUnits[0]}` : "";

            const activeFilters = [
                payload.meta.periodLabel,
                payload.meta.forecastHorizonLabel,
                payload.meta.branchLabel,
                payload.meta.productLabel,
                payload.meta.regionLabel
            ].filter(Boolean);

            if (metricKey === "wape") {
                const evaluatedRows = payload.matrixRows
                    .filter((r) => r.evaluatedActualUnits > 0 && r.wapePct !== null)
                    .sort((a, b) => b.absErrorUnits - a.absErrorUnits);
                const relevantIds = Array.from(
                    new Set(
                        evaluatedRows.flatMap((r) =>
                            r.evaluatedEvidenceIds.length > 0 ? r.evaluatedEvidenceIds : r.evidenceIds
                        )
                    )
                ).slice(0, 60);
                const scopedTotal = evaluatedRows.reduce(
                    (sum, r) =>
                        sum + (r.evaluatedEvidenceCount > 0 ? r.evaluatedEvidenceCount : r.totalEvidenceCount),
                    0
                );

                setEvidenceContext({
                    metricKey: "wape",
                    title: "Forecast Error (WAPE) Audit",
                    subtitle: `Evaluated across ${k.evaluatedBacktestPeriods} out-of-sample period(s) · ${evaluatedRows.length} evaluated product-region series`,
                    activeFilters,
                    summaryStats: [
                        {
                            label: "WAPE",
                            value: k.wapePct !== null ? `${k.wapePct}%` : "-",
                            tone:
                                k.wapePct === null
                                    ? "default"
                                    : k.wapePct <= 15
                                    ? "positive"
                                    : k.wapePct <= 25
                                    ? "warning"
                                    : "negative"
                        },
                        {
                            label: "Total Abs Error",
                            value: `${k.sumAbsoluteErrorUnits.toLocaleString()}${unitSuffix}`
                        },
                        {
                            label: "Evaluated Actuals",
                            value: `${k.evaluatedActualUnits.toLocaleString()}${unitSuffix}`
                        },
                        {
                            label: "Evaluated Series",
                            value: `${evaluatedRows.length} of ${payload.matrixRows.length}`
                        }
                    ],
                    formulaNote: `WAPE = ${k.sumAbsoluteErrorUnits.toLocaleString()} (abs error) ÷ ${k.evaluatedActualUnits.toLocaleString()} (evaluated actual) × 100 = ${k.wapePct !== null ? `${k.wapePct}%` : "-"}`,
                    evidenceIds: relevantIds,
                    totalEvidenceCount: scopedTotal
                });
                setEvidenceModalOpen(true);
                return;
            }

            if (metricKey === "bias") {
                const overallBias = k.biasPct ?? 0;
                const evaluatedRows = payload.matrixRows
                    .filter((r) => r.evaluatedActualUnits > 0 && r.biasPct !== null)
                    .sort((a, b) => {
                        const diffA = a.backtestForecastUnits - a.evaluatedActualUnits;
                        const diffB = b.backtestForecastUnits - b.evaluatedActualUnits;
                        return overallBias >= 0 ? diffB - diffA : diffA - diffB;
                    });
                const overCount = evaluatedRows.filter(
                    (r) => r.backtestForecastUnits > r.evaluatedActualUnits
                ).length;
                const underCount = evaluatedRows.filter(
                    (r) => r.backtestForecastUnits < r.evaluatedActualUnits
                ).length;
                const relevantIds = Array.from(
                    new Set(
                        evaluatedRows.flatMap((r) =>
                            r.evaluatedEvidenceIds.length > 0 ? r.evaluatedEvidenceIds : r.evidenceIds
                        )
                    )
                ).slice(0, 60);
                const scopedTotal = evaluatedRows.reduce(
                    (sum, r) =>
                        sum + (r.evaluatedEvidenceCount > 0 ? r.evaluatedEvidenceCount : r.totalEvidenceCount),
                    0
                );

                setEvidenceContext({
                    metricKey: "bias",
                    title: "Forecast Bias Audit",
                    subtitle: `Out-of-sample Backtest (${k.backtestForecastUnits.toLocaleString()}) vs Evaluated Actual (${k.evaluatedActualUnits.toLocaleString()}) · sorted by ${overallBias >= 0 ? "over-forecasting" : "under-forecasting"} impact`,
                    activeFilters,
                    summaryStats: [
                        {
                            label: "Forecast Bias",
                            value:
                                k.biasPct !== null
                                    ? `${k.biasPct > 0 ? "+" : ""}${k.biasPct}%`
                                    : "-",
                            tone:
                                k.biasPct === null
                                    ? "default"
                                    : Math.abs(k.biasPct) <= 5
                                    ? "positive"
                                    : Math.abs(k.biasPct) <= 15
                                    ? "warning"
                                    : "negative"
                        },
                        {
                            label: "Backtest Forecast",
                            value: `${k.backtestForecastUnits.toLocaleString()}${unitSuffix}`
                        },
                        {
                            label: "Evaluated Actuals",
                            value: `${k.evaluatedActualUnits.toLocaleString()}${unitSuffix}`
                        },
                        {
                            label: "Over / Under Series",
                            value: `${overCount} high / ${underCount} low`
                        }
                    ],
                    formulaNote: `Forecast Bias = (${k.backtestForecastUnits.toLocaleString()} − ${k.evaluatedActualUnits.toLocaleString()}) ÷ ${k.evaluatedActualUnits.toLocaleString()} × 100 = ${k.biasPct !== null ? `${k.biasPct > 0 ? "+" : ""}${k.biasPct}%` : "-"}`,
                    evidenceIds: relevantIds,
                    totalEvidenceCount: scopedTotal
                });
                setEvidenceModalOpen(true);
                return;
            }

            if (metricKey === "interval") {
                const cl = assumptions.confidenceLevel;
                const zScore = cl === 80 ? "1.28" : cl === 95 ? "1.96" : "1.64";
                const rawLower =
                    cl === 80 ? k.piLower80 : cl === 95 ? k.piLower95 : k.piLower90;
                const rawUpper =
                    cl === 80 ? k.piUpper80 : cl === 95 ? k.piUpper95 : k.piUpper90;
                const activeLower = rawLower !== null ? Math.round(rawLower * multiplier) : null;
                const activeUpper = rawUpper !== null ? Math.round(rawUpper * multiplier) : null;
                const activeForecast =
                    k.forecastUnits !== null ? Math.round(k.forecastUnits * multiplier) : null;

                const intervalRows = payload.matrixRows
                    .map((r) => ({
                        row: r,
                        bounds: getMatrixPredictionBounds(r, cl)
                    }))
                    .filter((item) => item.bounds.lower !== null && item.bounds.upper !== null)
                    .sort(
                        (a, b) =>
                            (b.bounds.upper! - b.bounds.lower!) -
                            (a.bounds.upper! - a.bounds.lower!)
                    )
                    .map((item) => item.row);

                const relevantIds = Array.from(
                    new Set(intervalRows.flatMap((r) => r.evidenceIds))
                ).slice(0, 60);
                const scopedTotal = intervalRows.reduce(
                    (sum, r) => sum + r.totalEvidenceCount,
                    0
                );
                const swingPct =
                    activeLower !== null && activeUpper !== null && activeForecast
                        ? Math.round(
                              ((activeUpper - activeLower) / 2 / Math.max(1, activeForecast)) * 100
                          )
                        : null;

                setEvidenceContext({
                    metricKey: "interval",
                    title: `Expected Range (${cl}% Confidence) Audit`,
                    subtitle: `Calibrated from out-of-sample forecast errors across ${intervalRows.length} series (ranked by widest uncertainty spread)`,
                    activeFilters,
                    summaryStats: [
                        {
                            label: `Low (${cl}%)`,
                            value:
                                activeLower !== null
                                    ? `${activeLower.toLocaleString()}${unitSuffix}`
                                    : "-"
                        },
                        {
                            label: `High (${cl}%)`,
                            value:
                                activeUpper !== null
                                    ? `${activeUpper.toLocaleString()}${unitSuffix}`
                                    : "-"
                        },
                        {
                            label: "Typical Swing",
                            value: swingPct !== null ? `±${swingPct}%` : "-"
                        },
                        {
                            label: "Calibrated Series",
                            value: `${intervalRows.length} of ${payload.matrixRows.length}`
                        }
                    ],
                    formulaNote: `Range (${cl}%) = Forecast ± ${zScore} × σ_horizon = ${
                        activeLower !== null && activeUpper !== null
                            ? `${activeLower.toLocaleString()} – ${activeUpper.toLocaleString()}${unitSuffix}`
                            : "Insufficient history"
                    }`,
                    evidenceIds: relevantIds,
                    totalEvidenceCount: scopedTotal
                });
                setEvidenceModalOpen(true);
                return;
            }

            if (metricKey === "trend") {
                const trendingRows = payload.matrixRows
                    .filter((r) => r.trendPct !== null && r.trendDirection !== "Insufficient Data")
                    .sort((a, b) => {
                        const aMatch = a.trendDirection === k.trendDirection ? 1 : 0;
                        const bMatch = b.trendDirection === k.trendDirection ? 1 : 0;
                        if (aMatch !== bMatch) return bMatch - aMatch;
                        return Math.abs(b.trendPct ?? 0) - Math.abs(a.trendPct ?? 0);
                    });

                const relevantIds = Array.from(
                    new Set(trendingRows.flatMap((r) => r.evidenceIds))
                ).slice(0, 60);
                const scopedTotal = trendingRows.reduce(
                    (sum, r) => sum + r.totalEvidenceCount,
                    0
                );

                setEvidenceContext({
                    metricKey: "trend",
                    title: "Demand Trend Audit",
                    subtitle: `Direction: ${k.trendDirection} across ${k.historicalPeriodsWithData} active period(s) · ranked by strongest period-over-period momentum`,
                    activeFilters,
                    summaryStats: [
                        {
                            label: "Trend Direction",
                            value: k.trendDirection === "Insufficient Data" ? "-" : k.trendDirection,
                            tone:
                                k.trendDirection === "Rising"
                                    ? "positive"
                                    : k.trendDirection === "Cooling"
                                    ? "warning"
                                    : k.trendDirection === "Volatile"
                                    ? "negative"
                                    : "default"
                        },
                        {
                            label: "Avg Change / Period",
                            value:
                                k.trendPct !== null
                                    ? `${k.trendPct > 0 ? "+" : ""}${k.trendPct.toFixed(1)}%`
                                    : "-"
                        },
                        {
                            label: "Active Periods",
                            value: `${k.historicalPeriodsWithData}`
                        },
                        {
                            label: "Trending Series",
                            value: `${trendingRows.length} of ${payload.matrixRows.length}`
                        }
                    ],
                    formulaNote: `Demand Trend = Linear regression slope across ${k.historicalPeriodsWithData} active period(s) = ${
                        k.trendPct !== null ? `${k.trendPct > 0 ? "+" : ""}${k.trendPct.toFixed(1)}%` : "-"
                    } per period (${k.trendDirection})`,
                    evidenceIds: relevantIds,
                    totalEvidenceCount: scopedTotal
                });
                setEvidenceModalOpen(true);
                return;
            }

            // Default: Expected Demand / Scenario Demand ("forecast")
            const forecastRows = payload.matrixRows
                .filter((r) => r.forecastUnits !== null && r.forecastUnits > 0)
                .sort((a, b) => (b.forecastUnits ?? 0) - (a.forecastUnits ?? 0));
            const relevantIds = Array.from(
                new Set(forecastRows.flatMap((r) => r.evidenceIds))
            ).slice(0, 60);
            const scopedTotal = forecastRows.reduce((sum, r) => sum + r.totalEvidenceCount, 0);
            const baseForecast = k.forecastUnits;
            const activeForecast =
                baseForecast !== null ? Math.round(baseForecast * multiplier) : null;

            setEvidenceContext({
                metricKey: "forecast",
                title: hasScenarioShift
                    ? "Scenario Demand Supporting Orders"
                    : "Expected Demand Supporting Orders",
                subtitle: `${payload.meta.branchLabel} · ${payload.meta.forecastHorizonLabel} · ${forecastRows.length} forecasted product-region series (ranked by expected volume)`,
                activeFilters,
                summaryStats: [
                    {
                        label: hasScenarioShift ? "Scenario Demand" : "Expected Demand",
                        value:
                            activeForecast !== null
                                ? `${activeForecast.toLocaleString()}${unitSuffix}`
                                : "-"
                    },
                    {
                        label: "Historical Actuals",
                        value: `${k.historicalActualUnits.toLocaleString()}${unitSuffix}`
                    },
                    {
                        label: "Forecasted Series",
                        value: `${forecastRows.length} of ${payload.matrixRows.length}`
                    },
                    {
                        label: "Horizon",
                        value: `${k.horizonPeriods} period${k.horizonPeriods === 1 ? "" : "s"}`
                    }
                ],
                formulaNote: hasScenarioShift && baseForecast !== null
                    ? `Scenario Demand = Σ(${forecastRows.length} reconciled series: ${baseForecast.toLocaleString()}${unitSuffix}) × (1 ${assumptions.demandAdjustmentPct >= 0 ? "+" : "−"} ${Math.abs(assumptions.demandAdjustmentPct)}%) = ${activeForecast?.toLocaleString() ?? "-"}${unitSuffix}`
                    : `Expected Demand = Σ(${forecastRows.length} bottom-up reconciled Product × Region forecasts) = ${baseForecast !== null ? `${baseForecast.toLocaleString()}${unitSuffix}` : "-"}`,
                evidenceIds: relevantIds,
                totalEvidenceCount: scopedTotal
            });
            setEvidenceModalOpen(true);
        },
        [payload, assumptions.confidenceLevel, assumptions.demandAdjustmentPct]
    );

    const handleToggleReviewed = useCallback((id: string) => {
        setReviewedCommentaryIds((prev) => ({ ...prev, [id]: !prev[id] }));
    }, []);

    return (
        <div className="flex-1 space-y-4 p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto w-full">
            {/* Page Title & Context Strip */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-border/60 pb-3.5">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-xl sm:text-2xl font-black tracking-tight text-foreground">
                            Demand Forecasting AI Report
                        </h1>
                        {payload && (
                            <Badge variant="outline" className="text-[10px] font-semibold">
                                {payload.meta.cadence === "weekly" ? "Weekly Cycle" : "Monthly Cycle"} ·{" "}
                                {payload.meta.forecastHorizonLabel}
                            </Badge>
                        )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                        Forecast customer demand from Sales Orders, track forecast accuracy, and turn demand scenarios into Inventory, Labor, and Production plans.
                    </p>
                </div>
                {payload && (
                    <div className="text-[11px] text-muted-foreground text-left sm:text-right">
                        <div className="font-semibold text-foreground/80">
                            {payload.meta.branchLabel} · {payload.meta.regionLabel}
                        </div>
                        <div>Updated: {payload.meta.freshnessCutoff}</div>
                    </div>
                )}
            </div>

            {/* Filter Command Bar */}
            <ReportFilterBar
                draftFilters={draftFilters}
                appliedFilters={appliedFilters}
                catalog={catalog}
                catalogLoading={catalogLoading}
                isLoading={isLoading}
                exportingFormat={exportingFormat}
                aiLoading={aiLoading}
                onDraftChange={handleDraftChange}
                onCadenceSwitch={handleCadenceSwitch}
                onUnitModeSwitch={handleUnitModeSwitch}
                onApplyFilters={handleApplyFilters}
                onResetFilters={handleResetFilters}
                onOpenAICommentary={handleOpenAICommentary}
                onExport={handleExport}
            />

            {/* Explicit Error Banner (strictly no silent fallback) */}
            {error && (
                <Alert variant="destructive" className="rounded-2xl">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle className="text-xs font-bold">Unable to Load Forecast</AlertTitle>
                    <AlertDescription className="text-xs flex items-center justify-between gap-3">
                        <span>{error}</span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void loadReport()}
                            className="h-7 text-xs gap-1.5 shrink-0"
                        >
                            <RefreshCw className="h-3 w-3" />
                            Retry
                        </Button>
                    </AlertDescription>
                </Alert>
            )}

            {/* KPI Summary Strip */}
            {isLoading && !payload ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
                    {Array.from({ length: 5 }).map((_, i) => (
                        <Skeleton key={i} className="h-[104px] w-full rounded-2xl" />
                    ))}
                </div>
            ) : (
                <KpiSummaryStrip
                    kpis={payload?.kpis || null}
                    assumptions={assumptions}
                    hasError={Boolean(error)}
                    onInspectMetric={handleInspectMetric}
                />
            )}

            {/* Smooth Spring-Animated Tab Navigation */}
            <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1">
                <div className="inline-flex items-center gap-1 rounded-2xl border border-border/60 bg-muted/40 p-1">
                    {TABS.map((tab) => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => setActiveTab(tab.key)}
                                className={`relative flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                    active
                                        ? "text-foreground"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {active && (
                                    <motion.span
                                        layoutId="demand-active-tab"
                                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                                        className="absolute inset-0 rounded-xl bg-background shadow-sm border border-border/60"
                                    />
                                )}
                                <Icon className="relative z-10 h-3.5 w-3.5" />
                                <span className="relative z-10">{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Tab Workspace Content with Smooth AnimatePresence */}
            {isLoading && !payload ? (
                <Skeleton className="h-[420px] w-full rounded-2xl" />
            ) : payload ? (
                <div
                    className={
                        isLoading ? "opacity-60 pointer-events-none transition-opacity" : "transition-opacity"
                    }
                >
                    <AnimatePresence mode="wait">
                        <motion.div
                            key={activeTab}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -8 }}
                            transition={{ duration: 0.22, ease: "easeOut" }}
                        >
                            {activeTab === "forecast" && (
                                <ForecastTrendTab
                                    payload={payload}
                                    assumptions={assumptions}
                                    onOpenProductRegionEvidence={(title, subtitle, ids, total) =>
                                        handleOpenEvidence(title, subtitle, ids, total)
                                    }
                                />
                            )}

                            {activeTab === "matrix" && (
                                <ProductRegionTab
                                    payload={payload}
                                    assumptions={assumptions}
                                    onOpenEvidence={(title, subtitle, ids, total) =>
                                        handleOpenEvidence(title, subtitle, ids, total)
                                    }
                                />
                            )}

                            {activeTab === "accuracy" && (
                                <AccuracyBiasTab
                                    payload={payload}
                                    onOpenEvidence={(title, subtitle, ids, total) =>
                                        handleOpenEvidence(
                                            title,
                                            subtitle,
                                            ids,
                                            total,
                                            "WAPE = sum of absolute forecast errors ÷ sum of evaluated actual demand × 100"
                                        )
                                    }
                                />
                            )}

                            {activeTab === "planning" && (
                                <PlanningScenariosTab
                                    payload={payload}
                                    assumptions={assumptions}
                                    onChangeAssumptions={handleChangeAssumptions}
                                    onResetAssumptions={handleResetAssumptions}
                                    onOpenEvidence={(title, subtitle, ids, total) =>
                                        handleOpenEvidence(title, subtitle, ids, total)
                                    }
                                />
                            )}

                        </motion.div>
                    </AnimatePresence>
                </div>
            ) : null}

            {/* AI Demand Planning Commentary Slide-Over Drawer */}
            <AICommentaryDrawer
                isOpen={isAiDrawerOpen}
                onClose={() => setIsAiDrawerOpen(false)}
                payload={payload}
                assumptions={assumptions}
                commentary={aiCommentary}
                isLoading={aiLoading}
                error={aiError}
                reviewedIds={reviewedCommentaryIds}
                onToggleReviewed={handleToggleReviewed}
                onGenerateCommentary={handleGenerateAI}
                onOpenEvidence={(title, subtitle, ids, total) =>
                    handleOpenEvidence(title, subtitle, ids, total)
                }
            />

            {/* Evidence Drilldown Modal */}
            <EvidenceDrilldownModal
                open={evidenceModalOpen}
                context={evidenceContext}
                evidenceRegistry={payload?.evidenceRegistry || {}}
                onClose={() => setEvidenceModalOpen(false)}
            />
        </div>
    );
}
