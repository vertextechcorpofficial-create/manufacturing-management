/* eslint-disable */
"use client";

import React from "react";
import { Plus, Trash2, Shield, Settings, Clock, Layers, Sliders, Calculator, AlertCircle, Info } from "lucide-react";
import { RouteStep, RouteBOMItem, OperationType, ProductionLineOption, WorkCenter, QATemplate, Unit, VersionLaborPosition, BFFCatalogProduct } from "../types";
import { BOMMaterialSelect } from "./BOMMaterialSelect";
import { MaterialTypeSelect } from "./MaterialTypeSelect";
import { CreatableSelect } from "./CreatableSelect";
import { Button } from "@/components/ui/button";
import { calculateMaterialCost, calculateBottleneckBaseQuantity, calculateRoutesRollup, BottleneckCalculationResult, calculatePositionBatchCost } from "../costing";
import { getProductFamilyUOMOptions, extractProductUomShortcut } from "../utils/uom-rules";

import {
    // MATERIAL_TYPE_OPTIONS,
    MaterialType,
    materialTypeFromProduct
} from "../material-types";

// function materialClassification(item: RouteBOMItem) {
//     const materialType = item.material_type || materialTypeFromProduct(item.product_type, item.has_versions);
//     const label = MATERIAL_TYPE_OPTIONS.find(option => option.value === materialType)?.label;

//     if (!materialType || !label) {
//         return { label: item.product_id ? "Unclassified" : "Select a material type", className: "bg-muted text-muted-foreground border-border" };
//     }

//     const classNameByType: Record<MaterialType, string> = {
//         raw_material: "bg-blue-500/10 text-blue-600 border-blue-500/20",
//         packaging: "bg-amber-500/10 text-amber-600 border-amber-500/20",
//         sub_assembly: "bg-violet-500/10 text-violet-600 border-violet-500/20",
//         finished_good: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
//     };

//     return { label, className: classNameByType[materialType] };
// }

interface RoutesBOMTabProps {
    editedRoutes: RouteStep[];
    setEditedRoutes: React.Dispatch<React.SetStateAction<RouteStep[]>>;
    operationTypes: OperationType[];
    workCenters: WorkCenter[];
    qaTemplates: QATemplate[];
    units: Unit[];
    catalogProducts?: BFFCatalogProduct[];
    setHasUnsavedChanges: (val: boolean) => void;
    setOperationTypes?: React.Dispatch<React.SetStateAction<OperationType[]>>;
    editedVersionDetails?: any;
    setEditedVersionDetails?: any;
    productBaseUom?: string;
    /** When true, all fields are read-only. */
    isVersionLocked?: boolean;
}

