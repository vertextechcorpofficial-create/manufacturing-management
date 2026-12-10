"use client";

import React, { useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, ArrowRight, Calculator, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { calculateProductionMetrics } from "../../planning-engineering/utils/production-metrics";
import {
    calculateMaterialSpend,
    formatManufacturingMoney,
    formatManufacturingUnitCostForDisplay,
    getFactoryOverheadBasisLabel
} from "../../planning-engineering/utils/cogs-helper";
import { readUomId } from "../../planning-engineering/utils/production-timing";
import { StageLockedNotice } from "../components/PlanningStageBar";
import { DraftJobPickerCard } from "../components/DraftJobPickerCard";
import { useDraftJobOrderStage, type ComponentRecord, type RoutingStepRecord } from "../hooks/useDraftJobOrderStage";
import { JOB_ORDER_SUBMODULE_SLUGS } from "../stage-config";

export function StandardCostEstimateSubModule() {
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
        loadingDetails,
        detailsError,
        selectJob,
        savingStage,
        saveStageAndContinue
    } = useDraftJobOrderStage("standard_cost_estimate");

    const costResult = useMemo(() => {
        if (!details || !activeJob || !details.bom) return { breakdown: null, error: null as string | null, uomMismatch: false };
        const targetQuantity = Number(activeJob.quantity ?? activeJob.target_quantity ?? 1);
        const baseQuantity = Number(details.bom.base_quantity || 1);
        const joUomId = readUomId(activeJob.uom_id);
        const baseUomId = readUomId(details.bom.uom_id);
        const uomMismatch = joUomId !== null && baseUomId !== null && joUomId !== baseUomId;
        const bomItems = (details.components || []).map((item: ComponentRecord) => ({
            quantity_required: Number(item.quantity_required || 0),
            wastage_factor_percentage: Number(item.wastage_factor_percentage || 0),
            cost_per_unit: Number(item.cost_per_unit || item.unit_cost || 0)
        }));
        try {
            const metrics = calculateProductionMetrics({
                targetQuantity,
                timingTargetQuantity: targetQuantity,
                baseQuantity,
                targetUomId: baseUomId,
                baseUomId,
                routes: (details.routings || []).map((route: RoutingStepRecord) => ({
                    sequence_order: Number(route.sequence_order || 0),
                    operation_name: route.operation_name || "",
                    setup_time_hours: Number(route.setup_time_hours || 0),
                    run_time_hours: Number(route.run_time_hours || 0),
                    step_batch_size: route.step_batch_size == null ? undefined : Number(route.step_batch_size),
                    work_center_overhead_cost_per_hour: Number(route.work_center?.overhead_cost_per_hour || 0),
                    work_center_capacity_per_hour: Number(route.work_center?.capacity_per_hour || 0)
                })),
                bomItems,
                laborPositions: details.bom.labor_positions || [],
                overheadItems: details.bom.overhead_items || [],
                customOverhead: details.bom.custom_overhead,
                expectedYieldPercentage: details.bom.expected_yield_percentage
            });

            const materialLines = (details.components || []).map((comp: ComponentRecord) => {
                const qtyRequired = Number(comp.quantity_required || 0);
                const wastage = Number(comp.wastage_factor_percentage || 0);
                const batches = baseQuantity > 0 ? targetQuantity / baseQuantity : 1;
                const totalQty = qtyRequired * (1 + wastage / 100) * batches;
                const unitCost = Number(comp.cost_per_unit || comp.unit_cost || 0);
                const spend = calculateMaterialSpend(totalQty, unitCost);
                const prodObj = comp.component_product_id && typeof comp.component_product_id === "object"
                    ? comp.component_product_id
                    : (comp.product_id && typeof comp.product_id === "object" ? comp.product_id : null);
                return {
                    name: prodObj?.product_name || comp.product_name || "Material",
                    uom: comp.uom || comp.unit_of_measurement || "pcs",
                    totalQty,
                    unitCost,
                    spend
                };
            });

            const cogs = metrics.cogsBreakdown;
            const totalMaterialCost = cogs.materialCostPerUnit * targetQuantity;
            const totalLaborCost = cogs.directLaborCostPerUnit * targetQuantity;
            const totalOverheadCost = cogs.factoryOverheadCostPerUnit * targetQuantity;
            const totalProductionCost = cogs.adjustedUnitCOGS * targetQuantity;

            return {
                breakdown: {
                    metrics,
                    totalMaterialCost,
                    totalLaborCost,
                    totalOverheadCost,
                    totalProductionCost,
                    unitCost: cogs.adjustedUnitCOGS,
                    materialLines,
                    overheadBasisLabel: getFactoryOverheadBasisLabel(cogs.factoryOverheadBasis)
                },
                error: null as string | null,
                uomMismatch
            };
        } catch (err) {
            return {
                breakdown: null,
                error: err instanceof Error ? err.message : "Unable to compute cost estimate for this recipe.",
                uomMismatch
            };
        }
    }, [details, activeJob]);
    const costBreakdown = costResult.breakdown;

    const handleConfirmCostEstimate = async () => {
        await saveStageAndContinue({}, JOB_ORDER_SUBMODULE_SLUGS.releaseApproval);
    };

    return (
        <div className="space-y-4">
            {!activeJob ? (
                <DraftJobPickerCard
                    stage="standard_cost_estimate"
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
                    requestedStage="standard_cost_estimate"
                />
            ) : (
                <div className="rounded-xl border border-border/70 bg-card p-5 shadow-sm space-y-5">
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
                                <div className="flex items-center gap-2">
                                    <Calculator className="h-5 w-5 text-primary" />
                                    <h1 className="text-lg font-bold text-foreground">
                                        Standard cost estimate — {activeJob.jo_id}
                                    </h1>
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                    {activeJob.product_name} · Target: {Number(activeJob.quantity || 0).toLocaleString()} {activeJob.unit_of_measurement || "pcs"}
                                </p>
                            </div>
                        </div>

                        <Button
                            type="button"
                            size="sm"
                            disabled={loadingDetails || savingStage || !costBreakdown}
                            onClick={() => void handleConfirmCostEstimate()}
                        >
                            {savingStage && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                            Confirm Cost Estimate & Continue to Release approval
                            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                        </Button>
                    </div>

                    {loadingDetails ? (
                        <div className="py-8 text-center text-sm text-muted-foreground">
                            Calculating standard cost estimate...
                        </div>
                    ) : detailsError || costResult.error || !costBreakdown ? (
                        <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-700 dark:text-red-300">
                            {detailsError || costResult.error || "Unable to compute cost estimate for this recipe."}
                        </div>
                    ) : (
                        <>
                            {costResult.uomMismatch && (
                                <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                                    <AlertTriangle className="h-4 w-4 shrink-0" />
                                    <span>
                                        Note: This order is in {activeJob.unit_of_measurement || `#${activeJob.uom_id}`}, while its recipe uses a different unit. Costs below are based on the recipe&apos;s unit.
                                    </span>
                                </div>
                            )}
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                                    <div className="text-[11px] font-medium text-muted-foreground">Direct Materials</div>
                                    <div className="text-base font-bold font-mono mt-0.5">
                                        {formatManufacturingMoney(costBreakdown.totalMaterialCost)}
                                    </div>
                                </div>
                                <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                                    <div className="text-[11px] font-medium text-muted-foreground">Direct Labor</div>
                                    <div className="text-base font-bold font-mono mt-0.5">
                                        {formatManufacturingMoney(costBreakdown.totalLaborCost)}
                                    </div>
                                </div>
                                <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                                    <div className="text-[11px] font-medium text-muted-foreground">
                                        Factory Overhead ({costBreakdown.overheadBasisLabel})
                                    </div>
                                    <div className="text-base font-bold font-mono mt-0.5">
                                        {formatManufacturingMoney(costBreakdown.totalOverheadCost)}
                                    </div>
                                </div>
                                <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
                                    <div className="text-[11px] font-semibold text-primary">Total Estimated COGS</div>
                                    <div className="text-base font-bold font-mono mt-0.5 text-primary">
                                        {formatManufacturingMoney(costBreakdown.totalProductionCost)}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground mt-0.5">
                                        Unit Cost: {formatManufacturingUnitCostForDisplay(costBreakdown.unitCost)}
                                    </div>
                                </div>
                            </div>

                            <div className="overflow-x-auto rounded-lg border border-border/70">
                                <table className="w-full text-xs">
                                    <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                                        <tr>
                                            <th className="px-3 py-2.5">Material</th>
                                            <th className="px-3 py-2.5 text-right">Estimated Qty</th>
                                            <th className="px-3 py-2.5 text-right">Unit Cost</th>
                                            <th className="px-3 py-2.5 text-right">Extended Cost</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/60">
                                        {costBreakdown.materialLines.map((line, idx) => (
                                            <tr key={`${line.name}-${idx}`} className="hover:bg-muted/30">
                                                <td className="px-3 py-2 font-medium text-foreground">{line.name}</td>
                                                <td className="px-3 py-2 text-right font-mono">
                                                    {line.totalQty.toLocaleString(undefined, { maximumFractionDigits: 4 })} {line.uom}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono">
                                                    {formatManufacturingUnitCostForDisplay(line.unitCost)}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono font-semibold">
                                                    {formatManufacturingMoney(line.spend)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
