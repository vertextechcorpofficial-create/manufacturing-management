"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { GitFork, Save, CheckCircle2, Loader2, AlertCircle, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import {
    Product,
    ProductVersion,
    OperationType,
    WorkCenter,
    QATemplate,
    Unit,
    BFFCatalogProduct,
    RouteStep
} from "./types";
import { RoutesBOMTab } from "./components/RoutesBOMTab";
import {
    DraftContextHeader,
    type DraftSummaryInfo,
    type ActiveVersionInfo
} from "./components/DraftContextHeader";
import { VersionRecipeSkeleton } from "./components/FinishedGoodsSkeleton";
import {
    fetchCatalogAndFinishedGoods,
    fetchOperations,
    fetchWorkCenters,
    fetchQATemplates,
    fetchUnits,
    fetchVersions,
    fetchActiveDrafts,
    fetchApprovedVersionDetails,
    initiateDraft,
    saveBomDraftSection
} from "./services/bom-api";

export default function FinishedGoodsBomModule() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const requestedProductId = searchParams.get("productId");

    const [products, setProducts] = useState<Product[]>([]);
    const [allCatalogProducts, setAllCatalogProducts] = useState<BFFCatalogProduct[]>([]);
    const [operationTypes, setOperationTypes] = useState<OperationType[]>([]);
    const [workCenters, setWorkCenters] = useState<WorkCenter[]>([]);
    const [qaTemplates, setQaTemplates] = useState<QATemplate[]>([]);
    const [units, setUnits] = useState<Unit[]>([]);

    const [selectedProductId, setSelectedProductId] = useState<string>("");
    const [activeDraft, setActiveDraft] = useState<DraftSummaryInfo | null>(null);
    const [activeVersion, setActiveVersion] = useState<ActiveVersionInfo | null>(null);
    const [editedVersionDetails, setEditedVersionDetails] = useState<Partial<ProductVersion>>({});
    const [editedRoutes, setEditedRoutes] = useState<RouteStep[]>([]);

    const [loadingMeta, setLoadingMeta] = useState(true);
    const [loadingSpec, setLoadingSpec] = useState(false);
    const [startingDraft, setStartingDraft] = useState(false);
    const [saving, setSaving] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const loadMetadata = useCallback(async () => {
        setLoadingMeta(true);
        setLoadError(null);
        try {
            const [{ products: fgList, allCatalogProducts: catalog }, ops, wcs, qas, unitList] = await Promise.all([
                fetchCatalogAndFinishedGoods(),
                fetchOperations(),
                fetchWorkCenters(),
                fetchQATemplates(),
                fetchUnits()
            ]);
            setProducts(fgList);
            setAllCatalogProducts(catalog);
            setOperationTypes(ops);
            setWorkCenters(wcs);
            setQaTemplates(qas);
            setUnits(unitList);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load BOM metadata.";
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

    const loadProductSpec = useCallback(async (productId: number) => {
        setLoadingSpec(true);
        setHasUnsavedChanges(false);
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
                setActiveDraft(openDraft as unknown as DraftSummaryInfo);
                setEditedVersionDetails({
                    version_id: Number(openDraft.draft_id),
                    draft_id: Number(openDraft.draft_id),
                    is_draft: true,
                    version_name: String(openDraft.version_name || ""),
                    status: String(openDraft.status || "Draft"),
                    base_quantity: Number(openDraft.base_quantity ?? 1),
                    expected_yield_percentage: Number(openDraft.expected_yield_percentage ?? 100),
                    is_auto_base_qty: Boolean(openDraft.is_auto_base_qty),
                    uom_id: openDraft.uom_id ? Number(openDraft.uom_id) : null
                });
                setEditedRoutes(Array.isArray(openDraft.routes) ? (openDraft.routes as RouteStep[]) : []);
            } else if (approved) {
                setActiveDraft(null);
                const full = await fetchApprovedVersionDetails(productId, approved.version_id);
                setEditedVersionDetails(full || approved);
                setEditedRoutes(Array.isArray(full?.routes) ? full.routes : []);
            } else {
                setActiveDraft(null);
                setEditedVersionDetails({});
                setEditedRoutes([]);
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load product BOM.");
        } finally {
            setLoadingSpec(false);
        }
    }, []);

    useEffect(() => {
        if (selectedProduct) {
            loadProductSpec(Number(selectedProduct.id));
        }
    }, [selectedProduct, loadProductSpec]);

    const handleSelectProduct = (id: string) => {
        setSelectedProductId(id);
        router.replace(`/mm/inventory-warehousing/finished-goods-bom?productId=${encodeURIComponent(id)}`);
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
            toast.success(`Draft "${String(res.versionName || "Specification")}" is ready for editing.`);
            await loadProductSpec(Number(selectedProduct.id));
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to start draft.");
        } finally {
            setStartingDraft(false);
        }
    };

    const isVersionLocked = !activeDraft || activeDraft.status !== "Draft";

    const handleSaveBom = async (markReady: boolean) => {
        if (!activeDraft || activeDraft.status !== "Draft" || !selectedProduct) return;

        const baseQty = Number(editedVersionDetails.base_quantity);
        const expectedYield = Number(editedVersionDetails.expected_yield_percentage);

        if (!Number.isFinite(baseQty) || baseQty <= 0) {
            toast.error("Base batch quantity must be greater than 0.");
            return;
        }
        if (!Number.isFinite(expectedYield) || expectedYield <= 0 || expectedYield > 100) {
            toast.error("Expected yield must be between 0.1% and 100%.");
            return;
        }
        if (markReady && editedRoutes.length === 0) {
            toast.error("Add at least one workstation route step before marking BOM Ready.");
            return;
        }

        setSaving(true);
        try {
            const res = await saveBomDraftSection({
                draftId: activeDraft.draft_id,
                details: {
                    base_quantity: baseQty,
                    expected_yield_percentage: expectedYield,
                    is_auto_base_qty: Boolean(editedVersionDetails.is_auto_base_qty)
                },
                routes: editedRoutes,
                bomStatus: markReady ? "Ready" : undefined
            });
            setHasUnsavedChanges(false);
            if (res.draft) {
                setActiveDraft(res.draft as unknown as DraftSummaryInfo);
                setEditedRoutes(Array.isArray(res.draft.routes) ? (res.draft.routes as RouteStep[]) : editedRoutes);
            }
            if (res.recheckTriggered && res.recheckTriggered.length > 0) {
                toast.warning(
                    `Saved! Because batch size or yield changed, ${res.recheckTriggered.join(" and ")} were flagged as Needs Recheck.`
                );
            } else {
                toast.success(markReady ? "BOM & Routes saved and marked Ready." : "BOM & Routes draft saved.");
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to save BOM.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                <div className="space-y-0.5">
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <GitFork className="h-5 w-5 text-primary" />
                        BOM &amp; Manufacturing Routes
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Configure batch sizing, workstation routings, QA template links, and BOM materials for the active revision draft.
                    </p>
                </div>

                {!isVersionLocked && (
                    <div className="flex flex-wrap items-center gap-2">
                        {hasUnsavedChanges && (
                            <span className="text-xs font-medium text-amber-600 dark:text-amber-400">Unsaved changes</span>
                        )}
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSaveBom(false)}
                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                        >
                            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                            Save Draft
                        </button>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSaveBom(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                        >
                            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                            Mark BOM Ready
                        </button>
                    </div>
                )}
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
                currentSection="bom"
                products={products}
                selectedProduct={selectedProduct}
                onSelectProduct={handleSelectProduct}
                activeDraft={activeDraft}
                activeVersion={activeVersion}
                loadingSpec={loadingMeta || loadingSpec}
                startingDraft={startingDraft}
                onStartOrReviseDraft={handleStartOrReviseDraft}
            />

            {loadingMeta || loadingSpec ? (
                <VersionRecipeSkeleton />
            ) : !activeDraft && !activeVersion ? (
                <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-dashed bg-card p-10 text-center space-y-3"
                >
                    <GitFork className="h-8 w-8 mx-auto text-muted-foreground opacity-50" />
                    <h2 className="text-sm font-semibold">No Specification Yet</h2>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                        This finished good does not have a BOM or routing specification yet. Start an initial specification to define its batch size, steps, and ingredients.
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
                    <RoutesBOMTab
                        editedRoutes={editedRoutes}
                        setEditedRoutes={setEditedRoutes}
                        operationTypes={operationTypes}
                        setOperationTypes={setOperationTypes}
                        workCenters={workCenters}
                        qaTemplates={qaTemplates}
                        units={units}
                        catalogProducts={allCatalogProducts}
                        setHasUnsavedChanges={setHasUnsavedChanges}
                        editedVersionDetails={editedVersionDetails}
                        setEditedVersionDetails={setEditedVersionDetails}
                        isVersionLocked={isVersionLocked}
                    />
                </motion.div>
            )}
        </div>
    );
}