export const RoutesBOMTab: React.FC<RoutesBOMTabProps> = ({
    editedRoutes,
    setEditedRoutes,
    operationTypes,
    workCenters,
    qaTemplates,
    units,
    catalogProducts,
    setHasUnsavedChanges,
    setOperationTypes,
    editedVersionDetails,
    setEditedVersionDetails,
    productBaseUom,
    isVersionLocked = false
}) => {
    const [productionLines, setProductionLines] = React.useState<ProductionLineOption[]>([]);
    const [productionPositions, setProductionPositions] = React.useState<any[]>([]);

    React.useEffect(() => {
        Promise.all([
            fetch("/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-bom/positions")
                .then((res) => (res.ok ? res.json() : []))
                .catch((err) => {
                    console.error("Error loading production positions:", err);
                    return [];
                }),
            fetch("/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-bom/production-lines")
                .then((res) => (res.ok ? res.json() : []))
                .catch((err) => {
                    console.error("Error loading production lines:", err);
                    return [];
                }),
        ]).then(([positionsData, linesData]) => {
            if (Array.isArray(positionsData)) setProductionPositions(positionsData);
            if (Array.isArray(linesData)) setProductionLines(linesData);
        });
    }, []);

    const productionLineOptions = React.useMemo(() => {
        return productionLines.map((pl) => ({
            value: String(pl.production_line_id),
            label: pl.line_name,
        }));
    }, [productionLines]);

    const resolveStepProductionLineId = React.useCallback(
        (step: RouteStep): number | null => {
            if (step.production_line_id && Number(step.production_line_id) > 0) {
                return Number(step.production_line_id);
            }
            if (step.work_center_id) {
                const matchedWc = workCenters.find((wc) => wc.work_center_id === step.work_center_id);
                if (matchedWc?.production_line_id) return Number(matchedWc.production_line_id);
            }
            if (step.operation_id) {
                const matchedOp = operationTypes.find((op) => op.id === step.operation_id);
                if (matchedOp?.operation_name) {
                    const matchedLine = productionLines.find(
                        (pl) => pl.line_name.trim().toLowerCase() === matchedOp.operation_name.trim().toLowerCase()
                    );
                    if (matchedLine) return matchedLine.production_line_id;
                }
            }
            return null;
        },
        [workCenters, operationTypes, productionLines]
    );

    const handleSelectProductionLine = (routeId: number, lineIdStr: string) => {
        const nextLineId = lineIdStr ? parseInt(lineIdStr, 10) : null;
        const matchedLine = nextLineId
            ? productionLines.find((pl) => pl.production_line_id === nextLineId)
            : null;
        const matchedOp = matchedLine
            ? operationTypes.find(
                (op) => op.operation_name.trim().toLowerCase() === matchedLine.line_name.trim().toLowerCase()
            )
            : null;

        setEditedRoutes((prev) =>
            prev.map((r) => {
                if (r.route_id !== routeId) return r;
                const currentWc = r.work_center_id
                    ? workCenters.find((wc) => wc.work_center_id === r.work_center_id)
                    : null;
                const keepCurrentWc =
                    !nextLineId || (currentWc && Number(currentWc.production_line_id || 0) === nextLineId);

                return {
                    ...r,
                    production_line_id: nextLineId,
                    production_line_name: matchedLine?.line_name ?? null,
                    operation_id: matchedOp ? matchedOp.id : r.operation_id,
                    work_center_id: keepCurrentWc ? r.work_center_id : null,
                };
            })
        );
        setHasUnsavedChanges(true);
    };

    const positionOptions = React.useMemo(() => {
        return productionPositions.map(p => {
            const daily = Number(p.daily_rate || 505);
            const hourly = Number(p.hourly_rate || (daily / 8) || 63.13);
            return {
                value: p.position_name,
                label: `${p.position_name} (₱${daily.toFixed(2)}/day | ₱${hourly.toFixed(2)}/hr)`
            };
        });
    }, [productionPositions]);

    // Version-Level Direct Labor Standards Handlers
    const handleAddVersionLaborPosition = () => {
        if (!setEditedVersionDetails) return;
        const defaultPos = productionPositions[0];
        const daily = defaultPos ? Number(defaultPos.daily_rate || 505) : 505;
        const hourly = defaultPos ? Number(defaultPos.hourly_rate || (daily / 8) || 63.13) : 63.13;
        const newPos: VersionLaborPosition = {
            id: `vpos-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            position_name: defaultPos?.position_name || "OPERATOR",
            manpower_count: 1,
            hourly_rate: hourly,
            daily_rate: daily,
            hours_required: 1
        };
        const currentList = editedVersionDetails?.labor_positions || [];
        setEditedVersionDetails((prev: any) => ({
            ...prev,
            labor_positions: [...currentList, newPos]
        }));
        setHasUnsavedChanges(true);
    };

    const handleUpdateVersionLaborPosition = (index: number, field: keyof VersionLaborPosition, value: any) => {
        if (!setEditedVersionDetails) return;
        const currentList = [...(editedVersionDetails?.labor_positions || [])];
        if (!currentList[index]) return;

        let updatedItem = { ...currentList[index], [field]: value };

        if (field === "position_name") {
            const match = productionPositions.find(p => p.position_name.toLowerCase() === String(value).toLowerCase());
            if (match) {
                const daily = Number(match.daily_rate || 505);
                const hourly = Number(match.hourly_rate || (daily / 8) || 63.13);
                updatedItem.position_id = match.id || null;
                updatedItem.daily_rate = daily;
                updatedItem.hourly_rate = hourly;
            }
        } else if (field === "hourly_rate") {
            const hRate = parseFloat(value);
            if (!isNaN(hRate)) {
                updatedItem.daily_rate = Math.round(hRate * 8 * 100) / 100;
            }
        } else if (field === "daily_rate") {
            const dRate = parseFloat(value);
            if (!isNaN(dRate)) {
                updatedItem.hourly_rate = Math.round((dRate / 8) * 100) / 100;
            }
        }

        currentList[index] = updatedItem;
        setEditedVersionDetails((prev: any) => ({
            ...prev,
            labor_positions: currentList
        }));
        setHasUnsavedChanges(true);
    };

    const handleDeleteVersionLaborPosition = (index: number) => {
        if (!setEditedVersionDetails) return;
        const currentList = [...(editedVersionDetails?.labor_positions || [])];
        const updatedList = currentList.filter((_, idx) => idx !== index);
        setEditedVersionDetails((prev: any) => ({
            ...prev,
            labor_positions: updatedList
        }));
        setHasUnsavedChanges(true);
    };

    const handleCreateOperationType = async (name: string, routeId: number) => {
        try {
            const res = await fetch("/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-bom/operations", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name })
            });
            if (res.ok) {
                const data = await res.json();
                if (data.success && data.operation) {
                    const newOp = data.operation;
                    handleUpdateRoute(routeId, "operation_id", newOp.id);

                    const refreshRes = await fetch("/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-bom/operations");
                    if (refreshRes.ok && setOperationTypes) {
                        setOperationTypes(await refreshRes.json());
                    }
                }
            }
        } catch (e) {
            console.error("Failed to create new operation type on the fly:", e);
        }
    };

    const handleAddRoute = () => {
        const nextSeq = editedRoutes.length > 0
            ? Math.max(...editedRoutes.map(r => r.sequence_order)) + 1
            : 1;

        const newRoute: RouteStep = {
            route_id: -Math.floor(Math.random() * 1000000),
            version_id: 0,
            work_center_id: null,
            operation_id: null,
            sequence_order: nextSeq,
            setup_time_hours: 0,
            run_time_hours: 0,
            step_batch_size: 0,
            qa_template_id: null,
            bom_items: []
        };

        setEditedRoutes(prev => [...prev, newRoute]);
        setHasUnsavedChanges(true);
    };

    const handleDeleteRoute = (routeId: number) => {
        setEditedRoutes(prev => prev.filter(r => r.route_id !== routeId));
        setHasUnsavedChanges(true);
    };

    const handleUpdateRoute = (routeId: number, field: keyof RouteStep, value: unknown) => {
        setEditedRoutes(prev => prev.map(r => {
            if (r.route_id !== routeId) return r;
            const updated: any = { ...r, [field]: value };
            if (field === "step_batch_size") updated.batch_capacity = value;

            if (field === "run_time_hours") {
                const wc = workCenters.find(w => w.work_center_id === updated.work_center_id);
                const cap = Number(wc?.capacity_per_hour) || 0;
                const prevRunHours = Number(r.run_time_hours) || 0;
                const newRunHours = Number(updated.run_time_hours) || 0;
                const prevAutoBatch = cap > 0 && prevRunHours > 0 ? parseFloat((cap * prevRunHours).toFixed(4)) : 0;
                const shouldAutoSync =
                    !r.step_batch_size ||
                    Number(r.step_batch_size) <= 0 ||
                    (prevAutoBatch > 0 && Math.abs(Number(r.step_batch_size) - prevAutoBatch) < 0.001);

                if (shouldAutoSync) {
                    // Capacity applies to RUN time only: setup produces nothing.
                    if (cap > 0 && newRunHours > 0) {
                        updated.step_batch_size = parseFloat((cap * newRunHours).toFixed(4));
                        updated.batch_capacity = updated.step_batch_size;
                    } else if (newRunHours <= 0) {
                        updated.step_batch_size = 0;
                        updated.batch_capacity = 0;
                    }
                }
            }
            return updated;
        }));
        setHasUnsavedChanges(true);
    };

    const handleAddIngredient = (routeId: number) => {
        setEditedRoutes(prev => prev.map(r => {
            if (r.route_id !== routeId) return r;
            const newBomItem: RouteBOMItem = {
                id: -Math.floor(Math.random() * 1000000),
                route_id: routeId,
                product_id: 0,
                material_type: null,
                quantity_required: 0,
                product_type: null,
                has_versions: false,
                unit_of_measurement: null,
                wastage_factor_percentage: 0,
                cost_per_unit: 0
            };
            return {
                ...r,
                bom_items: [...(r.bom_items || []), newBomItem]
            };
        }));
        setHasUnsavedChanges(true);
    };

    const handleDeleteIngredient = (routeId: number, bomItemId: number) => {
        setEditedRoutes(prev => prev.map(r => {
            if (r.route_id !== routeId) return r;
            return {
                ...r,
                bom_items: (r.bom_items || []).filter(b => b.id !== bomItemId)
            };
        }));
        setHasUnsavedChanges(true);
    };

    const handleUpdateIngredient = (routeId: number, bomItemId: number, field: keyof RouteBOMItem, value: unknown) => {
        setEditedRoutes(prev => prev.map(r => {
            if (r.route_id !== routeId) return r;
            return {
                ...r,
                bom_items: (r.bom_items || []).map(b => b.id === bomItemId ? { ...b, [field]: value } : b)
            };
        }));
        setHasUnsavedChanges(true);
    };

    const handleChangeMaterialType = (routeId: number, bomItemId: number, value: MaterialType | "") => {
        setEditedRoutes(prev => prev.map(r => {
            if (r.route_id !== routeId) return r;
            return {
                ...r,
                bom_items: (r.bom_items || []).map(b => b.id === bomItemId ? {
                    ...b,
                    material_type: value || null,
                    product_id: 0,
                    product_name: "",
                    product_code: "",
                    product_type: null,
                    has_versions: false,
                    unit_of_measurement: null,
                    cost_per_unit: 0
                } : b)
            };
        }));
        setHasUnsavedChanges(true);
    };

    const handleSelectProduct = (routeId: number, bomItemId: number, prod: BFFCatalogProduct, materialType: MaterialType | null) => {
        const initialUom = extractProductUomShortcut(prod, units) || "";
        setEditedRoutes(prev => prev.map(r => {
            if (r.route_id !== routeId) return r;
            return {
                ...r,
                bom_items: (r.bom_items || []).map(b => {
                    if (b.id !== bomItemId) return b;
                    return {
                        ...b,
                        product_id: Number(prod.product_id),
                        product_name: prod.product_name,
                        product_code: prod.product_code || "",
                        product_type: prod.product_type ?? null,
                        has_versions: Boolean(prod.has_versions),
                        material_type: materialType,
                        cost_per_unit: Number(prod.cost_per_unit || prod.price_per_unit || 0),
                        unit_of_measurement: initialUom
                    };
                })
            };
        }));
        setHasUnsavedChanges(true);
    };

    const unitOptions = React.useMemo(() => {
        return units.map(u => ({
            value: u.unit_shortcut,
            label: `${u.unit_name} (${u.unit_shortcut})`
        }));
    }, [units]);

    // Derived Version Direct Labor Calculations
    const versionLaborPositions: VersionLaborPosition[] = editedVersionDetails?.labor_positions || [];
    const baseQuantity = Number(editedVersionDetails?.base_quantity) > 0 ? Number(editedVersionDetails.base_quantity) : 1;
    const unitShortcut =
        units.find(u => Number(u.unit_id) === Number(editedVersionDetails?.uom_id))?.unit_shortcut ||
        productBaseUom ||
        "Units";

    const totalLaborBatchCost = React.useMemo(() => {
        return versionLaborPositions.reduce((sum, pos) => sum + calculatePositionBatchCost(pos), 0);
    }, [versionLaborPositions]);

    const laborCostPerUnit = baseQuantity > 0 ? totalLaborBatchCost / baseQuantity : 0;

    // Dynamic Bottleneck Runtime Model State
    const [isAutoBaseQty, setIsAutoBaseQty] = React.useState<boolean>(
        Boolean(editedVersionDetails?.is_auto_base_qty)
    );

    const [rawBaseQty, setRawBaseQty] = React.useState<string>(
        String(editedVersionDetails?.base_quantity !== undefined ? editedVersionDetails.base_quantity : 1)
    );

    // Sync isAutoBaseQty state when editedVersionDetails loads or switches
    React.useEffect(() => {
        if (editedVersionDetails?.is_auto_base_qty !== undefined) {
            setIsAutoBaseQty(Boolean(editedVersionDetails.is_auto_base_qty));
        }
    }, [editedVersionDetails?.is_auto_base_qty, editedVersionDetails?.version_id, editedVersionDetails?.draft_id]);

    // Sync raw string when base_quantity updates externally
    React.useEffect(() => {
        if (editedVersionDetails?.base_quantity !== undefined) {
            const currentNum = parseFloat(rawBaseQty);
            const targetNum = Number(editedVersionDetails.base_quantity);
            if (isNaN(currentNum) || Math.abs(currentNum - targetNum) > 0.00001) {
                setRawBaseQty(String(editedVersionDetails.base_quantity));
            }
        }
    }, [editedVersionDetails?.base_quantity]);

    // Compute dynamic bottleneck and line output rate (uncapped)
    const bottleneckCalc: BottleneckCalculationResult = React.useMemo(() => {
        return calculateBottleneckBaseQuantity({
            routes: editedRoutes,
            workCenters,
            operationTypes,
            expectedYieldPercentage: editedVersionDetails?.expected_yield_percentage ?? 100
        });
    }, [editedRoutes, workCenters, operationTypes, editedVersionDetails?.expected_yield_percentage]);

    const routesRollup = React.useMemo(() => {
        return calculateRoutesRollup({
            routes: editedRoutes,
            workCenters,
            baseQuantity
        });
    }, [editedRoutes, workCenters, baseQuantity]);

    const batchElapsedHours = routesRollup.lineElapsedHours;
    const expectedYield = editedVersionDetails?.expected_yield_percentage !== undefined
        ? Number(editedVersionDetails.expected_yield_percentage)
        : 100;
    const expectedGoodOutput = baseQuantity * (expectedYield / 100);

    // Log step-by-step calculation to console for verification
    React.useEffect(() => {
        if (editedRoutes.length === 0) return;
        const yieldPct = editedVersionDetails?.expected_yield_percentage ?? 100;
        const currentBase = Number(editedVersionDetails?.base_quantity) > 0
            ? Number(editedVersionDetails.base_quantity)
            : (bottleneckCalc.limitingStepBatchSize > 0 ? bottleneckCalc.limitingStepBatchSize : 1);
        const laborPerUnit = totalLaborBatchCost / currentBase;

        console.group(`%c[Production Line Rate & Batch Model] ${editedVersionDetails?.version_name || "Current Version"}`, "color: #2563eb; font-weight: bold; font-size: 12px;");
        console.log("%c==================================================", "color: #94a3b8;");
        console.table(bottleneckCalc.stepCapacities.map(s => ({
            Step: `Step #${s.stepNum}`,
            Operation: s.operationName,
            "Work Center": s.workCenterName,
            "Step Batch Size": s.stepBatchSize,
            "Total Time (hrs)": Number(s.totalHours.toFixed(4)),
            "Line Rate": Number(s.hourlyRate.toFixed(4)),
            "Rated Capacity": s.workCenterCapacity ? `${s.workCenterCapacity.toFixed(2)}/hr` : "No Cap",
            "Above Rated Cap?": s.isCapped ? "YES (Warning)" : "No",
            "Limiting Step": s.stepIndex === bottleneckCalc.bottleneckStepIndex ? ">>> LIMITING STEP <<<" : "OK"
        })));

        if (bottleneckCalc.cappedSteps.length > 0) {
            console.log("%c[Over Rated Capacity Notice]:", "color: #d97706; font-weight: bold;");
            bottleneckCalc.cappedSteps.forEach(cs => {
                console.log(`  • Step #${cs.stepNum} (${cs.operationName} at ${cs.workCenterName}): Entered rate ${cs.calculatedRate.toFixed(4)} exceeds rated capacity ${cs.workCenterCapacity?.toFixed(4)}/hr. Using entered batch size.`);
            });
        }

        console.log(`  • Limiting Step         : Step #${bottleneckCalc.bottleneckStepIndex + 1} (${bottleneckCalc.stepCapacities[bottleneckCalc.bottleneckStepIndex]?.operationName || "N/A"})`);
        console.log(`  • Line Output Rate      : %c${bottleneckCalc.bottleneckRate.toFixed(4)} ${unitShortcut}/hr`, "color: #d97706; font-weight: bold;");
        console.log(`  • Est. Batch Time       : %c${batchElapsedHours.toFixed(4)} hrs`, "color: #059669; font-weight: bold;");
        console.log(`  • Gross Batch Qty       : ${currentBase.toFixed(4)} ${unitShortcut}`);
        console.log(`  • Expected Yield %      : ${yieldPct}%`);
        console.log(`  • Expected Good Output  : %c${(currentBase * (yieldPct / 100)).toFixed(4)} ${unitShortcut}`, "color: #2563eb; font-weight: bold;");
        console.log(`  • Direct Labor / Unit   : %c₱${laborPerUnit.toFixed(4)} / ${unitShortcut}`, "color: #059669; font-weight: bold;");
        console.log("%c==================================================", "color: #94a3b8;");
        console.groupEnd();
    }, [bottleneckCalc, batchElapsedHours, editedRoutes, editedVersionDetails?.expected_yield_percentage, editedVersionDetails?.base_quantity, editedVersionDetails?.version_name, totalLaborBatchCost, unitShortcut]);

    // When in Auto mode, sync calculated base quantity dynamically to the limiting step's batch size
    React.useEffect(() => {
        if (!isAutoBaseQty || isVersionLocked) return;
        if (bottleneckCalc.limitingStepBatchSize > 0) {
            const computed = parseFloat(bottleneckCalc.limitingStepBatchSize.toFixed(4));
            if (Math.abs(Number(editedVersionDetails?.base_quantity || 0) - computed) > 0.0001) {
                setRawBaseQty(String(computed));
                setEditedVersionDetails((prev: any) => ({
                    ...prev,
                    base_quantity: computed,
                    is_auto_base_qty: true
                }));
                setHasUnsavedChanges(true);
            }
        }
    }, [isAutoBaseQty, bottleneckCalc.limitingStepBatchSize, isVersionLocked, editedVersionDetails?.base_quantity, setEditedVersionDetails, setHasUnsavedChanges]);

    const handleApplyBottleneckQty = () => {
        if (isVersionLocked || bottleneckCalc.limitingStepBatchSize <= 0) return;
        const computed = parseFloat(bottleneckCalc.limitingStepBatchSize.toFixed(4));
        setRawBaseQty(String(computed));
        setEditedVersionDetails((prev: any) => ({
            ...prev,
            base_quantity: computed,
            is_auto_base_qty: true
        }));
        setIsAutoBaseQty(true);
        setHasUnsavedChanges(true);
    };

    // Primary route step 1 batch size for instant parity sync
    const primaryStepBatchSize = editedRoutes[0]?.step_batch_size ? Number(editedRoutes[0].step_batch_size) : null;

    const handleSyncWithStep1 = () => {
        if (isVersionLocked || !primaryStepBatchSize) return;
        setRawBaseQty(String(primaryStepBatchSize));
        setEditedVersionDetails((prev: any) => ({
            ...prev,
            base_quantity: primaryStepBatchSize,
            is_auto_base_qty: false
        }));
        setIsAutoBaseQty(false);
        setHasUnsavedChanges(true);
    };



    return (
        <div className="space-y-5">
            {editedVersionDetails && setEditedVersionDetails && (
                <div className="space-y-4">
                    {/* BOM Version Specifications Card */}
                    <div className="bg-card border border-border/85 rounded-xl p-5 shadow-xs space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                                <Layers className="h-4 w-4 text-primary/80" /> BOM Version Specifications
                            </h3>
                            {editedRoutes.length > 0 && !isVersionLocked && (
                                <div className="flex items-center gap-2">
                                    {/* {primaryStepBatchSize !== null && (
                                        <button
                                            type="button"
                                            onClick={handleSyncWithStep1}
                                            className="text-[11px] font-medium text-muted-foreground hover:text-foreground px-2 py-1 rounded-md border border-border/70 hover:bg-muted/40 transition-colors flex items-center gap-1 cursor-pointer"
                                            title="Set master Base Quantity equal to Step #1 capacity"
                                        >
                                            <Layers className="h-3 w-3 text-primary/70" />
                                            Sync to Step #1 ({primaryStepBatchSize} {unitShortcut})
                                        </button>
                                    )} */}
                                    {/* <button
                                        type="button"
                                        onClick={handleApplyBottleneckQty}
                                        disabled={bottleneckCalc.computedBaseQuantity <= 0}
                                        className="text-[11px] font-medium text-primary hover:text-primary/90 px-2 py-1 rounded-md border border-primary/20 bg-primary/5 hover:bg-primary/10 transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                        title="Recalculate and apply Base Quantity using Bottleneck Runtime Formula"
                                    >
                                        <Calculator className="h-3 w-3" />
                                        Apply Bottleneck Base Qty ({bottleneckCalc.computedBaseQuantity.toFixed(2)} {unitShortcut})
                                    </button> */}
                                </div>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="space-y-1">
                                <label htmlFor="version-name-input" className="text-[11px] font-bold text-muted-foreground uppercase">Version Name</label>
                                <input
                                    id="version-name-input"
                                    type="text"
                                    disabled={isVersionLocked}
                                    value={editedVersionDetails.version_name || ""}
                                    onChange={e => {
                                        setEditedVersionDetails((prev: any) => ({ ...prev, version_name: e.target.value }));
                                        setHasUnsavedChanges(true);
                                    }}
                                    className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none focus:ring-1 focus:ring-primary transition-all disabled:opacity-60 disabled:bg-muted/30"
                                />
                            </div>

                            <div className="space-y-1">
                                <div className="flex items-center justify-between">
                                    <label htmlFor="version-base-qty-input" className="text-[11px] font-bold text-muted-foreground uppercase flex items-center gap-1.5">
                                        Base Quantity (Batch Size)
                                    </label>
                                    {!isVersionLocked && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const nextMode = !isAutoBaseQty;
                                                setIsAutoBaseQty(nextMode);
                                                if (nextMode) {
                                                    if (bottleneckCalc.limitingStepBatchSize > 0) {
                                                        const computed = parseFloat(bottleneckCalc.limitingStepBatchSize.toFixed(4));
                                                        setRawBaseQty(String(computed));
                                                        setEditedVersionDetails((prev: any) => ({
                                                            ...prev,
                                                            base_quantity: computed,
                                                            is_auto_base_qty: true
                                                        }));
                                                    } else {
                                                        setEditedVersionDetails((prev: any) => ({
                                                            ...prev,
                                                            is_auto_base_qty: true
                                                        }));
                                                    }
                                                } else {
                                                    setEditedVersionDetails((prev: any) => ({
                                                        ...prev,
                                                        is_auto_base_qty: false
                                                    }));
                                                }
                                                setHasUnsavedChanges(true);
                                            }}
                                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border transition-all flex items-center gap-1 cursor-pointer ${isAutoBaseQty
                                                ? "bg-primary/10 text-primary border-primary/30 hover:bg-primary/20"
                                                : "bg-muted text-muted-foreground border-border hover:bg-muted/80"
                                                }`}
                                            title={isAutoBaseQty ? "Auto-synced with the limiting step's batch size" : "Click to auto-sync Base Quantity with the limiting step's batch size"}
                                        >
                                            {isAutoBaseQty ? (
                                                <>
                                                    Auto (Limiting Step)
                                                </>
                                            ) : (
                                                <>
                                                    <Sliders className="h-2.5 w-2.5" /> Manual Input
                                                </>
                                            )}
                                        </button>
                                    )}
                                </div>
                                <div className="relative">
                                    <input
                                        id="version-base-qty-input"
                                        type="number"
                                        step="0.0001"
                                        min="0.0001"
                                        disabled={isVersionLocked}
                                        value={rawBaseQty}
                                        onFocus={(e) => e.target.select()}
                                        onClick={(e) => (e.target as HTMLInputElement).select()}
                                        onChange={(e) => {
                                            setRawBaseQty(e.target.value);
                                            setIsAutoBaseQty(false); // User manual override
                                            const parsed = parseFloat(e.target.value);
                                            if (!isNaN(parsed) && parsed > 0) {
                                                setEditedVersionDetails((prev: any) => ({
                                                    ...prev,
                                                    base_quantity: parsed,
                                                    is_auto_base_qty: false
                                                }));
                                                setHasUnsavedChanges(true);
                                            } else {
                                                setEditedVersionDetails((prev: any) => ({
                                                    ...prev,
                                                    is_auto_base_qty: false
                                                }));
                                                setHasUnsavedChanges(true);
                                            }
                                        }}
                                        onBlur={() => {
                                            const parsed = parseFloat(rawBaseQty);
                                            if (isNaN(parsed) || parsed <= 0) {
                                                const fallback = 1;
                                                setRawBaseQty(String(fallback));
                                                setEditedVersionDetails((prev: any) => ({
                                                    ...prev,
                                                    base_quantity: fallback,
                                                    is_auto_base_qty: false
                                                }));
                                                setHasUnsavedChanges(true);
                                            } else {
                                                setRawBaseQty(String(parsed));
                                                setEditedVersionDetails((prev: any) => ({
                                                    ...prev,
                                                    base_quantity: parsed,
                                                    is_auto_base_qty: false
                                                }));
                                                setHasUnsavedChanges(true);
                                            }
                                        }}
                                        className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none focus:ring-1 focus:ring-primary transition-all disabled:opacity-60 disabled:bg-muted/30"
                                    />
                                </div>
                            </div>

                            <div className="space-y-1">
                                <label htmlFor="version-expected-yield-input" className="text-[11px] font-bold text-muted-foreground uppercase">Expected Yield (%)</label>
                                <input
                                    id="version-expected-yield-input"
                                    type="number"
                                    step="0.01"
                                    min="1"
                                    max="100"
                                    disabled={isVersionLocked}
                                    value={editedVersionDetails.expected_yield_percentage !== undefined ? editedVersionDetails.expected_yield_percentage : 100}
                                    onFocus={(e) => e.target.select()}
                                    onClick={(e) => (e.target as HTMLInputElement).select()}
                                    onChange={e => {
                                        setEditedVersionDetails((prev: any) => ({ ...prev, expected_yield_percentage: parseFloat(e.target.value) || 0 }));
                                        setHasUnsavedChanges(true);
                                    }}
                                    className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none focus:ring-1 focus:ring-primary transition-all disabled:opacity-60 disabled:bg-muted/30"
                                />
                            </div>
                        </div>

                        {/* Production Line Rate & Batch Summary */}
                        {editedRoutes.length > 0 && (
                            <div className="pt-3 border-t border-border/60 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex items-center gap-2">
                                        <Calculator className="h-4 w-4 text-primary" />
                                        <span className="font-semibold text-foreground">Production Line Rate &amp; Batch Summary</span>
                                        {bottleneckCalc.bottleneckStepIndex >= 0 && (
                                            <span className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20 font-medium">
                                                Limiting Step: Step #{bottleneckCalc.bottleneckStepIndex + 1} ({bottleneckCalc.stepCapacities[bottleneckCalc.bottleneckStepIndex]?.operationName})
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Calculation Summary Cards with Hover Tooltips */}
                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1 text-xs">
                                    {[
                                        {
                                            label: "1. Line Output Rate",
                                            value: `${bottleneckCalc.bottleneckRate.toFixed(4)} ${unitShortcut}/hr`,
                                            tooltip: "Throughput of the slowest configured step (Step Batch Size divided by Setup + Run time).",
                                            cardClass: "bg-muted/10 border-border/60",
                                            labelClass: "text-muted-foreground",
                                            valueClass: "font-semibold text-primary",
                                            alignClass: "left-0"
                                        },
                                        {
                                            label: "2. Est. Batch Time",
                                            value: `${batchElapsedHours.toFixed(4)} hrs`,
                                            tooltip: "Estimated time to complete one Base Quantity batch, based on the longest step assuming overlapping line flow.",
                                            cardClass: "bg-muted/10 border-border/60",
                                            labelClass: "text-muted-foreground",
                                            valueClass: "font-semibold text-foreground",
                                            alignClass: "left-1/2 -translate-x-1/2"
                                        },
                                        {
                                            label: "3. Gross Batch Qty",
                                            value: `${baseQuantity.toFixed(4)} ${unitShortcut}`,
                                            tooltip: "Total input batch size before yield loss (matches Base Quantity above).",
                                            cardClass: "bg-muted/10 border-border/60",
                                            labelClass: "text-muted-foreground",
                                            valueClass: "font-semibold text-foreground",
                                            alignClass: "left-1/2 -translate-x-1/2"
                                        },
                                        {
                                            label: "4. Expected Yield",
                                            value: `${expectedYield}%`,
                                            tooltip: "Expected percentage of good sellable output from each gross batch.",
                                            cardClass: "bg-muted/10 border-border/60",
                                            labelClass: "text-muted-foreground",
                                            valueClass: "font-semibold text-foreground",
                                            alignClass: "left-1/2 -translate-x-1/2"
                                        },
                                        {
                                            label: "5. Expected Good Output",
                                            value: `${expectedGoodOutput.toFixed(4)} ${unitShortcut}`,
                                            tooltip: "Estimated good units produced per batch after yield loss (Gross Batch Qty × Expected Yield %).",
                                            cardClass: "bg-primary/5 border-primary/20",
                                            labelClass: "text-primary",
                                            valueClass: "font-bold text-primary",
                                            alignClass: "left-1/2 -translate-x-1/2"
                                        },
                                        {
                                            label: "6. Unit Labor Cost",
                                            value: `₱${laborCostPerUnit.toFixed(4)} / ${unitShortcut}`,
                                            tooltip: "Direct labor batch cost divided by Gross Batch Qty (configured in the Direct Labor tab).",
                                            cardClass: "bg-emerald-500/5 border-emerald-500/20",
                                            labelClass: "text-emerald-600 dark:text-emerald-400",
                                            valueClass: "font-bold text-emerald-600 dark:text-emerald-400",
                                            alignClass: "right-0"
                                        }
                                    ].map((card) => (
                                        <div
                                            key={card.label}
                                            className={`relative group cursor-help p-2.5 rounded-lg border ${card.cardClass}`}
                                        >
                                            <span className={`text-[10px] uppercase font-bold flex items-center justify-between gap-1 ${card.labelClass}`}>
                                                <span className="truncate">{card.label}</span>
                                                <Info className="h-3 w-3 opacity-60 shrink-0" />
                                            </span>
                                            <span className={`font-mono text-xs block mt-0.5 ${card.valueClass}`}>
                                                {card.value}
                                            </span>
                                            <div
                                                role="tooltip"
                                                className={`pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full mb-2 ${card.alignClass} z-20 w-56 rounded-md border border-border bg-popover px-2.5 py-1.5 text-[11px] font-normal leading-snug text-popover-foreground shadow-md`}
                                            >
                                                {card.tooltip}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-primary" />
                    Production Line Steps ({editedRoutes.length})
                </h3>
                {!isVersionLocked && (
                    <Button
                        id="add-route-step-top-btn"
                        aria-label="Add Production Line Step"
                        onClick={handleAddRoute}
                        className="inline-flex items-center gap-1.5 h-8 text-xs rounded-lg cursor-pointer"
                    >
                        <Plus className="h-3.5 w-3.5" /> Add Production Line Step
                    </Button>
                )}
            </div>

            {editedRoutes.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-12 rounded-xl border border-dashed bg-muted/5 border-muted text-center space-y-2">
                    <Layers className="h-10 w-10 text-muted-foreground opacity-40 mb-1" />
                    <h4 className="text-sm font-medium text-foreground">
                        {isVersionLocked ? "No production line steps configured for this version" : "No production line steps added yet"}
                    </h4>
                    <p className="text-xs text-muted-foreground max-w-sm">
                        {isVersionLocked
                            ? "This version is locked in read-only mode. Production line steps and BOM components cannot be modified."
                            : "Production line steps outline the physical workstations and operations required to produce this version."}
                    </p>
                    {!isVersionLocked && (
                        <Button id="create-first-step-btn" aria-label="Create First Step" onClick={handleAddRoute} variant="outline" size="sm" className="mt-3 text-xs cursor-pointer">
                            Create First Step
                        </Button>
                    )}
                </div>
            ) : (
                <div className="space-y-6">
                    {editedRoutes.map((r, index) => {
                        const stepNum = index + 1;
                        return (
                            <div
                                key={r.route_id ? `route-${r.route_id}-${index}` : `route-step-${index}`}
                                className="rounded-xl border bg-card text-card-foreground shadow-xs overflow-hidden border-muted/50"
                            >
                                {/* Header */}
                                <div className="flex justify-between items-center px-4 py-3 bg-muted/10 border-b border-muted/50">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <div className="flex items-center justify-center h-6 w-6 rounded-full bg-primary/10 text-primary font-bold text-xs">
                                            {stepNum}
                                        </div>
                                        <h4 className="text-sm font-semibold">Production Line Step #{stepNum}</h4>
                                        {(() => {
                                            const stepCap = bottleneckCalc.stepCapacities.find(s => s.stepIndex === index);
                                            if (stepCap?.isCapped) {
                                                const ratedDisplay = stepCap.maxStepBatchCapacity ? `Rated: ${stepCap.maxStepBatchCapacity.toFixed(2)} ${unitShortcut}` : "";
                                                return (
                                                    <span
                                                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full"
                                                        title={`Entered batch (${stepCap.stepBatchSize} ${unitShortcut}) exceeds workstation rated capacity (${stepCap.workCenterCapacity?.toFixed(2)} ${unitShortcut}/hr × ${stepCap.runHours.toFixed(2)} hrs = ${stepCap.maxStepBatchCapacity?.toFixed(2)} ${unitShortcut}). Calculations use your entered batch size.`}
                                                    >
                                                        <AlertCircle className="h-3 w-3" />
                                                        Above Rated Capacity{ratedDisplay ? ` (${ratedDisplay})` : ""}
                                                    </span>
                                                );
                                            }
                                            return null;
                                        })()}
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <div className="flex items-center gap-1 text-xs">
                                            <span className="text-muted-foreground">Seq:</span>
                                            <input
                                                id={`route-seq-input-${r.route_id}`}
                                                aria-label={`Sequence order for step ${stepNum}`}
                                                type="number"
                                                disabled={isVersionLocked}
                                                value={r.sequence_order}
                                                onChange={(e) => handleUpdateRoute(r.route_id, "sequence_order", parseInt(e.target.value) || 0)}
                                                className="w-12 h-7 px-1.5 rounded border border-muted bg-background text-foreground text-xs text-center focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                                            />
                                        </div>
                                        {!isVersionLocked && (
                                            <Button
                                                id={`delete-route-btn-${r.route_id}`}
                                                aria-label={`Delete Route Step ${stepNum}`}
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => handleDeleteRoute(r.route_id)}
                                                className="h-7 w-7 text-destructive hover:bg-destructive/15 rounded-md cursor-pointer"
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        )}
                                    </div>
                                </div>

                                {/* Step Form Fields - clean aligned grid */}
                                {(() => {
                                    const stepLineId = resolveStepProductionLineId(r);
                                    const filteredWorkCenters = stepLineId
                                        ? workCenters.filter(
                                            (wc) =>
                                                Number(wc.production_line_id || 0) === stepLineId ||
                                                wc.work_center_id === r.work_center_id
                                        )
                                        : workCenters;
                                    const stepWorkCenterOptions = filteredWorkCenters.map((wc) => ({
                                        value: String(wc.work_center_id),
                                        label: wc.work_center_name,
                                    }));

                                    return (
                                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 items-start">
                                    {/* Production Line */}
                                    <div className="space-y-1.5">
                                        <label htmlFor={`route-line-select-${r.route_id}`} className="text-[10px] uppercase font-bold text-muted-foreground tracking-wide flex items-center gap-1">
                                            <Settings className="h-3 w-3" /> Production Line
                                        </label>
                                        <CreatableSelect
                                            options={productionLineOptions}
                                            value={stepLineId ? String(stepLineId) : ""}
                                            disabled={isVersionLocked}
                                            onValueChange={(val) => handleSelectProductionLine(r.route_id, val)}
                                            placeholder="Select Production Line..."
                                            className="h-9 text-xs"
                                        />
                                    </div>

                                    {/* Work Center (filtered by selected Production Line) */}
                                    <div className="space-y-1.5">
                                        <label htmlFor={`route-wc-select-${r.route_id}`} className="text-[10px] uppercase font-bold text-muted-foreground tracking-wide flex items-center gap-1">
                                            <Layers className="h-3 w-3" /> Work Station / Center
                                        </label>
                                        <CreatableSelect
                                            options={stepWorkCenterOptions}
                                            value={r.work_center_id ? String(r.work_center_id) : ""}
                                            disabled={isVersionLocked}
                                            onValueChange={(val) => {
                                                const parsedWcId = val ? parseInt(val, 10) : null;
                                                const selectedWorkCenter = parsedWcId
                                                    ? workCenters.find(wc => wc.work_center_id === parsedWcId)
                                                    : null;
                                                const runHours = Number(r.run_time_hours) || 0;
                                                const cap = Number(selectedWorkCenter?.capacity_per_hour) || 0;
                                                const nextBatchSize = cap > 0 && runHours > 0
                                                    ? parseFloat((cap * runHours).toFixed(4))
                                                    : 0;

                                                setEditedRoutes(prev => prev.map(item => {
                                                    if (item.route_id !== r.route_id) return item;
                                                    return {
                                                        ...item,
                                                        work_center_id: parsedWcId,
                                                        production_line_id: !stepLineId && selectedWorkCenter?.production_line_id
                                                            ? selectedWorkCenter.production_line_id
                                                            : item.production_line_id,
                                                        production_line_name: !stepLineId && selectedWorkCenter?.production_line_id && selectedWorkCenter.production_line_name
                                                            ? selectedWorkCenter.production_line_name
                                                            : item.production_line_name,
                                                        step_batch_size: nextBatchSize,
                                                        batch_capacity: nextBatchSize
                                                    };
                                                }));
                                                setHasUnsavedChanges(true);
                                            }}
                                            placeholder={stepLineId ? "Select machine on line..." : "Select Work Center..."}
                                            className={`h-9 text-xs ${!r.work_center_id ? "border-red-500 focus:ring-red-500" : ""}`}
                                        />
                                        {!r.work_center_id ? (
                                            <span className="text-[10px] font-semibold text-red-600 block leading-tight">
                                                {stepLineId && stepWorkCenterOptions.length === 0
                                                    ? "No machines assigned to this line"
                                                    : "Work Center required"}
                                            </span>
                                        ) : (() => {
                                            const selectedWorkCenter = workCenters.find(wc => wc.work_center_id === r.work_center_id);
                                            return selectedWorkCenter ? (
                                                <span className="text-[10px] text-muted-foreground block truncate leading-tight" title={`Machine rate: ₱${Number(selectedWorkCenter.overhead_cost_per_hour || 0).toFixed(2)}/hr | Cap: ${Number(selectedWorkCenter.capacity_per_hour || 1).toFixed(2)}/hr`}>
                                                    ₱{Number(selectedWorkCenter.overhead_cost_per_hour || 0).toFixed(2)}/hr • Cap: {Number(selectedWorkCenter.capacity_per_hour || 1).toFixed(2)}/hr
                                                </span>
                                            ) : null;
                                        })()}
                                    </div>

                                    {/* Setup Time */}
                                    <div className="space-y-1.5">
                                        <label htmlFor={`setup-time-h-${r.route_id}`} className="text-[10px] uppercase font-bold text-muted-foreground tracking-wide flex items-center gap-1">
                                            <Clock className="h-3 w-3" /> Setup Time (hh:mm:ss)
                                        </label>
                                        <div className={`grid grid-cols-3 divide-x divide-border h-9 w-full rounded-lg border border-border bg-background overflow-hidden focus-within:ring-1 focus-within:ring-primary transition-all ${isVersionLocked ? "opacity-50 bg-muted/30" : ""}`}>
                                            {/* Hours */}
                                            <label htmlFor={`setup-time-h-${r.route_id}`} className="flex items-center px-2 gap-1 cursor-text">
                                                <input
                                                    id={`setup-time-h-${r.route_id}`}
                                                    aria-label={`Setup time hours for step ${stepNum}`}
                                                    type="number"
                                                    min="0"
                                                    disabled={isVersionLocked}
                                                    value={Math.floor(Math.round((r.setup_time_hours || 0) * 3600) / 3600) || ""}
                                                    onFocus={(e) => e.target.select()}
                                                    onClick={(e) => (e.target as HTMLInputElement).select()}
                                                    onChange={(e) => {
                                                        const h = parseInt(e.target.value) || 0;
                                                        const totalS = Math.round((r.setup_time_hours || 0) * 3600);
                                                        const currentMins = Math.floor((totalS % 3600) / 60);
                                                        const currentSecs = totalS % 60;
                                                        handleUpdateRoute(r.route_id, "setup_time_hours", h + (currentMins / 60) + (currentSecs / 3600));
                                                    }}
                                                    className="w-full min-w-0 bg-transparent border-0 outline-hidden p-0 text-xs text-right tabular-nums text-foreground focus:ring-0 placeholder:text-muted-foreground/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none disabled:opacity-50"
                                                    placeholder="0"
                                                />
                                                <span className="text-[10px] font-medium text-muted-foreground select-none shrink-0">h</span>
                                            </label>
                                            {/* Minutes */}
                                            <label htmlFor={`setup-time-m-${r.route_id}`} className="flex items-center px-2 gap-1 cursor-text">
                                                <input
                                                    id={`setup-time-m-${r.route_id}`}
                                                    aria-label={`Setup time minutes for step ${stepNum}`}
                                                    type="number"
                                                    min="0"
                                                    max="59"
                                                    disabled={isVersionLocked}
                                                    value={Math.floor((Math.round((r.setup_time_hours || 0) * 3600) % 3600) / 60) || ""}
                                                    onFocus={(e) => e.target.select()}
                                                    onClick={(e) => (e.target as HTMLInputElement).select()}
                                                    onChange={(e) => {
                                                        const m = Math.min(59, Math.max(0, parseInt(e.target.value) || 0));
                                                        const totalS = Math.round((r.setup_time_hours || 0) * 3600);
                                                        const currentHrs = Math.floor(totalS / 3600);
                                                        const currentSecs = totalS % 60;
                                                        handleUpdateRoute(r.route_id, "setup_time_hours", currentHrs + (m / 60) + (currentSecs / 3600));
                                                    }}
                                                    className="w-full min-w-0 bg-transparent border-0 outline-hidden p-0 text-xs text-right tabular-nums text-foreground focus:ring-0 placeholder:text-muted-foreground/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none disabled:opacity-50"
                                                    placeholder="00"
                                                />
                                                <span className="text-[10px] font-medium text-muted-foreground select-none shrink-0">m</span>
                                            </label>
                                            {/* Seconds */}
                                            <label htmlFor={`setup-time-s-${r.route_id}`} className="flex items-center px-2 gap-1 cursor-text">
                                                <input
                                                    id={`setup-time-s-${r.route_id}`}
                                                    aria-label={`Setup time seconds for step ${stepNum}`}
                                                    type="number"
                                                    min="0"
                                                    max="59"
                                                    disabled={isVersionLocked}
                                                    value={Math.round((r.setup_time_hours || 0) * 3600) % 60 || ""}
                                                    onFocus={(e) => e.target.select()}
                                                    onClick={(e) => (e.target as HTMLInputElement).select()}
                                                    onChange={(e) => {
                                                        const s = Math.min(59, Math.max(0, parseInt(e.target.value) || 0));
                                                        const totalS = Math.round((r.setup_time_hours || 0) * 3600);
                                                        const currentHrs = Math.floor(totalS / 3600);
                                                        const currentMins = Math.floor((totalS % 3600) / 60);
                                                        handleUpdateRoute(r.route_id, "setup_time_hours", currentHrs + (currentMins / 60) + (s / 3600));
                                                    }}
                                                    className="w-full min-w-0 bg-transparent border-0 outline-hidden p-0 text-xs text-right tabular-nums text-foreground focus:ring-0 placeholder:text-muted-foreground/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none disabled:opacity-50"
                                                    placeholder="00"
                                                />
                                                <span className="text-[10px] font-medium text-muted-foreground select-none shrink-0">s</span>
                                            </label>
                                        </div>
                                    </div>

                                    {/* Run Time */}
                                    <div className="space-y-1.5">
                                        <label htmlFor={`run-time-h-${r.route_id}`} className="text-[10px] uppercase font-bold text-muted-foreground tracking-wide flex items-center gap-1">
                                            <Clock className="h-3 w-3" /> Run Time (hh:mm:ss)
                                        </label>
                                        <div className={`grid grid-cols-3 divide-x divide-border h-9 w-full rounded-lg border border-border bg-background overflow-hidden focus-within:ring-1 focus-within:ring-primary transition-all ${isVersionLocked ? "opacity-50 bg-muted/30" : ""}`}>
                                            {/* Hours */}
                                            <label htmlFor={`run-time-h-${r.route_id}`} className="flex items-center px-2 gap-1 cursor-text">
                                                <input
                                                    id={`run-time-h-${r.route_id}`}
                                                    aria-label={`Run time hours for step ${stepNum}`}
                                                    type="number"
                                                    min="0"
                                                    disabled={isVersionLocked}
                                                    value={Math.floor(Math.round((r.run_time_hours || 0) * 3600) / 3600) || ""}
                                                    onFocus={(e) => e.target.select()}
                                                    onClick={(e) => (e.target as HTMLInputElement).select()}
                                                    onChange={(e) => {
                                                        const h = parseInt(e.target.value) || 0;
                                                        const totalS = Math.round((r.run_time_hours || 0) * 3600);
                                                        const currentMins = Math.floor((totalS % 3600) / 60);
                                                        const currentSecs = totalS % 60;
                                                        handleUpdateRoute(r.route_id, "run_time_hours", h + (currentMins / 60) + (currentSecs / 3600));
                                                    }}
                                                    className="w-full min-w-0 bg-transparent border-0 outline-hidden p-0 text-xs text-right tabular-nums text-foreground focus:ring-0 placeholder:text-muted-foreground/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none disabled:opacity-50"
                                                    placeholder="0"
                                                />
                                                <span className="text-[10px] font-medium text-muted-foreground select-none shrink-0">h</span>
                                            </label>
                                            {/* Minutes */}
                                            <label htmlFor={`run-time-m-${r.route_id}`} className="flex items-center px-2 gap-1 cursor-text">
                                                <input
                                                    id={`run-time-m-${r.route_id}`}
                                                    aria-label={`Run time minutes for step ${stepNum}`}
                                                    type="number"
                                                    min="0"
                                                    max="59"
                                                    disabled={isVersionLocked}
                                                    value={Math.floor((Math.round((r.run_time_hours || 0) * 3600) % 3600) / 60) || ""}
                                                    onFocus={(e) => e.target.select()}
                                                    onClick={(e) => (e.target as HTMLInputElement).select()}
                                                    onChange={(e) => {
                                                        const m = Math.min(59, Math.max(0, parseInt(e.target.value) || 0));
                                                        const totalS = Math.round((r.run_time_hours || 0) * 3600);
                                                        const currentHrs = Math.floor(totalS / 3600);
                                                        const currentSecs = totalS % 60;
                                                        handleUpdateRoute(r.route_id, "run_time_hours", currentHrs + (m / 60) + (currentSecs / 3600));
                                                    }}
                                                    className="w-full min-w-0 bg-transparent border-0 outline-hidden p-0 text-xs text-right tabular-nums text-foreground focus:ring-0 placeholder:text-muted-foreground/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none disabled:opacity-50"
                                                    placeholder="00"
                                                />
                                                <span className="text-[10px] font-medium text-muted-foreground select-none shrink-0">m</span>
                                            </label>
                                            {/* Seconds */}
                                            <label htmlFor={`run-time-s-${r.route_id}`} className="flex items-center px-2 gap-1 cursor-text">
                                                <input
                                                    id={`run-time-s-${r.route_id}`}
                                                    aria-label={`Run time seconds for step ${stepNum}`}
                                                    type="number"
                                                    min="0"
                                                    max="59"
                                                    disabled={isVersionLocked}
                                                    value={Math.round((r.run_time_hours || 0) * 3600) % 60 || ""}
                                                    onFocus={(e) => e.target.select()}
                                                    onClick={(e) => (e.target as HTMLInputElement).select()}
                                                    onChange={(e) => {
                                                        const s = Math.min(59, Math.max(0, parseInt(e.target.value) || 0));
                                                        const totalS = Math.round((r.run_time_hours || 0) * 3600);
                                                        const currentHrs = Math.floor(totalS / 3600);
                                                        const currentMins = Math.floor((totalS % 3600) / 60);
                                                        handleUpdateRoute(r.route_id, "run_time_hours", currentHrs + (currentMins / 60) + (s / 3600));
                                                    }}
                                                    className="w-full min-w-0 bg-transparent border-0 outline-hidden p-0 text-xs text-right tabular-nums text-foreground focus:ring-0 placeholder:text-muted-foreground/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none disabled:opacity-50"
                                                    placeholder="00"
                                                />
                                                <span className="text-[10px] font-medium text-muted-foreground select-none shrink-0">s</span>
                                            </label>
                                        </div>
                                    </div>

                                    {/* Step Batch Size */}
                                    <div className="space-y-1.5">
                                        <label htmlFor={`step-batch-size-${r.route_id}`} className="text-[10px] uppercase font-bold text-muted-foreground tracking-wide flex items-center justify-between">
                                            <span className="flex items-center gap-1">
                                                <Layers className="h-3 w-3" /> Step Batch Size
                                            </span>

                                            {(() => {
                                                const stepCap = bottleneckCalc.stepCapacities.find(s => s.stepIndex === index);
                                                if (stepCap?.maxStepBatchCapacity) {
                                                    return (
                                                        <button
                                                            type="button"
                                                            disabled={isVersionLocked}
                                                            onClick={() => handleUpdateRoute(r.route_id, "step_batch_size", stepCap.maxStepBatchCapacity)}
                                                            className={`text-[9px] normal-case hover:underline cursor-pointer disabled:cursor-not-allowed ${stepCap.isCapped ? "text-amber-600 dark:text-amber-400 font-bold" : "text-muted-foreground font-semibold"}`}
                                                            title={`Workstation rated output (${stepCap.workCenterCapacity}/hr × ${stepCap.runHours.toFixed(2)} hrs run time, setup excluded). Click to apply rated value.`}
                                                        >
                                                            Rated: {stepCap.maxStepBatchCapacity.toFixed(2)} {unitShortcut}
                                                        </button>
                                                    );
                                                }
                                                return null;
                                            })()}
                                        </label>
                                        <input
                                            id={`step-batch-size-${r.route_id}`}
                                            aria-label={`Step batch size for step ${stepNum}`}
                                            type="number"
                                            placeholder="0"
                                            disabled={isVersionLocked}
                                            value={r.step_batch_size === undefined || r.step_batch_size === null || isNaN(r.step_batch_size as number) || Number(r.step_batch_size) <= 0 ? "" : r.step_batch_size}
                                            onFocus={(e) => e.target.select()}
                                            onClick={(e) => (e.target as HTMLInputElement).select()}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                handleUpdateRoute(r.route_id, "step_batch_size", val === "" ? ("" as any) : parseFloat(val));
                                            }}
                                            onBlur={(e) => {
                                                const num = parseFloat(e.target.value);
                                                if (isNaN(num) || num <= 0) {
                                                    handleUpdateRoute(r.route_id, "step_batch_size", 0);
                                                }
                                            }}
                                            className="w-full h-9 px-2.5 rounded-lg border border-muted bg-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:bg-muted/30"
                                        />
                                        {(() => {
                                            const sc = bottleneckCalc.stepCapacities.find(s => s.stepIndex === index);
                                            return sc?.maxStepBatchCapacity && Number(r.step_batch_size) > sc.maxStepBatchCapacity + 0.01 ? (
                                                <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 block leading-tight">
                                                    Exceeds rated workstation capacity ({sc.maxStepBatchCapacity.toFixed(2)} {unitShortcut}). Using your entered batch size.
                                                </span>
                                            ) : null;
                                        })()}
                                    </div>

                                    {/* QA Template */}
                                    <div className="space-y-1.5">
                                        <label htmlFor={`qa-template-select-${r.route_id}`} className="text-[10px] uppercase font-bold text-muted-foreground tracking-wide flex items-center gap-1">
                                            <Shield className="h-3 w-3" /> QA Template (Checklist)
                                        </label>
                                        <select
                                            id={`qa-template-select-${r.route_id}`}
                                            aria-label={`QA Template for step ${stepNum}`}
                                            disabled={isVersionLocked}
                                            value={r.qa_template_id || ""}
                                            onChange={(e) => handleUpdateRoute(r.route_id, "qa_template_id", e.target.value ? parseInt(e.target.value) : null)}
                                            className="w-full h-9 px-2.5 rounded-lg border border-muted bg-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:bg-muted/30"
                                        >
                                            <option value="">No QA checklist required</option>
                                            {qaTemplates.map(qa => (
                                                <option key={qa.template_id} value={qa.template_id}>{qa.template_name}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                                    );
                                })()}

                                {/* Nested BOM Ingredients Table */}
                                <div className="border-t border-muted/50 p-4 bg-muted/5">
                                    <div className="flex justify-between items-center mb-3">
                                        <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">BOM Ingredients Required in Step #{stepNum}</h5>
                                    </div>

                                    {(r.bom_items || []).length === 0 ? (
                                        <div className="text-center py-6 border border-dashed rounded-lg border-muted bg-card">
                                            <p className="text-xs text-muted-foreground">No ingredients linked to this routing step yet.</p>
                                            {!isVersionLocked && (
                                                <Button
                                                    id={`add-ingredient-empty-btn-${r.route_id}`}
                                                    aria-label={`Add First Ingredient for step ${stepNum}`}
                                                    onClick={() => handleAddIngredient(r.route_id)}
                                                    variant="outline"
                                                    size="sm"
                                                    className="mt-2 h-7 text-[10px] cursor-pointer"
                                                >
                                                    <Plus className="h-3 w-3 mr-1" /> Add First Ingredient
                                                </Button>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="overflow-x-auto rounded-lg border border-muted/60 bg-card">
                                            <table className="min-w-[1080px] w-full border-collapse text-left text-xs">
                                                <thead>
                                                    <tr className="bg-muted/10 border-b border-muted/60 text-muted-foreground font-bold">
                                                        <th className="p-2.5 w-[17%] min-w-[175px] whitespace-nowrap">Material Type</th>
                                                        <th className="p-2.5 w-[30%]">Material</th>
                                                        <th className="p-2.5 w-[15%]">Qty Required</th>
                                                        <th className="p-2.5 w-[15%]">UOM</th>
                                                        <th className="p-2.5 w-[12%]">Wastage %</th>
                                                        <th className="p-2.5 w-[12%]">Landed Cost</th>
                                                        <th className="p-2.5 w-[12%]">Ingredient Cost (pre-yield)</th>
                                                        {!isVersionLocked && <th className="p-2.5 w-[6%] text-center">Action</th>}
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {(r.bom_items || []).map((b, bIdx) => {
                                                        const compCost = calculateMaterialCost({
                                                            quantity: b.quantity_required,
                                                            unitCost: b.cost_per_unit || 0,
                                                            wastagePercent: b.wastage_factor_percentage
                                                        });
                                                        const selectedMaterialType = b.material_type || materialTypeFromProduct(b.product_type, b.has_versions);
                                                        return (
                                                            <tr key={b.id ? `bom-${b.id}-${bIdx}` : `bom-r${r.route_id ?? index}-${bIdx}`} className="border-b border-muted/50 hover:bg-muted/5">
                                                                <td className="p-1.5 align-middle min-w-[175px]">
                                                                    <MaterialTypeSelect
                                                                        value={selectedMaterialType || ""}
                                                                        disabled={isVersionLocked}
                                                                        onChange={(val) => handleChangeMaterialType(
                                                                            r.route_id,
                                                                            b.id,
                                                                            val as MaterialType | ""
                                                                        )}
                                                                    />
                                                                </td>
                                                                <td className="p-1.5 align-middle">
                                                                    <BOMMaterialSelect
                                                                        value={b.product_id || undefined}
                                                                        productName={b.product_name}
                                                                        productCode={b.product_code}
                                                                        type={selectedMaterialType}
                                                                        disabled={isVersionLocked || !selectedMaterialType}
                                                                        placeholder={selectedMaterialType ? "Choose Material..." : "Select material type first"}
                                                                        onSelectProduct={(prod) => handleSelectProduct(r.route_id, b.id, prod, selectedMaterialType)}
                                                                    />
                                                                </td>
                                                                <td className="p-1.5 align-middle">
                                                                    <input
                                                                        id={`bom-qty-${b.id}`}
                                                                        aria-label="Quantity Required"
                                                                        type="number"
                                                                        step="0.0001"
                                                                        disabled={isVersionLocked}
                                                                        value={b.quantity_required === undefined || b.quantity_required === null || isNaN(b.quantity_required as number) ? "" : b.quantity_required}
                                                                        onFocus={(e) => e.target.select()}
                                                                        onClick={(e) => (e.target as HTMLInputElement).select()}
                                                                        onChange={(e) => {
                                                                            const val = e.target.value;
                                                                            handleUpdateIngredient(r.route_id, b.id, "quantity_required", val === "" ? ("" as any) : parseFloat(val));
                                                                        }}
                                                                        onBlur={(e) => {
                                                                            const num = parseFloat(e.target.value);
                                                                            if (isNaN(num) || num < 0) {
                                                                                handleUpdateIngredient(r.route_id, b.id, "quantity_required", 0);
                                                                            }
                                                                        }}
                                                                        className="w-full h-8 px-2 border border-muted bg-background text-foreground text-xs rounded focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:bg-muted/30"
                                                                    />
                                                                </td>
                                                                <td className="p-1.5 align-middle">
                                                                    {(() => {
                                                                        const isMaterialSelected = Boolean(b.product_id && Number(b.product_id) > 0);
                                                                        const matched = units.find(u => Number(u.unit_id) === Number(b.unit_of_measurement) || u.unit_shortcut === b.unit_of_measurement);
                                                                        const selectValue = matched ? matched.unit_shortcut : String(b.unit_of_measurement || "");
                                                                        const categoryOptions = getProductFamilyUOMOptions(b.product_id, selectValue, catalogProducts || [], units);
                                                                        return (
                                                                            <CreatableSelect
                                                                                options={categoryOptions}
                                                                                value={selectValue}
                                                                                disabled={isVersionLocked || !isMaterialSelected}
                                                                                onValueChange={(val) => handleUpdateIngredient(r.route_id, b.id, "unit_of_measurement", val)}
                                                                                placeholder={isMaterialSelected ? "Select UOM..." : "Select material first"}
                                                                                className="h-8 py-0 px-2 text-xs"
                                                                            />
                                                                        );
                                                                    })()}
                                                                </td>
                                                                <td className="p-1.5 align-middle">
                                                                    <input
                                                                        id={`bom-wastage-${b.id}`}
                                                                        aria-label="Wastage Percentage"
                                                                        type="number"
                                                                        disabled={isVersionLocked}
                                                                        value={b.wastage_factor_percentage === undefined || b.wastage_factor_percentage === null || isNaN(b.wastage_factor_percentage as number) ? "" : b.wastage_factor_percentage}
                                                                        onFocus={(e) => e.target.select()}
                                                                        onClick={(e) => (e.target as HTMLInputElement).select()}
                                                                        onChange={(e) => {
                                                                            const val = e.target.value;
                                                                            handleUpdateIngredient(r.route_id, b.id, "wastage_factor_percentage", val === "" ? ("" as any) : parseFloat(val));
                                                                        }}
                                                                        onBlur={(e) => {
                                                                            const num = parseFloat(e.target.value);
                                                                            if (isNaN(num) || num < 0) {
                                                                                handleUpdateIngredient(r.route_id, b.id, "wastage_factor_percentage", 0);
                                                                            }
                                                                        }}
                                                                        className="w-full h-8 px-2 border border-muted bg-background text-foreground text-xs rounded focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:bg-muted/30"
                                                                    />
                                                                </td>
                                                                <td className="p-1.5 align-middle">
                                                                    <input
                                                                        id={`bom-landed-cost-${b.id}`}
                                                                        aria-label="Landed Cost"
                                                                        type="number"
                                                                        step="0.01"
                                                                        disabled={isVersionLocked}
                                                                        value={b.cost_per_unit || 0}
                                                                        onChange={(e) => handleUpdateIngredient(r.route_id, b.id, "cost_per_unit", parseFloat(e.target.value) || 0)}
                                                                        className="w-full h-8 px-2 border border-muted bg-background text-foreground text-xs rounded focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:bg-muted/30"
                                                                    />
                                                                </td>
                                                                <td className="p-1.5 align-middle text-right font-medium pr-3 text-muted-foreground font-mono">
                                                                    ₱{compCost.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </td>
                                                                {!isVersionLocked && (
                                                                    <td className="p-1.5 align-middle text-center">
                                                                        <Button
                                                                            id={`delete-ingredient-btn-${b.id}`}
                                                                            aria-label="Delete Ingredient"
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            onClick={() => handleDeleteIngredient(r.route_id, b.id)}
                                                                            className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md cursor-pointer"
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                        </Button>
                                                                    </td>
                                                                )}
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                            {!isVersionLocked && (
                                                <div className="p-2 border-t border-muted/50 bg-muted/5 flex justify-end">
                                                    <Button
                                                        id={`add-ingredient-bottom-btn-${r.route_id}`}
                                                        aria-label={`Add Ingredient for step ${stepNum}`}
                                                        onClick={() => handleAddIngredient(r.route_id)}
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-8 text-[11px] font-bold text-primary hover:bg-primary/10 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                                    >
                                                        <Plus className="h-3.5 w-3.5" /> Add Ingredient
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};