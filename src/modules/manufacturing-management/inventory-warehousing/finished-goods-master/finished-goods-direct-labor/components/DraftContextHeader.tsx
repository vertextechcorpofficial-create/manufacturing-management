"use client";

import React, { useState, useMemo } from "react";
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
    Ban,
    Copy,
    Plus,
    Star,
    XCircle
} from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/local-popover";
import {
    Command,
    CommandInput,
    CommandList,
    CommandEmpty,
    CommandItem,
    CommandGroup
} from "./ui/local-command";
import { Product } from "../types";

export type DraftSectionStatus = "Pending" | "Ready" | "Inherited" | "Needs Recheck" | "N/A";

export interface DraftSummaryInfo {
    draft_id: number;
    source_version_id?: number | null;
    source_draft_id?: number | null;
    copied_from_name?: string | null;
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
    remarks?: string | null;
}

export interface ActiveVersionInfo {
    version_id: number;
    source_version_id?: number | null;
    copied_from_name?: string | null;
    version_name: string;
    status: string;
    is_primary?: boolean;
    base_quantity?: number | null;
    expected_yield_percentage?: number | null;
    labor_status?: string | null;
    labor_na_reason?: string | null;
    overhead_status?: string | null;
    overhead_na_reason?: string | null;
    rejection_reason?: string | null;
}

export type VersionSelection =
    | { kind: "draft"; id: number }
    | { kind: "version"; id: number }
    | null;

