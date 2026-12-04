"use client";

import React, { useState } from "react";
import { AnimatePresence } from "framer-motion";
import {
    AlertTriangle,
    Ban,
    CheckCircle2,
    ExternalLink,
    FileText,
    Lock,
    RotateCcw,
    ShieldAlert,
    ShieldCheck,
} from "lucide-react";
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
import { attachmentDownloadUrl } from "../services/api";
import { exclusionReasonLabel, formatPct, formatPhp, formatQty, formatRate } from "../utils/format";
import { AnimatedEmptyState, TabPanelMotion } from "./MotionPrimitives";
import type {
    CurrencyOption,
    LiveForexPayload,
    RegisterDetailPayload,
    RegisterSampleLine,
} from "../types";

type DetailTab = "overview" | "charges" | "documents" | "audit";

interface RegisterDetailModalProps {
    detail: RegisterDetailPayload | null;
    open: boolean;
    timeZone: string | null;
    configuredCurrencies: readonly CurrencyOption[];
    liveForex: LiveForexPayload | null;
    onClose: () => void;
    onRequestExclude: (line: RegisterSampleLine) => void;
    onRequestRestore: (line: RegisterSampleLine) => void;
}

/**
 * Waits until `detail` is loaded before opening (`open && detail !== null`)
 * per project guide: "if modal wait for load then show".
 */
