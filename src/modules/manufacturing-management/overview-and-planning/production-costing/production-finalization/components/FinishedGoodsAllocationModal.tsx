"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertTriangle,
    Calendar,
    CheckCircle2,
    Info,
    Layers,
    Plus,
    Sparkles,
    Trash2,
    X,
} from "lucide-react";
import { toast } from "sonner";
import type { AvailableLotOption, OutputAllocationDraft } from "../../shared/types";
import { ComboboxOption, SearchableCombobox } from "../../shared/ui/searchable-combobox";
import {
    allocationsMatchGoodQty,
    formatQty,
    round4,
    toScaledQty,
} from "../../shared/utils/costing-engine";

interface FinishedGoodsAllocationModalProps {
    isOpen: boolean;
    jobOrderNo: string;
    productDescription: string;
    branchName: string;
    uomShortcut: string;
    verifiedGoodQty: number;
    todayInZone: string | null;
    availableLots: AvailableLotOption[];
    initialDrafts: OutputAllocationDraft[];
    onClose: () => void;
    onConfirm: (drafts: OutputAllocationDraft[]) => void;
}

function makeEmptyRow(idx: number): OutputAllocationDraft {
    return {
        key: `fg-alloc-${Date.now()}-${idx}`,
        mmLotId: null,
        lotNo: "",
        batchNo: "",
        manufacturingDate: "",
        expiryDate: "",
        quantityInput: "",
        remarks: "",
    };
}

