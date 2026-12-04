"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
    Check,
    ChevronsUpDown,
    GitFork,
    CheckCircle2,
    Clock,
    AlertTriangle,
    Circle,
    ArrowRight,
    Loader2,
    Lock,
    Ban
} from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/local-popover";
import {
    Command,
    CommandInput,
    CommandList,
    CommandEmpty,
    CommandItem
} from "./ui/local-command";
import { Product } from "../types";

export type DraftSectionStatus = "Pending" | "Ready" | "Inherited" | "Needs Recheck" | "N/A";

export interface DraftSummaryInfo {
    draft_id: number;
    version_name: string;
    status: string;
    base_quantity?: number | null;
    expected_yield_percentage?: number | null;
    bom_status?: DraftSectionStatus | null;
    bom_updated_at?: string | null;
    labor_status?: DraftSectionStatus | null;
    labor_updated_at?: string | null;
    labor_na_reason?: string | null;
    overhead_status?: DraftSectionStatus | null;
    overhead_updated_at?: string | null;
    overhead_na_reason?: string | null;
}

export interface ActiveVersionInfo {
    version_id: number;
    version_name: string;
    status: string;
    base_quantity?: number | null;
    expected_yield_percentage?: number | null;
}

interface DraftContextHeaderProps {
    currentSection: "bom" | "labor" | "overhead" | "summary";
    products: Product[];
    selectedProduct: Product | null;
    onSelectProduct: (productId: string) => void;
    activeDraft: DraftSummaryInfo | null;
    activeVersion: ActiveVersionInfo | null;
    loadingSpec?: boolean;
    startingDraft?: boolean;
    onStartOrReviseDraft: () => void;
    rightExtraActions?: React.ReactNode;
}

function getPillStyle(status: DraftSectionStatus) {
    switch (status) {
        case "Ready":
            return {
                cls: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                icon: CheckCircle2
            };
        case "Inherited":
            return {
                cls: "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300",
                icon: CheckCircle2
            };
        case "Needs Recheck":
            return {
                cls: "border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300",
                icon: AlertTriangle
            };
        case "N/A":
            return {
                cls: "border-slate-500/35 bg-slate-500/10 text-slate-700 dark:text-slate-300",
                icon: Ban
            };
        default:
            return {
                cls: "border-border bg-muted/60 text-muted-foreground",
                icon: Circle
            };
    }
}