export function RegisterDetailModal({
    detail,
    open,
    timeZone,
    configuredCurrencies,
    liveForex,
    onClose,
    onRequestExclude,
    onRequestRestore,
}: RegisterDetailModalProps) {
    const [activeTab, setActiveTab] = useState<DetailTab>("overview");

    const handleOpenChange = (next: boolean) => {
        if (!next) {
            setActiveTab("overview");
            onClose();
        }
    };

    const tabs: Array<{ key: DetailTab; label: string }> = [
        { key: "overview", label: "Overview" },
        { key: "charges", label: "Charges & Allocation" },
        { key: "documents", label: "Documents" },
        { key: "audit", label: "Audit & History" },
    ];

    const audit = detail?.audit ?? null;
    const auditStatus = audit?.auditStatus || null;
    const auditReasons = audit?.reasons ?? [];

    const poCur = detail?.header.poCurrencyCode?.toUpperCase() || "-";
    const isForeignPo = poCur !== "-" && poCur !== "PHP";
    const liveRate = isForeignPo ? liveForex?.ratesToBase?.[poCur] : undefined;
    const configuredCurrency = isForeignPo
        ? configuredCurrencies.find((c) => c.currencyCode.toUpperCase() === poCur)
        : undefined;

    return (
        <Dialog open={open && detail !== null} onOpenChange={handleOpenChange}>
            <DialogContent className="flex max-h-[90vh] w-[96vw] max-w-[96vw] flex-col overflow-hidden p-0 sm:max-w-6xl">
                {detail ? (
                    <>
                        <DialogHeader className="border-b bg-muted/15 px-6 py-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                                <div>
                                    <DialogTitle className="flex flex-wrap items-center gap-2 text-lg">
                                        {detail.header.landedCostNo}
                                        <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200">
                                            {detail.header.status}
                                        </Badge>
                                        <Badge
                                            variant="outline"
                                            className="gap-1 bg-slate-100 text-slate-700 border-slate-300 text-[11px] dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"
                                        >
                                            <Lock className="h-3 w-3" />
                                            Locked — Read Only
                                        </Badge>
                                        {detail.header.fgLineCount > 0 ? (
                                            <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                                                +{detail.header.fgLineCount} {detail.header.fgProductTypeName} line
                                                {detail.header.fgLineCount === 1 ? "" : "s"}
                                            </Badge>
                                        ) : null}
                                    </DialogTitle>
                                    <DialogDescription className="mt-1">
                                        {detail.header.purchaseOrderNo} • {detail.header.supplierName} •{" "}
                                        {detail.header.branchName}
                                    </DialogDescription>
                                </div>
                            </div>
                        </DialogHeader>

                        <div className="border-b bg-muted/30 px-6 py-2.5">
                            <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
                                {tabs.map((tab) => (
                                    <Button
                                        key={tab.key}
                                        type="button"
                                        size="sm"
                                        variant={activeTab === tab.key ? "default" : "ghost"}
                                        onClick={() => setActiveTab(tab.key)}
                                        className="h-8 text-xs"
                                    >
                                        {tab.label}
                                    </Button>
                                ))}
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto px-6 py-5">
                            <AnimatePresence mode="wait">
                                {activeTab === "overview" ? (
                                    <TabPanelMotion tabKey="reg-overview">
                                        <div className="space-y-5">
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                                <DetailField label="Supplier" value={detail.header.supplierName} />
                                                <DetailField label="Purchase Order" value={detail.header.purchaseOrderNo} />
                                                <DetailField label="Branch / Warehouse" value={detail.header.branchName} />
                                                <DetailField
                                                    label="Finalized Date"
                                                    value={formatInZone(detail.header.finalizedAtUtc, timeZone)}
                                                />
                                                <DetailField
                                                    label="PO Currency"
                                                    value={poCur !== "-" ? `${poCur} (converted to PHP)` : "-"}
                                                />
                                                <DetailField
                                                    label="Recorded PO Exchange Rate"
                                                    value={
                                                        detail.header.poExchangeRate && poCur !== "-"
                                                            ? `1 ${poCur} = ₱${formatRate(detail.header.poExchangeRate)}`
                                                            : "-"
                                                    }
                                                />
                                                <DetailField
                                                    label={
                                                        typeof liveRate === "number" && liveRate > 0
                                                            ? "Live Market Rate"
                                                            : "Forex Manager Rate"
                                                    }
                                                    value={
                                                        !isForeignPo
                                                            ? "-"
                                                            : typeof liveRate === "number" && liveRate > 0
                                                              ? `1 ${poCur} = ₱${formatRate(liveRate)}${liveForex?.date ? ` (${liveForex.date})` : ""}`
                                                              : configuredCurrency?.exchangeRate
                                                                ? `1 ${poCur} = ₱${formatRate(configuredCurrency.exchangeRate)}${configuredCurrency.effectiveDate ? ` (${configuredCurrency.effectiveDate.slice(0, 10)})` : ""}`
                                                                : "-"
                                                    }
                                                />
                                                <DetailField label="Allocation Method" value={detail.header.allocationRule} />
                                            </div>

                                            <div className="rounded-xl border bg-muted/20 p-4">
                                                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                                    Cost Summary (PHP)
                                                </h4>
                                                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                                                    <DetailField
                                                        label="Materials & Packaging Purchase"
                                                        value={formatPhp(detail.header.rmPkgPurchaseValue, 4)}
                                                    />
                                                    <DetailField
                                                        label="Materials & Packaging Added Charges"
                                                        value={`${formatPhp(detail.header.rmPkgAdditionalCost, 4)} (${formatPct(detail.header.addedCostPct)})`}
                                                    />
                                                    <DetailField
                                                        label="Materials & Packaging Landed Total"
                                                        value={formatPhp(detail.header.rmPkgLandedTotal, 4)}
                                                    />
                                                    <DetailField
                                                        label="Full PO Purchase Value (all lines)"
                                                        value={formatPhp(detail.header.poTotalShipmentValue, 4)}
                                                    />
                                                    <DetailField
                                                        label="Full PO Landed Charges (all lines)"
                                                        value={formatPhp(detail.header.poTotalLandedFee, 4)}
                                                    />
                                                    <DetailField
                                                        label="Excluded Material / Packaging Lines"
                                                        value={String(detail.header.excludedLineCount)}
                                                    />
                                                </div>
                                                {detail.header.fgLineCount > 0 ? (
                                                    <p className="mt-3 text-xs text-muted-foreground">
                                                        This purchase order also includes{" "}
                                                        <strong>{detail.header.fgLineCount}</strong> {detail.header.fgProductTypeName} line
                                                        {detail.header.fgLineCount === 1 ? "" : "s"}, so full PO totals are larger than the Materials &amp; Packaging share.
                                                    </p>
                                                ) : null}
                                            </div>
                                        </div>
                                    </TabPanelMotion>
                                ) : null}

                                {activeTab === "charges" ? (
                                    <TabPanelMotion tabKey="reg-charges">
                                        <div className="space-y-6">
                                            <div>
                                                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                                    <h4 className="text-sm font-semibold">Purchase Order Additional Charges (PHP)</h4>
                                                    <span className="text-xs text-muted-foreground">
                                                        Percentage calculated against full PO purchase value ({formatPhp(detail.header.poTotalShipmentValue, 2)})
                                                    </span>
                                                </div>
                                                {detail.expenses.length === 0 ? (
                                                    <AnimatedEmptyState
                                                        title="No additional charges recorded"
                                                        description="This finalized purchase order had zero additional landed-cost expenses."
                                                    />
                                                ) : (
                                                    <div className="overflow-x-auto rounded-xl border">
                                                        <Table>
                                                            <TableHeader>
                                                                <TableRow className="bg-muted/30">
                                                                    <TableHead>Charge Type</TableHead>
                                                                    <TableHead className="text-right">Amount (PHP)</TableHead>
                                                                    <TableHead className="text-right">% of PO Purchase Value</TableHead>
                                                                </TableRow>
                                                            </TableHeader>
                                                            <TableBody>
                                                                {detail.expenses.map((exp) => (
                                                                    <TableRow key={exp.id}>
                                                                        <TableCell className="font-medium">{exp.expenseType}</TableCell>
                                                                        <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                            {formatPhp(exp.amountPhp, 4)}
                                                                        </TableCell>
                                                                        <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                            {formatPct(exp.pctOfPoPurchaseValue)}
                                                                        </TableCell>
                                                                    </TableRow>
                                                                ))}
                                                            </TableBody>
                                                        </Table>
                                                    </div>
                                                )}
                                            </div>

                                            <div>
                                                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                                    <h4 className="text-sm font-semibold">Materials &amp; Packaging Item Allocations</h4>
                                                    <span className="text-xs text-muted-foreground">
                                                        Manual exclusions apply to future medians only and never change finalized register totals.
                                                    </span>
                                                </div>
                                                <div className="overflow-x-auto rounded-xl border">
                                                    <Table className="min-w-[820px]">
                                                        <TableHeader>
                                                            <TableRow className="bg-muted/30">
                                                                <TableHead>Item</TableHead>
                                                                <TableHead>Product Type</TableHead>
                                                                <TableHead className="text-right">Accepted Qty</TableHead>
                                                                <TableHead className="text-right">Purchase / Unit</TableHead>
                                                                <TableHead className="text-right">Allocated Charge</TableHead>
                                                                <TableHead className="text-right">Landed / Unit</TableHead>
                                                                <TableHead>Included in Median</TableHead>
                                                                <TableHead className="text-right">Action</TableHead>
                                                            </TableRow>
                                                        </TableHeader>
                                                        <TableBody>
                                                            {detail.lines.map((line) => (
                                                                <TableRow key={line.allocationId}>
                                                                    <TableCell>
                                                                        <div className="font-medium">{line.productName}</div>
                                                                        <div className="text-xs text-muted-foreground">
                                                                            {line.productCode} • {line.uom}
                                                                        </div>
                                                                    </TableCell>
                                                                    <TableCell className="whitespace-nowrap text-xs">{line.productTypeName}</TableCell>
                                                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                        {formatQty(line.eligibleQuantity)}
                                                                    </TableCell>
                                                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                        {formatPhp(line.purchaseUnitCost, 4)}
                                                                    </TableCell>
                                                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                        {formatPhp(line.additionalCost, 4)}
                                                                    </TableCell>
                                                                    <TableCell className="text-right font-mono text-xs font-semibold tabular-nums">
                                                                        {formatPhp(line.landedUnitCost, 4)}
                                                                    </TableCell>
                                                                    <TableCell>
                                                                        {line.exclusionReason ? (
                                                                            <div>
                                                                                <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200">
                                                                                    Excluded
                                                                                </Badge>
                                                                                <div className="mt-0.5 text-[11px] text-muted-foreground">
                                                                                    {exclusionReasonLabel(line.exclusionReason)}
                                                                                    {line.manualExclusionNote ? `: ${line.manualExclusionNote}` : ""}
                                                                                </div>
                                                                            </div>
                                                                        ) : (
                                                                            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                                                                                Included
                                                                            </Badge>
                                                                        )}
                                                                    </TableCell>
                                                                    <TableCell className="text-right">
                                                                        {line.exclusionReason === null ? (
                                                                            <Button
                                                                                type="button"
                                                                                size="sm"
                                                                                variant="outline"
                                                                                className="h-7 px-2 text-xs text-rose-700 hover:text-rose-800"
                                                                                onClick={() => onRequestExclude(line)}
                                                                            >
                                                                                <Ban className="mr-1 h-3 w-3" />
                                                                                Exclude
                                                                            </Button>
                                                                        ) : line.exclusionReason === "MANUAL" && line.exclusionId ? (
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
                                            </div>
                                        </div>
                                    </TabPanelMotion>
                                ) : null}

                                {activeTab === "documents" ? (
                                    <TabPanelMotion tabKey="reg-docs">
                                        {detail.attachments.length === 0 ? (
                                            <AnimatedEmptyState
                                                title="No supporting documents attached"
                                                description="Attachments uploaded during Shipment Expenses / Purchase Amount posting appear here."
                                            />
                                        ) : (
                                            <div className="space-y-2">
                                                {detail.attachments.map((doc) => (
                                                    <div
                                                        key={doc.id}
                                                        className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3"
                                                    >
                                                        <div className="flex min-w-0 items-center gap-3">
                                                            <FileText className="h-4 w-4 shrink-0 text-blue-600" />
                                                            <div className="min-w-0">
                                                                <p className="truncate text-sm font-medium">{doc.fileName}</p>
                                                                <p className="text-xs text-muted-foreground">
                                                                    {doc.documentType} • Uploaded{" "}
                                                                    {formatInZone(doc.uploadedAt, timeZone)}
                                                                </p>
                                                            </div>
                                                        </div>
                                                        {doc.directusFileId ? (
                                                            <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                                                                <a
                                                                    href={attachmentDownloadUrl(doc.directusFileId, doc.fileName)}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                >
                                                                    Open
                                                                    <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                                                                </a>
                                                            </Button>
                                                        ) : null}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </TabPanelMotion>
                                ) : null}

                                {activeTab === "audit" ? (
                                    <TabPanelMotion tabKey="reg-audit">
                                        <div className="space-y-5">
                                            {/* Computation Record Metadata from purchase_order_landed_cost_computations */}
                                            <div>
                                                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                                    Computation Record
                                                </h4>
                                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                                    <DetailField
                                                        label="Finalization Key"
                                                        value={detail.computationMeta.finalizationKey || "-"}
                                                    />
                                                    <DetailField
                                                        label="Source Flow"
                                                        value={detail.computationMeta.sourceFlow || "-"}
                                                    />
                                                    <DetailField
                                                        label="Created By"
                                                        value={
                                                            detail.computationMeta.createdByName
                                                                ? `${detail.computationMeta.createdByName} (${formatInZone(detail.computationMeta.createdAtUtc, timeZone)})`
                                                                : formatInZone(detail.computationMeta.createdAtUtc, timeZone)
                                                        }
                                                    />
                                                    <DetailField
                                                        label="Finalized By"
                                                        value={
                                                            detail.computationMeta.finalizedByName
                                                                ? `${detail.computationMeta.finalizedByName} (${formatInZone(detail.computationMeta.finalizedAtUtc, timeZone)})`
                                                                : formatInZone(detail.computationMeta.finalizedAtUtc, timeZone)
                                                        }
                                                    />
                                                </div>
                                            </div>

                                            {/* Live Verification Audit from getLandedCostAudit */}
                                            {detail.auditError ? (
                                                <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                                    <div>
                                                        <p className="font-semibold">Verification Check Error</p>
                                                        <p className="mt-0.5">{detail.auditError}</p>
                                                    </div>
                                                </div>
                                            ) : !audit ? (
                                                <AnimatedEmptyState
                                                    title="Audit details unavailable"
                                                    description="No landed-cost audit summary was returned for this purchase order."
                                                />
                                            ) : (
                                                <>
                                                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 p-4">
                                                        <div className="flex items-center gap-3">
                                                            {auditStatus === "VERIFIED" ? (
                                                                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                                                            ) : (
                                                                <ShieldAlert className="h-5 w-5 text-amber-600" />
                                                            )}
                                                            <div>
                                                                <p className="text-xs text-muted-foreground">
                                                                    Posting Check Status
                                                                </p>
                                                                <p className="text-sm font-bold">{auditStatus || "-"}</p>
                                                            </div>
                                                        </div>
                                                        <div className="flex flex-wrap gap-2 text-xs">
                                                            <CheckPill
                                                                label="Fee Allocation"
                                                                ok={audit.allocation.matchesTotal}
                                                            />
                                                            <CheckPill
                                                                label="Currency & Rate"
                                                                ok={Boolean(audit.allocation.currency?.matches)}
                                                            />
                                                            <CheckPill
                                                                label="Inventory Valuation"
                                                                ok={audit.valuation.matches}
                                                            />
                                                            <CheckPill
                                                                label={`Rounding Journal: ${audit.accountingVariance.status}`}
                                                                ok={audit.accountingVariance.status !== "NOT_VERIFIED"}
                                                            />
                                                        </div>
                                                    </div>

                                                    {auditReasons.length > 0 ? (
                                                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                                                            <p className="font-semibold">Check Notes ({auditReasons.length})</p>
                                                            <ul className="mt-1 list-disc space-y-1 pl-4">
                                                                {auditReasons.map((r, i) => (
                                                                    <li key={i}>{r}</li>
                                                                ))}
                                                            </ul>
                                                        </div>
                                                    ) : null}

                                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                                        <DetailField
                                                            label="Allocated vs. Expected Charges"
                                                            value={`${formatPhp(audit.allocation.totalAllocatedFee, 4)} / ${formatPhp(audit.allocation.expectedFee, 4)}`}
                                                        />
                                                        <DetailField
                                                            label="Audited Currency / Rate"
                                                            value={
                                                                audit.allocation.currency
                                                                    ? `${audit.allocation.currency.currencyCode} (${audit.allocation.currency.exchangeRate ? `₱${formatRate(audit.allocation.currency.exchangeRate)}` : "-"})`
                                                                    : "-"
                                                            }
                                                        />
                                                        <DetailField
                                                            label="Valuation Ledger Qty & Delta"
                                                            value={`${formatQty(audit.valuation.totalQuantity)} qty • ${formatPhp(audit.valuation.totalDelta, 4)}`}
                                                        />
                                                        <DetailField
                                                            label="Rounding Variance"
                                                            value={`${formatPhp(audit.accountingVariance.variance, 4)} (${audit.accountingVariance.entry?.entryNo || audit.accountingVariance.status})`}
                                                        />
                                                    </div>

                                                    {/* Inventory Valuation Ledger Table */}
                                                    <div>
                                                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                                            <h4 className="text-sm font-semibold">
                                                                Inventory Valuation Ledger ({audit.valuation.rows.length})
                                                            </h4>
                                                            {audit.valuation.masterCostDriftCount > 0 ? (
                                                                <span className="text-xs text-muted-foreground">
                                                                    {audit.valuation.masterCostDriftCount} item
                                                                    {audit.valuation.masterCostDriftCount === 1 ? " has" : "s have"} a newer cost from a later PO
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                        {audit.valuation.rows.length === 0 ? (
                                                            <AnimatedEmptyState
                                                                title="No inventory valuation rows"
                                                                description="No inventory valuation ledger entries were found for this computation."
                                                            />
                                                        ) : (
                                                            <div className="overflow-x-auto rounded-xl border">
                                                                <Table className="min-w-[760px]">
                                                                    <TableHeader>
                                                                        <TableRow className="bg-muted/30">
                                                                            <TableHead>Item</TableHead>
                                                                            <TableHead className="text-right">Qty</TableHead>
                                                                            <TableHead className="text-right">Cost Before</TableHead>
                                                                            <TableHead className="text-right">Cost After</TableHead>
                                                                            <TableHead className="text-right">Valuation Change</TableHead>
                                                                            <TableHead className="text-right">Current Item Cost</TableHead>
                                                                            <TableHead>Equation</TableHead>
                                                                        </TableRow>
                                                                    </TableHeader>
                                                                    <TableBody>
                                                                        {audit.valuation.rows.map((v, i) => (
                                                                            <TableRow key={v.id ?? `${v.productId}-${i}`}>
                                                                                <TableCell className="text-xs font-medium">
                                                                                    {v.productName}
                                                                                </TableCell>
                                                                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                                    {formatQty(v.quantity)}
                                                                                </TableCell>
                                                                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                                    {formatPhp(v.unitCostBefore, 4)}
                                                                                </TableCell>
                                                                                <TableCell className="text-right font-mono text-xs font-semibold tabular-nums">
                                                                                    {formatPhp(v.unitCostAfter, 4)}
                                                                                </TableCell>
                                                                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                                    {formatPhp(v.valuationDelta, 4)}
                                                                                </TableCell>
                                                                                <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                                                                                    {formatPhp(v.currentProductCost, 4)}
                                                                                </TableCell>
                                                                                <TableCell>
                                                                                    <Badge
                                                                                        variant="outline"
                                                                                        className={
                                                                                            v.equationMatches
                                                                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                                                                                                : "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                                                                                        }
                                                                                    >
                                                                                        {v.equationMatches ? "Matched" : "Mismatch"}
                                                                                    </Badge>
                                                                                </TableCell>
                                                                            </TableRow>
                                                                        ))}
                                                                    </TableBody>
                                                                </Table>
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* Rounding Variance Journal Lines (if posted) */}
                                                    {audit.accountingVariance.lines.length > 0 ? (
                                                        <div>
                                                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                                                <h4 className="text-sm font-semibold">
                                                                    Rounding Variance Journal ({audit.accountingVariance.entry?.entryNo || "-"})
                                                                </h4>
                                                                <span className="text-xs text-muted-foreground">
                                                                    Posted {formatInZone(audit.accountingVariance.entry?.postingDate, timeZone)}
                                                                </span>
                                                            </div>
                                                            <div className="overflow-x-auto rounded-xl border">
                                                                <Table className="min-w-[680px]">
                                                                    <TableHeader>
                                                                        <TableRow className="bg-muted/30">
                                                                            <TableHead>Account</TableHead>
                                                                            <TableHead>Line Type</TableHead>
                                                                            <TableHead className="text-right">Debit (PHP)</TableHead>
                                                                            <TableHead className="text-right">Credit (PHP)</TableHead>
                                                                            <TableHead>Remarks</TableHead>
                                                                        </TableRow>
                                                                    </TableHeader>
                                                                    <TableBody>
                                                                        {audit.accountingVariance.lines.map((jl, idx) => {
                                                                            const accountLabel =
                                                                                jl.glCode && jl.accountTitle
                                                                                    ? `${jl.glCode} — ${jl.accountTitle}`
                                                                                    : jl.accountTitle || jl.glCode || "-";
                                                                            return (
                                                                                <TableRow key={jl.id ?? idx}>
                                                                                    <TableCell className="text-xs font-medium">
                                                                                        {accountLabel}
                                                                                    </TableCell>
                                                                                    <TableCell className="font-mono text-xs text-muted-foreground">
                                                                                        {jl.lineCode || "-"}
                                                                                    </TableCell>
                                                                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                                        {formatPhp(jl.debit, 4)}
                                                                                    </TableCell>
                                                                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                                        {formatPhp(jl.credit, 4)}
                                                                                    </TableCell>
                                                                                    <TableCell className="text-xs text-muted-foreground">
                                                                                        {jl.remarks || "-"}
                                                                                    </TableCell>
                                                                                </TableRow>
                                                                            );
                                                                        })}
                                                                    </TableBody>
                                                                </Table>
                                                            </div>
                                                        </div>
                                                    ) : null}
                                                </>
                                            )}

                                            {/* Exclusion & Restore History from mm_rm_landed_cost_exclusions */}
                                            <div>
                                                <h4 className="mb-2 text-sm font-semibold">
                                                    Price Exclusion History ({detail.exclusionHistory.length})
                                                </h4>
                                                {detail.exclusionHistory.length === 0 ? (
                                                    <p className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
                                                        No manual exclusions or restorations recorded for this purchase order.
                                                    </p>
                                                ) : (
                                                    <div className="overflow-x-auto rounded-xl border">
                                                        <Table className="min-w-[740px]">
                                                            <TableHeader>
                                                                <TableRow className="bg-muted/30">
                                                                    <TableHead>Item</TableHead>
                                                                    <TableHead>Status</TableHead>
                                                                    <TableHead>Exclusion Reason</TableHead>
                                                                    <TableHead>Excluded By</TableHead>
                                                                    <TableHead>Restored By / Note</TableHead>
                                                                </TableRow>
                                                            </TableHeader>
                                                            <TableBody>
                                                                {detail.exclusionHistory.map((ex) => (
                                                                    <TableRow key={ex.id}>
                                                                        <TableCell className="text-xs">
                                                                            <div className="font-medium">{ex.productName}</div>
                                                                            <div className="text-[11px] text-muted-foreground">
                                                                                {ex.productCode}
                                                                            </div>
                                                                        </TableCell>
                                                                        <TableCell>
                                                                            <Badge
                                                                                variant="outline"
                                                                                className={
                                                                                    ex.status === "ACTIVE"
                                                                                        ? "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                                                                                        : "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                                                                                }
                                                                            >
                                                                                {ex.status}
                                                                            </Badge>
                                                                        </TableCell>
                                                                        <TableCell className="text-xs">{ex.reason}</TableCell>
                                                                        <TableCell className="text-xs text-muted-foreground">
                                                                            <div>{ex.excludedByName}</div>
                                                                            <div className="text-[11px] tabular-nums">
                                                                                {formatInZone(ex.excludedAtUtc, timeZone)}
                                                                            </div>
                                                                        </TableCell>
                                                                        <TableCell className="text-xs text-muted-foreground">
                                                                            {ex.restoredByName ? (
                                                                                <>
                                                                                    <div>{ex.restoredByName}</div>
                                                                                    <div className="text-[11px] tabular-nums">
                                                                                        {formatInZone(ex.restoredAtUtc, timeZone)}
                                                                                    </div>
                                                                                    {ex.restoreReason ? (
                                                                                        <div className="text-[11px] text-foreground">
                                                                                            {ex.restoreReason}
                                                                                        </div>
                                                                                    ) : null}
                                                                                </>
                                                                            ) : (
                                                                                "-"
                                                                            )}
                                                                        </TableCell>
                                                                    </TableRow>
                                                                ))}
                                                            </TableBody>
                                                        </Table>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Purchase Order Approval History from purchase_order_approval_history */}
                                            <div>
                                                <h4 className="mb-2 text-sm font-semibold">
                                                    Purchase Order Approval History ({detail.poApprovalHistory.length})
                                                </h4>
                                                {detail.poApprovalHistory.length === 0 ? (
                                                    <p className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
                                                        No purchase order approval records found for this order.
                                                    </p>
                                                ) : (
                                                    <div className="overflow-x-auto rounded-xl border">
                                                        <Table className="min-w-[680px]">
                                                            <TableHeader>
                                                                <TableRow className="bg-muted/30">
                                                                    <TableHead>Action</TableHead>
                                                                    <TableHead>Stage</TableHead>
                                                                    <TableHead>By</TableHead>
                                                                    <TableHead>Date</TableHead>
                                                                    <TableHead>Remarks</TableHead>
                                                                </TableRow>
                                                            </TableHeader>
                                                            <TableBody>
                                                                {detail.poApprovalHistory.map((h) => (
                                                                    <TableRow key={h.historyId}>
                                                                        <TableCell className="text-xs font-medium">
                                                                            <Badge variant="outline" className="text-[10px]">
                                                                                {h.action}
                                                                            </Badge>
                                                                        </TableCell>
                                                                        <TableCell className="text-xs text-muted-foreground">
                                                                            {h.approvalStage}
                                                                        </TableCell>
                                                                        <TableCell className="text-xs">{h.actorName}</TableCell>
                                                                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                                                                            {formatInZone(h.createdAtUtc, timeZone)}
                                                                        </TableCell>
                                                                        <TableCell className="text-xs text-muted-foreground">
                                                                            {h.remarks || "-"}
                                                                        </TableCell>
                                                                    </TableRow>
                                                                ))}
                                                            </TableBody>
                                                        </Table>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </TabPanelMotion>
                                ) : null}
                            </AnimatePresence>
                        </div>
                    </>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}

function CheckPill({ label, ok }: { label: string; ok: boolean }) {
    return (
        <Badge
            variant="outline"
            className={
                ok
                    ? "gap-1 bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px] dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                    : "gap-1 bg-rose-50 text-rose-700 border-rose-200 text-[11px] dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800"
            }
        >
            {ok ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
            {label}
        </Badge>
    );
}

function DetailField({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-lg border bg-card px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
            <p className="mt-0.5 break-words text-sm font-semibold text-foreground">{value || "-"}</p>
        </div>
    );
}
