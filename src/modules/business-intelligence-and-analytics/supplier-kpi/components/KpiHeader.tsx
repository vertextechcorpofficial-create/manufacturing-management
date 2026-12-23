"use client";

import React from "react";
import {
    BarChart3,
    Calendar,
    ChevronDown,
    Download,
    FileSpreadsheet,
    FileText,
    RefreshCw
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import type { LeadTimeMode } from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";
import { formatDisplayDate, formatPhtTime } from "@/modules/business-intelligence-and-analytics/supplier-kpi/utils/kpi-calculations";

interface KpiHeaderProps {
    periodLabel: string;
    dataCutoffAt: string | null;
    lastRefreshedAt: string | null;
    leadTimeMode: LeadTimeMode;
    onLeadTimeModeChange: (mode: LeadTimeMode) => void;
    onRefresh: () => void;
    onExportExcel: () => void;
    onExportPdf: () => void;
    isLoading?: boolean;
    isRefreshing: boolean;
    hasRows: boolean;
}

export function KpiHeader({
    periodLabel,
    dataCutoffAt,
    lastRefreshedAt,
    leadTimeMode,
    onLeadTimeModeChange,
    onRefresh,
    onExportExcel,
    onExportPdf,
    isLoading = false,
    isRefreshing,
    hasRows
}: KpiHeaderProps) {
    return (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b pb-4">
            <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
                    <BarChart3 className="h-5 w-5" />
                </div>
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-xl font-bold tracking-tight text-foreground">
                            Supplier KPI Dashboard
                        </h1>
                        {isLoading || isRefreshing ? (
                            <>
                                <span className="h-5 w-24 rounded-full bg-muted animate-pulse" />
                                <span className="hidden sm:inline-block h-5 w-28 rounded-full bg-muted animate-pulse" />
                            </>
                        ) : (
                            <>
                                <span className="inline-flex items-center gap-1 rounded-full border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                    <Calendar className="h-3 w-3" />
                                    {periodLabel}
                                </span>
                                {dataCutoffAt && (
                                    <span className="hidden sm:inline-flex items-center rounded-full border bg-muted/40 px-2.5 py-0.5 text-[11px] text-muted-foreground">
                                        Cutoff: {formatDisplayDate(dataCutoffAt)}
                                        {lastRefreshedAt ? ` • Synced ${formatPhtTime(lastRefreshedAt)}` : " PHT (UTC+8)"}
                                    </span>
                                )}
                            </>
                        )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Lead time, fulfillment, on-time delivery, performance tendencies, and source-of-origin intelligence.
                    </p>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-md border bg-muted/40 p-0.5 text-xs">
                    <button
                        type="button"
                        onClick={() => onLeadTimeModeChange("calendar")}
                        className={`rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                            leadTimeMode === "calendar"
                                ? "bg-background text-foreground shadow-2xs"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        Calendar Days
                    </button>
                    <button
                        type="button"
                        onClick={() => onLeadTimeModeChange("working")}
                        className={`rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                            leadTimeMode === "working"
                                ? "bg-background text-foreground shadow-2xs"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        Working Days
                    </button>
                </div>

                <Button
                    variant="outline"
                    size="sm"
                    onClick={onRefresh}
                    disabled={isRefreshing}
                    className="h-8 text-xs font-medium gap-1.5 shadow-2xs"
                    title="Refresh data from Directus"
                >
                    <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin text-primary" : ""}`} />
                    <span>Refresh</span>
                </Button>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={!hasRows}
                            className="h-8 text-xs font-medium gap-1.5 shadow-2xs"
                            title="Export Supplier KPI data"
                        >
                            <Download className="h-3.5 w-3.5" />
                            <span>Export</span>
                            <ChevronDown className="h-3 w-3 opacity-60" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onClick={onExportExcel} className="text-xs gap-2 cursor-pointer">
                            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Export as Excel (.xlsx)</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={onExportPdf} className="text-xs gap-2 cursor-pointer">
                            <FileText className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                            <span>Export as PDF (.pdf)</span>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </div>
    );
}
