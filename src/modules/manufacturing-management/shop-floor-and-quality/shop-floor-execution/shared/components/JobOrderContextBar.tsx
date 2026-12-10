"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { ClipboardList, Factory, GitBranch, ListChecks, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SearchableCombobox, type ComboboxOption } from "./SearchableCombobox";
import { buildTerminalHref, dash, TERMINAL_ROUTES } from "../labels";
import type { QueueJobOrderItem } from "../types";

export type TerminalSectionKey = "queue" | "floor" | "shift" | "traceability";

interface JobOrderContextBarProps {
    activeSection: TerminalSectionKey;
    title: string;
    subtitle: string;
    queueOptions?: QueueJobOrderItem[];
    selectedJobOrderId?: number | null;
    selectedJobOrderNo?: string | null;
    onSelectJobOrder?: (jobOrderId: number, jobOrderNo: string) => void;
    showOrderPicker?: boolean;
    onRefresh?: () => void;
    isRefreshing?: boolean;
    rightSlot?: React.ReactNode;
}

const NAV_ITEMS: Array<{
    key: TerminalSectionKey;
    label: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
}> = [
    { key: "queue", label: "1. Production Queue", href: TERMINAL_ROUTES.queue, icon: ListChecks },
    { key: "floor", label: "2. Floor Execution", href: TERMINAL_ROUTES.floor, icon: Factory },
    { key: "shift", label: "3. Shift Output", href: TERMINAL_ROUTES.shift, icon: ClipboardList },
    { key: "traceability", label: "4. Traceability & History", href: TERMINAL_ROUTES.traceability, icon: GitBranch },
];

export function JobOrderContextBar({
    activeSection,
    title,
    subtitle,
    queueOptions = [],
    selectedJobOrderId,
    selectedJobOrderNo,
    onSelectJobOrder,
    showOrderPicker = false,
    onRefresh,
    isRefreshing = false,
    rightSlot,
}: JobOrderContextBarProps) {
    const pickerOptions = useMemo<ComboboxOption[]>(() => {
        return queueOptions.map((jo) => ({
            value: String(jo.job_order_id || jo.order_id),
            label: `${jo.job_order_no || jo.jo_id} — ${dash(jo.product_description)}`,
            sublabel: `Status: ${dash(jo.status)} · Target: ${Number(jo.target_quantity || jo.quantity || 0).toLocaleString()}`,
            keywords: `${jo.job_order_no} ${jo.jo_id} ${jo.product_description || ""} ${jo.status}`,
        }));
    }, [queueOptions]);

    return (
        <div className="space-y-3 rounded-2xl border border-border/80 bg-card p-4 shadow-xs sm:p-5">
            {/* Top row: Title + single Refresh + optional right slot */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                    <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">{title}</h1>
                    <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{subtitle}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {rightSlot}
                    {onRefresh ? (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isRefreshing}
                            onClick={onRefresh}
                            className="gap-1.5 text-xs font-semibold"
                        >
                            <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} aria-hidden="true" />
                            {isRefreshing ? "Refreshing..." : "Refresh"}
                        </Button>
                    ) : null}
                </div>
            </div>

            {/* 4-Page Sub-Module Navigation + Optional Job Order Picker */}
            <div className="flex flex-col gap-3 border-t border-border/70 pt-3 xl:flex-row xl:items-center xl:justify-between">
                <nav aria-label="Shop Floor Terminal sections" className="flex flex-wrap gap-1.5">
                    {NAV_ITEMS.map((item) => {
                        const Icon = item.icon;
                        const active = item.key === activeSection;
                        const href =
                            item.key === "queue"
                                ? item.href
                                : buildTerminalHref(item.href, selectedJobOrderId, selectedJobOrderNo);
                        return (
                            <Link
                                key={item.key}
                                href={href}
                                aria-current={active ? "page" : undefined}
                                className={cn(
                                    "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    active
                                        ? "border-primary bg-primary text-primary-foreground shadow-xs"
                                        : "border-border/70 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                                )}
                            >
                                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                <span>{item.label}</span>
                            </Link>
                        );
                    })}
                </nav>

                {showOrderPicker && onSelectJobOrder ? (
                    <div className="w-full xl:w-[360px]">
                        <SearchableCombobox
                            options={pickerOptions}
                            value={selectedJobOrderId ? String(selectedJobOrderId) : ""}
                            onValueChange={(val) => {
                                const found = queueOptions.find((jo) => String(jo.job_order_id || jo.order_id) === val);
                                if (found) {
                                    onSelectJobOrder(found.job_order_id || found.order_id, found.job_order_no || found.jo_id);
                                }
                            }}
                            placeholder="Select a Production Order..."
                            searchPlaceholder="Search by Order No. or Product..."
                            emptyText="No production orders available."
                            ariaLabel="Select active Production Order"
                        />
                    </div>
                ) : null}
            </div>
        </div>
    );
}
