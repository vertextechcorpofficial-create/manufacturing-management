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
    Star,
    Copy,
    Plus,
    Layers,
    Eye,
    Archive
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
    type DraftSectionStatus,
    type VersionSelection
} from "./components/DraftContextHeader";
import { CreateVersionModal, type CreateVersionPayload } from "./components/CreateVersionModal";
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
    setPrimaryVersion,
    archiveVersion,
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
    const requestedDraftId = searchParams.get("draftId");
    const requestedVersionId = searchParams.get("versionId");
    const { formatDateTime } = useTimeZone();

    const [products, setProducts] = useState<Product[]>([]);
    const [allCatalogProducts, setAllCatalogProducts] = useState<BFFCatalogProduct[]>([]);
    const [workCenters, setWorkCenters] = useState<WorkCenter[]>([]);

    const [selectedProductId, setSelectedProductId] = useState<string>("");
    const [versions, setVersions] = useState<ActiveVersionInfo[]>([]);
    const [drafts, setDrafts] = useState<DraftSummaryInfo[]>([]);
    const [rawDrafts, setRawDrafts] = useState<Record<string, unknown>[]>([]);
    const [selection, setSelection] = useState<VersionSelection>(null);

    const [workingDetails, setWorkingDetails] = useState<Partial<ProductVersion>>({});
    const [workingRoutes, setWorkingRoutes] = useState<RouteStep[]>([]);

    const [loadingMeta, setLoadingMeta] = useState(true);
    const [loadingSpec, setLoadingSpec] = useState(false);
    const [creatingVersion, setCreatingVersion] = useState(false);
    const [settingPrimary, setSettingPrimary] = useState(false);
    const [archiving, setArchiving] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [reopening, setReopening] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [createModalState, setCreateModalState] = useState<{
        isOpen: boolean;
        mode: "blank" | "duplicate";
        sourceOverride?: VersionSelection;
    }>({ isOpen: false, mode: "blank" });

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

    const applySelection = useCallback(async (
        productId: number,
        target: VersionSelection,
        versionList: ActiveVersionInfo[],
        draftList: Record<string, unknown>[]
    ) => {
        setSelection(target);

        if (!target) {
            setWorkingDetails({});
            setWorkingRoutes([]);
            setSimulationYield(100);
            return;
        }

        if (target.kind === "draft") {
            const foundDraft = draftList.find(d => Number(d.draft_id) === target.id);
            if (foundDraft) {
                const draftOverheads = Array.isArray(foundDraft.overheads)
                    ? (foundDraft.overheads as VersionOverheadItem[])
                    : [];
                const totalOvh = draftOverheads.length > 0
                    ? draftOverheads.filter(o => o.is_active !== false).reduce((s, o) => s + Number(o.cost_per_unit || 0), 0)
                    : Number(foundDraft.custom_overhead ?? 0);

                setWorkingDetails({
                    version_id: Number(foundDraft.draft_id),
                    draft_id: Number(foundDraft.draft_id),
                    is_draft: true,
                    version_name: String(foundDraft.version_name || ""),
                    status: String(foundDraft.status || "Draft"),
                    base_quantity: Number(foundDraft.base_quantity ?? 1),
                    expected_yield_percentage: Number(foundDraft.expected_yield_percentage ?? 100),
                    custom_overhead: totalOvh,
                    labor_positions: Array.isArray(foundDraft.labor_positions)
                        ? (foundDraft.labor_positions as VersionLaborPosition[])
                        : [],
                    overhead_items: draftOverheads
                });
                setWorkingRoutes(Array.isArray(foundDraft.routes) ? (foundDraft.routes as RouteStep[]) : []);
                setSimulationYield(Number(foundDraft.expected_yield_percentage ?? 100));
                return;
            }
        }

        if (target.kind === "version") {
            const foundVer = versionList.find(v => v.version_id === target.id);
            if (foundVer) {
                const full = await fetchApprovedVersionDetails(productId, foundVer.version_id);
                setWorkingDetails(full || {
                    version_id: foundVer.version_id,
                    version_name: foundVer.version_name,
                    status: foundVer.status,
                    is_primary: foundVer.is_primary,
                    base_quantity: Number(foundVer.base_quantity ?? 1),
                    expected_yield_percentage: Number(foundVer.expected_yield_percentage ?? 100)
                });
                setWorkingRoutes(Array.isArray(full?.routes) ? full.routes : []);
                setSimulationYield(Number(full?.expected_yield_percentage ?? foundVer.expected_yield_percentage ?? 100));
            }
        }
    }, []);

    const loadSpec = useCallback(async (
        productId: number,
        preferredSelection?: VersionSelection
    ) => {
        setLoadingSpec(true);
        try {
            const [verList, draftList] = await Promise.all([
                fetchVersions(productId),
                fetchActiveDrafts(productId)
            ]);

            const mappedVersions: ActiveVersionInfo[] = verList.map(v => {
                const extra = v as unknown as {
                    source_version_id?: number | null;
                    copied_from_name?: string | null;
                    labor_status?: string | null;
                    labor_na_reason?: string | null;
                    overhead_status?: string | null;
                    overhead_na_reason?: string | null;
                };
                return {
                    version_id: v.version_id,
                    source_version_id: extra.source_version_id ?? null,
                    copied_from_name: extra.copied_from_name ?? null,
                    labor_status: extra.labor_status ?? null,
                    labor_na_reason: extra.labor_na_reason ?? null,
                    overhead_status: extra.overhead_status ?? null,
                    overhead_na_reason: extra.overhead_na_reason ?? null,
                    version_name: v.version_name,
                    status: v.status,
                    is_primary: Boolean(v.is_primary),
                    base_quantity: v.base_quantity,
                    expected_yield_percentage: v.expected_yield_percentage,
                    rejection_reason: v.rejection_reason ?? null
                };
            });

            const mappedDrafts = draftList as unknown as DraftSummaryInfo[];
            const draftNames = new Set(mappedDrafts.map(d => d.version_name.trim().toLowerCase()));
            const visibleVersions = mappedVersions.filter(
                v => !(v.status === "Draft" && draftNames.has(v.version_name.trim().toLowerCase()))
            );
            setVersions(visibleVersions);
            setDrafts(mappedDrafts);
            setRawDrafts(draftList);

            let nextSel: VersionSelection = null;
            if (preferredSelection?.kind === "draft" && mappedDrafts.some(d => d.draft_id === preferredSelection.id)) {
                nextSel = preferredSelection;
            } else if (preferredSelection?.kind === "version" && visibleVersions.some(v => v.version_id === preferredSelection.id)) {
                nextSel = preferredSelection;
            } else if (requestedDraftId && mappedDrafts.some(d => d.draft_id === Number(requestedDraftId))) {
                nextSel = { kind: "draft", id: Number(requestedDraftId) };
            } else if (requestedVersionId && visibleVersions.some(v => v.version_id === Number(requestedVersionId))) {
                nextSel = { kind: "version", id: Number(requestedVersionId) };
            } else {
                const firstEditableDraft = mappedDrafts.find(d => d.status === "Draft" || d.status === "Revision Required");
                const firstPendingDraft = mappedDrafts.find(d => d.status === "Pending Approval");
                const primaryActive = visibleVersions.find(v => v.is_primary && v.status === "Active")
                    || visibleVersions.find(v => v.status === "Active")
                    || visibleVersions[0];

                if (firstEditableDraft) nextSel = { kind: "draft", id: firstEditableDraft.draft_id };
                else if (firstPendingDraft) nextSel = { kind: "draft", id: firstPendingDraft.draft_id };
                else if (primaryActive) nextSel = { kind: "version", id: primaryActive.version_id };
            }

            await applySelection(productId, nextSel, visibleVersions, draftList);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load specification summary.");
        } finally {
            setLoadingSpec(false);
        }
    }, [requestedDraftId, requestedVersionId, applySelection]);

    useEffect(() => {
        if (selectedProduct) {
            setSimulationTargetPrice(selectedProduct.targetSellingPrice || 0);
            loadSpec(Number(selectedProduct.id));
        }
    }, [selectedProduct, loadSpec]);

    const activeDraft = useMemo(
        () => (selection?.kind === "draft" ? drafts.find(d => d.draft_id === selection.id) || null : null),
        [selection, drafts]
    );

    const selectedVersion = useMemo(
        () => (selection?.kind === "version" ? versions.find(v => v.version_id === selection.id) || null : null),
        [selection, versions]
    );

    const versionNameById = useMemo(
        () => new Map(versions.map(v => [v.version_id, v.version_name])),
        [versions]
    );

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

    // Readiness evaluation (supports Inherited on approved duplicates)
    const bomStatus: DraftSectionStatus = activeDraft?.bom_status || "Pending";
    const laborStatus: DraftSectionStatus = activeDraft?.labor_status || "Pending";
    const overheadStatus: DraftSectionStatus = activeDraft?.overhead_status || "Pending";

    const isBomSubmitReady = (bomStatus === "Ready" || bomStatus === "Inherited") && workingRoutes.length > 0;
    const isLaborSubmitReady = laborStatus === "Ready" || laborStatus === "Inherited" || laborStatus === "N/A";
    const isOverheadSubmitReady = overheadStatus === "Ready" || overheadStatus === "Inherited" || overheadStatus === "N/A";
    const canSubmitDraft = Boolean(activeDraft && activeDraft.status === "Draft" && isBomSubmitReady && isLaborSubmitReady && isOverheadSubmitReady);

    const updateUrlParams = useCallback((productId: string, sel: VersionSelection) => {
        const params = new URLSearchParams({ productId });
        if (sel?.kind === "draft") params.set("draftId", String(sel.id));
        else if (sel?.kind === "version") params.set("versionId", String(sel.id));
        router.replace(`/mm/inventory-warehousing/finished-goods-master/finished-goods-summary?${params.toString()}`);
    }, [router]);

    const handleSelectProduct = (id: string) => {
        setSelectedProductId(id);
        router.replace(`/mm/inventory-warehousing/finished-goods-master/finished-goods-summary?productId=${encodeURIComponent(id)}`);
    };

    const handleSelectVersionOrDraft = async (sel: { kind: "draft" | "version"; id: number }) => {
        if (!selectedProduct) return;
        setLoadingSpec(true);
        try {
            await applySelection(Number(selectedProduct.id), sel, versions, rawDrafts);
            updateUrlParams(selectedProduct.id, sel);
        } finally {
            setLoadingSpec(false);
        }
    };

    const handleCreateVersion = async (payload: CreateVersionPayload) => {
        if (!selectedProduct) return;
        setCreatingVersion(true);
        try {
            const res = await initiateDraft({
                productId: Number(selectedProduct.id),
                mode: payload.mode,
                versionName: payload.versionName,
                sourceVersionId: payload.sourceVersionId ?? null,
                sourceDraftId: payload.sourceDraftId ?? null,
                baseQuantity: payload.baseQuantity,
                uomId: selectedProduct.baseUomId ?? undefined,
                expectedYieldPercentage: payload.expectedYieldPercentage
            });
            const newDraftId = Number(res.draftId ?? (res.draft as { draft_id?: number } | undefined)?.draft_id);
            setCreateModalState({ isOpen: false, mode: "blank" });
            toast.success(
                payload.mode === "duplicate"
                    ? `Duplicated into new draft "${payload.versionName}".`
                    : `Created new blank draft "${payload.versionName}".`
            );
            const nextSel: VersionSelection = newDraftId > 0 ? { kind: "draft", id: newDraftId } : null;
            if (nextSel) updateUrlParams(selectedProduct.id, nextSel);
            await loadSpec(Number(selectedProduct.id), nextSel);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to create version.");
        } finally {
            setCreatingVersion(false);
        }
    };

    const handleRequestSetPrimary = (ver: ActiveVersionInfo) => {
        if (!selectedProduct) return;
        setConfirmModal({
            isOpen: true,
            title: `Set "${ver.version_name}" as Primary Version?`,
            description: `New Job Orders and standard costing for ${selectedProduct.sku} will default to "${ver.version_name}". Other approved versions remain Active and selectable.`,
            confirmText: "Set as Primary",
            cancelText: "Cancel",
            variant: "success",
            icon: "star",
            onCancel: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
            onConfirm: async () => {
                setConfirmModal(prev => ({ ...prev, isOpen: false }));
                setSettingPrimary(true);
                try {
                    await setPrimaryVersion(Number(selectedProduct.id), ver.version_id);
                    toast.success(`"${ver.version_name}" is now the Primary default version.`);
                    await loadSpec(Number(selectedProduct.id), { kind: "version", id: ver.version_id });
                } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Failed to update primary version.");
                } finally {
                    setSettingPrimary(false);
                }
            }
        });
    };

    const handleRequestArchiveVersion = (ver: ActiveVersionInfo) => {
        if (!selectedProduct) return;
        setConfirmModal({
            isOpen: true,
            title: `Archive "${ver.version_name}"?`,
            description: `This will soft-delete "${ver.version_name}" from active version lists while keeping historical Job Orders and audit records intact.`,
            confirmText: "Archive Version",
            cancelText: "Cancel",
            variant: "danger",
            icon: "warning",
            onCancel: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
            onConfirm: async () => {
                setConfirmModal(prev => ({ ...prev, isOpen: false }));
                setArchiving(true);
                try {
                    await archiveVersion(Number(selectedProduct.id), ver.version_id);
                    toast.success(`"${ver.version_name}" archived.`);
                    await loadSpec(Number(selectedProduct.id), null);
                } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Failed to archive version.");
                } finally {
                    setArchiving(false);
                }
            }
        });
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
                    await loadSpec(Number(selectedProduct.id), { kind: "draft", id: activeDraft.draft_id });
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
            await loadSpec(Number(selectedProduct.id), { kind: "draft", id: activeDraft.draft_id });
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
            toast.success(`Draft "${activeDraft.version_name}" cancelled.`);
            await loadSpec(Number(selectedProduct.id), null);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to cancel draft.");
        } finally {
            setCancelling(false);
        }
    };

    const sectionQuerySuffix = useMemo(() => {
        if (!selectedProduct) return "";
        const params = new URLSearchParams({ productId: selectedProduct.id });
        if (selection?.kind === "draft") params.set("draftId", String(selection.id));
        else if (selection?.kind === "version") params.set("versionId", String(selection.id));
        return `?${params.toString()}`;
    }, [selectedProduct, selection]);

    const headerActions = activeDraft?.status === "Draft" ? (
        <div className="flex flex-wrap items-center gap-2">
            <button
                type="button"
                onClick={() => setIsCancelModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15 transition cursor-pointer"
            >
                <Undo2 className="h-3.5 w-3.5" />
                Cancel Draft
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
                Cancel Draft
            </button>
        </div>
    ) : selectedVersion && selectedVersion.status === "Active" && !selectedVersion.is_primary ? (
        <div className="flex flex-wrap items-center gap-2">
            <button
                type="button"
                disabled={settingPrimary}
                onClick={() => handleRequestSetPrimary(selectedVersion)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 transition cursor-pointer"
            >
                {settingPrimary ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Star className="h-3.5 w-3.5" />}
                Set as Primary
            </button>
            <button
                type="button"
                disabled={archiving}
                onClick={() => handleRequestArchiveVersion(selectedVersion)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15 disabled:opacity-50 transition cursor-pointer"
            >
                {archiving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
                Archive
            </button>
        </div>
    ) : null;

    const allVersionRows = useMemo(() => {
        const rows: Array<{
            key: string;
            kind: "draft" | "version";
            id: number;
            name: string;
            basedOn: string;
            status: string;
            isPrimary: boolean;
            baseQty: number | null;
            yieldPct: number | null;
            rawVersion?: ActiveVersionInfo;
        }> = [];

        drafts.forEach(d => {
            rows.push({
                key: `draft-${d.draft_id}`,
                kind: "draft",
                id: d.draft_id,
                name: d.version_name,
                basedOn: d.copied_from_name
                    || (d.source_version_id ? (versionNameById.get(Number(d.source_version_id)) || `Version #${d.source_version_id}`) : "New Major"),
                status: d.status,
                isPrimary: false,
                baseQty: d.base_quantity ?? null,
                yieldPct: d.expected_yield_percentage ?? null
            });
        });

        versions.forEach(v => {
            rows.push({
                key: `ver-${v.version_id}`,
                kind: "version",
                id: v.version_id,
                name: v.version_name,
                basedOn: v.copied_from_name
                    || (v.source_version_id ? (versionNameById.get(Number(v.source_version_id)) || `Version #${v.source_version_id}`) : "Approved Production"),
                status: v.status,
                isPrimary: Boolean(v.is_primary),
                baseQty: v.base_quantity ?? null,
                yieldPct: v.expected_yield_percentage ?? null,
                rawVersion: v
            });
        });

        return rows;
    }, [drafts, versions, versionNameById]);

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                <div className="space-y-0.5">
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <ClipboardCheck className="h-5 w-5 text-primary" />
                        Specification Summary &amp; Approval Submission
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Review BOM, Direct Labor, and Manufacturing Overhead cost rollups, manage all versions, set the Primary default, and submit drafts for QA approval.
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
                versions={versions}
                drafts={drafts}
                selection={selection}
                onSelectVersionOrDraft={handleSelectVersionOrDraft}
                activeDraft={activeDraft}
                selectedVersion={selectedVersion}
                loadingSpec={loadingMeta || loadingSpec}
                onOpenNewVersion={() => setCreateModalState({ isOpen: true, mode: "blank" })}
                onOpenDuplicate={() => setCreateModalState({ isOpen: true, mode: "duplicate", sourceOverride: selection })}
                rightExtraActions={headerActions}
            />

            {/* Department Readiness Checklist (Shown when a Draft is open) */}
            {activeDraft && (activeDraft.status === "Draft" || activeDraft.status === "Pending Approval") && (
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
                                title: "1. BOM & Production Line",
                                status: bomStatus,
                                updatedAt: activeDraft.bom_updated_at,
                                note: workingRoutes.length === 0 ? "No production line steps defined yet" : `${workingRoutes.length} step(s), ${flatBomItems.length} material(s)`,
                                href: `/mm/inventory-warehousing/finished-goods-master/finished-goods-bom${sectionQuerySuffix}`
                            },
                            {
                                title: "2. Direct Labor",
                                status: laborStatus,
                                updatedAt: activeDraft.labor_updated_at,
                                note: laborStatus === "N/A"
                                    ? `N/A: ${activeDraft.labor_na_reason || "No reason provided"}`
                                    : `${(workingDetails.labor_positions || []).length} labor position(s)`,
                                href: `/mm/inventory-warehousing/finished-goods-master/finished-goods-direct-labor${sectionQuerySuffix}`
                            },
                            {
                                title: "3. Manufacturing Overhead",
                                status: overheadStatus,
                                updatedAt: activeDraft.overhead_updated_at,
                                note: overheadStatus === "N/A"
                                    ? `N/A: ${activeDraft.overhead_na_reason || "No reason provided"}`
                                    : `${(workingDetails.overhead_items || []).length} overhead line(s)`,
                                href: `/mm/inventory-warehousing/finished-goods-master/finished-goods-overhead${sectionQuerySuffix}`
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

            {/* All Versions Overview Table for Selected Product */}
            {selectedProduct && allVersionRows.length > 0 && (
                <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                    <div className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <Layers className="h-4 w-4 text-primary" />
                            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                                All Versions for {selectedProduct.sku} ({allVersionRows.length})
                            </h2>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                            Approved versions are immutable. Click Duplicate to branch a new minor version (v1.1, v1.2...).
                        </span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="border-b bg-muted/30 text-muted-foreground font-semibold">
                                    <th className="px-4 py-2.5">Version</th>
                                    <th className="px-4 py-2.5">Origin</th>
                                    <th className="px-4 py-2.5">Status</th>
                                    <th className="px-4 py-2.5">Batch Qty / Yield</th>
                                    <th className="px-4 py-2.5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {allVersionRows.map((row) => {
                                    const isCurrent = selection?.kind === row.kind && selection.id === row.id;
                                    const statusCls = row.status === "Active"
                                        ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                        : row.status === "Pending Approval"
                                            ? "border-blue-500/35 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                                            : row.status === "Rejected"
                                                ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                                : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";

                                    return (
                                        <tr
                                            key={row.key}
                                            className={`transition ${isCurrent ? "bg-primary/6" : "hover:bg-muted/25"}`}
                                        >
                                            <td className="px-4 py-2.5 font-semibold">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {row.isPrimary && <Star className="h-3.5 w-3.5 text-emerald-500 fill-emerald-500 shrink-0" />}
                                                    <span>{row.name}</span>
                                                    {row.isPrimary && (
                                                        <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                                            Primary Default
                                                        </span>
                                                    )}
                                                    {isCurrent && (
                                                        <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                                            Viewing
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-4 py-2.5 text-muted-foreground">{row.basedOn}</td>
                                            <td className="px-4 py-2.5">
                                                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusCls}`}>
                                                    {row.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-2.5 tabular-nums text-muted-foreground">
                                                {row.baseQty !== null ? String(row.baseQty) : "-"} • {row.yieldPct !== null ? `${row.yieldPct}%` : "-"}
                                            </td>
                                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                                {isCurrent ? (
                                                    <span className="text-[11px] text-muted-foreground">Currently open</span>
                                                ) : (
                                                    <div className="inline-flex items-center gap-1.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSelectVersionOrDraft({ kind: row.kind, id: row.id })}
                                                            className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-[11px] font-semibold hover:bg-muted transition cursor-pointer"
                                                        >
                                                            <Eye className="h-3 w-3" /> Open
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setCreateModalState({
                                                                isOpen: true,
                                                                mode: "duplicate",
                                                                sourceOverride: { kind: row.kind, id: row.id }
                                                            })}
                                                            className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-[11px] font-semibold hover:bg-muted transition cursor-pointer"
                                                        >
                                                            <Copy className="h-3 w-3" /> Duplicate
                                                        </button>
                                                        {row.kind === "version" && row.status === "Active" && !row.isPrimary && row.rawVersion && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={settingPrimary}
                                                                    onClick={() => handleRequestSetPrimary(row.rawVersion!)}
                                                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
                                                                >
                                                                    <Star className="h-3 w-3" /> Set Primary
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={archiving}
                                                                    onClick={() => handleRequestArchiveVersion(row.rawVersion!)}
                                                                    className="inline-flex items-center gap-1 rounded-md border border-destructive/35 bg-destructive/10 px-2 py-1 text-[11px] font-semibold text-destructive hover:bg-destructive/15 transition cursor-pointer"
                                                                    title="Archive (Soft Delete) Version"
                                                                >
                                                                    <Archive className="h-3 w-3" />
                                                                </button>
                                                            </>
                                                        )}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {loadingMeta || loadingSpec ? (
                <CostingTabSkeleton />
            ) : !selectedProduct || (!activeDraft && !selectedVersion) ? (
                <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-dashed bg-card p-10 text-center space-y-3"
                >
                    <ClipboardCheck className="h-8 w-8 mx-auto text-muted-foreground opacity-50" />
                    <h2 className="text-sm font-semibold">No Specification to Summarize Yet</h2>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                        Create the first version to define BOM, Direct Labor, and Manufacturing Overhead before reviewing cost rollups and submitting for approval.
                    </p>
                    <button
                        type="button"
                        disabled={!selectedProduct}
                        onClick={() => setCreateModalState({ isOpen: true, mode: "blank" })}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground cursor-pointer"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        Create First Version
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
                        selectedVersionId={activeDraft ? activeDraft.draft_id : selectedVersion?.version_id}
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

            {selectedProduct && (
                <CreateVersionModal
                    isOpen={createModalState.isOpen}
                    initialMode={createModalState.mode}
                    initialSource={createModalState.sourceOverride ?? selection}
                    productSku={selectedProduct.sku}
                    productName={selectedProduct.title}
                    baseUom={selectedProduct.baseUom}
                    versions={versions}
                    drafts={drafts}
                    creating={creatingVersion}
                    onClose={() => setCreateModalState({ isOpen: false, mode: "blank" })}
                    onSubmit={handleCreateVersion}
                />
            )}
        </div>
    );
}
