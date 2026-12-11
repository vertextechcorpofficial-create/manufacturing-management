"use client";

import React, { useMemo } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SearchableCombobox, type ComboboxOption } from "./SearchableCombobox";
import { dash } from "../labels";
import type { QueueJobOrderItem } from "../types";

interface JobOrderContextBarProps {
    title: string;
    subtitle: string;
    queueOptions?: QueueJobOrderItem[];
    selectedJobOrderId?: number | null;
    onSelectJobOrder?: (jobOrderId: number, jobOrderNo: string) => void;
    showOrderPicker?: boolean;
    onRefresh?: () => void;
    isRefreshing?: boolean;
    rightSlot?: React.ReactNode;
}

export function JobOrderContextBar({
    title,
    subtitle,
    queueOptions = [],
    selectedJobOrderId,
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

            {showOrderPicker && onSelectJobOrder ? (
                <div className="w-full xl:ml-auto xl:w-[360px]">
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
    );
}
