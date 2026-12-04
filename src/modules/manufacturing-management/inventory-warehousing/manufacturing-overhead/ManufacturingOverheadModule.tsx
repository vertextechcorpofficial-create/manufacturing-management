"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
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
    GitFork
} from "lucide-react";
import { toast } from "sonner";
import { Product, ProductVersion, OverheadType, VersionOverheadItem } from "./types";
import { OverheadManagementTab } from "./components/OverheadManagementTab";
import {
    DraftContextHeader,
    type DraftSummaryInfo,
    type ActiveVersionInfo
} from "./components/DraftContextHeader";
import { MarkNaModal } from "./components/MarkNaModal";
import { VersionRecipeSkeleton } from "./components/FinishedGoodsSkeleton";
import {
    fetchFinishedGoods,
    fetchOverheadTypes,
    fetchVersions,
    fetchActiveDrafts,
    fetchApprovedVersionDetails,
    initiateDraft,
    saveOverheadSection
} from "./services/overhead-api";

export default function ManufacturingOverheadModule() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const requestedProductId = searchParams.get("productId");

    const [products, setProducts] = useState<Product[]>([]);
    const [overheadTypes, setOverheadTypes] = useState<OverheadType[]>([]);
    const [selectedProductId, setSelectedProductId] = useState<string>("");
    const [activeDraft, setActiveDraft] = useState<DraftSummaryInfo | null>(null);
    const [activeVersion, setActiveVersion] = useState<ActiveVersionInfo | null>(null);
    const [editedVersionDetails, setEditedVersionDetails] = useState<Partial<ProductVersion>>({});

    const [loadingMeta, setLoadingMeta] = useState(true);
    const [loadingSpec, setLoadingSpec] = useState(false);
    const [startingDraft, setStartingDraft] = useState(false);
    const [saving, setSaving] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const [isNaModalOpen, setIsNaModalOpen] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const loadMetadata = useCallback(async () => {
        setLoadingMeta(true);
        setLoadError(null);
        try {
            const [fgList, ovhTypes] = await Promise.all([
                fetchFinishedGoods(),
                fetchOverheadTypes()
            ]);
            setProducts(fgList);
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
        setSelectedProductId(prev => (prev && products.some(p => p.id === prev) ? prev : products[0].id));
    }, [products, requestedProductId]);

    const selectedProduct = useMemo(
        () => products.find(p => p.id === selectedProductId) || null,
        [products, selectedProductId]
    );

    const loadSpec = useCallback(async (productId: number) => {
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
                const draftOverheads = Array.isArray(openDraft.overheads)
                    ? (openDraft.overheads as VersionOverheadItem[])
                    : [];
                setActiveDraft(openDraft as unknown as DraftSummaryInfo);
                setEditedVersionDetails({
                    version_id: Number(openDraft.draft_id),
                    draft_id: Number(openDraft.draft_id),
                    is_draft: true,
                    version_name: String(openDraft.version_name || ""),
                    status: String(openDraft.status || "Draft"),
                    base_quantity: Number(openDraft.base_quantity ?? 1),
                    expected_yield_percentage: Number(openDraft.expected_yield_percentage ?? 100),
                    custom_overhead: Number(openDraft.custom_overhead ?? 0),
                    overhead_items: draftOverheads
                });
            } else if (approved) {
                setActiveDraft(null);
                const full = await fetchApprovedVersionDetails(productId, approved.version_id);
                setEditedVersionDetails(full || approved);
            } else {
                setActiveDraft(null);
                setEditedVersionDetails({});
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load manufacturing overheads.");
        } finally {
            setLoadingSpec(false);
        }
    }, []);

    useEffect(() => {
        if (selectedProduct) {
            loadSpec(Number(selectedProduct.id));
        }
    }, [selectedProduct, loadSpec]);

    const handleSelectProduct = (id: string) => {
        setSelectedProductId(id);
        router.replace(`/mm/inventory-warehousing/manufacturing-overhead?productId=${encodeURIComponent(id)}`);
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
            toast.success(`Draft "${String(res.versionName || "Specification")}" opened for editing.`);
            await loadSpec(Number(selectedProduct.id));
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to start draft.");
        } finally {
            setStartingDraft(false);
        }
    };

    const isVersionLocked = !activeDraft || activeDraft.status !== "Draft";

    const handleSaveOverhead = async (markReady: boolean) => {
        if (!activeDraft || activeDraft.status !== "Draft") return;
        const items = (editedVersionDetails.overhead_items || []) as VersionOverheadItem[];
        const totalCustom = items
            .filter(i => i.is_active !== false)
            .reduce((sum, i) => sum + Number(i.cost_per_unit || 0), 0);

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
                const updatedOverheads = Array.isArray(res.draft.overheads)
                    ? (res.draft.overheads as VersionOverheadItem[])
                    : items;
                setActiveDraft(res.draft as unknown as DraftSummaryInfo);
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
                setActiveDraft(res.draft as unknown as DraftSummaryInfo);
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
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <Calculator className="h-5 w-5 text-primary" />
                        Manufacturing Overhead
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Allocate indirect manufacturing overhead costs linked to Chart of Accounts for the active revision draft.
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
                            Mark Overhead Ready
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
                currentSection="overhead"
                products={products}
                selectedProduct={selectedProduct}
                onSelectProduct={handleSelectProduct}
                activeDraft={activeDraft}
                activeVersion={activeVersion}
                loadingSpec={loadingMeta || loadingSpec}
                startingDraft={startingDraft}
                onStartOrReviseDraft={handleStartOrReviseDraft}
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
                            <strong>Mark Overhead Ready</strong>.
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
            ) : !activeDraft && !activeVersion ? (
                <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-dashed bg-card p-10 text-center space-y-3"
                >
                    <Calculator className="h-8 w-8 mx-auto text-muted-foreground opacity-50" />
                    <h2 className="text-sm font-semibold">No Specification Yet</h2>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                        Start an initial specification draft (or let Engineering create it in BOM first) before assigning Manufacturing Overhead allocations.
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
        </div>
    );
}
