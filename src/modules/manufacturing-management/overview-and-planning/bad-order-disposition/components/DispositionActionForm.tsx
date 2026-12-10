"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCcw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect, type SearchableSelectOption } from "./SearchableSelect";
import type { BadOrderDetailResponse, BadOrderSourceType, DispositionAction } from "../types";

interface DispositionActionFormProps {
    detail: BadOrderDetailResponse;
    loading: boolean;
    onCommit: (payload: {
        sourceType: BadOrderSourceType;
        sourceReferenceId: number;
        sourceDetailId: number;
        action: DispositionAction;
        quantity: number;
        reworkRouteIds?: number[];
        targetBranchId?: number | null;
        targetMmLotId?: number | null;
        rejectionReasonId?: number | null;
        remarks?: string;
        idempotencyKey: string;
    }) => Promise<boolean>;
}

export function DispositionActionForm({
    detail,
    loading,
    onCommit,
}: DispositionActionFormProps) {
    const { item, activeVersionId, availableVersions, productRoutes, rejectionReasons, branches, lots } = detail;

    const badStockBranches = useMemo(() => branches.filter((b) => b.isBadStock), [branches]);
    const goodStockBranches = useMemo(() => branches.filter((b) => !b.isBadStock), [branches]);

    const sourceBranch = branches.find((b) => b.id === item.branchId);
    const defaultBadBranchId =
        sourceBranch?.badStockBranchId ?? badStockBranches[0]?.id ?? item.branchId;
    const defaultGoodBranchId =
        sourceBranch && !sourceBranch.isBadStock
            ? sourceBranch.id
            : (branches.find((b) => b.badStockBranchId === item.branchId)?.id ??
              goodStockBranches[0]?.id ??
              item.branchId);

    const [action, setAction] = useState<DispositionAction>("REWORK");
    const [quantity, setQuantity] = useState(String(item.remainingQuantity));
    const [selectedVersionId, setSelectedVersionId] = useState(
        activeVersionId ? String(activeVersionId) : ""
    );
    const [selectedRouteIds, setSelectedRouteIds] = useState<number[]>([]);
    const [targetBranchId, setTargetBranchId] = useState(String(defaultGoodBranchId));
    const [targetLotId, setTargetLotId] = useState("none");
    const [rejectionReasonId, setRejectionReasonId] = useState("");
    const [remarks, setRemarks] = useState("");
    const [localError, setLocalError] = useState<string | null>(null);

    const versionOptions = useMemo<SearchableSelectOption[]>(
        () =>
            availableVersions.map((v) => ({
                value: String(v.versionId),
                label: v.versionName,
                sublabel: v.isPrimary ? "Primary Active BOM" : "Active BOM",
            })),
        [availableVersions]
    );

    const visibleRoutes = useMemo(() => {
        const vId = Number(selectedVersionId);
        if (!vId) return productRoutes;
        return productRoutes.filter((r) => r.versionId === vId);
    }, [productRoutes, selectedVersionId]);

    const branchOptions = useMemo<SearchableSelectOption[]>(() => {
        const list = action === "REJECT" ? badStockBranches : goodStockBranches;
        return list.map((b) => ({
            value: String(b.id),
            label: b.branchName,
            sublabel: b.isBadStock ? "Bad Stock Branch" : b.branchCode || undefined,
        }));
    }, [action, badStockBranches, goodStockBranches]);

    const filteredLots = useMemo<SearchableSelectOption[]>(() => {
        const bId = Number(targetBranchId);
        return [
            { value: "none", label: "Auto / Unspecified Lot" },
            ...lots
                .filter((l) => !bId || l.branchId === bId)
                .map((l) => ({
                    value: String(l.lotId),
                    label: l.lotName,
                })),
        ];
    }, [lots, targetBranchId]);

    const reasonOptions = useMemo<SearchableSelectOption[]>(
        () =>
            rejectionReasons.map((r) => ({
                value: String(r.id),
                label: r.reasonName,
                sublabel: r.category ? `${r.reasonCode} • ${r.category}` : r.reasonCode,
            })),
        [rejectionReasons]
    );

    const toggleRoute = (routeId: number) => {
        setSelectedRouteIds((prev) =>
            prev.includes(routeId) ? prev.filter((id) => id !== routeId) : [...prev, routeId]
        );
    };

    const handleSubmit = async () => {
        setLocalError(null);
        const qty = Number(quantity);
        if (!Number.isFinite(qty) || qty <= 0) {
            setLocalError("Quantity must be greater than 0.");
            return;
        }
        if (qty > item.remainingQuantity + 0.0001) {
            setLocalError(`Quantity cannot exceed remaining quantity (${item.remainingQuantity}).`);
            return;
        }
        if (action === "REWORK" && selectedRouteIds.length === 0) {
            setLocalError("Select at least one route / production line for Rework.");
            return;
        }
        if (action === "REJECT") {
            if (!rejectionReasonId) {
                setLocalError("Select a rejection reason.");
                return;
            }
            if (!remarks.trim()) {
                setLocalError("Remarks are required when rejecting to Bad Order.");
                return;
            }
        }

        const idempotencyKey =
            typeof crypto !== "undefined" && "randomUUID" in crypto
                ? crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

        const ok = await onCommit({
            sourceType: item.sourceType,
            sourceReferenceId: item.sourceReferenceId,
            sourceDetailId: item.sourceDetailId,
            action,
            quantity: qty,
            reworkRouteIds: action === "REWORK" ? selectedRouteIds : [],
            targetBranchId:
                action === "APPROVE"
                    ? Number(targetBranchId)
                    : action === "REJECT"
                      ? Number(targetBranchId) || defaultBadBranchId
                      : null,
            targetMmLotId: targetLotId === "none" ? null : Number(targetLotId),
            rejectionReasonId: action === "REJECT" ? Number(rejectionReasonId) : null,
            remarks: remarks.trim() || undefined,
            idempotencyKey,
        });

        if (ok) {
            setSelectedRouteIds([]);
            setRemarks("");
        }
    };

    if (item.remainingQuantity <= 0) {
        return (
            <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                This bad order has been fully disposed. No remaining quantity is available.
            </div>
        );
    }

    return (
        <div className="space-y-4 rounded-lg border bg-muted/20 p-4">
            <div className="grid grid-cols-3 gap-2">
                <Button
                    type="button"
                    size="sm"
                    variant={action === "REWORK" ? "default" : "outline"}
                    onClick={() => {
                        setAction("REWORK");
                        setLocalError(null);
                    }}
                >
                    <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />
                    Rework
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant={action === "REJECT" ? "destructive" : "outline"}
                    onClick={() => {
                        setAction("REJECT");
                        setTargetBranchId(String(defaultBadBranchId));
                        setLocalError(null);
                    }}
                >
                    <XCircle className="mr-1.5 h-3.5 w-3.5" />
                    Reject (Bad Order)
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant={action === "APPROVE" ? "default" : "outline"}
                    onClick={() => {
                        setAction("APPROVE");
                        setTargetBranchId(String(defaultGoodBranchId));
                        setTargetLotId("none");
                        setLocalError(null);
                    }}
                >
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                    Approve (Good Stock)
                </Button>
            </div>

            {localError && (
                <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{localError}</span>
                </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <Label htmlFor="disp-qty">
                        Quantity ({item.uomLabel}) — Max {item.remainingQuantity}
                    </Label>
                    <Input
                        id="disp-qty"
                        type="number"
                        min="0.0001"
                        max={item.remainingQuantity}
                        step="any"
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                    />
                </div>

                {action !== "REWORK" && (
                    <div className="space-y-1.5">
                        <Label>
                            {action === "APPROVE"
                                ? "Target Good / Finished Goods Branch"
                                : "Target Bad Order Branch"}
                        </Label>
                        <SearchableSelect
                            value={targetBranchId}
                            onValueChange={(val) => {
                                setTargetBranchId(val);
                                setTargetLotId("none");
                            }}
                            options={branchOptions}
                            placeholder="Select branch..."
                            searchPlaceholder="Search branch..."
                        />
                    </div>
                )}

                {action === "APPROVE" && (
                    <div className="space-y-1.5 sm:col-span-2">
                        <Label>Target Lot (Optional)</Label>
                        <SearchableSelect
                            value={targetLotId}
                            onValueChange={setTargetLotId}
                            options={filteredLots}
                            placeholder="Select target lot..."
                            searchPlaceholder="Search lot..."
                        />
                    </div>
                )}

                {action === "REJECT" && (
                    <div className="space-y-1.5 sm:col-span-2">
                        <Label>
                            Rejection Reason <span className="text-destructive">*</span>
                        </Label>
                        <SearchableSelect
                            value={rejectionReasonId}
                            onValueChange={setRejectionReasonId}
                            options={reasonOptions}
                            placeholder="Select rejection reason..."
                            searchPlaceholder="Search reason..."
                        />
                    </div>
                )}

                {action === "REWORK" && (
                    <div className="space-y-2 sm:col-span-2">
                        {versionOptions.length > 1 && (
                            <div className="space-y-1.5">
                                <Label>BOM Recipe Version</Label>
                                <SearchableSelect
                                    value={selectedVersionId}
                                    onValueChange={(val) => {
                                        setSelectedVersionId(val);
                                        setSelectedRouteIds([]);
                                    }}
                                    options={versionOptions}
                                    placeholder="Select BOM version..."
                                    searchPlaceholder="Search BOM version..."
                                />
                            </div>
                        )}
                        <div className="flex items-center justify-between">
                            <Label>
                                Select Production Line Steps (Multi-Select){" "}
                                <span className="text-destructive">*</span>
                            </Label>
                            <Badge variant="secondary" className="text-[11px]">
                                {selectedRouteIds.length} selected
                            </Badge>
                        </div>
                        {visibleRoutes.length === 0 ? (
                            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                                No active manufacturing routes found for this product&apos;s BOM
                                recipe. Configure an Active BOM version and routes first.
                            </div>
                        ) : (
                            <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-md border bg-background p-2">
                                {visibleRoutes.map((route) => {
                                    const checked = selectedRouteIds.includes(route.routeId);
                                    return (
                                        <label
                                            key={route.routeId}
                                            className={`flex cursor-pointer items-center justify-between gap-2 rounded border px-2.5 py-2 text-xs transition-colors ${
                                                checked
                                                    ? "border-primary bg-primary/5"
                                                    : "border-transparent hover:bg-muted/50"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleRoute(route.routeId)}
                                                    className="h-3.5 w-3.5 rounded border-input"
                                                />
                                                <div>
                                                    <div className="font-medium">
                                                        Step #{route.sequenceOrder} —{" "}
                                                        {route.operationName}
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground">
                                                        Work Center: {route.workCenterName}
                                                        {route.productionLineName
                                                            ? ` • Line: ${route.productionLineName}`
                                                            : ""}
                                                        {route.bomIngredientCount > 0
                                                            ? ` • ${route.bomIngredientCount} BOM material(s)`
                                                            : ""}
                                                    </div>
                                                </div>
                                            </div>
                                            <span className="font-mono text-[10px] text-muted-foreground">
                                                {route.versionName}
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="disp-remarks">
                        Remarks {action === "REJECT" && <span className="text-destructive">*</span>}
                    </Label>
                    <Textarea
                        id="disp-remarks"
                        rows={2}
                        value={remarks}
                        onChange={(e) => setRemarks(e.target.value)}
                        placeholder={
                            action === "REWORK"
                                ? "Instructions for rework..."
                                : action === "REJECT"
                                  ? "Reason and details for moving to Bad Order..."
                                  : "Approval notes for moving to Good / Finished Goods Stock..."
                        }
                    />
                </div>
            </div>

            <div className="flex justify-end">
                <Button
                    type="button"
                    variant={action === "REJECT" ? "destructive" : "default"}
                    disabled={loading || (action === "REWORK" && productRoutes.length === 0)}
                    onClick={() => void handleSubmit()}
                >
                    {action === "REWORK"
                        ? "Commit Rework"
                        : action === "REJECT"
                          ? "Confirm Reject to Bad Order"
                          : "Approve to Good Stock"}
                </Button>
            </div>
        </div>
    );
}