export const DraftContextHeader: React.FC<DraftContextHeaderProps> = ({
    currentSection,
    products,
    selectedProduct,
    onSelectProduct,
    activeDraft,
    activeVersion,
    loadingSpec = false,
    startingDraft = false,
    onStartOrReviseDraft,
    rightExtraActions
}) => {
    const [open, setOpen] = useState(false);

    const productIdParam = selectedProduct ? `?productId=${encodeURIComponent(selectedProduct.id)}` : "";
    const workingBaseQty = activeDraft?.base_quantity ?? activeVersion?.base_quantity ?? null;
    const workingYield = activeDraft?.expected_yield_percentage ?? activeVersion?.expected_yield_percentage ?? null;

    const bomStatus: DraftSectionStatus = activeDraft?.bom_status || "Pending";
    const laborStatus: DraftSectionStatus = activeDraft?.labor_status || "Pending";
    const overheadStatus: DraftSectionStatus = activeDraft?.overhead_status || "Pending";

    const sectionLinks: Array<{
        key: "bom" | "labor" | "overhead";
        label: string;
        href: string;
        status: DraftSectionStatus;
    }> = [
        { key: "bom", label: "BOM", href: `/mm/inventory-warehousing/finished-goods-bom${productIdParam}`, status: bomStatus },
        { key: "labor", label: "Direct Labor", href: `/mm/inventory-warehousing/direct-labor-standards${productIdParam}`, status: laborStatus },
        { key: "overhead", label: "Overhead", href: `/mm/inventory-warehousing/manufacturing-overhead${productIdParam}`, status: overheadStatus }
    ];

    return (
        <div className="rounded-xl border bg-card p-3.5 sm:p-4 shadow-2xs space-y-3">
            {/* Top Row: Finished Good Combobox + Status Badge + Primary Action */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-muted-foreground shrink-0">Finished Good:</span>
                        <Popover open={open} onOpenChange={setOpen}>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    className="inline-flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted/50 transition min-w-[220px] max-w-[320px] cursor-pointer"
                                >
                                    <span className="truncate">
                                        {selectedProduct ? `${selectedProduct.sku} — ${selectedProduct.title}` : "Select finished good..."}
                                    </span>
                                    <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent className="w-[340px] p-0" align="start">
                                <Command>
                                    <CommandInput placeholder="Search SKU or product name..." />
                                    <CommandList className="max-h-72 overflow-y-auto">
                                        <CommandEmpty>No finished goods found.</CommandEmpty>
                                        {products.map((prod) => {
                                            const isSelected = selectedProduct?.id === prod.id;
                                            return (
                                                <CommandItem
                                                    key={prod.id}
                                                    value={`${prod.sku} ${prod.title}`}
                                                    onSelect={() => {
                                                        onSelectProduct(prod.id);
                                                        setOpen(false);
                                                    }}
                                                    className="flex items-center justify-between gap-2 text-xs cursor-pointer"
                                                >
                                                    <div className="min-w-0">
                                                        <div className="font-semibold truncate">{prod.sku}</div>
                                                        <div className="text-[11px] text-muted-foreground truncate">{prod.title}</div>
                                                    </div>
                                                    {isSelected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                                </CommandItem>
                                            );
                                        })}
                                    </CommandList>
                                </Command>
                            </PopoverContent>
                        </Popover>
                    </div>

                    {/* Version / Draft Status Badge */}
                    {loadingSpec ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading specification...
                        </span>
                    ) : activeDraft ? (
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                            activeDraft.status === "Pending Approval"
                                ? "border-blue-500/35 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                                : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        }`}>
                            {activeDraft.status === "Pending Approval" ? (
                                <Clock className="h-3.5 w-3.5" />
                            ) : (
                                <GitFork className="h-3.5 w-3.5" />
                            )}
                            {activeDraft.version_name} • {activeDraft.status}
                        </span>
                    ) : activeVersion ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            <Lock className="h-3 w-3" />
                            {activeVersion.version_name} • Active (Read-Only)
                        </span>
                    ) : selectedProduct ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                            No Specification Yet
                        </span>
                    ) : null}
                </div>

                {/* Right CTA Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                    {!loadingSpec && selectedProduct && !activeDraft && (
                        <button
                            type="button"
                            disabled={startingDraft}
                            onClick={onStartOrReviseDraft}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                        >
                            {startingDraft ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitFork className="h-3.5 w-3.5" />}
                            {activeVersion ? "Revise Specification" : "Start Initial Specification"}
                        </button>
                    )}

                    {rightExtraActions}

                    {currentSection !== "summary" && selectedProduct && (
                        <Link
                            href={`/mm/inventory-warehousing/finished-goods-summary${productIdParam}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted transition"
                        >
                            Review &amp; Submit
                            <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                    )}
                </div>
            </div>

            {/* Bottom Row: Batch Readout + Readiness Navigation Pills */}
            {selectedProduct && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                        <div>
                            <span className="text-muted-foreground">Base Batch Qty:</span>{" "}
                            <span className="font-semibold tabular-nums">
                                {workingBaseQty !== null ? `${workingBaseQty} ${selectedProduct.baseUom}` : "-"}
                            </span>
                        </div>
                        <div>
                            <span className="text-muted-foreground">Expected Yield:</span>{" "}
                            <span className="font-semibold tabular-nums">
                                {workingYield !== null ? `${workingYield}%` : "-"}
                            </span>
                        </div>
                    </div>

                    {activeDraft ? (
                        <div className="flex flex-wrap items-center gap-2">
                            {sectionLinks.map((sec) => {
                                const { cls, icon: Icon } = getPillStyle(sec.status);
                                const isCurrent = currentSection === sec.key;
                                return (
                                    <Link
                                        key={sec.key}
                                        href={sec.href}
                                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition hover:opacity-85 ${cls} ${
                                            isCurrent ? "ring-2 ring-primary/30" : ""
                                        }`}
                                    >
                                        <Icon className="h-3 w-3 shrink-0" />
                                        <span>{sec.label}: {sec.status}</span>
                                    </Link>
                                );
                            })}
                        </div>
                    ) : (
                        <span className="text-[11px] text-muted-foreground">
                            {activeVersion
                                ? "Active version is locked for production integrity. Click Revise Specification to edit."
                                : "Click Start Initial Specification to create Rev 1."}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
};
