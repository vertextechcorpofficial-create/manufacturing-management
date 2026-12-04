"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
    ClipboardCheck,
    Send,
    Loader2,
    CheckCircle2,
    AlertTriangle,
    AlertCircle,
    RotateCcw,
    Ban,
    Circle,
    Edit3,
    Undo2,
    ArrowUpRight,
    GitFork
} from "lucide-react";
import { toast } from "sonner";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import {
    Product,
    ProductVersion,
    WorkCenter,
    BFFCatalogProduct,
    RouteStep,
    BOMItem,
    VersionLaborPosition,
    VersionOverheadItem
} from "./types";
import {
    calculateCostBreakdown,
    calculateMarginSummary,
    calculateOverheadSummary,
    calculateRoutesRollup
} from "./costing";
import { CostRollupTab } from "./components/CostRollupTab";
import {
    DraftContextHeader,
    type DraftSummaryInfo,
    type ActiveVersionInfo,
    type DraftSectionStatus
} from "./components/DraftContextHeader";
import { CancelRevisionModal } from "./components/CancelRevisionModal";
import { ConfirmActionModal, type ConfirmActionModalProps } from "./components/ConfirmActionModal";
import { CostingTabSkeleton } from "./components/FinishedGoodsSkeleton";
import {
    fetchCatalogAndFinishedGoods,
    fetchWorkCenters,
    fetchVersions,
    fetchActiveDrafts,
    fetchApprovedVersionDetails,
    initiateDraft,
    submitDraftForApproval,
    reopenDraft,
    cancelDraft
} from "./services/summary-api";

