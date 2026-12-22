"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
    Calculator,
    Save,
    CheckCircle2,
    Loader2,
    AlertTriangle,
    AlertCircle,
    RotateCcw,
    Ban,
    ArrowLeft,
    ArrowRight
} from "lucide-react";
import { toast } from "sonner";
import { Product, ProductVersion, OverheadType, VersionOverheadItem, Brand, Category } from "./types";
import { OverheadManagementTab } from "./components/OverheadManagementTab";
import { ProductSelectionTable } from "./components/ProductSelectionTable";
import {
    DraftContextHeader,
    type DraftSummaryInfo,
    type ActiveVersionInfo,
    type VersionSelection
} from "./components/DraftContextHeader";
import { MarkNaModal } from "./components/MarkNaModal";
import { VersionRecipeSkeleton } from "./components/FinishedGoodsSkeleton";
import {
    fetchFinishedGoods,
    fetchBrands,
    fetchCategories,
    fetchPrimaryVersionsMap,
    fetchOverheadTypes,
    fetchVersions,
    fetchActiveDrafts,
    fetchApprovedVersionDetails,
    saveOverheadSection,
    type PrimaryVersionSummary
} from "./services/overhead-api";

const computePerUnitCost = (item: VersionOverheadItem, baseQuantity: number): number => {
    const cost = Number(item.cost_per_unit || 0);
    if (!Number.isFinite(cost)) return 0;
    const basis = String(item.allocation_basis || "per_unit").toLowerCase().trim();
    if (basis === "per_batch" && baseQuantity > 0) {
        return cost / baseQuantity;
    }
    return cost;
};

