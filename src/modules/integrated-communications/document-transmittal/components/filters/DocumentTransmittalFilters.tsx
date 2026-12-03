"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarIcon, RotateCcw } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { formatInZone, nowUtcSql } from "@/lib/datetime";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { useDocumentTransmittalFilter } from "../../context/DocumentTransmittalFilterContext";
import { Combobox } from "../Combobox";
import { TransmittalStatus } from "../../types/document-transmittal.types";
import { DataTableFacetedFilter } from "./DataTableFacetedFilter";

interface DocumentTransmittalFiltersProps {
    availableSenders: { label: string; value: string }[];
    availableReceivers: { label: string; value: string }[];
    isLoading?: boolean;
}

function getTodayYmdInZone(timeZone: string | null): string {
    const formatted = formatInZone(new Date(), timeZone);
    return formatted !== "-" ? formatted.slice(0, 10) : nowUtcSql().slice(0, 10);
}

function ymdToCalendarDate(ymd: string): Date {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, m - 1, d);
}

function shiftYmd(ymd: string, deltaDays: number): string {
    const [y, m, d] = ymd.split("-").map(Number);
    return nowUtcSql(new Date(Date.UTC(y, m - 1, d + deltaDays))).slice(0, 10);
}

const DATE_PRESETS = [
    {
        label: "Today",
        getValue: (timeZone: string | null) => {
            const today = getTodayYmdInZone(timeZone);
            return { from: ymdToCalendarDate(today), to: ymdToCalendarDate(today) };
        },
    },
    {
        label: "Last 7 days",
        getValue: (timeZone: string | null) => {
            const today = getTodayYmdInZone(timeZone);
            return { from: ymdToCalendarDate(shiftYmd(today, -7)), to: ymdToCalendarDate(today) };
        },
    },
    {
        label: "This month",
        getValue: (timeZone: string | null) => {
            const today = getTodayYmdInZone(timeZone);
            const firstOfMonth = `${today.slice(0, 7)}-01`;
            return { from: ymdToCalendarDate(firstOfMonth), to: ymdToCalendarDate(today) };
        },
    },
];

const STATUS_OPTIONS = [
    { label: "Pending", value: "Pending" },
    { label: "Partially Received", value: "Partially Received" },
    { label: "Fully Received", value: "Fully Received" },
];

export function DocumentTransmittalFilters({
    availableSenders,
    availableReceivers,
    isLoading = false,
}: DocumentTransmittalFiltersProps) {
    const { timeZone } = useTimeZone();
    const {
        stagedSenderId,
        setStagedSenderId,
        stagedReceiverId,
        setStagedReceiverId,
        stagedStatus,
        setStagedStatus,
        stagedDateRange,
        setStagedDateRange,
        senderId,
        receiverId,
        status,
        dateRange,
        applyFilters,
        resetFilters,
        isDirty,
    } = useDocumentTransmittalFilter();

    const hasFilters = !!(
        stagedSenderId ||
        stagedReceiverId ||
        stagedDateRange?.from ||
        (stagedStatus && stagedStatus.length > 0) ||
        senderId ||
        receiverId ||
        dateRange?.from ||
        (status && status.length > 0)
    );

    return (
        <div className="flex items-center gap-2 flex-wrap mb-4">
            <Popover>
                <PopoverTrigger asChild>
                    <Button
                        variant="outline"
                        size="sm"
                        className={cn(
                            "h-8 gap-1.5 text-xs",
                            !stagedDateRange && "text-muted-foreground"
                        )}
                    >
                        <CalendarIcon className="h-3.5 w-3.5" />
                        {stagedDateRange?.from
                            ? stagedDateRange.to
                                ? `${format(stagedDateRange.from, "MMM d")} – ${format(stagedDateRange.to, "MMM d")}`
                                : format(stagedDateRange.from, "MMM d")
                            : "Date range"}
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                        initialFocus
                        mode="range"
                        defaultMonth={stagedDateRange?.from}
                        selected={stagedDateRange}
                        onSelect={setStagedDateRange}
                        numberOfMonths={2}
                    />
                    <div className="flex items-center gap-1.5 px-3 pb-3 border-t pt-3">
                        {DATE_PRESETS.map((preset) => (
                            <Button
                                key={preset.label}
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => setStagedDateRange(preset.getValue(timeZone))}
                            >
                                {preset.label}
                            </Button>
                        ))}
                    </div>
                </PopoverContent>
            </Popover>

            <Combobox
                options={[{ value: "", label: "All senders" }, ...availableSenders]}
                value={stagedSenderId || ""}
                onValueChange={(v) => setStagedSenderId(v || null)}
                placeholder="Sender"
                className="h-8 w-[160px] text-xs"
            />

            <Combobox
                options={[{ value: "", label: "All receivers" }, ...availableReceivers]}
                value={stagedReceiverId || ""}
                onValueChange={(v) => setStagedReceiverId(v || null)}
                placeholder="Receiver"
                className="h-8 w-[160px] text-xs"
            />

            <DataTableFacetedFilter
                title="Status"
                multiple
                options={STATUS_OPTIONS}
                value={stagedStatus}
                onValueChange={(values) => setStagedStatus(values as TransmittalStatus[])}
            />

            <Button
                size="sm"
                className="h-8 text-xs"
                onClick={applyFilters}
                disabled={!isDirty || isLoading}
            >
                {isLoading ? "Applying..." : "Apply"}
            </Button>

            {hasFilters && (
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs text-muted-foreground hover:text-foreground"
                    onClick={resetFilters}
                >
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                    Reset
                </Button>
            )}
        </div>
    );
}