export const FinishedGoodsAllocationModal: React.FC<FinishedGoodsAllocationModalProps> = ({
    isOpen,
    jobOrderNo,
    productDescription,
    branchName,
    uomShortcut,
    verifiedGoodQty,
    todayInZone,
    availableLots,
    initialDrafts,
    onClose,
    onConfirm,
}) => {
    const [rows, setRows] = useState<OutputAllocationDraft[]>(() =>
        initialDrafts.length > 0 ? initialDrafts : [makeEmptyRow(1)]
    );
    const [invalidKeys, setInvalidKeys] = useState<Set<string>>(new Set());
    const [prevOpen, setPrevOpen] = useState(isOpen);

    if (isOpen !== prevOpen) {
        setPrevOpen(isOpen);
        if (isOpen) {
            setRows(initialDrafts.length > 0 ? initialDrafts : [makeEmptyRow(1)]);
            setInvalidKeys(new Set());
        }
    }

    const lotMap = useMemo(() => new Map(availableLots.map((l) => [l.lotId, l])), [availableLots]);

    const lotOptions = useMemo<ComboboxOption[]>(
        () =>
            availableLots.map((l) => ({
                value: String(l.lotId),
                label: l.lotName,
                description: `${l.remainingCapacity} of ${l.maxBatchCapacity} batch slots free · ${l.unitName}`,
            })),
        [availableLots]
    );

    const parsedQtys = useMemo(
        () =>
            rows.map((r) => {
                const n = Number(r.quantityInput);
                return Number.isFinite(n) && n > 0 ? n : 0;
            }),
        [rows]
    );

    const totalAllocated = useMemo(
        () => round4(parsedQtys.reduce((s, q) => s + q, 0)),
        [parsedQtys]
    );
    const remainingQty = useMemo(
        () => round4((toScaledQty(verifiedGoodQty) - toScaledQty(totalAllocated)) / 10_000),
        [verifiedGoodQty, totalAllocated]
    );
    const isExactMatch = useMemo(
        () => allocationsMatchGoodQty(parsedQtys, verifiedGoodQty),
        [parsedQtys, verifiedGoodQty]
    );

    const clearInvalid = (k: string) => {
        setInvalidKeys((prev) => {
            if (!prev.has(k)) return prev;
            const next = new Set(prev);
            next.delete(k);
            return next;
        });
    };

    const updateRow = (key: string, patch: Partial<OutputAllocationDraft>) => {
        setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    };

    const addRow = () => {
        setRows((prev) => [...prev, makeEmptyRow(prev.length + 1)]);
    };

    const removeRow = (key: string) => {
        setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)));
    };

    const suggestBatchForRow = (row: OutputAllocationDraft, idx: number) => {
        const cleanJo = jobOrderNo.replace(/[^a-zA-Z0-9-]/g, "");
        const suggested = `${cleanJo}-B${String(idx + 1).padStart(2, "0")}`;
        updateRow(row.key, {
            batchNo: suggested,
            manufacturingDate: row.manufacturingDate || todayInZone || "",
            quantityInput:
                !row.quantityInput.trim() && remainingQty > 0 ? String(remainingQty) : row.quantityInput,
        });
        clearInvalid(`batch:${row.key}`);
        clearInvalid(`mfg:${row.key}`);
        clearInvalid(`qty:${row.key}`);
    };

    const handleConfirm = () => {
        const bad = new Set<string>();
        const errors: string[] = [];

        if (availableLots.length === 0) {
            toast.error(`No active warehouse lots exist in ${branchName}. Create an active lot first.`);
            return;
        }

        const usedPairs = new Set<string>();
        const lotSlotUsage = new Map<number, number>();

        rows.forEach((r, idx) => {
            const lineLabel = `Line ${idx + 1}`;
            if (!r.mmLotId || !lotMap.has(r.mmLotId)) {
                bad.add(`lot:${r.key}`);
                errors.push(`${lineLabel}: select a warehouse lot.`);
            }
            const cleanBatch = r.batchNo.trim();
            if (!cleanBatch) {
                bad.add(`batch:${r.key}`);
                errors.push(`${lineLabel}: enter a Batch Number.`);
            }
            if (r.mmLotId && cleanBatch) {
                const pairKey = `${r.mmLotId}:${cleanBatch.toLowerCase()}`;
                if (usedPairs.has(pairKey)) {
                    bad.add(`batch:${r.key}`);
                    errors.push(`${lineLabel}: duplicate lot + batch "${cleanBatch}".`);
                }
                usedPairs.add(pairKey);
                lotSlotUsage.set(r.mmLotId, (lotSlotUsage.get(r.mmLotId) ?? 0) + 1);
            }
            if (!r.manufacturingDate.trim()) {
                bad.add(`mfg:${r.key}`);
                errors.push(`${lineLabel}: enter a manufacturing date.`);
            }
            if (r.expiryDate.trim() && r.manufacturingDate.trim() && r.expiryDate < r.manufacturingDate) {
                bad.add(`exp:${r.key}`);
                errors.push(`${lineLabel}: expiry date cannot be before manufacturing date.`);
            }
            const qty = Number(r.quantityInput);
            if (!r.quantityInput.trim() || !Number.isFinite(qty) || qty <= 0) {
                bad.add(`qty:${r.key}`);
                errors.push(`${lineLabel}: enter a positive quantity.`);
            }
        });

        for (const [lotId, count] of lotSlotUsage.entries()) {
            const lot = lotMap.get(lotId);
            if (lot && count > lot.remainingCapacity) {
                toast.warning(
                    `Lot "${lot.lotName}" has ${lot.remainingCapacity} free slot(s) out of ${lot.maxBatchCapacity} max capacity.`
                );
            }
        }

        if (bad.size > 0) {
            setInvalidKeys(bad);
            toast.error(errors[0] || "Fix the highlighted lot allocation fields.");
            return;
        }

        if (!isExactMatch) {
            rows.forEach((r) => bad.add(`qty:${r.key}`));
            setInvalidKeys(bad);
            toast.error(
                `Total allocated (${formatQty(totalAllocated)} ${uomShortcut}) must exactly equal verified good output (${formatQty(verifiedGoodQty)} ${uomShortcut}).`
            );
            return;
        }

        onConfirm(
            rows.map((r) => ({
                ...r,
                lotNo: lotMap.get(r.mmLotId!)?.lotName || r.lotNo,
                batchNo: r.batchNo.trim(),
                remarks: r.remarks.trim(),
            }))
        );
        onClose();
    };

    const pct = verifiedGoodQty > 0 ? Math.min(100, Math.round((totalAllocated / verifiedGoodQty) * 100)) : 0;

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="fg-alloc-title"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 10 }}
                        transition={{ duration: 0.18 }}
                        className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl border bg-card shadow-xl overflow-hidden"
                    >
                        {/* Modal Header */}
                        <div className="flex items-start justify-between gap-3 border-b p-4">
                            <div className="flex items-start gap-2.5">
                                <div className="rounded-lg bg-primary/10 p-2 text-primary">
                                    <Layers className="h-5 w-5" />
                                </div>
                                <div>
                                    <h2 id="fg-alloc-title" className="text-base font-bold text-foreground">
                                        Allocate Finished Goods to Warehouse Lots
                                    </h2>
                                    <p className="text-xs text-muted-foreground">
                                        {jobOrderNo} · {productDescription} · Branch: <strong>{branchName}</strong>
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition cursor-pointer"
                                aria-label="Close modal"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {/* FEFO Guidance & Progress Summary */}
                        <div className="space-y-2.5 border-b bg-muted/25 px-4 py-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 text-muted-foreground">
                                    <Info className="h-3.5 w-3.5 text-primary shrink-0" />
                                    <span>
                                        Finished Goods follow <strong>FEFO</strong> (First Expired, First Out). Only{" "}
                                        <strong>verified good units</strong> are received into FG lots here.
                                    </span>
                                </div>
                                <span
                                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                                        isExactMatch
                                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                            : remainingQty < 0
                                              ? "border-destructive/40 bg-destructive/10 text-destructive"
                                              : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                    }`}
                                >
                                    {isExactMatch ? (
                                        <>
                                            <CheckCircle2 className="h-3 w-3" /> Exact Match
                                        </>
                                    ) : remainingQty < 0 ? (
                                        <>
                                            <AlertTriangle className="h-3 w-3" /> Over by {formatQty(Math.abs(remainingQty))} {uomShortcut}
                                        </>
                                    ) : (
                                        <>
                                            Remaining: {formatQty(remainingQty)} {uomShortcut}
                                        </>
                                    )}
                                </span>
                            </div>

                            <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] tabular-nums">
                                    <span className="text-muted-foreground">
                                        Allocated: <strong className="text-foreground">{formatQty(totalAllocated)}</strong> /{" "}
                                        {formatQty(verifiedGoodQty)} {uomShortcut}
                                    </span>
                                    <span className="font-semibold text-foreground">{pct}%</span>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                    <div
                                        className={`h-full transition-all duration-200 ${
                                            isExactMatch
                                                ? "bg-emerald-500"
                                                : remainingQty < 0
                                                  ? "bg-destructive"
                                                  : "bg-primary"
                                        }`}
                                        style={{ width: `${pct}%` }}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Body Rows */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-3">
                            {availableLots.length === 0 ? (
                                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
                                    No active warehouse lots (`mm_lots`) were found in <strong>{branchName}</strong>.
                                    Add an active lot in Lot Management before closing this Job Order.
                                </div>
                            ) : (
                                rows.map((row, idx) => {
                                    const lot = row.mmLotId ? lotMap.get(row.mmLotId) : null;
                                    return (
                                        <div
                                            key={row.key}
                                            className="rounded-xl border bg-background p-3.5 space-y-3"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
                                                        {idx + 1}
                                                    </span>
                                                    <span className="text-xs font-semibold text-foreground">
                                                        Batch Allocation Line
                                                    </span>
                                                    {lot && (
                                                        <span className="text-[11px] text-muted-foreground">
                                                            · {lot.remainingCapacity}/{lot.maxBatchCapacity} slots free
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => suggestBatchForRow(row, idx)}
                                                        className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/5 transition cursor-pointer"
                                                    >
                                                        <Sparkles className="h-3 w-3" />
                                                        Suggest Batch
                                                    </button>
                                                    {rows.length > 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => removeRow(row.key)}
                                                            className="inline-flex items-center rounded-md border border-destructive/30 p-1 text-destructive hover:bg-destructive/10 transition cursor-pointer"
                                                            aria-label="Remove line"
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                                                <div className="space-y-1 lg:col-span-2">
                                                    <label className="block text-[11px] font-medium text-muted-foreground">
                                                        Warehouse Lot <span className="text-destructive">*</span>
                                                    </label>
                                                    <SearchableCombobox
                                                        value={row.mmLotId ? String(row.mmLotId) : ""}
                                                        options={lotOptions}
                                                        placeholder="Choose lot..."
                                                        searchPlaceholder="Search lots..."
                                                        invalid={invalidKeys.has(`lot:${row.key}`)}
                                                        onChange={(val) => {
                                                            const id = Number(val);
                                                            const picked = lotMap.get(id);
                                                            updateRow(row.key, {
                                                                mmLotId: picked ? picked.lotId : null,
                                                                lotNo: picked?.lotName || "",
                                                            });
                                                            clearInvalid(`lot:${row.key}`);
                                                        }}
                                                    />
                                                </div>

                                                <div className="space-y-1">
                                                    <label className="block text-[11px] font-medium text-muted-foreground">
                                                        Batch No. <span className="text-destructive">*</span>
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={row.batchNo}
                                                        onChange={(e) => {
                                                            updateRow(row.key, { batchNo: e.target.value });
                                                            clearInvalid(`batch:${row.key}`);
                                                        }}
                                                        placeholder={`e.g. ${jobOrderNo}-B01`}
                                                        className={`h-9 w-full rounded-lg border bg-background px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                            invalidKeys.has(`batch:${row.key}`)
                                                                ? "border-destructive ring-1 ring-destructive"
                                                                : ""
                                                        }`}
                                                    />
                                                </div>

                                                <div className="space-y-1">
                                                    <label className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                                                        <Calendar className="h-3 w-3" /> Mfg Date{" "}
                                                        <span className="text-destructive">*</span>
                                                    </label>
                                                    <input
                                                        type="date"
                                                        value={row.manufacturingDate}
                                                        onChange={(e) => {
                                                            updateRow(row.key, { manufacturingDate: e.target.value });
                                                            clearInvalid(`mfg:${row.key}`);
                                                        }}
                                                        className={`h-9 w-full rounded-lg border bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                            invalidKeys.has(`mfg:${row.key}`)
                                                                ? "border-destructive ring-1 ring-destructive"
                                                                : ""
                                                        }`}
                                                    />
                                                </div>

                                                <div className="space-y-1">
                                                    <label className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                                                        <Calendar className="h-3 w-3" /> Expiry Date
                                                    </label>
                                                    <input
                                                        type="date"
                                                        value={row.expiryDate}
                                                        onChange={(e) => {
                                                            updateRow(row.key, { expiryDate: e.target.value });
                                                            clearInvalid(`exp:${row.key}`);
                                                        }}
                                                        className={`h-9 w-full rounded-lg border bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                            invalidKeys.has(`exp:${row.key}`)
                                                                ? "border-destructive ring-1 ring-destructive"
                                                                : ""
                                                        }`}
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                                                <div className="space-y-1">
                                                    <label className="block text-[11px] font-medium text-muted-foreground">
                                                        Quantity ({uomShortcut}) <span className="text-destructive">*</span>
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        step="any"
                                                        value={row.quantityInput}
                                                        onFocus={(e) => e.target.select()}
                                                        onClick={(e) => (e.target as HTMLInputElement).select()}
                                                        onChange={(e) => {
                                                            updateRow(row.key, { quantityInput: e.target.value });
                                                            clearInvalid(`qty:${row.key}`);
                                                        }}
                                                        placeholder="Enter good qty"
                                                        className={`h-9 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                            invalidKeys.has(`qty:${row.key}`)
                                                                ? "border-destructive ring-1 ring-destructive"
                                                                : ""
                                                        }`}
                                                    />
                                                </div>
                                                <div className="space-y-1 sm:col-span-2">
                                                    <label className="block text-[11px] font-medium text-muted-foreground">
                                                        Line Remarks (Optional)
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={row.remarks}
                                                        onChange={(e) => updateRow(row.key, { remarks: e.target.value })}
                                                        placeholder="Pallet note or storage detail..."
                                                        className="h-9 w-full rounded-lg border bg-background px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })
                            )}

                            {availableLots.length > 0 && (
                                <button
                                    type="button"
                                    onClick={addRow}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-dashed px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary/5 transition cursor-pointer"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    Split Across Another Lot / Batch
                                </button>
                            )}
                        </div>

                        {/* Modal Footer */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-3">
                            <span className="text-xs text-muted-foreground">
                                Good FG receipt movements are posted when you confirm Close Job Order.
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="inline-flex items-center rounded-lg border bg-background px-3.5 py-2 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={handleConfirm}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                                >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Confirm Allocation
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