export default function ManufacturingOverheadModule() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const requestedProductId = searchParams.get("productId");
    const requestedDraftId = searchParams.get("draftId");
    const requestedVersionId = searchParams.get("versionId");

    const [products, setProducts] = useState<Product[]>([]);
    const [brands, setBrands] = useState<Brand[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [primaryVersionsMap, setPrimaryVersionsMap] = useState<Record<string, PrimaryVersionSummary>>({});
    const [overheadTypes, setOverheadTypes] = useState<OverheadType[]>([]);
    const [selectedProductId, setSelectedProductId] = useState<string>("");
    const [versions, setVersions] = useState<ActiveVersionInfo[]>([]);
    const [drafts, setDrafts] = useState<DraftSummaryInfo[]>([]);
    const [rawDrafts, setRawDrafts] = useState<Record<string, unknown>[]>([]);
    const [selection, setSelection] = useState<VersionSelection>(null);
    const [editedVersionDetails, setEditedVersionDetails] = useState<Partial<ProductVersion>>({});

    const [loadingMeta, setLoadingMeta] = useState(true);
    const [loadingSpec, setLoadingSpec] = useState(false);
    const [saving, setSaving] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const [isNaModalOpen, setIsNaModalOpen] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const loadMetadata = useCallback(async () => {
        setLoadingMeta(true);
        setLoadError(null);
        try {
            const [fgList, brandList, catList, primaryMap, ovhTypes] = await Promise.all([
                fetchFinishedGoods(),
                fetchBrands(),
                fetchCategories(),
                fetchPrimaryVersionsMap(),
                fetchOverheadTypes()
            ]);
            setProducts(fgList);
            setBrands(brandList);
            setCategories(catList);
            setPrimaryVersionsMap(primaryMap);
            setOverheadTypes(ovhTypes);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load overhead metadata.";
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
        setSelectedProductId(prev => (prev && products.some(p => p.id === prev) ? prev : ""));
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
            return;
        }

        if (target.kind === "draft") {
            const foundDraft = draftList.find(d => Number(d.draft_id) === target.id);
            if (foundDraft) {
                const draftOverheads = Array.isArray(foundDraft.overheads)
                    ? (foundDraft.overheads as VersionOverheadItem[])
                    : [];
                setEditedVersionDetails({
                    version_id: Number(foundDraft.draft_id),
                    draft_id: Number(foundDraft.draft_id),
                    is_draft: true,
                    version_name: String(foundDraft.version_name || ""),
                    status: String(foundDraft.status || "Draft"),
                    base_quantity: Number(foundDraft.base_quantity ?? 1),
                    expected_yield_percentage: Number(foundDraft.expected_yield_percentage ?? 100),
                    custom_overhead: Number(foundDraft.custom_overhead ?? 0),
                    overhead_items: draftOverheads
                });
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
                    expected_yield_percentage: Number(foundVer.expected_yield_percentage ?? 100),
                    overhead_items: []
                });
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
            toast.error(err instanceof Error ? err.message : "Failed to load manufacturing overheads.");
        } finally {
            setLoadingSpec(false);
        }
    }, [requestedDraftId, requestedVersionId, applySelection]);

    useEffect(() => {
        if (selectedProduct) {
            loadSpec(Number(selectedProduct.id));
        } else {
            setVersions([]);
            setDrafts([]);
            setRawDrafts([]);
            setSelection(null);
            setEditedVersionDetails({});
            setHasUnsavedChanges(false);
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

    const updateUrlParams = useCallback((productId: string, sel: VersionSelection) => {
        const params = new URLSearchParams({ productId });
        if (sel?.kind === "draft") params.set("draftId", String(sel.id));
        else if (sel?.kind === "version") params.set("versionId", String(sel.id));
        router.replace(`/mm/inventory-warehousing/finished-goods-master/finished-goods-overhead?${params.toString()}`);
    }, [router]);

    const handleSelectProduct = (id: string) => {
        setSelectedProductId(id);
        router.replace(`/mm/inventory-warehousing/finished-goods-master/finished-goods-overhead?productId=${encodeURIComponent(id)}`);
    };

    const handleBackToProducts = () => {
        setSelectedProductId("");
        router.replace("/mm/inventory-warehousing/finished-goods-master/finished-goods-overhead");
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

    const isVersionLocked = !activeDraft || activeDraft.status !== "Draft";
    const hasOverheadEntries = ((editedVersionDetails.overhead_items || []) as VersionOverheadItem[]).length > 0;

    const handleSaveOverhead = async (markReady: boolean) => {
        if (!activeDraft || activeDraft.status !== "Draft") return;
        const items = (editedVersionDetails.overhead_items || []) as VersionOverheadItem[];

        if (items.some(i => !Number.isFinite(Number(i.cost_per_unit)) || Number(i.cost_per_unit) < 0)) {
            toast.error("All overhead item costs must be 0 or greater.");
            return;
        }

        if (markReady) {
            const hasActivePositiveItem = items.some(i => i.is_active !== false && Number(i.cost_per_unit || 0) > 0);
            if (!hasActivePositiveItem) {
                toast.error("Add at least one active overhead allocation with a cost greater than 0, or click 'Mark as N/A' if no manufacturing overhead applies.");
                return;
            }
        }

        const baseQty = Math.max(1, Number(editedVersionDetails.base_quantity ?? activeDraft.base_quantity ?? 1) || 1);
        const totalCustom = Math.round(
            items
                .filter(i => i.is_active !== false)
                .reduce((sum, i) => sum + computePerUnitCost(i, baseQty), 0) * 10000
        ) / 10000;

        setSaving(true);
        try {
            const res = await saveOverheadSection({
                draftId: activeDraft.draft_id,
                overheads: items,
                customOverhead: totalCustom,
                overheadStatus: markReady ? "Ready" : undefined
            });
            setHasUnsavedChanges(false);
            if (res.draft) {
                const updatedInfo = res.draft as unknown as DraftSummaryInfo;
                const updatedOverheads = Array.isArray(res.draft.overheads)
                    ? (res.draft.overheads as VersionOverheadItem[])
                    : items;
                setDrafts(prev => prev.map(d => (d.draft_id === updatedInfo.draft_id ? updatedInfo : d)));
                setRawDrafts(prev => prev.map(d => (Number(d.draft_id) === updatedInfo.draft_id ? res.draft : d)));
                setEditedVersionDetails(prev => ({
                    ...prev,
                    custom_overhead: totalCustom,
                    overhead_items: updatedOverheads
                }));
            }
            toast.success(markReady ? "Manufacturing Overhead saved and marked Ready." : "Manufacturing Overhead draft saved.");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to save manufacturing overhead.");
        } finally {
            setSaving(false);
        }
    };

    const handleConfirmNa = async (reason: string) => {
        if (!activeDraft || activeDraft.status !== "Draft") return;
        setSaving(true);
        try {
            const res = await saveOverheadSection({
                draftId: activeDraft.draft_id,
                overheads: [],
                customOverhead: 0,
                overheadStatus: "N/A",
                overheadNaReason: reason
            });
            setHasUnsavedChanges(false);
            setIsNaModalOpen(false);
            if (res.draft) {
                const updatedInfo = res.draft as unknown as DraftSummaryInfo;
                setDrafts(prev => prev.map(d => (d.draft_id === updatedInfo.draft_id ? updatedInfo : d)));
                setRawDrafts(prev => prev.map(d => (Number(d.draft_id) === updatedInfo.draft_id ? res.draft : d)));
                setEditedVersionDetails(prev => ({ ...prev, custom_overhead: 0, overhead_items: [] }));
            }
            toast.success("Manufacturing Overhead marked as Not Applicable (N/A).");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to mark Manufacturing Overhead as N/A.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                <div className="space-y-0.5">
                    {selectedProduct && (
                        <button
                            type="button"
                            onClick={handleBackToProducts}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition cursor-pointer mb-1"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back to Products
                        </button>
                    )}
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <Calculator className="h-5 w-5 text-primary" />
                        Manufacturing Overhead
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Allocate indirect manufacturing overhead costs linked to Chart of Accounts.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 empty:hidden">
                    {!isVersionLocked && (
                        <>
                            {hasUnsavedChanges && (
                                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">Unsaved changes</span>
                            )}
                            <button
                                type="button"
                                disabled={saving || hasOverheadEntries}
                                title={hasOverheadEntries ? "Remove all overhead allocations first to mark as N/A" : "Mark Manufacturing Overhead as Not Applicable"}
                                onClick={() => setIsNaModalOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                            >
                                <Ban className="h-3.5 w-3.5" />
                                Mark as N/A
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleSaveOverhead(false)}
                                className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                            >
                                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                                Save Draft
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleSaveOverhead(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                            >
                                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                Mark Manufacturing Overhead Ready
                            </button>
                        </>
                    )}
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

            {!selectedProduct ? (
                <ProductSelectionTable
                    products={products}
                    brands={brands}
                    categories={categories}
                    primaryVersionsMap={primaryVersionsMap}
                    loading={loadingMeta}
                    actionLabel="Open"
                    onSelectProduct={handleSelectProduct}
                />
            ) : (
                <>
                    <DraftContextHeader
                        currentSection="overhead"
                        selectedProduct={selectedProduct}
                        versions={versions}
                        drafts={drafts}
                        selection={selection}
                        onSelectVersionOrDraft={handleSelectVersionOrDraft}
                        activeDraft={activeDraft}
                        selectedVersion={selectedVersion}
                        loadingSpec={loadingMeta || loadingSpec}
                    />

                    {activeDraft?.overhead_status === "Needs Recheck" && (
                        <motion.div
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200"
                        >
                            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                            <div>
                                <p className="font-bold">Manufacturing Overhead Needs Recheck</p>
                                <p className="mt-0.5 opacity-90">
                                    BOM batch quantity or expected yield was updated. Please confirm overhead allocations for{" "}
                                    <strong>{activeDraft.base_quantity ?? "-"} {selectedProduct?.baseUom || ""}</strong> and click{" "}
                                    <strong>Mark Manufacturing Overhead Ready</strong>.
                                </p>
                            </div>
                        </motion.div>
                    )}

                    {activeDraft?.overhead_status === "N/A" && (
                        <div className="flex items-start gap-2.5 rounded-xl border bg-muted/60 px-4 py-3 text-xs text-muted-foreground">
                            <Ban className="h-4 w-4 shrink-0 mt-0.5" />
                            <div>
                                <p className="font-bold text-foreground">Marked as Not Applicable (N/A)</p>
                                <p className="mt-0.5">Reason: {activeDraft.overhead_na_reason || "No reason provided."}</p>
                            </div>
                        </div>
                    )}

                    {loadingMeta || loadingSpec ? (
                        <VersionRecipeSkeleton />
                    ) : !activeDraft && !selectedVersion ? (
                        <motion.div
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="rounded-xl border border-dashed bg-card p-10 text-center space-y-3"
                        >
                            <Calculator className="h-8 w-8 mx-auto text-muted-foreground opacity-50" />
                            <h2 className="text-sm font-semibold">No Specification Yet</h2>
                            <p className="text-xs text-muted-foreground max-w-md mx-auto">
                                Create an initial version draft in BOM &amp; Production Line before assigning Manufacturing Overhead allocations.
                            </p>
                            <Link
                                href={`/mm/inventory-warehousing/finished-goods-master/finished-goods-bom?productId=${encodeURIComponent(selectedProduct.id)}`}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground cursor-pointer"
                            >
                                Go to BOM &amp; Production Line
                                <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                        </motion.div>
                    ) : (
                        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                            <OverheadManagementTab
                                overheadTypes={overheadTypes}
                                setOverheadTypes={setOverheadTypes}
                                editedVersionDetails={editedVersionDetails}
                                setEditedVersionDetails={setEditedVersionDetails}
                                setHasUnsavedChanges={setHasUnsavedChanges}
                                isVersionLocked={isVersionLocked}
                            />
                        </motion.div>
                    )}

                    <MarkNaModal
                        isOpen={isNaModalOpen}
                        sectionLabel="Manufacturing Overhead"
                        initialReason={activeDraft?.overhead_na_reason}
                        saving={saving}
                        onClose={() => setIsNaModalOpen(false)}
                        onConfirm={handleConfirmNa}
                    />
                </>
            )}
        </div>
    );
}
