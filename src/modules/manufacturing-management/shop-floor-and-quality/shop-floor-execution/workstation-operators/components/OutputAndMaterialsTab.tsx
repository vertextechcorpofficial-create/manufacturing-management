"use client";

import React, { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { SortablePaginatedTable, type TableColumnDef } from "../../shared/components/SortablePaginatedTable";
import { dash, formatQty, formatStockStatusLabel } from "../../shared/labels";
import type {
    JobOrderDetail,
    JobOrderProgressData,
    RawMaterialProgressLine,
    RawMaterialProgressLot,
} from "../../shared/types";

interface FlatMaterialRow {
    key: string;
    line: RawMaterialProgressLine;
    lot: RawMaterialProgressLot | null;
}

export function OutputAndMaterialsTab({
    detail,
    progress,
    isRefreshing,
}: {
    detail: JobOrderDetail;
    progress: JobOrderProgressData | null;
    isRefreshing: boolean;
}) {
    const unit = detail.uom_shortcut || "";
    const totals = progress?.finishedGoods?.totals || {
        targetQuantity: Number(detail.target_quantity ?? detail.quantity ?? 0),
        goodQuantity: Number(detail.producedQty ?? detail.completed_quantity ?? 0),
        nadQuantity: Number(detail.rejected_quantity ?? 0),
        totalProducedQuantity: Number(detail.producedQty ?? 0) + Number(detail.rejected_quantity ?? 0),
        remainingQuantity: Math.max(
            0,
            Number(detail.target_quantity ?? detail.quantity ?? 0) - Number(detail.producedQty ?? 0)
        ),
        overrunQuantity: Math.max(
            0,
            Number(detail.producedQty ?? 0) - Number(detail.target_quantity ?? detail.quantity ?? 0)
        ),
    };

    const materialRows = useMemo<FlatMaterialRow[]>(() => {
        const lines = progress?.rawMaterials?.lines || [];
        return lines.flatMap((line) => {
            const lots = line.lots && line.lots.length > 0 ? line.lots : [null];
            return lots.map((lot, idx) => ({
                key: `${line.materialId}-${lot?.mmLotId ?? "none"}-${lot?.batchNo ?? ""}-${idx}`,
                line,
                lot,
            }));
        });
    }, [progress]);

    const materialColumns = useMemo<TableColumnDef<FlatMaterialRow>[]>(
        () => [
            {
                id: "material",
                header: "Material",
                width: "22%",
                sortable: true,
                sortValue: (r) => r.line.productDescription || "",
                searchValue: (r) =>
                    `${r.line.productDescription || ""} ${r.lot?.batchNo || ""} ${r.lot?.storageLocation || r.lot?.lotName || ""}`,
                render: (r) => (
                    <span className="font-semibold text-foreground">{dash(r.line.productDescription)}</span>
                ),
            },
            {
                id: "location",
                header: "Storage Location",
                width: "14%",
                sortable: true,
                sortValue: (r) => r.lot?.storageLocation || r.lot?.lotName || "",
                render: (r) => <span className="text-xs text-foreground">{dash(r.lot?.storageLocation || r.lot?.lotName)}</span>,
            },
            {
                id: "batch",
                header: "Batch No.",
                width: "13%",
                sortable: true,
                sortValue: (r) => r.lot?.batchNo || "",
                render: (r) => <span className="font-mono text-xs text-muted-foreground">{dash(r.lot?.batchNo)}</span>,
            },
            {
                id: "status",
                header: "Stock Status",
                width: "13%",
                sortable: true,
                sortValue: (r) => r.lot?.status || "",
                render: (r) => (
                    <Badge variant="outline" className="text-[11px] font-semibold">
                        {formatStockStatusLabel(r.lot?.status)}
                    </Badge>
                ),
            },
            {
                id: "uom",
                header: "Unit",
                width: "6%",
                sortable: true,
                sortValue: (r) => r.line.unitShortcut || "",
                render: (r) => <span className="text-xs text-muted-foreground">{dash(r.line.unitShortcut)}</span>,
            },
            {
                id: "reserved",
                header: "Reserved",
                width: "8%",
                sortable: true,
                align: "right",
                sortValue: (r) => (r.lot ? r.lot.allocated : r.line.reserved),
                render: (r) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatQty(r.lot ? r.lot.allocated : r.line.reserved)}
                    </span>
                ),
            },
            {
                id: "added",
                header: "Added Stock",
                width: "8%",
                sortable: true,
                align: "right",
                sortValue: (r) => (r.lot ? r.lot.additional : r.line.additional),
                render: (r) => (
                    <span className="font-mono text-xs tabular-nums text-sky-700 dark:text-sky-400">
                        {formatQty(r.lot ? r.lot.additional : r.line.additional)}
                    </span>
                ),
            },
            {
                id: "used",
                header: "Used",
                width: "8%",
                sortable: true,
                align: "right",
                sortValue: (r) => (r.lot ? r.lot.consumed : r.line.consumed),
                render: (r) => (
                    <span className="font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400">
                        {formatQty(r.lot ? r.lot.consumed : r.line.consumed)}
                    </span>
                ),
            },
            {
                id: "remaining",
                header: "Remaining",
                width: "8%",
                sortable: true,
                align: "right",
                sortValue: (r) => (r.lot ? r.lot.remaining : r.line.remaining),
                render: (r) => (
                    <span className="font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatQty(r.lot ? r.lot.remaining : r.line.remaining)}
                    </span>
                ),
            },
        ],
        []
    );

    return (
        <div className="space-y-6">
            {/* Output Summary KPI Grid */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                    { label: "Total Target", value: totals.targetQuantity, cls: "text-foreground" },
                    { label: "Good Output", value: totals.goodQuantity, cls: "text-emerald-700 dark:text-emerald-400" },
                    { label: "Rejected / Defective", value: totals.nadQuantity, cls: "text-destructive" },
                    { label: "Total Made", value: totals.totalProducedQuantity, cls: "text-foreground" },
                    { label: "Remaining", value: totals.remainingQuantity, cls: "text-muted-foreground" },
                    { label: "Excess Output", value: totals.overrunQuantity, cls: "text-amber-700 dark:text-amber-400" },
                ].map((metric) => (
                    <div key={metric.label} className="rounded-xl border border-border/80 bg-card p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            {metric.label}
                        </p>
                        <p className={`mt-1 font-mono text-lg font-bold tabular-nums ${metric.cls}`}>
                            {formatQty(metric.value)} <span className="text-xs font-normal text-muted-foreground">{unit}</span>
                        </p>
                    </div>
                ))}
            </div>

            {/* Floor Material Balances */}
            <section className="space-y-2.5 rounded-2xl border border-border/80 bg-card p-4 sm:p-5">
                <div>
                    <h3 className="text-base font-bold text-foreground">Floor Material Balances</h3>
                    <p className="text-xs text-muted-foreground">
                        Live staged, used, and remaining material quantities on the production floor by batch.
                    </p>
                </div>
                <SortablePaginatedTable
                    data={materialRows}
                    columns={materialColumns}
                    getRowKey={(r) => r.key}
                    searchPlaceholder="Search material description, batch, or storage location..."
                    isRefreshing={isRefreshing}
                    defaultPageSize={10}
                    minHeightClass="min-h-[300px]"
                    tableMinWidthClass="min-w-[1040px]"
                    emptyTitle="No floor materials allocated"
                    emptyDescription="Materials will appear here once reserved and staged for this order."
                />
            </section>
        </div>
    );
}
