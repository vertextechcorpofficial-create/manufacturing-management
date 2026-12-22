"use client";

import React, { useMemo, useState } from "react";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";
import { Download, Plus } from "lucide-react";
import { toast } from "sonner";
import {
    MOVEMENT_KIND_LABEL,
    PART_CATEGORIES,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.constants";
import {
    buildLedgerForPart,
    custodyTotalForPart,
    isPartLowStock,
    onHandForPart,
    onOrderForPart,
    todayYmd,
    toOrderForPart,
    usedInLastDays,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { downloadCsv } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.export";
import { formatPeso, formatStamp } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/breakdown.helpers";
import type { MachineItem } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/breakdown.types";
import type {
    SparePart,
    SparePartsSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";

interface PartsRegisterTabProps {
    snapshot: SparePartsSnapshot;
    machines: MachineItem[];
    nowMs: number;
    onOpenPart: (partId: number) => void;
    onOpenPartForm: (part?: SparePart) => void;
    onOpenReceive: (partId: number) => void;
}

type SortKey = "itemCode" | "name" | "category" | "unitCost" | "storeroomQty" | "custody" | "maintainingLevel" | "toOrder" | "used30";

export function PartsRegisterTab({
    snapshot,
    machines,
    nowMs,
    onOpenPart,
    onOpenPartForm,
    onOpenReceive,
}: PartsRegisterTabProps) {
    const [search, setSearch] = useState("");
    const [category, setCategory] = useState("");
    const [machineId, setMachineId] = useState("");
    const [supplier, setSupplier] = useState("");
    const [lowOnly, setLowOnly] = useState(false);
    const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "itemCode", dir: 1 });
    const [exportOpen, setExportOpen] = useState(false);

    const machineNameById = useMemo(() => {
        const m = new Map<number, string>();
        for (const item of machines) m.set(item.id, item.name);
        return m;
    }, [machines]);

    const suppliersInParts = useMemo(
        () => [...new Set(snapshot.parts.map((p) => p.supplierName).filter(Boolean))].sort(),
        [snapshot.parts]
    );

    const kpis = useMemo(() => {
        const storeroomVal = snapshot.parts.reduce((s, p) => s + p.storeroomQty * p.unitCost, 0);
        const custodyVal = snapshot.parts.reduce(
            (s, p) => s + custodyTotalForPart(p.id, snapshot.custody) * p.unitCost,
            0
        );
        const lowCount = snapshot.parts.filter((p) => isPartLowStock(p, snapshot.custody)).length;
        const used30Val = snapshot.parts.reduce(
            (s, p) => s + usedInLastDays(p.id, 30, snapshot.movements, nowMs) * p.unitCost,
            0
        );
        return {
            totalParts: snapshot.parts.length,
            totalValue: storeroomVal + custodyVal,
            custodyVal,
            lowCount,
            used30Val,
        };
    }, [snapshot, nowMs]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const mid = machineId ? Number(machineId) : null;

        const list = snapshot.parts.filter((p) => {
            if (category && p.category !== category) return false;
            if (supplier && p.supplierName !== supplier) return false;
            if (lowOnly && !isPartLowStock(p, snapshot.custody)) return false;
            if (mid && !p.isGeneralUse && !p.machineIds.includes(mid)) return false;
            if (q) {
                const hay = [
                    p.itemCode,
                    p.mfrPartNo,
                    p.name,
                    p.supplierName,
                    p.storageLocation,
                    p.category,
                    ...p.machineIds.map((id) => machineNameById.get(id) ?? ""),
                ]
                    .join(" ")
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        const getVal = (p: SparePart, k: SortKey): string | number => {
            switch (k) {
                case "custody":
                    return custodyTotalForPart(p.id, snapshot.custody);
                case "toOrder":
                    return toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests);
                case "used30":
                    return usedInLastDays(p.id, 30, snapshot.movements, nowMs);
                default:
                    return p[k];
            }
        };

        return [...list].sort((a, b) => {
            const va = getVal(a, sort.key);
            const vb = getVal(b, sort.key);
            if (va > vb) return sort.dir;
            if (va < vb) return -sort.dir;
            return 0;
        });
    }, [snapshot, search, category, machineId, supplier, lowOnly, sort, nowMs, machineNameById]);

    const toggleSort = (key: SortKey) => {
        setSort((prev) =>
            prev.key === key
                ? { key, dir: prev.dir === 1 ? -1 : 1 }
                : { key, dir: ["itemCode", "name", "category"].includes(key) ? 1 : -1 }
        );
    };

    const hasFilters = Boolean(search || category || machineId || supplier || lowOnly);
    const clearFilters = () => {
        setSearch("");
        setCategory("");
        setMachineId("");
        setSupplier("");
        setLowOnly(false);
    };

    const handleExport = (kind: "list" | "order" | "moves") => {
        setExportOpen(false);
        const today = todayYmd();
        if (kind === "list") {
            downloadCsv(`spare-parts-${today}.csv`, [
                [
                    "Item code",
                    "Manufacturer part no",
                    "Name",
                    "Category",
                    "Unit",
                    "Unit cost (PHP)",
                    "Storeroom",
                    "With technicians",
                    "On order",
                    "Maintaining level",
                    "To order",
                    "Stock value (PHP)",
                    "Used last 30 days",
                    "Location",
                    "Supplier",
                    "Used on machines",
                ],
                ...filtered.map((p) => [
                    p.itemCode,
                    p.mfrPartNo,
                    p.name,
                    p.category,
                    p.unit,
                    p.unitCost,
                    p.storeroomQty,
                    custodyTotalForPart(p.id, snapshot.custody),
                    onOrderForPart(p.id, snapshot.purchaseRequests),
                    p.maintainingLevel,
                    toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests),
                    onHandForPart(p, snapshot.custody) * p.unitCost,
                    usedInLastDays(p.id, 30, snapshot.movements, nowMs),
                    p.storageLocation,
                    p.supplierName,
                    p.isGeneralUse
                        ? "General use"
                        : p.machineIds.map((id) => machineNameById.get(id) ?? `#${id}`).join("; "),
                ]),
            ]);
            toast.success("Parts list exported");
            return;
        }

        if (kind === "order") {
            const low = snapshot.parts
                .filter((p) => isPartLowStock(p, snapshot.custody))
                .sort(
                    (a, b) =>
                        a.supplierName.localeCompare(b.supplierName) ||
                        a.itemCode.localeCompare(b.itemCode)
                );
            if (low.length === 0) {
                toast.info("Nothing to order — every part is at or above maintaining level");
                return;
            }
            downloadCsv(`parts-to-order-${today}.csv`, [
                [
                    "Supplier",
                    "Item code",
                    "Manufacturer part no",
                    "Name",
                    "Unit",
                    "Storeroom",
                    "With technicians",
                    "On order",
                    "Maintaining level",
                    "Suggested qty",
                    "Unit cost (PHP)",
                    "Est. cost (PHP)",
                ],
                ...low.map((p) => {
                    const req = toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests);
                    return [
                        p.supplierName,
                        p.itemCode,
                        p.mfrPartNo,
                        p.name,
                        p.unit,
                        p.storeroomQty,
                        custodyTotalForPart(p.id, snapshot.custody),
                        onOrderForPart(p.id, snapshot.purchaseRequests),
                        p.maintainingLevel,
                        req,
                        p.unitCost,
                        req * p.unitCost,
                    ];
                }),
            ]);
            toast.success("To-order list exported");
            return;
        }

        const partById = new Map(snapshot.parts.map((p) => [p.id, p]));
        const allRows = snapshot.parts
            .flatMap((p) => buildLedgerForPart(p.id, snapshot.movements))
            .sort((a, b) => Date.parse(b.movedAt) - Date.parse(a.movedAt));

        downloadCsv(`stock-movements-${today}.csv`, [
            [
                "Date",
                "Item code",
                "Name",
                "Type",
                "Qty in",
                "Qty out",
                "Used from issued parts",
                "Storeroom balance after",
                "Reference",
                "Machine",
                "By",
                "Note",
            ],
            ...allRows.map((m) => {
                const p = partById.get(m.partId);
                return [
                    formatStamp(m.movedAt, nowMs),
                    p?.itemCode ?? "",
                    p?.name ?? "",
                    MOVEMENT_KIND_LABEL[m.movementKind],
                    m.movementType === "in" ? m.qty : "",
                    m.movementType === "out" ? m.qty : "",
                    m.movementType === "memo" ? m.qty : "",
                    m.balanceAfter,
                    m.refCode,
                    m.assetId ? machineNameById.get(m.assetId) ?? "" : "",
                    m.actorName,
                    m.note,
                ];
            }),
        ]);
        toast.success("Stock movements exported");
    };

    const th = (key: SortKey, label: string, right = false) => (
        <th
            onClick={() => toggleSort(key)}
            className={`cursor-pointer select-none px-3 py-2.5 font-medium hover:text-foreground ${
                right ? "text-right" : "text-left"
            }`}
        >
            {label}
            {sort.key === key ? (sort.dir < 0 ? " ↓" : " ↑") : ""}
        </th>
    );

    return (
        <div className="space-y-4">
            {/* KPI strip */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                    <div className="text-xs text-slate-500">Registered parts</div>
                    <div className="mt-0.5 font-mono text-2xl font-semibold text-slate-900">
                        {kpis.totalParts}
                    </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                    <div className="text-xs text-slate-500">Stock value</div>
                    <div className="mt-0.5 font-mono text-2xl font-semibold text-slate-900">
                        {formatPeso(kpis.totalValue)}
                    </div>
                    {kpis.custodyVal > 0 && (
                        <div className="text-[11px] text-slate-500">
                            incl. {formatPeso(kpis.custodyVal)} with technicians
                        </div>
                    )}
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                    <div className="text-xs text-slate-500">Low stock</div>
                    <div
                        className={`mt-0.5 font-mono text-2xl font-semibold ${
                            kpis.lowCount > 0 ? "text-rose-600" : "text-emerald-600"
                        }`}
                    >
                        {kpis.lowCount}
                    </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                    <div className="text-xs text-slate-500">Used last 30 days</div>
                    <div className="mt-0.5 font-mono text-2xl font-semibold text-slate-900">
                        {formatPeso(kpis.used30Val)}
                    </div>
                </div>
            </div>

            {/* Filter & action toolbar */}
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search item code, name, supplier..."
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
                <SearchableCombobox
                    size="sm"
                    className="w-40"
                    value={category}
                    onChange={setCategory}
                    placeholder="All categories"
                    searchPlaceholder="Search category..."
                    clearable
                    options={PART_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
                <SearchableCombobox
                    size="sm"
                    className="w-48"
                    value={machineId}
                    onChange={setMachineId}
                    placeholder="All machines"
                    searchPlaceholder="Search machine..."
                    clearable
                    options={machines.map((m) => ({ value: String(m.id), label: m.name }))}
                />
                <SearchableCombobox
                    size="sm"
                    className="w-44"
                    value={supplier}
                    onChange={setSupplier}
                    placeholder="All suppliers"
                    searchPlaceholder="Search supplier..."
                    clearable
                    options={suppliersInParts.map((s) => ({ value: s, label: s }))}
                />
                <label className="flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-sm">
                    <input
                        type="checkbox"
                        checked={lowOnly}
                        onChange={(e) => setLowOnly(e.target.checked)}
                    />
                    Low stock only
                </label>
                {hasFilters && (
                    <button
                        type="button"
                        onClick={clearFilters}
                        className="px-1.5 text-xs text-muted-foreground underline hover:text-foreground"
                    >
                        Clear filters
                    </button>
                )}

                <div className="relative ml-auto flex items-center gap-2">
                    <div className="relative">
                        <button
                            type="button"
                            onClick={() => setExportOpen((p) => !p)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-muted"
                        >
                            <Download className="h-4 w-4" />
                            Export ▾
                        </button>
                        {exportOpen && (
                            <div className="absolute right-0 z-20 mt-1 w-64 overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
                                <button
                                    type="button"
                                    onClick={() => handleExport("list")}
                                    className="w-full px-3 py-2 text-left hover:bg-muted"
                                >
                                    <div className="font-medium">Parts list (CSV)</div>
                                    <div className="text-[11px] text-muted-foreground">
                                        Rows shown with current filters
                                    </div>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleExport("order")}
                                    className="w-full border-t px-3 py-2 text-left hover:bg-muted"
                                >
                                    <div className="font-medium">To-order list (CSV)</div>
                                    <div className="text-[11px] text-muted-foreground">
                                        Parts below maintaining level, by supplier
                                    </div>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleExport("moves")}
                                    className="w-full border-t px-3 py-2 text-left hover:bg-muted"
                                >
                                    <div className="font-medium">Stock movements (CSV)</div>
                                    <div className="text-[11px] text-muted-foreground">
                                        Receipts, usage and adjustments
                                    </div>
                                </button>
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => onOpenPartForm()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-3 text-sm font-semibold text-background hover:opacity-90"
                    >
                        <Plus className="h-4 w-4" />
                        Register part
                    </button>
                </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
                {filtered.length === 0 ? (
                    <div className="py-12 text-center text-sm text-muted-foreground">
                        No spare parts match.{" "}
                        <button
                            type="button"
                            onClick={() => onOpenPartForm()}
                            className="underline hover:text-foreground"
                        >
                            Register a part
                        </button>
                    </div>
                ) : (
                    <table className="w-full text-sm">
                        <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                            <tr>
                                {th("itemCode", "Item code")}
                                {th("name", "Name")}
                                {th("category", "Category")}
                                <th className="px-3 py-2.5 text-left font-medium">Used on</th>
                                {th("unitCost", "Unit cost", true)}
                                {th("storeroomQty", "Storeroom", true)}
                                {th("custody", "With techs", true)}
                                {th("maintainingLevel", "Maintaining", true)}
                                {th("toOrder", "To order", true)}
                                {th("used30", "Used 30d", true)}
                                <th className="px-3 py-2.5" />
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map((p) => {
                                const low = isPartLowStock(p, snapshot.custody);
                                const withTechs = custodyTotalForPart(p.id, snapshot.custody);
                                const onOrd = onOrderForPart(p.id, snapshot.purchaseRequests);
                                const toOrd = toOrderForPart(
                                    p,
                                    snapshot.custody,
                                    snapshot.purchaseRequests
                                );
                                const used30 = usedInLastDays(p.id, 30, snapshot.movements, nowMs);

                                return (
                                    <tr
                                        key={p.id}
                                        onClick={() => onOpenPart(p.id)}
                                        className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                                    >
                                        <td className="px-3 py-2.5 font-mono text-xs font-semibold">
                                            {p.itemCode}
                                            {p.mfrPartNo && (
                                                <div className="text-[10px] font-normal text-muted-foreground">
                                                    Mfr {p.mfrPartNo}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-3 py-2.5">
                                            <div className="font-medium">{p.name}</div>
                                            <div className="text-[11px] text-muted-foreground">
                                                {p.storageLocation || "—"} ·{" "}
                                                {p.supplierName || "no supplier"}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                                            {p.category}
                                        </td>
                                        <td className="max-w-[200px] truncate px-3 py-2.5 text-[11px] text-muted-foreground">
                                            {p.isGeneralUse ? (
                                                <span className="italic">General use</span>
                                            ) : (
                                                p.machineIds
                                                    .map(
                                                        (id) =>
                                                            machineNameById.get(id) ?? `#${id}`
                                                    )
                                                    .join(", ")
                                            )}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono text-xs">
                                            {formatPeso(p.unitCost)}
                                        </td>
                                        <td
                                            className={`px-3 py-2.5 text-right font-mono ${
                                                p.storeroomQty === 0
                                                    ? "font-semibold text-red-700"
                                                    : low
                                                      ? "font-semibold text-rose-600"
                                                      : ""
                                            }`}
                                        >
                                            {low ? "▼ " : ""}
                                            {p.storeroomQty}{" "}
                                            <span className="text-[10px] text-muted-foreground">
                                                {p.unit}
                                            </span>
                                        </td>
                                        <td
                                            className={`px-3 py-2.5 text-right font-mono text-xs ${
                                                withTechs ? "" : "text-muted-foreground"
                                            }`}
                                        >
                                            {withTechs || "—"}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono text-xs text-muted-foreground">
                                            {p.maintainingLevel}
                                        </td>
                                        <td
                                            className={`px-3 py-2.5 text-right font-mono text-xs ${
                                                toOrd > 0
                                                    ? "font-semibold text-rose-700"
                                                    : "text-muted-foreground"
                                            }`}
                                        >
                                            {toOrd || "—"}
                                            {onOrd > 0 && (
                                                <div className="whitespace-nowrap font-sans text-[10px] font-normal text-sky-700">
                                                    {onOrd} on order
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono text-xs">
                                            {used30 || "—"}
                                        </td>
                                        <td
                                            className="whitespace-nowrap px-3 py-2.5 text-right"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => onOpenReceive(p.id)}
                                                className="mr-1 rounded-md border border-input px-2 py-1 text-xs hover:bg-background"
                                            >
                                                Receive
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onOpenPartForm(p)}
                                                className="rounded-md border border-input px-2 py-1 text-xs hover:bg-background"
                                            >
                                                Edit
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}
