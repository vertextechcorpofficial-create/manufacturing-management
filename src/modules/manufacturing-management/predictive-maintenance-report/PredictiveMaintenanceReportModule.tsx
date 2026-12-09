"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Activity, AlertTriangle, Layers } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ReportFilterBar } from "./components/ReportFilterBar";
import { KpiSummaryStrip } from "./components/KpiSummaryStrip";
import { AssetRiskRankedTab } from "./components/AssetRiskRankedTab";
import { ConditionSignalsTab } from "./components/ConditionSignalsTab";
import { AiFindingsDrawer } from "./components/AiFindingsDrawer";
import { EvidenceDrilldownModal } from "./components/EvidenceDrilldownModal";
import { ReportPulseSkeletonLoader } from "./components/ReportPulseSkeletonLoader";
import { exportToCsv } from "./utils/exportUtils";
import { getDefaultDateRange } from "./utils/dateUtils";
import type {
    AssetRiskRow,
    FilterCatalogPayload,
    PredictiveAiCommentaryPayload,
    PredictiveMaintenanceFilters,
    PredictiveMaintenanceReportPayload,
    PredictiveReportTabKey
} from "./types";

function initialFilters(): PredictiveMaintenanceFilters {
    const { start, end } = getDefaultDateRange();
    return {
        dateFrom: start,
        dateTo: end,
        horizon: "30d",
        assetId: "all",
        workCenterId: "all",
        branchId: "all"
    };
}