function getChecklistBadge(status: DraftSectionStatus) {
    switch (status) {
        case "Ready":
            return { cls: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", icon: CheckCircle2 };
        case "Inherited":
            return { cls: "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300", icon: CheckCircle2 };
        case "Needs Recheck":
            return { cls: "border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300", icon: AlertTriangle };
        case "N/A":
            return { cls: "border-slate-500/35 bg-slate-500/10 text-slate-700 dark:text-slate-300", icon: Ban };
        default:
            return { cls: "border-border bg-muted text-muted-foreground", icon: Circle };
    }
}

export default function FinishedGoodsSummaryModule() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const requestedProductId = searchParams.get("productId");
    const { formatDateTime } = useTimeZone();

    const [products, setProducts] = useState<Product[]>([]);
    const [allCatalogProducts, setAllCatalogProducts] = useState<BFFCatalogProduct[]>([]);
    const [workCenters, setWorkCenters] = useState<WorkCenter[]>([]);

    const [selectedProductId, setSelectedProductId] = useState<string>("");
    const [activeDraft, setActiveDraft] = useState<DraftSummaryInfo | null>(null);
    const [activeVersion, setActiveVersion] = useState<ActiveVersionInfo | null>(null);
    const [workingDetails, setWorkingDetails] = useState<Partial<ProductVersion>>({});
    const [workingRoutes, setWorkingRoutes] = useState<RouteStep[]>([]);

    const [loadingMeta, setLoadingMeta] = useState(true);
    const [loadingSpec, setLoadingSpec] = useState(false);
    const [startingDraft, setStartingDraft] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [reopening, setReopening] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [confirmModal, setConfirmModal] = useState<ConfirmActionModalProps>({
        isOpen: false,
        title: "",
        description: "",
        onConfirm: () => {},
        onCancel: () => {}
    });

    // Simulator states
    const [simulationYield, setSimulationYield] = useState<number>(100);
    const [simulationTargetPrice, setSimulationTargetPrice] = useState<number>(0);
    const [simulationPriceOverrides, setSimulationPriceOverrides] = useState<Record<string, number>>({});
    const [simulatedForexRate, setSimulatedForexRate] = useState<number>(58.0);

    const loadMetadata = useCallback(async () => {
        setLoadingMeta(true);
        setLoadError(null);
        try {
            const [{ products: fgList, allCatalogProducts: catalog }, wcs] = await Promise.all([
                fetchCatalogAndFinishedGoods(),
                fetchWorkCenters()
            ]);
            setProducts(fgList);
            setAllCatalogProducts(catalog);
            setWorkCenters(wcs);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load summary metadata.";
            setLoadError(msg);
            toast.error(msg);
        } finally {
            setLoadingMeta(false);
        }
    }, []);

    useEffect(() => {
        loadMetadata();
    }, [loadMetadata]);

    useEffect(() => {
        if (products.length === 0) return;
        if (requestedProductId) {
            const found = products.find(p => p.id === requestedProductId || p.sku === requestedProductId);
            if (found) {
                setSelectedProductId(found.id);
                return;
            }
        }
        setSelectedProductId(prev => (prev && products.some(p => p.id === prev) ? prev : products[0].id));
    }, [products, requestedProductId]);

    const selectedProduct = useMemo(
        () => products.find(p => p.id === selectedProductId) || null,
        [products, selectedProductId]
    );

    const loadSpec = useCallback(async (productId: number) => {
        setLoadingSpec(true);
        try {
            const [versions, drafts] = await Promise.all([
                fetchVersions(productId),
                fetchActiveDrafts(productId)
            ]);

            const approved = versions.find(v => v.is_primary)
                || versions.find(v => v.status === "Active")
                || null;

            setActiveVersion(approved ? {
                version_id: approved.version_id,
                version_name: approved.version_name,
                status: approved.status,
                base_quantity: approved.base_quantity,
                expected_yield_percentage: approved.expected_yield_percentage
            } : null);

            const openDraft = drafts.find(d => d.status === "Draft" || d.status === "Pending Approval") || null;

            if (openDraft) {
                const draftOverheads = Array.isArray(openDraft.overheads)
                    ? (openDraft.overheads as VersionOverheadItem[])
                    : [];
                const totalOvh = draftOverheads.length > 0
                    ? draftOverheads.filter(o => o.is_active !== false).reduce((s, o) => s + Number(o.cost_per_unit || 0), 0)
                    : Number(openDraft.custom_overhead ?? 0);

                setActiveDraft(openDraft as unknown as DraftSummaryInfo);
                setWorkingDetails({
                    version_id: Number(openDraft.draft_id),
                    draft_id: Number(openDraft.draft_id),
                    is_draft: true,
                    version_name: String(openDraft.version_name || ""),
                    status: String(openDraft.status || "Draft"),
                    base_quantity: Number(openDraft.base_quantity ?? 1),
                    expected_yield_percentage: Number(openDraft.expected_yield_percentage ?? 100),
                    custom_overhead: totalOvh,
                    labor_positions: Array.isArray(openDraft.labor_positions)
                        ? (openDraft.labor_positions as VersionLaborPosition[])
                        : [],
                    overhead_items: draftOverheads
                });
                setWorkingRoutes(Array.isArray(openDraft.routes) ? (openDraft.routes as RouteStep[]) : []);
                setSimulationYield(Number(openDraft.expected_yield_percentage ?? 100));
            } else if (approved) {
                setActiveDraft(null);
                const full = await fetchApprovedVersionDetails(productId, approved.version_id);
                setWorkingDetails(full || approved);
                setWorkingRoutes(Array.isArray(full?.routes) ? full.routes : []);
                setSimulationYield(Number(full?.expected_yield_percentage ?? approved.expected_yield_percentage ?? 100));
            } else {
                setActiveDraft(null);
                setWorkingDetails({});
                setWorkingRoutes([]);
                setSimulationYield(100);
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load specification summary.");
        } finally {
            setLoadingSpec(false);
        }
    }, []);

    useEffect(() => {
        if (selectedProduct) {
            setSimulationTargetPrice(selectedProduct.targetSellingPrice || 0);
            loadSpec(Number(selectedProduct.id));
        }
    }, [selectedProduct, loadSpec]);

    const flatBomItems: BOMItem[] = useMemo(() => {
        const items: BOMItem[] = [];
        workingRoutes.forEach((r) => {
            if (r.bom_items) {
                r.bom_items.forEach((b) => {
                    const matched = allCatalogProducts.find(p => p.product_id === b.product_id);
                    const bomExtra = b as unknown as { uom_shortcut?: string };
                    items.push({
                        id: String(b.id),
                        productId: b.product_id,
                        name: matched ? matched.product_name : (b.product_name || `Material #${b.product_id}`),
                        type: "raw_material",
                        quantity: b.quantity_required,
                        uom: String(bomExtra.uom_shortcut || b.unit_of_measurement || "pc"),
                        wastagePercent: b.wastage_factor_percentage,
                        landedCost: b.cost_per_unit || 0
                    });
                });
            }
        });
        return items;
    }, [workingRoutes, allCatalogProducts]);

    useEffect(() => {
        const initial: Record<string, number> = {};
        flatBomItems.forEach(item => {
            initial[item.id] = item.landedCost;
        });
        setSimulationPriceOverrides(initial);
    }, [flatBomItems]);

    const calculateCost = useCallback((priceOverrides: Record<string, number>, yieldPct: number) => {
        const baseQuantity = Number(workingDetails.base_quantity) > 0 ? Number(workingDetails.base_quantity) : 1;
        const rollup = calculateRoutesRollup({
            routes: workingRoutes,
            workCenters,
            baseQuantity,
            priceOverrides
        });
        return calculateCostBreakdown({
            materialsCost: rollup.materialsCost,
            machineOverheadCost: rollup.machineOverheadCost,
            machineHours: rollup.machineHours,
            lineElapsedHours: rollup.lineElapsedHours,
            totalMachineCost: rollup.totalMachineCost,
            customOverheadCost: workingDetails.custom_overhead,
            expectedYieldPercentage: yieldPct,
            baseQuantity,
            laborPositions: workingDetails.labor_positions || []
        });
    }, [workingRoutes, workCenters, workingDetails]);

    const standardBreakdown = useMemo(
        () => calculateCost({}, Number(workingDetails.expected_yield_percentage) || 100),
        [calculateCost, workingDetails.expected_yield_percentage]
    );
    const simulatedBreakdown = useMemo(
        () => calculateCost(simulationPriceOverrides, Number(simulationYield) || 100),
        [calculateCost, simulationPriceOverrides, simulationYield]
    );

    const standardPrice = Number(selectedProduct?.targetSellingPrice || 0);
    const standardOverheads = useMemo(() => ({
        ...calculateOverheadSummary(standardBreakdown.customOverheadCost, []),
        items: []
    }), [standardBreakdown.customOverheadCost]);
    const standardMargin = useMemo(
        () => calculateMarginSummary(standardPrice, standardBreakdown.unitCost, standardOverheads.excludedFromCogs),
        [standardPrice, standardBreakdown.unitCost, standardOverheads.excludedFromCogs]
    );
    const simulatedOverheads = useMemo(() => ({
        ...calculateOverheadSummary(simulatedBreakdown.customOverheadCost, []),
        items: []
    }), [simulatedBreakdown.customOverheadCost]);
    const simulatedMargin = useMemo(
        () => calculateMarginSummary(Number(simulationTargetPrice), simulatedBreakdown.unitCost, simulatedOverheads.excludedFromCogs),
        [simulationTargetPrice, simulatedBreakdown.unitCost, simulatedOverheads.excludedFromCogs]
    );

    // Readiness evaluation
    const bomStatus: DraftSectionStatus = activeDraft?.bom_status || "Pending";
    const laborStatus: DraftSectionStatus = activeDraft?.labor_status || "Pending";
    const overheadStatus: DraftSectionStatus = activeDraft?.overhead_status || "Pending";

    const isBomSubmitReady = bomStatus === "Ready" && workingRoutes.length > 0;
    const isLaborSubmitReady = laborStatus === "Ready" || laborStatus === "Inherited" || laborStatus === "N/A";
    const isOverheadSubmitReady = overheadStatus === "Ready" || overheadStatus === "Inherited" || overheadStatus === "N/A";
    const canSubmitDraft = Boolean(activeDraft && activeDraft.status === "Draft" && isBomSubmitReady && isLaborSubmitReady && isOverheadSubmitReady);

    const handleSelectProduct = (id: string) => {
        setSelectedProductId(id);
        router.replace(`/mm/inventory-warehousing/finished-goods-summary?productId=${encodeURIComponent(id)}`);
    };

    const handleStartOrReviseDraft = async () => {
        if (!selectedProduct) return;
        setStartingDraft(true);
        try {
            const res = await initiateDraft({
                productId: Number(selectedProduct.id),
                sourceVersionId: activeVersion ? activeVersion.version_id : null,
                baseQuantity: activeVersion?.base_quantity ? Number(activeVersion.base_quantity) : 1,
                expectedYieldPercentage: activeVersion?.expected_yield_percentage ? Number(activeVersion.expected_yield_percentage) : 100
            });
            toast.success(`Draft "${String(res.versionName || "Specification")}" created.`);
            await loadSpec(Number(selectedProduct.id));
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to start draft.");
        } finally {
            setStartingDraft(false);
        }
    };

    const handleRequestSubmit = () => {
        if (!activeDraft || !selectedProduct) return;
        if (!canSubmitDraft) {
            const missing: string[] = [];
            if (!isBomSubmitReady) missing.push(`BOM & Routes (${bomStatus}${workingRoutes.length === 0 ? ", no routes" : ""})`);
            if (!isLaborSubmitReady) missing.push(`Direct Labor (${laborStatus})`);
            if (!isOverheadSubmitReady) missing.push(`Manufacturing Overhead (${overheadStatus})`);
            toast.error(`Cannot submit yet. Please complete: ${missing.join(", ")}.`);
            return;
        }
        setConfirmModal({
            isOpen: true,
            title: "Submit Specification for Approval?",
            description: `Submitting "${activeDraft.version_name}" will lock BOM, Direct Labor, and Manufacturing Overhead in read-only mode pending QA & Management review.`,
            confirmText: "Submit for Approval",
            cancelText: "Keep Editing",
            variant: "primary",
            icon: "check",
            onCancel: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
            onConfirm: async () => {
                setConfirmModal(prev => ({ ...prev, isOpen: false }));
                setSubmitting(true);
                try {
                    await submitDraftForApproval(activeDraft.draft_id);
                    toast.success(`"${activeDraft.version_name}" submitted for approval!`);
                    await loadSpec(Number(selectedProduct.id));
                } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Failed to submit draft.");
                } finally {
                    setSubmitting(false);
                }
            }
        });
    };

    const handleReopenDraft = async () => {
        if (!activeDraft || !selectedProduct) return;
        setReopening(true);
        try {
            await reopenDraft(activeDraft.draft_id);
            toast.success(`"${activeDraft.version_name}" reopened for editing.`);
            await loadSpec(Number(selectedProduct.id));
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to reopen draft.");
        } finally {
            setReopening(false);
        }
    };

    const handleCancelDraft = async (reason: string) => {
        if (!activeDraft || !selectedProduct) return;
        setCancelling(true);
        try {
            await cancelDraft(activeDraft.draft_id, reason);
            setIsCancelModalOpen(false);
            toast.success(`Revision draft "${activeDraft.version_name}" cancelled.`);
            await loadSpec(Number(selectedProduct.id));
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to cancel revision draft.");
        } finally {
            setCancelling(false);
        }
    };

    const productIdParam = selectedProduct ? `?productId=${encodeURIComponent(selectedProduct.id)}` : "";

    const headerActions = activeDraft?.status === "Draft" ? (
        <div className="flex flex-wrap items-center gap-2">
            <button
                type="button"
                onClick={() => setIsCancelModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15 transition cursor-pointer"
            >
                <Undo2 className="h-3.5 w-3.5" />
                Cancel Revision
            </button>
            <button
                type="button"
                disabled={submitting}
                onClick={handleRequestSubmit}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-2xs transition cursor-pointer ${
                    canSubmitDraft
                        ? "bg-primary text-primary-foreground hover:opacity-90"
                        : "border bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
            >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Submit for Approval
            </button>
        </div>
    ) : activeDraft?.status === "Pending Approval" ? (
        <div className="flex flex-wrap items-center gap-2">
            <button
                type="button"
                disabled={reopening}
                onClick={handleReopenDraft}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition cursor-pointer"
            >
                {reopening ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Edit3 className="h-3.5 w-3.5" />}
                Cancel &amp; Edit Again
            </button>
            <button
                type="button"
                onClick={() => setIsCancelModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15 transition cursor-pointer"
            >
                <Undo2 className="h-3.5 w-3.5" />
                Cancel Revision
            </button>
        </div>
    ) : null;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                <div className="space-y-0.5">
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <ClipboardCheck className="h-5 w-5 text-primary" />
                        Specification Summary &amp; Approval Submission
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Review BOM, Direct Labor, and Manufacturing Overhead cost rollups, verify department readiness, and submit for QA approval.
                    </p>
                </div>
            </div>

            {loadError && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{loadError}</span>
                    </div>
                    <button type="button" onClick={loadMetadata} className="inline-flex items-center gap-1 rounded-md border border-destructive/40 px-2.5 py-1 font-semibold cursor-pointer">
                        <RotateCcw className="h-3.5 w-3.5" /> Retry
                    </button>
                </div>
            )}

            <DraftContextHeader
                currentSection="summary"
                products={products}
                selectedProduct={selectedProduct}
                onSelectProduct={handleSelectProduct}
                activeDraft={activeDraft}
                activeVersion={activeVersion}
                loadingSpec={loadingMeta || loadingSpec}
                startingDraft={startingDraft}
                onStartOrReviseDraft={handleStartOrReviseDraft}
                rightExtraActions={headerActions}
            />

            {/* Department Readiness Checklist (Shown when a Draft is open) */}
            {activeDraft && (
                <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border bg-card p-4 shadow-2xs space-y-3"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            Department Readiness Checklist — {activeDraft.version_name}
                        </h2>
                        <span className={`text-xs font-semibold ${
                            activeDraft.status === "Pending Approval"
                                ? "text-blue-600 dark:text-blue-400"
                                : canSubmitDraft
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-amber-600 dark:text-amber-400"
                        }`}>
                            {activeDraft.status === "Pending Approval"
                                ? "Submitted — Locked Pending Approval"
                                : canSubmitDraft
                                    ? "All sections ready — Safe to Submit for Approval"
                                    : "Complete remaining sections before submitting"}
                        </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {[
                            {
                                title: "1. BOM & Routes",
                                status: bomStatus,
                                updatedAt: activeDraft.bom_updated_at,
                                note: workingRoutes.length === 0 ? "No route steps defined yet" : `${workingRoutes.length} route step(s), ${flatBomItems.length} material(s)`,
                                href: `/mm/inventory-warehousing/finished-goods-bom${productIdParam}`
                            },
                            {
                                title: "2. Direct Labor",
                                status: laborStatus,
                                updatedAt: activeDraft.labor_updated_at,
                                note: laborStatus === "N/A"
                                    ? `N/A: ${activeDraft.labor_na_reason || "No reason provided"}`
                                    : `${(workingDetails.labor_positions || []).length} labor position(s)`,
                                href: `/mm/inventory-warehousing/direct-labor-standards${productIdParam}`
                            },
                            {
                                title: "3. Manufacturing Overhead",
                                status: overheadStatus,
                                updatedAt: activeDraft.overhead_updated_at,
                                note: overheadStatus === "N/A"
                                    ? `N/A: ${activeDraft.overhead_na_reason || "No reason provided"}`
                                    : `${(workingDetails.overhead_items || []).length} overhead line(s)`,
                                href: `/mm/inventory-warehousing/manufacturing-overhead${productIdParam}`
                            }
                        ].map((card) => {
                            const { cls, icon: Icon } = getChecklistBadge(card.status);
                            return (
                                <div key={card.title} className="rounded-lg border bg-background p-3 flex flex-col justify-between gap-2 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-semibold">{card.title}</span>
                                        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cls}`}>
                                            <Icon className="h-3 w-3 shrink-0" />
                                            {card.status}
                                        </span>
                                    </div>
                                    <div className="text-[11px] text-muted-foreground truncate" title={card.note}>
                                        {card.note}
                                    </div>
                                    <div className="flex items-center justify-between gap-2 pt-1 border-t text-[11px]">
                                        <span className="text-muted-foreground truncate">
                                            {card.updatedAt ? formatDateTime(card.updatedAt) : "-"}
                                        </span>
                                        <Link href={card.href} className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline shrink-0">
                                            Open <ArrowUpRight className="h-3 w-3" />
                                        </Link>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </motion.div>
            )}

            {loadingMeta || loadingSpec ? (
                <CostingTabSkeleton />
            ) : !selectedProduct || (!activeDraft && !activeVersion) ? (
                <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-dashed bg-card p-10 text-center space-y-3"
                >
                    <ClipboardCheck className="h-8 w-8 mx-auto text-muted-foreground opacity-50" />
                    <h2 className="text-sm font-semibold">No Specification to Summarize Yet</h2>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                        Start an initial specification to define BOM, Direct Labor, and Manufacturing Overhead before reviewing cost rollups and submitting for approval.
                    </p>
                    <button
                        type="button"
                        disabled={startingDraft || !selectedProduct}
                        onClick={handleStartOrReviseDraft}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground cursor-pointer"
                    >
                        {startingDraft ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitFork className="h-3.5 w-3.5" />}
                        Start Initial Specification
                    </button>
                </motion.div>
            ) : (
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <CostRollupTab
                        standardPrice={standardPrice}
                        standardCogs={standardBreakdown.unitCost}
                        standardBreakdown={standardBreakdown}
                        standardOverheads={standardOverheads}
                        standardGrossProfit={standardMargin.grossProfit}
                        standardGrossMarginPercent={standardMargin.grossMarginPercent}
                        standardNetProfit={standardMargin.netProfit}
                        standardNetMarginPercent={standardMargin.netMarginPercent}
                        simulationYield={simulationYield}
                        setSimulationYield={setSimulationYield}
                        simulationTargetPrice={simulationTargetPrice}
                        setSimulationTargetPrice={setSimulationTargetPrice}
                        simulationPriceOverrides={simulationPriceOverrides}
                        setSimulationPriceOverrides={setSimulationPriceOverrides}
                        editedBOM={flatBomItems}
                        selectedProduct={selectedProduct}
                        selectedVersionId={activeDraft ? activeDraft.draft_id : activeVersion?.version_id}
                        simulatedGrossProfit={simulatedMargin.grossProfit}
                        simulatedGrossMarginPercent={simulatedMargin.grossMarginPercent}
                        simulatedNetProfit={simulatedMargin.netProfit}
                        simulatedCogs={simulatedBreakdown.unitCost}
                        simulatedBreakdown={simulatedBreakdown}
                        simulatedOverheads={simulatedOverheads}
                        simulatedNetMarginPercent={simulatedMargin.netMarginPercent}
                        simulatedForexRate={simulatedForexRate}
                        setSimulatedForexRate={setSimulatedForexRate}
                        versionOverheadItems={workingDetails.overhead_items || []}
                    />
                </motion.div>
            )}

            <CancelRevisionModal
                isOpen={isCancelModalOpen}
                onClose={() => setIsCancelModalOpen(false)}
                versionName={activeDraft?.version_name}
                draftId={activeDraft?.draft_id}
                onConfirm={handleCancelDraft}
                isCancelling={cancelling}
            />

            <ConfirmActionModal {...confirmModal} />
        </div>
    );
}
