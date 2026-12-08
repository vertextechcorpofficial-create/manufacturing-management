"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import type {
    FinishedGoodOption,
    RunFormInput,
    SalesOrderOption,
    ScheduledRun,
    WorkCenterOption
} from "../types";
import {
    calculateAutoSyncHours,
    calculateRequiredMaterialKg,
    calculateThroughput
} from "../utils/calculations";

interface SearchableOption {
    value: number;
    label: string;
    sublabel?: string;
}

interface SearchableSelectProps {
    value: number;
    options: SearchableOption[];
    placeholder: string;
    emptyText: string;
    onChange: (value: number) => void;
}

function SearchableSelect({
    value,
    options,
    placeholder,
    emptyText,
    onChange
}: SearchableSelectProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;

        const updatePosition = () => {
            if (!buttonRef.current) return;
            const rect = buttonRef.current.getBoundingClientRect();
            const menuHeight = 240;
            const spaceBelow = window.innerHeight - rect.bottom;
            const top =
                spaceBelow < menuHeight && rect.top > menuHeight
                    ? rect.top - menuHeight - 4
                    : rect.bottom + 4;
            setCoords({ top, left: rect.left, width: rect.width });
        };

        updatePosition();

        const handleOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) {
                return;
            }
            setOpen(false);
        };

        window.addEventListener("scroll", updatePosition, true);
        window.addEventListener("resize", updatePosition);
        document.addEventListener("mousedown", handleOutside);
        return () => {
            window.removeEventListener("scroll", updatePosition, true);
            window.removeEventListener("resize", updatePosition);
            document.removeEventListener("mousedown", handleOutside);
        };
    }, [open]);

    const selected = options.find((o) => o.value === value);
    const q = query.trim().toLowerCase();
    const filtered = q
        ? options.filter(
              (o) =>
                  o.label.toLowerCase().includes(q) ||
                  (o.sublabel && o.sublabel.toLowerCase().includes(q))
          )
        : options;

    return (
        <div className="relative w-full">
            <button
                ref={buttonRef}
                type="button"
                onClick={() => {
                    setOpen((prev) => !prev);
                    setQuery("");
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/30"
            >
                <span className="truncate">
                    {selected ? selected.label : placeholder}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>

            {open &&
                coords &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        ref={menuRef}
                        style={{
                            position: "fixed",
                            top: coords.top,
                            left: coords.left,
                            width: coords.width,
                            zIndex: 9999
                        }}
                        className="rounded-lg border bg-popover shadow-lg overflow-hidden"
                    >
                        <div className="flex items-center gap-1.5 border-b px-2.5 py-1.5 bg-background">
                            <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <input
                                type="text"
                                autoFocus
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder={placeholder}
                                className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                            />
                        </div>
                        <div className="max-h-48 overflow-y-auto p-1">
                            {filtered.length === 0 ? (
                                <div className="px-2.5 py-2 text-center text-[11px] text-muted-foreground">
                                    {emptyText}
                                </div>
                            ) : (
                                filtered.map((opt) => {
                                    const isSelected = opt.value === value;
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => {
                                                onChange(opt.value);
                                                setOpen(false);
                                            }}
                                            className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                                                isSelected
                                                    ? "bg-primary/10 font-semibold text-primary"
                                                    : "text-foreground hover:bg-muted"
                                            }`}
                                        >
                                            <div className="min-w-0">
                                                <div className="truncate">{opt.label}</div>
                                                {opt.sublabel && (
                                                    <div className="text-[10px] text-muted-foreground truncate">
                                                        {opt.sublabel}
                                                    </div>
                                                )}
                                            </div>
                                            {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
}

interface ScheduleRunModalProps {
    open: boolean;
    onClose: () => void;
    onSave: (input: RunFormInput) => void;
    editingRun: ScheduledRun | null;
    defaultDate: string;
    products: FinishedGoodOption[];
    workCenters?: WorkCenterOption[];
    salesOrders?: SalesOrderOption[];
}

export function ScheduleRunModal({
    open,
    onClose,
    onSave,
    editingRun,
    defaultDate,
    products
}: ScheduleRunModalProps) {
    const initialProduct = editingRun
        ? products.find((p) => p.id === editingRun.productId) ?? products[0]
        : products[0];

    const initialVersion =
        initialProduct?.activeVersions.find((v) => v.versionId === editingRun?.versionId) ??
        initialProduct?.activeVersions.find((v) => v.isPrimary) ??
        initialProduct?.activeVersions[0];

    const [date, setDate] = useState(editingRun?.date ?? defaultDate);
    const [dueDate, setDueDate] = useState(editingRun?.dueDate ?? editingRun?.date ?? defaultDate);
    const [productId, setProductId] = useState<number>(
        editingRun?.productId ?? initialProduct?.id ?? 0
    );
    const [versionId, setVersionId] = useState<number>(
        editingRun?.versionId ?? initialVersion?.versionId ?? 0
    );
    const [targetQty, setTargetQty] = useState<number>(editingRun?.targetQty ?? 500);
    const [autoSyncHours, setAutoSyncHours] = useState<boolean>(
        editingRun?.autoSyncHours ?? true
    );
    const [plannedHours, setPlannedHours] = useState<number>(
        editingRun?.plannedHours ??
            calculateAutoSyncHours(500, initialProduct?.stdUnitsPerHour ?? 100)
    );
    const [hoursPerShift, setHoursPerShift] = useState<string>(
        String(editingRun?.hoursPerShift ?? 8)
    );

    if (!open) return null;

    const selectedProduct = products.find((p) => p.id === productId);
    const productVersions = selectedProduct?.activeVersions ?? [];

    const effectiveHours = autoSyncHours
        ? calculateAutoSyncHours(targetQty, selectedProduct?.stdUnitsPerHour ?? 100)
        : plannedHours;
    const projectedThroughput = calculateThroughput(targetQty, effectiveHours);
    const estimatedMaterialKg = calculateRequiredMaterialKg(targetQty, selectedProduct);

    const productOptions: SearchableOption[] = products.map((p) => ({
        value: p.id,
        label: `${p.code} — ${p.name}`,
        sublabel: `${p.activeVersions.length} active version${p.activeVersions.length === 1 ? "" : "s"} · ${p.bomIngredients.length} BOM items`
    }));

    const versionOptions: SearchableOption[] = productVersions.map((v) => ({
        value: v.versionId,
        label: v.versionName,
        sublabel: `Base Qty: ${v.baseQuantity}${v.isPrimary ? " · Primary" : ""}`
    }));

    const handleProductChange = (nextProductId: number) => {
        setProductId(nextProductId);
        const prod = products.find((p) => p.id === nextProductId);
        const defaultVer =
            prod?.activeVersions.find((v) => v.isPrimary) ?? prod?.activeVersions[0];
        setVersionId(defaultVer?.versionId ?? 0);
        if (autoSyncHours && prod) {
            setPlannedHours(calculateAutoSyncHours(targetQty, prod.stdUnitsPerHour));
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!date || !dueDate || !productId || !versionId || targetQty < 1 || effectiveHours < 0.5) {
            return;
        }
        const parsedShiftHours = Number(hoursPerShift);
        const clampedShiftHours = Number.isFinite(parsedShiftHours)
            ? Math.max(0, Math.min(24, parsedShiftHours))
            : 0;
        onSave({
            id: editingRun?.id,
            date,
            dueDate,
            productId,
            versionId,
            targetQty: Math.max(1, Math.round(targetQty)),
            plannedHours: Math.max(0.5, Math.min(24, Math.round(effectiveHours * 2) / 2)),
            hoursPerShift: clampedShiftHours,
            autoSyncHours
        });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-lg rounded-xl border bg-card shadow-xl overflow-hidden">
                <div className="flex items-center justify-between border-b px-5 py-4">
                    <div>
                        <h3 className="text-sm font-bold text-foreground">
                            {editingRun ? "Edit Target Qty & Hours" : "Add Target Qty & Hours"}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            Select a Finished Good with an active BOM, recipe version, dates, and target hours.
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
                    {/* Production Date & Due Date */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="space-y-1 block">
                            <span className="font-semibold text-foreground">Production Date *</span>
                            <input
                                type="date"
                                required
                                value={date}
                                onChange={(e) => {
                                    const nextDate = e.target.value;
                                    setDate(nextDate);
                                    if (dueDate < nextDate) setDueDate(nextDate);
                                }}
                                className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
                            />
                        </label>

                        <label className="space-y-1 block">
                            <span className="font-semibold text-foreground">Due Date *</span>
                            <input
                                type="date"
                                required
                                min={date}
                                value={dueDate}
                                onChange={(e) => setDueDate(e.target.value)}
                                className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
                            />
                        </label>
                    </div>

                    {/* Products (Finished Goods with Active BOM) */}
                    <div className="space-y-1">
                        <span className="font-semibold text-foreground block">Products *</span>
                        <SearchableSelect
                            value={productId}
                            options={productOptions}
                            placeholder="Search finished good product..."
                            emptyText="No Finished Goods with an active BOM found"
                            onChange={handleProductChange}
                        />
                    </div>

                    {/* Recipe Version */}
                    <div className="space-y-1">
                        <span className="font-semibold text-foreground block">Recipe Version *</span>
                        <SearchableSelect
                            value={versionId}
                            options={versionOptions}
                            placeholder="Select active recipe version..."
                            emptyText="No active recipe versions for this product"
                            onChange={setVersionId}
                        />
                    </div>

                    {/* Target Quantity, Planned Hours, Hours per Shift */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="space-y-1 block">
                            <span className="font-semibold text-foreground">Target Quantity *</span>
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
                                <label className="inline-flex items-center gap-1 text-[10px] text-muted-foreground cursor-pointer">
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
                                    Auto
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

                        <label className="space-y-1 block">
                            <span className="font-semibold text-foreground">Hours per Shift *</span>
                            <input
                                type="number"
                                required
                                min={0}
                                max={24}
                                step="any"
                                value={hoursPerShift}
                                onChange={(e) => {
                                    const raw = e.target.value;
                                    if (raw === "") {
                                        setHoursPerShift("");
                                        return;
                                    }
                                    const normalized = raw.replace(/^0+(?=\d)/, "");
                                    const num = Number(normalized);
                                    if (!Number.isFinite(num)) return;
                                    if (num < 0) setHoursPerShift("0");
                                    else if (num > 24) setHoursPerShift("24");
                                    else setHoursPerShift(normalized);
                                }}
                                onBlur={() => {
                                    const num = Number(hoursPerShift);
                                    if (hoursPerShift === "" || !Number.isFinite(num)) {
                                        setHoursPerShift("0");
                                    } else {
                                        setHoursPerShift(String(Math.max(0, Math.min(24, num))));
                                    }
                                }}
                                className="w-full rounded-lg border bg-background px-3 py-2 text-xs"
                            />
                        </label>
                    </div>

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
                            disabled={!productId || !versionId}
                            className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                        >
                            {editingRun ? "Save Changes" : "Save Target"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
