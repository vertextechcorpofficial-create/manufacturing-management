"use client";

import React from "react";
import { RotateCcw } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { formatInZone } from "@/lib/datetime";
import { exclusionReasonLabel, formatPhp, formatQty } from "../utils/format";
import { AnimatedEmptyState } from "./MotionPrimitives";
import type { ExcludedSummary, ExclusionReasonCode, RegisterSampleLine } from "../types";

interface ExcludedLinesDrawerProps {
    open: boolean;
    excluded: ExcludedSummary | null;
    timeZone: string | null;
    onClose: () => void;
    onRequestRestore: (line: RegisterSampleLine) => void;
}

const REASON_ORDER: ExclusionReasonCode[] = [
    "MANUAL",
    "NON_POSITIVE_COST",
    "ZERO_QTY",
    "MISSING_AMOUNT",
];

export function ExcludedLinesDrawer({
    open,
    excluded,
    timeZone,
    onClose,
    onRequestRestore,
}: ExcludedLinesDrawerProps) {
    return (
        <Dialog open={open && excluded !== null} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="flex max-h-[85vh] w-[96vw] max-w-[96vw] flex-col overflow-hidden p-0 sm:max-w-5xl">
                {excluded ? (
                    <>
                        <DialogHeader className="border-b bg-muted/15 px-6 py-4">
                            <DialogTitle>Excluded Finalized Price Lines ({excluded.total})</DialogTitle>
                            <DialogDescription>
                                Excluded lines are omitted from median calculations in this window. Manual exclusions affect future medians only and never change already saved cost sheets or register totals.
                            </DialogDescription>
                        </DialogHeader>

                        <div className="flex flex-wrap gap-2 border-b bg-muted/25 px-6 py-3">
                            {REASON_ORDER.map((code) => (
                                <Badge key={code} variant="outline" className="text-xs">
                                    {exclusionReasonLabel(code)}:{" "}
                                    <strong className="ml-1 tabular-nums">{excluded.byReason[code] ?? 0}</strong>
                                </Badge>
                            ))}
                        </div>

                        <div className="flex-1 overflow-y-auto px-6 py-4">
                            {excluded.rows.length === 0 ? (
                                <AnimatedEmptyState
                                    title="No excluded lines in this window"
                                    description="All finalized Raw Material and Packaging receipts in this date window passed validation."
                                />
                            ) : (
                                <div className="overflow-x-auto rounded-xl border">
                                    <Table className="min-w-[740px]">
                                        <TableHeader>
                                            <TableRow className="bg-muted/30">
                                                <TableHead>Item</TableHead>
                                                <TableHead>PO / Cost Sheet</TableHead>
                                                <TableHead className="text-right">Accepted Qty</TableHead>
                                                <TableHead className="text-right">Landed / Unit</TableHead>
                                                <TableHead>Reason</TableHead>
                                                <TableHead>Finalized Date</TableHead>
                                                <TableHead className="text-right">Action</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {excluded.rows.map((line) => (
                                                <TableRow key={line.allocationId}>
                                                    <TableCell>
                                                        <div className="font-medium">{line.productName}</div>
                                                        <div className="text-xs text-muted-foreground">
                                                            {line.productCode} • {line.productTypeName}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="font-medium text-xs">{line.purchaseOrderNo}</div>
                                                        <div className="text-[11px] text-muted-foreground">
                                                            {line.landedCostNo}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="text-right font-mono text-xs">
                                                        {formatQty(line.eligibleQuantity)}
                                                    </TableCell>
                                                    <TableCell className="text-right font-mono text-xs">
                                                        {formatPhp(line.landedUnitCost, 4)}
                                                    </TableCell>
                                                    <TableCell>
                                                        {line.exclusionReason ? (
                                                            <div>
                                                                <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200 text-[10px]">
                                                                    {exclusionReasonLabel(line.exclusionReason)}
                                                                </Badge>
                                                                {line.manualExclusionNote ? (
                                                                    <p className="mt-0.5 max-w-[220px] truncate text-[11px] text-muted-foreground" title={line.manualExclusionNote}>
                                                                        {line.manualExclusionNote}
                                                                    </p>
                                                                ) : null}
                                                            </div>
                                                        ) : (
                                                            "-"
                                                        )}
                                                    </TableCell>
                                                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                        {formatInZone(line.finalizedAtUtc, timeZone)}
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        {line.exclusionReason === "MANUAL" && line.exclusionId ? (
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                variant="outline"
                                                                className="h-7 px-2 text-xs"
                                                                onClick={() => onRequestRestore(line)}
                                                            >
                                                                <RotateCcw className="mr-1 h-3 w-3" />
                                                                Restore
                                                            </Button>
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground">-</span>
                                                        )}
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            )}
                        </div>
                    </>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
