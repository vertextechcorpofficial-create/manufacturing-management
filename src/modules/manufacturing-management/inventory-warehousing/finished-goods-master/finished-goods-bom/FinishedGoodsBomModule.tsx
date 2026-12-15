"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { GitFork, Save, CheckCircle2, Loader2, AlertCircle, RotateCcw, Plus } from "lucide-react";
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
    type ActiveVersionInfo,
    type VersionSelection
} from "./components/DraftContextHeader";
import { CreateVersionModal, type CreateVersionPayload } from "./components/CreateVersionModal";
import { VersionRecipeSkeleton } from "./components/FinishedGoodsSkeleton";
import { ScrollTopBottomButtons } from "./components/ScrollTopBottomButtons";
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
    const containerRef = useRef<HTMLDivElement>(null);
    const searchParams = useSearchParams();
    const router = useRouter();
    const requestedProductId = searchParams.get("productId");
    const requestedDraftId = searchParams.get("draftId");
    const requestedVersionId = searchParams.get("versionId");

    const [products, setProducts] = useState<Product[]>([]);
    const [allCatalogProducts, setAllCatalogProducts] = useState<BFFCatalogProduct[]>([]);
    const [operationTypes, setOperationTypes] = useState<OperationType[]>([]);
    const [workCenters, setWorkCenters] = useState<WorkCenter[]>([]);
    const [qaTemplates, setQaTemplates] = useState<QATemplate[]>([]);
    const [units, setUnits] = useState<Unit[]>([]);

    const [selectedProductId, setSelectedProductId] = useState<string>("");
    const [versions, setVersions] = useState<ActiveVersionInfo[]>([]);
    const [drafts, setDrafts] = useState<DraftSummaryInfo[]>([]);
    const [rawDrafts, setRawDrafts] = useState<Record<string, unknown>[]>([]);
    const [selection, setSelection] = useState<VersionSelection>(null);

    const [editedVersionDetails, setEditedVersionDetails] = useState<Partial<ProductVersion>>({});
    const [editedRoutes, setEditedRoutes] = useState<RouteStep[]>([]);

    const [loadingMeta, setLoadingMeta] = useState(true);
    const [loadingSpec, setLoadingSpec] = useState(false);
    const [creatingVersion, setCreatingVersion] = useState(false);
    const [saving, setSaving] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [createModalState, setCreateModalState] = useState<{
        isOpen: boolean;
        mode: "blank" | "duplicate";
    }>({ isOpen: false, mode: "blank" });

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

    const applySelection = useCallback(async (
        productId: number,
        target: VersionSelection,
        versionList: ActiveVersionInfo[],
        draftList: Record<string, unknown>[]
    ) => {
        setSelection(target);
        setHasUnsavedChanges(false);

        if (!target) {
            setEditedVersionDetails({});
            setEditedRoutes([]);
            return;
        }

        if (target.kind === "draft") {
            const foundDraft = draftList.find(d => Number(d.draft_id) === target.id);
            if (foundDraft) {
                setEditedVersionDetails({
                    version_id: Number(foundDraft.draft_id),
                    draft_id: Number(foundDraft.draft_id),
                    is_draft: true,
                    version_name: String(foundDraft.version_name || ""),
                    status: String(foundDraft.status || "Draft"),
                    base_quantity: Number(foundDraft.base_quantity ?? 1),
                    expected_yield_percentage: Number(foundDraft.expected_yield_percentage ?? 100),
                    is_auto_base_qty: Boolean(foundDraft.is_auto_base_qty),
                    uom_id: foundDraft.uom_id ? Number(foundDraft.uom_id) : null
                });
                setEditedRoutes(Array.isArray(foundDraft.routes) ? (foundDraft.routes as RouteStep[]) : []);
                return;
            }
        }

        if (target.kind === "version") {
            const foundVer = versionList.find(v => v.version_id === target.id);
            if (foundVer) {
                const full = await fetchApprovedVersionDetails(productId, foundVer.version_id);
                setEditedVersionDetails(full || {
                    version_id: foundVer.version_id,
                    version_name: foundVer.version_name,
                    status: foundVer.status,
                    is_primary: foundVer.is_primary,
                    base_quantity: Number(foundVer.base_quantity ?? 1),
                    expected_yield_percentage: Number(foundVer.expected_yield_percentage ?? 100)
                });
                setEditedRoutes(Array.isArray(full?.routes) ? full.routes : []);
            }
        }
    }, []);

    const loadProductSpec = useCallback(async (
        productId: number,
        preferredSelection?: VersionSelection
    ) => {
        setLoadingSpec(true);
        try {
            const [verList, draftList] = await Promise.all([
                fetchVersions(productId),
                fetchActiveDrafts(productId)
            ]);

            const mappedVersions: ActiveVersionInfo[] = verList.map(v => ({
                version_id: v.version_id,
                version_name: v.version_name,
                status: v.status,
                is_primary: Boolean(v.is_primary),
                base_quantity: v.base_quantity,
                expected_yield_percentage: v.expected_yield_percentage,
                rejection_reason: v.rejection_reason ?? null
            }));

            const mappedDrafts = draftList as unknown as DraftSummaryInfo[];
            const draftNames = new Set(mappedDrafts.map(d => d.version_name.trim().toLowerCase()));
            const visibleVersions = mappedVersions.filter(
                v => !(v.status === "Draft" && draftNames.has(v.version_name.trim().toLowerCase()))
            );
            setVersions(visibleVersions);
            setDrafts(mappedDrafts);
            setRawDrafts(draftList);

            // Pick target selection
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
            toast.error(err instanceof Error ? err.message : "Failed to load product BOM.");
        } finally {
            setLoadingSpec(false);
        }
    }, [requestedDraftId, requestedVersionId, applySelection]);

    useEffect(() => {
        if (selectedProduct) {
            loadProductSpec(Number(selectedProduct.id));
        }
    }, [selectedProduct, loadProductSpec]);

    const activeDraft = useMemo(
        () => (selection?.kind === "draft" ? drafts.find(d => d.draft_id === selection.id) || null : null),
        [selection, drafts]
    );

    const selectedVersion = useMemo(
        () => (selection?.kind === "version" ? versions.find(v => v.version_id === selection.id) || null : null),
        [selection, versions]
    );

    const updateUrlParams = useCallback((productId: string, sel: VersionSelection) => {
        const params = new URLSearchParams({ productId });
        if (sel?.kind === "draft") params.set("draftId", String(sel.id));
        else if (sel?.kind === "version") params.set("versionId", String(sel.id));
        router.replace(`/mm/inventory-warehousing/finished-goods-master/finished-goods-bom?${params.toString()}`);
    }, [router]);

    const handleSelectProduct = (id: string) => {
        setSelectedProductId(id);
        router.replace(`/mm/inventory-warehousing/finished-goods-master/finished-goods-bom?productId=${encodeURIComponent(id)}`);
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
            setCreateModalState(prev => ({ ...prev, isOpen: false }));
            toast.success(
                payload.mode === "duplicate"
                    ? `Duplicated into new draft "${payload.versionName}".`
                    : `Created new blank draft "${payload.versionName}".`
            );
            const nextSel: VersionSelection = newDraftId > 0 ? { kind: "draft", id: newDraftId } : null;
            if (nextSel) updateUrlParams(selectedProduct.id, nextSel);
            await loadProductSpec(Number(selectedProduct.id), nextSel);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to create version.");
        } finally {
            setCreatingVersion(false);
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
                    is_auto_base_qty: Boolean(editedVersionDetails.is_auto_base_qty),
                    uom_id: selectedProduct.baseUomId ?? undefined
                },
                routes: editedRoutes,
                bomStatus: markReady ? "Ready" : undefined
            });
            setHasUnsavedChanges(false);
            if (res.draft) {
                const updatedInfo = res.draft as unknown as DraftSummaryInfo;
                setDrafts(prev => prev.map(d => (d.draft_id === updatedInfo.draft_id ? updatedInfo : d)));
                setRawDrafts(prev => prev.map(d => (Number(d.draft_id) === updatedInfo.draft_id ? res.draft : d)));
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
        <div ref={containerRef} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                <div className="space-y-0.5">
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <GitFork className="h-5 w-5 text-primary" />
                        BOM &amp; Production Line
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Configure batch sizing, production line steps, QA template links, and BOM materials. Approved versions are locked—duplicate or create a new version to edit.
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
                versions={versions}
                drafts={drafts}
                selection={selection}
                onSelectVersionOrDraft={handleSelectVersionOrDraft}
                activeDraft={activeDraft}
                selectedVersion={selectedVersion}
                loadingSpec={loadingMeta || loadingSpec}
                onOpenNewVersion={() => setCreateModalState({ isOpen: true, mode: "blank" })}
                onOpenDuplicate={() => setCreateModalState({ isOpen: true, mode: "duplicate" })}
            />

            {loadingMeta || loadingSpec ? (
                <VersionRecipeSkeleton />
            ) : !activeDraft && !selectedVersion ? (
                <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-dashed bg-card p-10 text-center space-y-3"
                >
                    <GitFork className="h-8 w-8 mx-auto text-muted-foreground opacity-50" />
                    <h2 className="text-sm font-semibold">No Specification Yet</h2>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                        This finished good does not have any BOM version yet. Create its first version to define batch size, steps, and ingredients.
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
                        productBaseUom={selectedProduct?.baseUom}
                        isVersionLocked={isVersionLocked}
                    />
                </motion.div>
            )}

            {selectedProduct && (
                <CreateVersionModal
                    isOpen={createModalState.isOpen}
                    initialMode={createModalState.mode}
                    initialSource={selection}
                    productSku={selectedProduct.sku}
                    productName={selectedProduct.title}
                    baseUom={selectedProduct.baseUom}
                    versions={versions}
                    drafts={drafts}
                    creating={creatingVersion}
                    onClose={() => setCreateModalState(prev => ({ ...prev, isOpen: false }))}
                    onSubmit={handleCreateVersion}
                />
            )}

            <ScrollTopBottomButtons containerRef={containerRef} />
        </div>
    );
}
