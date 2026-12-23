"use client";

import React from "react";
import {
    AlertTriangle,
    Award,
    CheckCircle2,
    Clock,
    FileText,
    Info,
    PackageCheck,
    Printer,
    ShieldAlert,
    ShieldCheck,
    ShoppingBag,
    X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Area,
    AreaChart,
    CartesianGrid,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis
} from "recharts";
import { formatDisplayDate } from "@/modules/business-intelligence-and-analytics/supplier-kpi/utils/kpi-calculations";
import type {
    NormalizedPoLine,
    NormalizedQuarantineDisposition,
    NormalizedReceipt,
    NormalizedSupplierMemo,
    SupplierKpiDataException,
    SupplierKpiRow,
    SupplierMasterItem
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

interface SupplierDetailDrawerProps {
    supplier: SupplierKpiRow;
    master: SupplierMasterItem | null;
    poLines: NormalizedPoLine[];
    receipts: NormalizedReceipt[];
    quarantines: NormalizedQuarantineDisposition[];
    memos: NormalizedSupplierMemo[];
    exceptions: SupplierKpiDataException[];
    onClose: () => void;
    onExportPdf: () => void;
}

export function SupplierDetailDrawer({
    supplier,
    master,
    poLines,
    receipts,
    quarantines,
    memos,
    exceptions,
    onClose,
    onExportPdf
}: SupplierDetailDrawerProps) {
    const openPoLines = poLines.filter((l) => l.inventoryStatus !== 6);
    const activeHistoryMonths = supplier.monthlyHistory.filter((m) => m.score !== null).length;

    const scoreGood = supplier.kpiScore !== null && supplier.kpiScore >= 90;
    const scoreRisk = supplier.kpiScore !== null && supplier.kpiScore < 80;
    const fillOnTarget = supplier.fulfillmentPct !== null && supplier.fulfillmentPct >= 98;
    const otdOnTarget = supplier.otdPct !== null && supplier.otdPct >= 95;
    const qualityOnTarget = supplier.qualityPct !== null && supplier.qualityPct >= 98;

    return (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]">
            <div className="relative flex h-full w-full sm:max-w-3xl lg:max-w-5xl flex-col bg-background shadow-2xl border-l">
                {/* Drawer Header */}
                <div className="flex items-start justify-between gap-3 border-b px-6 py-4">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-bold text-foreground truncate">
                                {supplier.supplierName}
                            </h2>
                            <span
                                title={supplier.statusReason}
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                    supplier.status === "Preferred"
                                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                        : supplier.status === "At Risk"
                                        ? "bg-destructive/15 text-destructive"
                                        : supplier.status === "Watchlist"
                                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                                        : "bg-muted text-muted-foreground"
                                }`}
                            >
                                <span>{supplier.status}</span>
                                {supplier.status !== "Preferred" && <Info className="h-3 w-3 opacity-75" />}
                            </span>
                        </div>
                        {supplier.status !== "Preferred" && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                                {supplier.statusReason}
                            </p>
                        )}
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Origin: {supplier.origin} ({supplier.isForeign ? "Imported" : "Domestic"}) • Type:{" "}
                            {supplier.supplierType}
                            {master?.paymentTerms ? ` • Terms: ${master.paymentTerms}` : ""}
                        </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={onExportPdf}
                            className="h-8 text-xs gap-1.5"
                        >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Scorecard PDF</span>
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={onClose}
                            className="h-8 w-8 p-0"
                            aria-label="Close scorecard drawer"
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </div>
                </div>

                {/* Drawer Content */}
                <div className="flex-1 overflow-y-auto p-6 space-y-5">
                    {/* 6-Card KPI Breakdown Strip */}
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
                        {/* 1. KPI Score */}
                        <div
                            className={`rounded-xl border border-t-2 bg-card p-3 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                                scoreGood
                                    ? "border-t-emerald-500 hover:border-emerald-500/50"
                                    : scoreRisk
                                    ? "border-t-destructive hover:border-destructive/50"
                                    : "border-t-amber-500 hover:border-amber-500/50"
                            }`}
                        >
                            <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-[11px] font-semibold text-muted-foreground">KPI Score</span>
                                <Award
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                        scoreGood
                                            ? "text-emerald-600 dark:text-emerald-400"
                                            : scoreRisk
                                            ? "text-destructive"
                                            : "text-amber-600 dark:text-amber-400"
                                    }`}
                                />
                            </div>
                            <div
                                className={`text-lg font-bold tabular-nums ${
                                    scoreGood
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : scoreRisk
                                        ? "text-destructive"
                                        : "text-amber-600 dark:text-amber-400"
                                }`}
                            >
                                {supplier.kpiScore !== null ? supplier.kpiScore.toFixed(1) : "Unrated"}
                            </div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">
                                Tendency: {supplier.tendency}
                            </div>
                        </div>

                        {/* 2. Avg. Lead Time */}
                        <div className="rounded-xl border border-t-2 border-t-blue-500 bg-card p-3 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-blue-500/50">
                            <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-[11px] font-semibold text-muted-foreground">Lead Time</span>
                                <Clock className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                            </div>
                            <div className="text-lg font-bold tabular-nums text-blue-600 dark:text-blue-400">
                                {supplier.avgLeadTimeDays !== null
                                    ? `${supplier.avgLeadTimeDays.toFixed(1)}d`
                                    : "No Data"}
                            </div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">
                                Target ≤ {supplier.leadTimeTargetDays}d
                            </div>
                        </div>

                        {/* 3. Fulfillment % */}
                        <div
                            className={`rounded-xl border border-t-2 bg-card p-3 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                                fillOnTarget
                                    ? "border-t-emerald-500 hover:border-emerald-500/50"
                                    : "border-t-amber-500 hover:border-amber-500/50"
                            }`}
                        >
                            <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-[11px] font-semibold text-muted-foreground">Fulfillment</span>
                                <PackageCheck
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                        fillOnTarget
                                            ? "text-emerald-600 dark:text-emerald-400"
                                            : "text-amber-600 dark:text-amber-400"
                                    }`}
                                />
                            </div>
                            <div
                                className={`text-lg font-bold tabular-nums ${
                                    fillOnTarget
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-amber-600 dark:text-amber-400"
                                }`}
                            >
                                {supplier.fulfillmentPct !== null
                                    ? `${supplier.fulfillmentPct.toFixed(1)}%`
                                    : "No Data"}
                            </div>
                            <div className="text-[10px] text-muted-foreground mt-0.5 truncate" title={`${supplier.acceptedQty.toLocaleString()} accepted / ${supplier.orderedQty.toLocaleString()} ordered`}>
                                {supplier.acceptedQty.toLocaleString()} / {supplier.orderedQty.toLocaleString()}
                            </div>
                        </div>

                        {/* 4. On-Time Delivery */}
                        <div
                            className={`rounded-xl border border-t-2 bg-card p-3 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                                otdOnTarget
                                    ? "border-t-emerald-500 hover:border-emerald-500/50"
                                    : "border-t-indigo-500 hover:border-indigo-500/50"
                            }`}
                        >
                            <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-[11px] font-semibold text-muted-foreground">On-Time (OTD)</span>
                                <CheckCircle2
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                        otdOnTarget
                                            ? "text-emerald-600 dark:text-emerald-400"
                                            : "text-indigo-600 dark:text-indigo-400"
                                    }`}
                                />
                            </div>
                            <div
                                className={`text-lg font-bold tabular-nums ${
                                    otdOnTarget
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-indigo-600 dark:text-indigo-400"
                                }`}
                            >
                                {supplier.otdPct !== null ? `${supplier.otdPct.toFixed(1)}%` : "No Data"}
                            </div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">
                                {supplier.overduePoCount} overdue
                                {supplier.pendingDueDatePoCount > 0
                                    ? ` • ${supplier.pendingDueDatePoCount} pending date`
                                    : " PO(s)"}
                            </div>
                        </div>

                        {/* 5. Quality Acceptance */}
                        <div
                            className={`rounded-xl border border-t-2 bg-card p-3 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                                qualityOnTarget
                                    ? "border-t-teal-500 hover:border-teal-500/50"
                                    : "border-t-rose-500 hover:border-rose-500/50"
                            }`}
                        >
                            <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-[11px] font-semibold text-muted-foreground">Quality</span>
                                <ShieldCheck
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                        qualityOnTarget
                                            ? "text-teal-600 dark:text-teal-400"
                                            : "text-rose-600 dark:text-rose-400"
                                    }`}
                                />
                            </div>
                            <div
                                className={`text-lg font-bold tabular-nums ${
                                    qualityOnTarget
                                        ? "text-teal-600 dark:text-teal-400"
                                        : "text-rose-600 dark:text-rose-400"
                                }`}
                            >
                                {supplier.qualityPct !== null ? `${supplier.qualityPct.toFixed(1)}%` : "No Data"}
                            </div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">
                                {supplier.rejectedQty.toLocaleString()} rej • {supplier.quarantinedQty.toLocaleString()} quar
                            </div>
                        </div>

                        {/* 6. Order & Spend Volume */}
                        <div className="rounded-xl border border-t-2 border-t-slate-500 bg-card p-3 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-slate-500/50">
                            <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-[11px] font-semibold text-muted-foreground">PO Volume</span>
                                <ShoppingBag className="h-3.5 w-3.5 shrink-0 text-slate-600 dark:text-slate-400" />
                            </div>
                            <div className="text-lg font-bold tabular-nums text-foreground">
                                {supplier.eligiblePoCount} / {supplier.receiptCount}
                            </div>
                            <div
                                className="text-[10px] text-muted-foreground mt-0.5 truncate tabular-nums"
                                title={`Total PO Value: ₱${supplier.totalPoValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
                            >
                                POs / Rcpts • ₱{supplier.totalPoValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                            </div>
                        </div>
                    </div>

                    {/* 12-Month KPI Score History */}
                    <div className="rounded-xl border bg-card p-4 shadow-2xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                            <div>
                                <div className="text-xs font-semibold text-foreground">
                                    12-Month KPI Score History
                                </div>
                                <p className="text-[11px] text-muted-foreground">
                                    Weighted monthly score: Lead Time 30% • Fulfillment 35% • OTD 25% • Quality 10%
                                </p>
                            </div>
                            <span className="rounded-full border bg-muted/50 px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                {activeHistoryMonths} active month{activeHistoryMonths === 1 ? "" : "s"} in trailing 12m
                            </span>
                        </div>
                        <div className="h-[175px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={supplier.monthlyHistory} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                                    <defs>
                                        <linearGradient id="drawerScoreFill" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                                            <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                                    <XAxis dataKey="monthLabel" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                                    <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={36} />
                                    <Tooltip
                                        contentStyle={{
                                            fontSize: "11px",
                                            borderRadius: "8px",
                                            borderColor: "hsl(var(--border))",
                                            backgroundColor: "hsl(var(--card))",
                                            color: "hsl(var(--foreground))"
                                        }}
                                        formatter={(val: unknown) => [
                                            val !== null && val !== undefined ? `${Number(val).toFixed(1)} pts` : "No Data",
                                            "KPI Score"
                                        ]}
                                    />
                                    <ReferenceLine
                                        y={90}
                                        stroke="#64748b"
                                        strokeDasharray="4 4"
                                        label={{ value: "Target 90", position: "insideTopRight", fontSize: 10, fill: "#64748b" }}
                                    />
                                    <Area
                                        type="monotone"
                                        dataKey="score"
                                        stroke="#10b981"
                                        strokeWidth={2}
                                        fill="url(#drawerScoreFill)"
                                        dot={{ r: 3.5, fill: "#10b981" }}
                                        activeDot={{ r: 5 }}
                                        connectNulls
                                    />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* Data Quality Exceptions */}
                    {exceptions.length > 0 && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Data Quality Exceptions ({exceptions.length})
                            </div>
                            <ul className="space-y-1 text-xs text-muted-foreground">
                                {exceptions.slice(0, 8).map((ex) => (
                                    <li key={ex.id} className="flex items-start gap-1.5">
                                        <span className="font-medium text-foreground shrink-0">[{ex.category}]</span>
                                        <span>{ex.message}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {/* Open & Overdue PO Lines */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-semibold text-foreground">
                                Open Purchase Order Lines ({openPoLines.length})
                            </h3>
                            <span className="text-[11px] text-muted-foreground">
                                {supplier.overduePoCount} overdue PO(s)
                                {supplier.pendingDueDatePoCount > 0
                                    ? ` • ${supplier.pendingDueDatePoCount} pending due date`
                                    : ""}
                            </span>
                        </div>
                        {openPoLines.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground text-center">
                                No open PO lines in the selected period.
                            </div>
                        ) : (
                            <div className="overflow-x-auto rounded-lg border">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-muted/40 text-[10px] uppercase text-muted-foreground">
                                        <tr>
                                            <th className="px-3.5 py-2 whitespace-nowrap">PO No</th>
                                            <th className="px-3.5 py-2">Product</th>
                                            <th className="px-3.5 py-2 text-right whitespace-nowrap">Ordered</th>
                                            <th className="px-3.5 py-2 whitespace-nowrap">Due Date</th>
                                            <th className="px-3.5 py-2 whitespace-nowrap">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {openPoLines.slice(0, 12).map((l) => (
                                            <tr key={l.poLineId} className="hover:bg-muted/30">
                                                <td className="px-3.5 py-2 font-medium text-foreground whitespace-nowrap">
                                                    {l.poNo}
                                                </td>
                                                <td className="px-3.5 py-2 text-muted-foreground">
                                                    {l.productName}
                                                </td>
                                                <td className="px-3.5 py-2 text-right tabular-nums whitespace-nowrap font-medium text-foreground">
                                                    {l.orderedQuantity.toLocaleString()} {l.uomLabel}
                                                </td>
                                                <td className="px-3.5 py-2 text-muted-foreground tabular-nums whitespace-nowrap">
                                                    {formatDisplayDate(l.requiredDeliveryDate, "Pending Due Date")}
                                                </td>
                                                <td className="px-3.5 py-2 text-muted-foreground whitespace-nowrap">
                                                    {l.inventoryStatusLabel}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    {/* Recent Warehouse Receipts */}
                    <div className="space-y-2">
                        <h3 className="text-xs font-semibold text-foreground">
                            Recent Receipts ({receipts.length})
                        </h3>
                        {receipts.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground text-center">
                                No warehouse receipts recorded in the selected period.
                            </div>
                        ) : (
                            <div className="overflow-x-auto rounded-lg border">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-muted/40 text-[10px] uppercase text-muted-foreground">
                                        <tr>
                                            <th className="px-3.5 py-2 whitespace-nowrap">Receipt / PO</th>
                                            <th className="px-3.5 py-2">Product</th>
                                            <th className="px-3.5 py-2 whitespace-nowrap">Date</th>
                                            <th className="px-3.5 py-2 text-right whitespace-nowrap">Accepted / Received</th>
                                            <th className="px-3.5 py-2 whitespace-nowrap">QA</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {receipts.slice(0, 12).map((r) => (
                                            <tr key={r.receiptId} className="hover:bg-muted/30">
                                                <td className="px-3.5 py-2 whitespace-nowrap">
                                                    <div className="font-medium text-foreground">
                                                        {r.receiptNo || r.receiptTicketNo || `#${r.receiptId}`}
                                                    </div>
                                                    <div className="text-[10px] text-muted-foreground">{r.poNo}</div>
                                                </td>
                                                <td className="px-3.5 py-2 text-muted-foreground">
                                                    {r.productName}
                                                </td>
                                                <td className="px-3.5 py-2 text-muted-foreground tabular-nums whitespace-nowrap">
                                                    {formatDisplayDate(r.receiptDate, "Missing")}
                                                </td>
                                                <td className="px-3.5 py-2 text-right tabular-nums whitespace-nowrap font-medium text-foreground">
                                                    {r.acceptedQuantity.toLocaleString()} / {r.receivedQuantity.toLocaleString()}
                                                </td>
                                                <td className="px-3.5 py-2 text-muted-foreground whitespace-nowrap">
                                                    {r.qaStatus || "Accepted"}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    {/* QA Quarantine Dispositions & Supplier Memos */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-lg border bg-card p-3.5 space-y-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
                                Quarantine Dispositions ({quarantines.length})
                            </div>
                            {quarantines.length === 0 ? (
                                <p className="text-xs text-muted-foreground">No quarantine dispositions recorded.</p>
                            ) : (
                                <div className="space-y-1.5 text-xs">
                                    {quarantines.slice(0, 5).map((q) => (
                                        <div key={q.id} className="rounded border p-2">
                                            <div className="flex items-center justify-between font-medium text-foreground">
                                                <span>
                                                    {q.poNo} • {q.dispositionType}
                                                </span>
                                                <span className="text-[10px] text-muted-foreground">{q.status}</span>
                                            </div>
                                            <div className="text-[11px] text-muted-foreground truncate">
                                                {q.productName} — {q.reason}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="rounded-lg border bg-card p-3.5 space-y-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                <FileText className="h-3.5 w-3.5 text-blue-500" />
                                Supplier Memos ({memos.length})
                            </div>
                            {memos.length === 0 ? (
                                <p className="text-xs text-muted-foreground">No credit/debit memos found.</p>
                            ) : (
                                <div className="space-y-1.5 text-xs">
                                    {memos.slice(0, 5).map((m) => (
                                        <div key={m.id} className="rounded border p-2">
                                            <div className="flex items-center justify-between font-medium text-foreground">
                                                <span>{m.memoNumber}</span>
                                                <span className="tabular-nums whitespace-nowrap">
                                                    ₱{m.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                            <div className="text-[11px] text-muted-foreground truncate">
                                                {formatDisplayDate(m.date)} • {m.reason || m.status}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
