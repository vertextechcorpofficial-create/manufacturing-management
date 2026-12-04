"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import {
    SHIFT_OPTIONS,
    type FinishedGoodOption,
    type RunFormInput,
    type SalesOrderOption,
    type ScheduledRun,
    type ShiftOption,
    type WorkCenterOption
} from "../types";
import {
    calculateAutoSyncHours,
    calculateRequiredMaterialKg,
    calculateThroughput
} from "../utils/calculations";

interface ScheduleRunModalProps {
    open: boolean;
    onClose: () => void;
    onSave: (input: RunFormInput) => void;
    editingRun: ScheduledRun | null;
    defaultDate: string;
    products: FinishedGoodOption[];
    workCenters: WorkCenterOption[];
    salesOrders: SalesOrderOption[];
}

export function ScheduleRunModal({
    open,
    onClose,
    onSave,
    editingRun,
    defaultDate,
    products,
    workCenters,
    salesOrders
}: ScheduleRunModalProps) {
    const initialProduct = editingRun
        ? products.find((p) => p.id === editingRun.productId)
        : products[0];

    const [date, setDate] = useState(editingRun?.date ?? defaultDate);
    const [workCenterId, setWorkCenterId] = useState<number>(
        editingRun?.workCenterId ?? workCenters[0]?.id ?? 1
    );
    const [shift, setShift] = useState<ShiftOption>(editingRun?.shift ?? "Day Shift");
    const [productId, setProductId] = useState<number>(
        editingRun?.productId ?? initialProduct?.id ?? 0
    );
    const [targetQty, setTargetQty] = useState<number>(editingRun?.targetQty ?? 500);
    const [autoSyncHours, setAutoSyncHours] = useState<boolean>(
        editingRun?.autoSyncHours ?? true
    );
    const [plannedHours, setPlannedHours] = useState<number>(
        editingRun?.plannedHours ??
            calculateAutoSyncHours(500, initialProduct?.stdUnitsPerHour ?? 100)
    );
    const [linkedSoId, setLinkedSoId] = useState<string>(editingRun?.linkedSoId ?? "");

    if (!open) return null;

    const selectedProduct = products.find((p) => p.id === productId);
    const effectiveHours = autoSyncHours
        ? calculateAutoSyncHours(targetQty, selectedProduct?.stdUnitsPerHour ?? 100)
        : plannedHours;
    const projectedThroughput = calculateThroughput(targetQty, effectiveHours);
    const estimatedMaterialKg = calculateRequiredMaterialKg(targetQty, selectedProduct);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!date || !workCenterId || !productId || targetQty < 1 || effectiveHours < 0.5) {
            return;
        }
        onSave({
            id: editingRun?.id,
            date,
            workCenterId,
            shift,
            productId,
            targetQty: Math.max(1, Math.round(targetQty)),
            plannedHours: Math.max(0.5, Math.min(24, Math.round(effectiveHours * 2) / 2)),
            autoSyncHours,
            linkedSoId: linkedSoId || null
        });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-lg rounded-xl border bg-card shadow-xl overflow-hidden">
                <div className="flex items-center justify-between border-b px-5 py-4">
                    <div>
                        <h3 className="text-sm font-bold text-foreground">
                            {editingRun ? "Edit Scheduled Run" : "Add Target Qty & Hours"}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            Configure target units, planned machine hours, work center, and shift.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label="Close modal"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="space-y-1 block">
                            <span className="font-semibold text-foreground">Schedule Date *</span>
                            <input
                                type="date"
                                required
                                value={date}
                                onChange={(e) => setDate(e.target.value)}
                                className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
                            />
                        </label>

                        <label className="space-y-1 block">
                            <span className="font-semibold text-foreground">Shift *</span>
                            <select
                                value={shift}
                                onChange={(e) => setShift(e.target.value as ShiftOption)}
                                className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
                            >
                                {SHIFT_OPTIONS.map((s) => (
                                    <option key={s} value={s}>
                                        {s}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>

                    <label className="space-y-1 block">
                        <span className="font-semibold text-foreground">Work Center / Machine Line *</span>
                        <select
                            required
                            value={workCenterId}
                            onChange={(e) => setWorkCenterId(Number(e.target.value))}
                            className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
                        >
                            {workCenters.map((wc) => (
                                <option key={wc.id} value={wc.id}>
                                    {wc.name}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label className="space-y-1 block">
                        <span className="font-semibold text-foreground">Finished Good *</span>
                        <select
                            required
                            value={productId}
                            onChange={(e) => {
                                const nextId = Number(e.target.value);
                                setProductId(nextId);
                                const prod = products.find((p) => p.id === nextId);
                                if (autoSyncHours && prod) {
                                    setPlannedHours(calculateAutoSyncHours(targetQty, prod.stdUnitsPerHour));
                                }
                            }}
                            className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
                        >
                            {products.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.code} — {p.name}
                                </option>
                            ))}
                        </select>
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="space-y-1 block">
                            <span className="font-semibold text-foreground">Target Quantity (units) *</span>
                            <input
                                type="number"
                                required
                                min={1}
                                step={1}
                                value={targetQty}
                                onChange={(e) => {
                                    const val = Math.max(1, Math.round(Number(e.target.value) || 1));
                                    setTargetQty(val);
                                    if (autoSyncHours) {
                                        setPlannedHours(
                                            calculateAutoSyncHours(val, selectedProduct?.stdUnitsPerHour ?? 100)
                                        );
                                    }
                                }}
                                className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
                            />
                        </label>

                        <label className="space-y-1 block">
                            <div className="flex items-center justify-between">
                                <span className="font-semibold text-foreground">Planned Hours *</span>
                                <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={autoSyncHours}
                                        onChange={(e) => {
                                            const checked = e.target.checked;
                                            setAutoSyncHours(checked);
                                            if (checked) {
                                                setPlannedHours(
                                                    calculateAutoSyncHours(
                                                        targetQty,
                                                        selectedProduct?.stdUnitsPerHour ?? 100
                                                    )
                                                );
                                            }
                                        }}
                                        className="rounded border"
                                    />
                                    Auto-Sync
                                </label>
                            </div>
                            <input
                                type="number"
                                required
                                min={0.5}
                                max={24}
                                step={0.5}
                                disabled={autoSyncHours}
                                value={effectiveHours}
                                onChange={(e) =>
                                    setPlannedHours(Math.max(0.5, Math.min(24, Number(e.target.value) || 0.5)))
                                }
                                className="w-full rounded-lg border bg-background px-3 py-2 text-xs disabled:opacity-60"
                            />
                        </label>
                    </div>

                    <label className="space-y-1 block">
                        <span className="font-semibold text-foreground">Linked Sales Order (Optional)</span>
                        <select
                            value={linkedSoId}
                            onChange={(e) => setLinkedSoId(e.target.value)}
                            className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
                        >
                            <option value="">Buffer Stock (No Linked SO)</option>
                            {salesOrders.map((so) => (
                                <option key={so.id} value={so.id}>
                                    {so.orderNo} — {so.customerName} ({so.quantity.toLocaleString()} units)
                                </option>
                            ))}
                        </select>
                    </label>

                    {/* Live estimates */}
                    <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3">
                        <div>
                            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                Projected Throughput
                            </span>
                            <span className="text-sm font-extrabold text-foreground">
                                {projectedThroughput.toLocaleString()} units/hr
                            </span>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                Est. Material Requirement
                            </span>
                            <span className="text-sm font-extrabold text-primary">
                                {estimatedMaterialKg.toLocaleString()} kg
                            </span>
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 border-t pt-4">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg border px-4 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                        >
                            {editingRun ? "Save Changes" : "Save Target"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