interface DraftContextHeaderProps {
    currentSection: "bom" | "labor" | "overhead" | "summary";
    products: Product[];
    selectedProduct: Product | null;
    onSelectProduct: (productId: string) => void;
    versions: ActiveVersionInfo[];
    drafts: DraftSummaryInfo[];
    selection: VersionSelection;
    onSelectVersionOrDraft: (sel: { kind: "draft" | "version"; id: number }) => void;
    activeDraft: DraftSummaryInfo | null;
    selectedVersion: ActiveVersionInfo | null;
    loadingSpec?: boolean;
    onOpenNewVersion: () => void;
    onOpenDuplicate: () => void;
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
    versions,
    drafts,
    selection,
    onSelectVersionOrDraft,
    activeDraft,
    selectedVersion,
    loadingSpec = false,
    onOpenNewVersion,
    onOpenDuplicate,
    rightExtraActions
}) => {
    const [productOpen, setProductOpen] = useState(false);
    const [versionOpen, setVersionOpen] = useState(false);

    const editableDrafts = useMemo(() => drafts.filter(d => d.status === "Draft" || d.status === "Revision Required"), [drafts]);
    const pendingDrafts = useMemo(() => drafts.filter(d => d.status === "Pending Approval"), [drafts]);
    const rejectedDrafts = useMemo(() => drafts.filter(d => d.status === "Rejected"), [drafts]);
    const approvedVersions = useMemo(() => versions.filter(v => v.status === "Active"), [versions]);
    const otherVersions = useMemo(() => versions.filter(v => v.status !== "Active"), [versions]);
    const versionNameById = useMemo(
        () => new Map(versions.map(v => [v.version_id, v.version_name])),
        [versions]
    );
    const activeDraftParentName = activeDraft?.copied_from_name
        || (activeDraft?.source_version_id
            ? versionNameById.get(Number(activeDraft.source_version_id)) || null
            : null);

    const querySuffix = useMemo(() => {
        if (!selectedProduct) return "";
        const params = new URLSearchParams({ productId: selectedProduct.id });
        if (selection?.kind === "draft") params.set("draftId", String(selection.id));
        else if (selection?.kind === "version") params.set("versionId", String(selection.id));
        return `?${params.toString()}`;
    }, [selectedProduct, selection]);

    const workingBaseQty = activeDraft?.base_quantity ?? selectedVersion?.base_quantity ?? null;
    const workingYield = activeDraft?.expected_yield_percentage ?? selectedVersion?.expected_yield_percentage ?? null;

    const bomStatus: DraftSectionStatus = activeDraft?.bom_status || "Pending";
    const laborStatus: DraftSectionStatus = activeDraft?.labor_status || "Pending";
    const overheadStatus: DraftSectionStatus = activeDraft?.overhead_status || "Pending";

    const sectionLinks: Array<{
        key: "bom" | "labor" | "overhead";
        label: string;
        href: string;
        status: DraftSectionStatus;
    }> = [
        { key: "bom", label: "BOM", href: `/mm/inventory-warehousing/finished-goods-master/finished-goods-bom${querySuffix}`, status: bomStatus },
        { key: "labor", label: "Direct Labor", href: `/mm/inventory-warehousing/finished-goods-master/finished-goods-direct-labor${querySuffix}`, status: laborStatus },
        { key: "overhead", label: "Overhead", href: `/mm/inventory-warehousing/finished-goods-master/finished-goods-overhead${querySuffix}`, status: overheadStatus }
    ];

    const currentLabel = activeDraft
        ? activeDraft.version_name
        : selectedVersion
            ? selectedVersion.version_name
            : "No specification yet";

    const isImmutableReadOnly = Boolean(
        (selectedVersion && !activeDraft) ||
        (activeDraft && activeDraft.status !== "Draft")
    );

    const hasAnySelectedSpec = Boolean(activeDraft || selectedVersion);

    return (
        <div className="rounded-xl border bg-card p-3.5 sm:p-4 shadow-2xs space-y-3">
            {/* Top Row: Finished Good Combobox + Version Selector Combobox + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                    {/* Finished Good Selector */}
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-muted-foreground shrink-0">Product:</span>
                        <Popover open={productOpen} onOpenChange={setProductOpen}>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    className="inline-flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted/50 transition min-w-[200px] max-w-[300px] cursor-pointer"
                                >
                                    <span className="truncate">
                                        {selectedProduct ? (selectedProduct.identityKey || "-") : "Select finished good..."}
                                    </span>
                                    <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent className="w-[340px] p-0" align="start">
                                <Command>
                                    <CommandInput placeholder="Search product description..." />
                                    <CommandList className="max-h-72 overflow-y-auto">
                                        <CommandEmpty>No finished goods found.</CommandEmpty>
                                        {products.map((prod) => {
                                            const isSelected = selectedProduct?.id === prod.id;
                                            const descLabel = prod.identityKey || "-";
                                            return (
                                                <CommandItem
                                                    key={prod.id}
                                                    value={`${descLabel} ${prod.sku} ${prod.title}`}
                                                    onSelect={() => {
                                                        onSelectProduct(prod.id);
                                                        setProductOpen(false);
                                                    }}
                                                    className="flex items-center justify-between gap-2 text-xs cursor-pointer"
                                                >
                                                    <span className="font-medium truncate">{descLabel}</span>
                                                    {isSelected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                                </CommandItem>
                                            );
                                        })}
                                    </CommandList>
                                </Command>
                            </PopoverContent>
                        </Popover>
                    </div>

                    {/* Version / Draft Selector Combobox */}
                    {selectedProduct && (
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-semibold text-muted-foreground shrink-0">Version:</span>
                            {loadingSpec ? (
                                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...
                                </span>
                            ) : (
                                <Popover open={versionOpen} onOpenChange={setVersionOpen}>
                                    <PopoverTrigger asChild>
                                        <button
                                            type="button"
                                            className="inline-flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted/50 transition min-w-[210px] max-w-[300px] cursor-pointer"
                                        >
                                            <span className="truncate flex items-center gap-1.5">
                                                {selectedVersion?.is_primary && !activeDraft && (
                                                    <Star className="h-3 w-3 text-emerald-500 fill-emerald-500 shrink-0" />
                                                )}
                                                <span className="truncate">{currentLabel}</span>
                                            </span>
                                            <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                        </button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-[360px] p-0" align="start">
                                        <Command>
                                            <CommandInput placeholder="Search versions or drafts..." />
                                            <CommandList className="max-h-80 overflow-y-auto">
                                                <CommandEmpty>No versions found for this product.</CommandEmpty>

                                                {editableDrafts.length > 0 && (
                                                    <CommandGroup heading="Editable Drafts">
                                                        {editableDrafts.map((d) => {
                                                            const isSel = selection?.kind === "draft" && selection.id === d.draft_id;
                                                            return (
                                                                <CommandItem
                                                                    key={`draft-${d.draft_id}`}
                                                                    value={`draft ${d.version_name}`}
                                                                    onSelect={() => {
                                                                        onSelectVersionOrDraft({ kind: "draft", id: d.draft_id });
                                                                        setVersionOpen(false);
                                                                    }}
                                                                    className="flex items-center justify-between gap-2 text-xs cursor-pointer"
                                                                >
                                                                    <div className="min-w-0 flex items-center gap-1.5">
                                                                        <GitFork className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                                                                        <span className="font-semibold truncate">{d.version_name}</span>
                                                                        <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300 shrink-0">
                                                                            Draft
                                                                        </span>
                                                                    </div>
                                                                    {isSel && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                                                </CommandItem>
                                                            );
                                                        })}
                                                    </CommandGroup>
                                                )}

                                                {pendingDrafts.length > 0 && (
                                                    <CommandGroup heading="Pending Approval">
                                                        {pendingDrafts.map((d) => {
                                                            const isSel = selection?.kind === "draft" && selection.id === d.draft_id;
                                                            return (
                                                                <CommandItem
                                                                    key={`pending-${d.draft_id}`}
                                                                    value={`pending ${d.version_name}`}
                                                                    onSelect={() => {
                                                                        onSelectVersionOrDraft({ kind: "draft", id: d.draft_id });
                                                                        setVersionOpen(false);
                                                                    }}
                                                                    className="flex items-center justify-between gap-2 text-xs cursor-pointer"
                                                                >
                                                                    <div className="min-w-0 flex items-center gap-1.5">
                                                                        <Clock className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                                                                        <span className="font-semibold truncate">{d.version_name}</span>
                                                                        <span className="rounded-full border border-blue-500/35 bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-700 dark:text-blue-300 shrink-0">
                                                                            Pending
                                                                        </span>
                                                                    </div>
                                                                    {isSel && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                                                </CommandItem>
                                                            );
                                                        })}
                                                    </CommandGroup>
                                                )}

                                                {approvedVersions.length > 0 && (
                                                    <CommandGroup heading="Approved Versions (Read-Only)">
                                                        {approvedVersions.map((v) => {
                                                            const isSel = selection?.kind === "version" && selection.id === v.version_id;
                                                            return (
                                                                <CommandItem
                                                                    key={`ver-${v.version_id}`}
                                                                    value={`active ${v.version_name} ${v.is_primary ? "primary" : ""}`}
                                                                    onSelect={() => {
                                                                        onSelectVersionOrDraft({ kind: "version", id: v.version_id });
                                                                        setVersionOpen(false);
                                                                    }}
                                                                    className="flex items-center justify-between gap-2 text-xs cursor-pointer"
                                                                >
                                                                    <div className="min-w-0 flex items-center gap-1.5">
                                                                        {v.is_primary ? (
                                                                            <Star className="h-3.5 w-3.5 text-emerald-500 fill-emerald-500 shrink-0" />
                                                                        ) : (
                                                                            <Lock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                                                        )}
                                                                        <span className="font-semibold truncate">{v.version_name}</span>
                                                                        {v.is_primary ? (
                                                                            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300 shrink-0">
                                                                                Primary
                                                                            </span>
                                                                        ) : (
                                                                            <span className="rounded-full border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground shrink-0">
                                                                                Active
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {isSel && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                                                </CommandItem>
                                                            );
                                                        })}
                                                    </CommandGroup>
                                                )}

                                                {(rejectedDrafts.length > 0 || otherVersions.length > 0) && (
                                                    <CommandGroup heading="Rejected / Historical">
                                                        {rejectedDrafts.map((d) => {
                                                            const isSel = selection?.kind === "draft" && selection.id === d.draft_id;
                                                            return (
                                                                <CommandItem
                                                                    key={`rej-draft-${d.draft_id}`}
                                                                    value={`rejected ${d.version_name}`}
                                                                    onSelect={() => {
                                                                        onSelectVersionOrDraft({ kind: "draft", id: d.draft_id });
                                                                        setVersionOpen(false);
                                                                    }}
                                                                    className="flex items-center justify-between gap-2 text-xs cursor-pointer"
                                                                >
                                                                    <div className="min-w-0 flex items-center gap-1.5">
                                                                        <XCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                                                                        <span className="font-medium truncate">{d.version_name}</span>
                                                                        <span className="rounded-full border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-700 dark:text-rose-300 shrink-0">
                                                                            Rejected
                                                                        </span>
                                                                    </div>
                                                                    {isSel && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                                                </CommandItem>
                                                            );
                                                        })}
                                                        {otherVersions.map((v) => {
                                                            const isSel = selection?.kind === "version" && selection.id === v.version_id;
                                                            return (
                                                                <CommandItem
                                                                    key={`hist-ver-${v.version_id}`}
                                                                    value={`${v.status} ${v.version_name}`}
                                                                    onSelect={() => {
                                                                        onSelectVersionOrDraft({ kind: "version", id: v.version_id });
                                                                        setVersionOpen(false);
                                                                    }}
                                                                    className="flex items-center justify-between gap-2 text-xs cursor-pointer"
                                                                >
                                                                    <div className="min-w-0 flex items-center gap-1.5">
                                                                        <Lock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                                                        <span className="font-medium truncate">{v.version_name}</span>
                                                                        <span className="rounded-full border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground shrink-0">
                                                                            {v.status}
                                                                        </span>
                                                                    </div>
                                                                    {isSel && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                                                </CommandItem>
                                                            );
                                                        })}
                                                    </CommandGroup>
                                                )}
                                            </CommandList>
                                        </Command>
                                    </PopoverContent>
                                </Popover>
                            )}
                        </div>
                    )}

                    {/* Compact Status Pill & Parent Lineage */}
                    {!loadingSpec && activeDraft && (
                        <>
                            <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                activeDraft.status === "Pending Approval"
                                    ? "border-blue-500/35 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                                    : activeDraft.status === "Rejected"
                                        ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                        : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            }`}>
                                {activeDraft.status === "Pending Approval" ? <Clock className="h-3 w-3" /> : activeDraft.status === "Rejected" ? <XCircle className="h-3 w-3" /> : <GitFork className="h-3 w-3" />}
                                {activeDraft.status}
                            </span>
                            {activeDraftParentName && (
                                <span className="text-[11px] text-muted-foreground">
                                    Based on <strong className="text-foreground">{activeDraftParentName}</strong>
                                </span>
                            )}
                        </>
                    )}
                    {!loadingSpec && !activeDraft && selectedVersion && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            {selectedVersion.is_primary ? <Star className="h-3 w-3 fill-emerald-500" /> : <Lock className="h-3 w-3" />}
                            {selectedVersion.is_primary ? "Active • Primary" : selectedVersion.status}
                        </span>
                    )}
                </div>

                {/* Right CTA Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                    {!loadingSpec && selectedProduct && (
                        <>
                            {hasAnySelectedSpec && (
                                <button
                                    type="button"
                                    onClick={onOpenDuplicate}
                                    className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted transition cursor-pointer"
                                    title="Clone this version into a new editable draft"
                                >
                                    <Copy className="h-3.5 w-3.5" />
                                    Duplicate
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={onOpenNewVersion}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                                title="Create a new version from scratch"
                            >
                                <Plus className="h-3.5 w-3.5" />
                                New Version
                            </button>
                        </>
                    )}

                    {rightExtraActions}

                    {currentSection !== "summary" && selectedProduct && (
                        <Link
                            href={`/mm/inventory-warehousing/finished-goods-master/finished-goods-summary${querySuffix}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted transition"
                        >
                            Review &amp; Submit
                            <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                    )}
                </div>
            </div>

            {/* Bottom Row: Batch Readout + Readiness Navigation Pills / Immutable Lock Notice */}
            {selectedProduct && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                        <div>
                            <span className="text-muted-foreground">Base Batch Qty:</span>{" "}
                            <span className="font-semibold tabular-nums">
                                {workingBaseQty !== null ? String(workingBaseQty) : "-"}
                            </span>
                        </div>
                        <div>
                            <span className="text-muted-foreground">Expected Yield:</span>{" "}
                            <span className="font-semibold tabular-nums">
                                {workingYield !== null ? `${workingYield}%` : "-"}
                            </span>
                        </div>
                    </div>

                    {activeDraft && (activeDraft.status === "Draft" || activeDraft.status === "Pending Approval") ? (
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
                    ) : isImmutableReadOnly ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Lock className="h-3.5 w-3.5 shrink-0" />
                            <span>
                                {activeDraft?.status === "Rejected"
                                    ? "Rejected draft is read-only. Use Duplicate above to branch a new editable version."
                                    : "Approved versions are locked and read-only. Use Duplicate above to branch a new version."}
                            </span>
                        </div>
                    ) : (
                        <span className="text-[11px] text-muted-foreground">
                            Click <strong>New Version</strong> above to create the first specification for this product.
                        </span>
                    )}
                </div>
            )}
        </div>
    );
};
