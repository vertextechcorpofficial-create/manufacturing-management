"use client";

import React, { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, AlertTriangle, Loader2, Package, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchableVersionSelect } from "../../planning-engineering/components/SearchableVersionSelect";
import {
    calculateReleaseMaterialRequirementPlan,
    formatProductionValue
} from "../../planning-engineering/utils/production-timing";
import { formatInventoryQuantity } from "../../planning-engineering/utils/containerization-helper";
import { StageLockedNotice } from "../components/PlanningStageBar";
import { DraftJobPickerCard } from "../components/DraftJobPickerCard";
import { useDraftJobOrderStage, type ComponentRecord } from "../hooks/useDraftJobOrderStage";
import { JOB_ORDER_SUBMODULE_SLUGS, getJobOrderApiUrl } from "../stage-config";

export function MaterialCheckSubModule() {
    const pathname = usePathname();
    const router = useRouter();
    const {
        eligibleJobsForStage,
        activeJob,
        batchId,
        stageUnlocked,
        completedStage,
        loadingJobs,
        details,
        setDetails,
        loadingDetails,
        detailsError,
        reloadDetails,
        selectJob,
        savingStage,
        saveStageAndContinue
    } = useDraftJobOrderStage("material_check");

    const [selectedSubVersions, setSelectedSubVersions] = useState<Record<number, number>>({});
    const [loadingSubVersion, setLoadingSubVersion] = useState<Record<number, boolean>>({});

    useEffect(() => {
        if (details?.selectedSubAssemblyVersions) {
            setSelectedSubVersions(details.selectedSubAssemblyVersions);
        } else {
            setSelectedSubVersions({});
        }
    }, [details?.selectedSubAssemblyVersions, activeJob?.job_order_id]);

    const handleSubAssemblyVersionChange = async (subProdId: number, versionId: number) => {
        if (!activeJob) return;
        const branchId = Number(activeJob.branch_id || 0);
        if (!Number.isSafeInteger(branchId) || branchId <= 0) {
            toast.error("This Draft Job Order is missing a valid Target Branch.");
            return;
        }
        setSelectedSubVersions((prev) => ({ ...prev, [subProdId]: versionId }));
        setLoadingSubVersion((prev) => ({ ...prev, [subProdId]: true }));
        try {
            const url = getJobOrderApiUrl({
                action: "sub-assembly-version-details",
                productId: subProdId,
                versionId,
                branchId
            });
            const res = await fetch(url, { cache: "no-store" });
            if (res.ok) {
                const data = await res.json();
                setDetails((prev) => {
                    if (!prev) return prev;
                    const nextRoutings = { ...prev.subAssemblyRoutings };
                    if (data.routing) {
                        nextRoutings[subProdId] = data.routing;
                    } else {
                        delete nextRoutings[subProdId];
                    }
                    return {
                        ...prev,
                        subAssemblyBoms: { ...prev.subAssemblyBoms, [subProdId]: data.bomItems || [] },
                        subAssemblyRoutings: nextRoutings,
                        selectedSubAssemblyVersions: { ...prev.selectedSubAssemblyVersions, [subProdId]: versionId }
                    };
                });
            }
        } catch (err) {
            toast.error("Failed to load sub-assembly recipe version.");
            console.error(err);
        } finally {
            setLoadingSubVersion((prev) => ({ ...prev, [subProdId]: false }));
        }
    };

    const materialRows = useMemo(() => {
        if (!details || !activeJob) return [];
        const targetQty = Number(activeJob.quantity ?? activeJob.target_quantity ?? 1);
        return (details.components || []).map((comp: ComponentRecord) => {
            const prodObj = comp.component_product_id && typeof comp.component_product_id === "object"
                ? comp.component_product_id
                : (comp.product_id && typeof comp.product_id === "object" ? comp.product_id : null);
            const prodId = Number(prodObj?.product_id ?? comp.component_product_id ?? comp.product_id ?? 0);
            const plan = calculateReleaseMaterialRequirementPlan(
                targetQty,
                targetQty,
                Number(comp.quantity_required || 0),
                Number(comp.wastage_factor_percentage || 0)
            );
            const inv = prodId ? details.inventories[prodId] : undefined;
            const available = Number(inv?.main_store_on_hand ?? inv?.available ?? 0);
            const required = Number(plan.plannedRequired || 0);
            const shortage = Math.max(0, required - available);
            const versions = details.subAssemblyVersions?.[prodId] || [];
            return {
                ...comp,
                prodId,
                productName: prodObj?.product_name || comp.product_name || `Material #${prodId}`,
                kilograms_per_unit: prodObj?.kilograms_per_inventory_unit ?? comp.kilograms_per_unit ?? null,
                uom: comp.uom || comp.unit_of_measurement || "pcs",
                required,
                available,
                shortage,
                isSufficient: shortage <= 0.000001,
                versions,
                isSubAssembly: versions.length > 0 || Boolean(details.subAssemblyBoms?.[prodId])
            };
        });
    }, [details, activeJob]);

    const shortfallCount = useMemo(
        () => materialRows.filter((row) => !row.isSufficient).length,
        [materialRows]
    );

    const handleConfirmMaterialCheck = async () => {
        await saveStageAndContinue(
            { subAssemblyVersionMap: selectedSubVersions },
            JOB_ORDER_SUBMODULE_SLUGS.capacityAndSchedule
        );
    };

    return (
        <div className="space-y-4">
            {!activeJob ? (
                <DraftJobPickerCard
                    stage="material_check"
                    eligibleJobs={eligibleJobsForStage}
                    loading={loadingJobs}
                    onSelectJob={selectJob}
                />
            ) : !stageUnlocked ? (
                <StageLockedNotice
                    joNo={activeJob.jo_id}
                    joId={activeJob.job_order_id ?? activeJob.jo_id}
                    batchId={batchId}
                    completedStage={completedStage}
                    requestedStage="material_check"
                />
            ) : (
                <div className="rounded-xl border border-border/70 bg-card p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 px-2.5 shrink-0"
                                onClick={() => router.replace(pathname, { scroll: false })}
                            >
                                <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                                Back
                            </Button>
                            <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <Package className="h-5 w-5 text-primary" />
                                    <h1 className="text-lg font-bold text-foreground">
                                        Material check — {activeJob.jo_id}
                                    </h1>
                                    {loadingDetails ? (
                                        <Badge variant="outline" className="text-muted-foreground">
                                            Checking stock...
                                        </Badge>
                                    ) : (
                                        <Badge variant={shortfallCount === 0 ? "secondary" : "destructive"}>
                                            {shortfallCount === 0 ? "All materials sufficient" : `${shortfallCount} material shortfall${shortfallCount === 1 ? "" : "s"}`}
                                        </Badge>
                                    )}
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                    {activeJob.product_name} · Target: {Number(activeJob.quantity || 0).toLocaleString()} {activeJob.unit_of_measurement || "pcs"}
                                    {details?.bom?.base_quantity ? ` · Recipe Batch Size: ${details.bom.base_quantity}` : ""}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void reloadDetails()}
                                disabled={loadingDetails}
                            >
                                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingDetails ? "animate-spin" : ""}`} />
                                Refresh stock
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                disabled={loadingDetails || savingStage || !details}
                                onClick={() => void handleConfirmMaterialCheck()}
                            >
                                {savingStage && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                                Save & Continue to Capacity and schedule
                                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </div>

                    {loadingDetails ? (
                        <div className="overflow-x-auto rounded-lg border border-border/70" role="status" aria-busy="true" aria-label="Loading material sufficiency">
                            <table className="w-full text-xs">
                                <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                                    <tr>
                                        <th className="px-3 py-2.5">Material / Sub-Assembly</th>
                                        <th className="px-3 py-2.5">Sub-Assembly Version</th>
                                        <th className="px-3 py-2.5 text-right">Required</th>
                                        <th className="px-3 py-2.5 text-right">Available</th>
                                        <th className="px-3 py-2.5 text-right">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/60">
                                    {[1, 2, 3, 4].map((row) => (
                                        <tr key={row}>
                                            <td className="px-3 py-2.5"><Skeleton className="h-4 w-44" /></td>
                                            <td className="px-3 py-2.5"><Skeleton className="h-4 w-24" /></td>
                                            <td className="px-3 py-2.5"><Skeleton className="ml-auto h-4 w-20" /></td>
                                            <td className="px-3 py-2.5"><Skeleton className="ml-auto h-4 w-20" /></td>
                                            <td className="px-3 py-2.5"><Skeleton className="ml-auto h-4 w-24" /></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : detailsError ? (
                        <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-700 dark:text-red-300">
                            {detailsError}
                        </div>
                    ) : materialRows.length === 0 ? (
                        <div className="rounded-lg border border-border/60 bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                            No BOM materials found for this recipe version. You may proceed to Capacity and schedule.
                        </div>
                    ) : (
                        <div className="overflow-x-auto rounded-lg border border-border/70">
                            <table className="w-full text-xs">
                                <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                                    <tr>
                                        <th className="px-3 py-2.5">Material / Sub-Assembly</th>
                                        <th className="px-3 py-2.5">Sub-Assembly Version</th>
                                        <th className="px-3 py-2.5 text-right">Required</th>
                                        <th className="px-3 py-2.5 text-right">Available</th>
                                        <th className="px-3 py-2.5 text-right">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/60">
                                    {materialRows.map((row, idx) => {
                                        const availDisplay = formatInventoryQuantity(row.available, row.uom, row.kilograms_per_unit);
                                        return (
                                            <tr key={`${row.prodId}-${idx}`} className="hover:bg-muted/30">
                                                <td className="px-3 py-2.5 font-medium text-foreground">
                                                    <div>{row.productName}</div>
                                                    {row.isSubAssembly && (
                                                        <Badge variant="outline" className="mt-0.5 text-[10px]">
                                                            Sub-Assembly
                                                        </Badge>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2.5 min-w-[200px]">
                                                    {row.versions.length > 0 ? (
                                                        <SearchableVersionSelect
                                                            versions={row.versions}
                                                            selectedVersionId={selectedSubVersions[row.prodId]}
                                                            onVersionChange={(verId) => void handleSubAssemblyVersionChange(row.prodId, verId)}
                                                            disabled={Boolean(loadingSubVersion[row.prodId])}
                                                            loading={Boolean(loadingSubVersion[row.prodId])}
                                                            productName={row.productName}
                                                        />
                                                    ) : (
                                                        <span className="text-muted-foreground">—</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2.5 text-right font-mono">
                                                    {formatProductionValue(row.required)} {row.uom}
                                                </td>
                                                <td className="px-3 py-2.5 text-right font-mono">
                                                    {availDisplay.quantity}
                                                </td>
                                                <td className="px-3 py-2.5 text-right">
                                                    {row.isSufficient ? (
                                                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                                                            <CheckCircle2 className="h-3.5 w-3.5" />
                                                            Sufficient
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                                                            <AlertTriangle className="h-3.5 w-3.5" />
                                                            Short {formatProductionValue(row.shortage)}
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