export default function PredictiveMaintenanceReportModule() {
    const [draftFilters, setDraftFilters] = useState<PredictiveMaintenanceFilters>(initialFilters());
    const [appliedFilters, setAppliedFilters] = useState<PredictiveMaintenanceFilters>(initialFilters());

    const [catalog, setCatalog] = useState<FilterCatalogPayload>({
        assets: [],
        workCenters: [],
        branches: [],
        horizons: [
            { id: "7d", label: "7 Days (Immediate)", days: 7 },
            { id: "14d", label: "14 Days (Bi-weekly)", days: 14 },
            { id: "30d", label: "30 Days (Monthly)", days: 30 },
            { id: "60d", label: "60 Days (Bi-monthly)", days: 60 },
            { id: "90d", label: "90 Days (Quarterly)", days: 90 }
        ]
    });

    const [payload, setPayload] = useState<PredictiveMaintenanceReportPayload | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // AI Drawer & Commentary
    const [commentary, setCommentary] = useState<PredictiveAiCommentaryPayload | null>(null);
    const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);
    const [isAiLoading, setIsAiLoading] = useState(false);

    // Selected asset for Evidence Modal
    const [selectedAsset, setSelectedAsset] = useState<AssetRiskRow | null>(null);
    const [isEvidenceOpen, setIsEvidenceOpen] = useState(false);

    // Active tab
    const [activeTab, setActiveTab] = useState<PredictiveReportTabKey>("ranked-risk");

    // Load filter catalogs
    useEffect(() => {
        let isMounted = true;
        fetch("/api/manufacturing/reports/predictive-maintenance-report/filters")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (isMounted && data) {
                    setCatalog(data);
                }
            })
            .catch(() => {});
        return () => {
            isMounted = false;
        };
    }, []);

    // Fetch Live Report
    const fetchReport = useCallback(async (filters: PredictiveMaintenanceFilters) => {
        setIsLoading(true);
        setError(null);
        try {
            const params = new URLSearchParams({
                dateFrom: filters.dateFrom,
                dateTo: filters.dateTo,
                horizon: filters.horizon,
                assetId: filters.assetId,
                workCenterId: filters.workCenterId,
                branchId: filters.branchId
            });

            const res = await fetch(`/api/manufacturing/reports/predictive-maintenance-report?${params.toString()}`);
            if (!res.ok) {
                const errJson = await res.json().catch(() => ({}));
                throw new Error(errJson.error || `HTTP ${res.status}`);
            }

            const data: PredictiveMaintenanceReportPayload = await res.json();
            setPayload(data);

            // Fetch AI analysis
            setIsAiLoading(true);
            fetch("/api/manufacturing/reports/predictive-maintenance-report/ai-analysis", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ reportPayload: data })
            })
                .then((r) => (r.ok ? r.json() : null))
                .then((aiData) => {
                    if (aiData) setCommentary(aiData);
                })
                .catch(() => {})
                .finally(() => setIsAiLoading(false));
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to load report data";
            setError(msg);
            toast.error(msg);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchReport(appliedFilters);
    }, [appliedFilters, fetchReport]);

    const handleFilterChange = (key: keyof PredictiveMaintenanceFilters, value: string) => {
        setDraftFilters((prev) => ({ ...prev, [key]: value }));
    };

    const handleApply = () => {
        setAppliedFilters(draftFilters);
    };

    const handleReset = () => {
        const init = initialFilters();
        setDraftFilters(init);
        setAppliedFilters(init);
    };

    const hasPendingChanges = JSON.stringify(draftFilters) !== JSON.stringify(appliedFilters);

    return (
        <div className="w-full px-4 sm:px-6 lg:px-8 py-5 space-y-5">
            {/* Title */}
            <div className="border-b pb-4">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Predictive Maintenance AI Report</h1>
                <p className="text-xs sm:text-sm text-muted-foreground">
                    Identify rising breakdown risks, evaluate condition signals and run-hours, and review actionable AI maintenance priorities.
                </p>
            </div>

            {/* Filter Bar */}
            <ReportFilterBar
                draftFilters={draftFilters}
                catalog={catalog}
                onFilterChange={handleFilterChange}
                onApply={handleApply}
                onReset={handleReset}
                onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
                onExportCsv={() => payload && exportToCsv(payload)}
                isLoading={isLoading}
                hasPendingChanges={hasPendingChanges}
            />

            {/* Error Alert */}
            {error && (
                <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Report Generation Error</AlertTitle>
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}

            {/* Pulse Skeleton Loader */}
            {isLoading ? (
                <ReportPulseSkeletonLoader />
            ) : payload ? (
                <>
                    {/* Executive KPI Strip */}
                    <KpiSummaryStrip kpis={payload.kpis} />

                    {/* Navigation Tabs */}
                    <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as PredictiveReportTabKey)}>
                        <TabsList className="grid w-full grid-cols-2 sm:w-auto sm:inline-flex">
                            <TabsTrigger value="ranked-risk" className="flex items-center gap-1.5 text-xs">
                                <Activity className="h-3.5 w-3.5" />
                                Asset Risk Ranking
                            </TabsTrigger>
                            <TabsTrigger value="degradation" className="flex items-center gap-1.5 text-xs">
                                <Layers className="h-3.5 w-3.5" />
                                Degradation & Categories
                            </TabsTrigger>
                        </TabsList>

                        <TabsContent value="ranked-risk" className="mt-4">
                            <AssetRiskRankedTab
                                rows={payload.assetRiskRows}
                                onSelectRow={(row) => {
                                    setSelectedAsset(row);
                                    setIsEvidenceOpen(true);
                                }}
                            />
                        </TabsContent>

                        <TabsContent value="degradation" className="mt-4">
                            <ConditionSignalsTab
                                trends={payload.degradationTrends}
                                categories={payload.categoryDistribution}
                            />
                        </TabsContent>
                    </Tabs>
                </>
            ) : null}

            {/* Evidence Modal */}
            <EvidenceDrilldownModal
                asset={selectedAsset}
                episodes={payload?.breakdownEpisodes || []}
                isOpen={isEvidenceOpen}
                onClose={() => setIsEvidenceOpen(false)}
            />

            {/* AI Findings Drawer */}
            {payload && (
                <AiFindingsDrawer
                    isOpen={isAiDrawerOpen}
                    onClose={() => setIsAiDrawerOpen(false)}
                    commentary={commentary}
                    reportPayload={payload}
                    isLoading={isAiLoading}
                />
            )}
        </div>
    );
}
