"use client";

import React, { useEffect, useMemo, useState } from "react";
import { PackagePlus } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { addFloorMaterialStock } from "../../shared/services/terminal-api";
import { NumericQuantityInput } from "../../shared/components/NumericQuantityInput";
import { SortablePaginatedTable, type TableColumnDef } from "../../shared/components/SortablePaginatedTable";
import { dash, formatQty, formatZoneDateOnly } from "../../shared/labels";
import type { CandidateStockLot, ShiftReservationRow } from "../../shared/types";

export function AddMaterialStockModal({
    open,
    onOpenChange,
    jobOrderId,
    material,
    timeZone,
    onAdded,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    jobOrderId: number;
    material: ShiftReservationRow | null;
    timeZone: string | null;
    onAdded: () => void;
}) {
    const [qtyByLotKey, setQtyByLotKey] = useState<Record<string, string>>({});
    const [remarks, setRemarks] = useState("");
    const [remarksError, setRemarksError] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!open) return;
        setQtyByLotKey({});
        setRemarks("");
        setRemarksError(false);
    }, [open, material?.key]);

    const lots = useMemo(() => material?.candidate_lots || [], [material]);

    const lotKey = (lot: CandidateStockLot, idx: number) =>
        `${lot.mm_lot_id ?? "mm"}-${lot.inventory_lot_id ?? "inv"}-${lot.lot_no}-${idx}`;

    const totalRequested = useMemo(() => {
        return lots.reduce((sum, lot, idx) => {
            const val = Number(qtyByLotKey[lotKey(lot, idx)] || 0);
            return sum + (Number.isFinite(val) && val > 0 ? val : 0);
        }, 0);
    }, [lots, qtyByLotKey]);

    const hasOverAvailable = useMemo(() => {
        return lots.some((lot, idx) => {
            const val = Number(qtyByLotKey[lotKey(lot, idx)] || 0);
            return Number.isFinite(val) && val > lot.available + 0.000001;
        });
    }, [lots, qtyByLotKey]);

    const columns = useMemo<TableColumnDef<CandidateStockLot & { _idx: number }>[]>(
        () => [
            {
                id: "lotNo",
                header: "Batch / Lot",
                sortable: true,
                sortValue: (l) => l.lot_no,
                render: (l) => (
                    <div>
                        <p className="font-mono text-xs font-bold text-foreground">{dash(l.lot_no)}</p>
                        <p className="text-[11px] text-muted-foreground">{dash(l.storage_lot_name)}</p>
                    </div>
                ),
            },
            {
                id: "policyDate",
                header: material?.inventory_policy === "FIFO" ? "Receipt / Mfg Date (FIFO)" : "Expiry Date (FEFO)",
                sortable: true,
                sortValue: (l) => (material?.inventory_policy === "FIFO" ? l.manufacturing_date || "" : l.expiry_date || ""),
                render: (l) => (
                    <span className="font-mono text-xs text-foreground">
                        {formatZoneDateOnly(
                            material?.inventory_policy === "FIFO" ? l.manufacturing_date : l.expiry_date,
                            timeZone
                        )}
                    </span>
                ),
            },
            {
                id: "available",
                header: "Available in Store",
                sortable: true,
                align: "right",
                sortValue: (l) => l.available,
                render: (l) => (
                    <span className="font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatQty(l.available)} {material?.unit_shortcut || ""}
                    </span>
                ),
            },
            {
                id: "addQty",
                header: "Qty to Issue",
                align: "right",
                render: (l) => {
                    const key = lotKey(l, l._idx);
                    const val = qtyByLotKey[key] ?? "0";
                    const num = Number(val || 0);
                    const isOver = Number.isFinite(num) && num > l.available + 0.000001;
                    return (
                        <div className="ml-auto w-32">
                            <NumericQuantityInput
                                value={val}
                                onChange={(next) => {
                                    setQtyByLotKey((prev) => ({ ...prev, [key]: next }));
                                    const parsed = Number(next || 0);
                                    if (parsed > l.available + 0.000001) {
                                        toast.error(`Cannot exceed available store stock (${formatQty(l.available)}) for batch ${l.lot_no}.`);
                                    }
                                }}
                                min={0}
                                max={l.available}
                                validationState={isOver ? "error" : null}
                                ariaLabel={`Quantity to issue from batch ${l.lot_no}`}
                            />
                        </div>
                    );
                },
            },
        ],
        [material, timeZone, qtyByLotKey]
    );

    if (!material) return null;

    const handleSubmit = async () => {
        if (hasOverAvailable) {
            toast.error("Entered quantity exceeds available warehouse stock on one or more lots.");
            return;
        }
        if (totalRequested <= 0) {
            toast.error("Enter a quantity greater than zero on at least one lot.");
            return;
        }
        if (!remarks.trim()) {
            setRemarksError(true);
            toast.error("Please enter a short reason for issuing additional floor stock.");
            return;
        }

        const allocations = lots
            .map((lot, idx) => {
                const qty = Number(qtyByLotKey[lotKey(lot, idx)] || 0);
                if (!Number.isFinite(qty) || qty <= 0) return null;
                return {
                    sourceType: (lot.source_type === "MANUFACTURING" ? "MANUFACTURING" : "RAW_MATERIAL") as
                        | "RAW_MATERIAL"
                        | "MANUFACTURING",
                    receiptId: lot.receipt_id,
                    mmLotId: lot.mm_lot_id,
                    inventoryLotId: lot.inventory_lot_id,
                    batchNo: lot.lot_no,
                    quantity: qty,
                };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);

        setSubmitting(true);
        try {
            await addFloorMaterialStock({
                jobOrderId,
                joMaterialId: material.jo_material_id,
                productId: material.product_id,
                uomId: material.uom_id,
                remarks: remarks.trim(),
                allocations,
            });
            toast.success(`Issued ${formatQty(totalRequested)} ${material.unit_shortcut} additional stock to floor.`);
            onAdded();
            onOpenChange(false);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Unable to issue additional floor stock.");
        } finally {
            setSubmitting(false);
        }
    };

    const isFifo = material.inventory_policy === "FIFO";

    return (
        <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
            <DialogContent className="w-[96vw] sm:max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
                <DialogHeader className="border-b border-border/70 bg-muted/20 px-5 py-4">
                    <DialogTitle className="flex flex-wrap items-center gap-2 text-base font-bold sm:text-lg">
                        <PackagePlus className="h-5 w-5 text-primary" aria-hidden="true" />
                        <span>Issue Additional Floor Stock</span>
                        <Badge variant="outline" className="text-xs font-semibold">
                            {isFifo ? "FIFO — Earliest Receipt First" : "FEFO — Earliest Expiry First"}
                        </Badge>
                    </DialogTitle>
                    <DialogDescription className="text-xs sm:text-sm">
                        Material: <strong className="text-foreground">{dash(material.product_description)}</strong> ·
                        Current floor balance: <strong className="font-mono text-foreground">{formatQty(material.remaining_wip_quantity)} {material.unit_shortcut}</strong>
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                    <SortablePaginatedTable
                        data={lots.map((l, idx) => ({ ...l, _idx: idx }))}
                        columns={columns}
                        getRowKey={(l) => lotKey(l, l._idx)}
                        searchPlaceholder="Search batch or storage location..."
                        emptyTitle="No available warehouse lots found"
                        emptyDescription="No released warehouse stock is currently available to issue for this material."
                        minHeightClass="min-h-[220px]"
                    />

                    <div className="space-y-1.5">
                        <Label htmlFor="topup-reason" className="text-sm font-semibold">
                            Reason for Additional Issue <span className="text-destructive">*</span>
                        </Label>
                        <Textarea
                            id="topup-reason"
                            rows={2}
                            value={remarks}
                            onChange={(e) => {
                                setRemarks(e.target.value);
                                if (remarksError && e.target.value.trim()) setRemarksError(false);
                            }}
                            placeholder="e.g., Higher process loss, spillage, or over-production..."
                            className={cn(
                                "text-sm",
                                remarksError && "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive"
                            )}
                        />
                    </div>
                </div>

                <DialogFooter className="border-t border-border/70 bg-muted/20 px-5 py-3.5 gap-2 sm:justify-between">
                    <div className="text-xs text-muted-foreground">
                        Total to issue:{" "}
                        <strong className="font-mono text-sm text-foreground">
                            {formatQty(totalRequested)} {material.unit_shortcut}
                        </strong>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)} className="min-h-11 px-4 text-xs font-semibold">
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            disabled={submitting || hasOverAvailable || totalRequested <= 0}
                            onClick={() => void handleSubmit()}
                            className="min-h-11 px-5 text-xs font-semibold"
                        >
                            {submitting ? "Issuing..." : "Confirm Additional Issue"}
                        </Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
