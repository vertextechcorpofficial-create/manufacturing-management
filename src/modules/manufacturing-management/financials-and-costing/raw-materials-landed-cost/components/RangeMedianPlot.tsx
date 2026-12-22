"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { SupplierQuoteRow } from "../types";
import { formatCurrencyAmount, formatPercent, formatPhp } from "../utils/format";
import { parseDecimalStrict } from "../utils/median";

interface RangeMedianPlotProps {
    quotes: SupplierQuoteRow[];
    minPhp: string | null;
    maxPhp: string | null;
    spreadPct: string | null;
    medianPhp: string | null;
}

interface PlotMarker {
    key: string;
    kind: "quote" | "median";
    isExactMedian: boolean;
    rawPct: number;
    leftPct: number;
    quote?: SupplierQuoteRow;
}

const MIN_BOUND = 4;
const MAX_BOUND = 96;

/**
 * Separates clustered markers deterministically within [MIN_BOUND, MAX_BOUND]
 * while preserving exact left-to-right value order so every supplier dot and
 * median diamond remains visibly distinct and individually hoverable.
 */
function spreadMarkers(markers: PlotMarker[]): PlotMarker[] {
    const count = markers.length;
    if (count <= 1) return markers;

    const minGap = Math.min(8, (MAX_BOUND - MIN_BOUND) / Math.max(count - 1, 1));
    const positions = markers.map((m) => Math.max(MIN_BOUND, Math.min(MAX_BOUND, m.rawPct)));

    // Forward pass: push overlapping right neighbors outward
    for (let i = 1; i < count; i += 1) {
        if (positions[i] - positions[i - 1] < minGap) {
            positions[i] = positions[i - 1] + minGap;
        }
    }

    // Clamp right boundary and push left if overflowed
    if (positions[count - 1] > MAX_BOUND) {
        positions[count - 1] = MAX_BOUND;
        for (let i = count - 2; i >= 0; i -= 1) {
            if (positions[i + 1] - positions[i] < minGap) {
                positions[i] = positions[i + 1] - minGap;
            }
        }
    }

    // Final safety clamp inside track bounds
    return markers.map((marker, idx) => ({
        ...marker,
        leftPct: Math.max(MIN_BOUND, Math.min(MAX_BOUND, positions[idx])),
    }));
}

export function RangeMedianPlot({
    quotes,
    minPhp,
    maxPhp,
    spreadPct,
    medianPhp,
}: RangeMedianPlotProps) {
    const activeQuotes = quotes.filter((q) => q.status === "Active");

    if (activeQuotes.length === 0) {
        return (
            <span className="text-xs italic text-muted-foreground">No active quotes</span>
        );
    }

    if (activeQuotes.length === 1) {
        const only = activeQuotes[0];
        return (
            <div className="flex flex-col items-start gap-1">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <span className="cursor-default font-mono text-xs font-medium tabular-nums text-foreground">
                            {formatPhp(only.phpEquivalent, 4)}
                        </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-xs">
                        <p className="font-semibold">{only.supplierName}</p>
                        <p className="text-muted-foreground">
                            {formatCurrencyAmount(only.inputAmount, only.currencyCode, 4)}
                            {only.currencyCode !== "PHP" ? ` (FX ${only.fxRate})` : ""}
                        </p>
                    </TooltipContent>
                </Tooltip>
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    Single quote
                </span>
            </div>
        );
    }

    const sortedQuotes = [...activeQuotes].sort((a, b) => {
        const dA = parseDecimalStrict(a.phpEquivalent);
        const dB = parseDecimalStrict(b.phpEquivalent);
        if (dA && dB) {
            const cmp = dA.compare(dB);
            if (cmp !== 0) return cmp;
        }
        return a.id - b.id;
    });

    const minNum = Number(parseDecimalStrict(minPhp)?.toFixed(6) ?? 0);
    const maxNum = Number(parseDecimalStrict(maxPhp)?.toFixed(6) ?? 0);
    const medNum = Number(parseDecimalStrict(medianPhp)?.toFixed(6) ?? 0);
    const span = maxNum - minNum;

    const toPct = (val: number): number => {
        if (span <= 0) return 50;
        return Math.max(MIN_BOUND, Math.min(MAX_BOUND, MIN_BOUND + ((val - minNum) / span) * (MAX_BOUND - MIN_BOUND)));
    };

    const isOddCount = sortedQuotes.length % 2 === 1;
    const medianIndex = Math.floor(sortedQuotes.length / 2);

    const rawMarkers: PlotMarker[] = [];
    for (let i = 0; i < sortedQuotes.length; i += 1) {
        const q = sortedQuotes[i];
        const num = Number(parseDecimalStrict(q.phpEquivalent)?.toFixed(6) ?? 0);
        const pct = toPct(num);
        const isExactMedian = isOddCount && i === medianIndex;

        rawMarkers.push({
            key: `quote-${q.id}`,
            kind: isExactMedian ? "median" : "quote",
            isExactMedian,
            rawPct: pct,
            leftPct: pct,
            quote: q,
        });

        // For even quote counts, place the midpoint median diamond between the two middle quotes
        if (!isOddCount && i === medianIndex - 1) {
            const medPct = toPct(medNum);
            rawMarkers.push({
                key: "median-midpoint",
                kind: "median",
                isExactMedian: false,
                rawPct: medPct,
                leftPct: medPct,
            });
        }
    }

    const markers = spreadMarkers(rawMarkers);
    const spreadNum = Number(parseDecimalStrict(spreadPct)?.toFixed(2) ?? 0);
    const isWideSpread = spreadNum >= 50;

    return (
        <div className="flex min-w-[180px] max-w-[240px] flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums text-muted-foreground">
                <span>{formatPhp(minPhp, 2)}</span>
                <span
                    className={cn(
                        isWideSpread
                            ? "font-semibold text-amber-700 dark:text-amber-400"
                            : "font-medium text-slate-600 dark:text-slate-300"
                    )}
                >
                    {spreadPct ? `${formatPercent(spreadPct, 1)}` : "-"}
                </span>
                <span>{formatPhp(maxPhp, 2)}</span>
            </div>

            <div className="relative h-4 w-full">
                {/* Base track */}
                <div
                    className={cn(
                        "absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded-full",
                        isWideSpread
                            ? "bg-amber-200/80 dark:bg-amber-900/50"
                            : "bg-emerald-200/80 dark:bg-emerald-900/60"
                    )}
                />

                {markers.map((marker) => {
                    if (marker.kind === "median") {
                        const q = marker.quote;
                        return (
                            <Tooltip key={marker.key}>
                                <TooltipTrigger asChild>
                                    <button
                                        type="button"
                                        style={{ left: `${marker.leftPct}%` }}
                                        aria-label={
                                            q
                                                ? `Supplier Median (${q.supplierName}): ${formatPhp(q.phpEquivalent, 4)}`
                                                : `Supplier Median: ${formatPhp(medianPhp, 4)}`
                                        }
                                        className="absolute top-1/2 z-20 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border-2 border-white bg-emerald-600 shadow-sm transition-transform hover:z-30 hover:scale-115 dark:border-slate-950"
                                    />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="text-xs">
                                    <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                                        {q ? "Supplier Median (Middle Quote)" : "Supplier Median"}
                                    </p>
                                    {q ? (
                                        <p className="font-medium text-foreground">
                                            {q.supplierName}
                                        </p>
                                    ) : null}
                                    <p className="font-mono font-semibold tabular-nums">
                                        {formatPhp(q ? q.phpEquivalent : medianPhp, 4)}
                                    </p>
                                    {q && q.currencyCode !== "PHP" ? (
                                        <p className="text-[11px] text-muted-foreground">
                                            {formatCurrencyAmount(q.inputAmount, q.currencyCode, 4)} @ {q.fxRate}
                                        </p>
                                    ) : null}
                                </TooltipContent>
                            </Tooltip>
                        );
                    }

                    const q = marker.quote!;
                    return (
                        <Tooltip key={marker.key}>
                            <TooltipTrigger asChild>
                                <button
                                    type="button"
                                    style={{ left: `${marker.leftPct}%` }}
                                    aria-label={`${q.supplierName}: ${formatPhp(q.phpEquivalent, 4)}`}
                                    className="absolute top-1/2 z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-slate-600 shadow-xs transition-transform hover:z-30 hover:scale-125 hover:bg-slate-900 dark:border-slate-900 dark:bg-slate-300"
                                />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="text-xs">
                                <p className="font-semibold">{q.supplierName}</p>
                                <p className="font-mono tabular-nums">
                                    {formatPhp(q.phpEquivalent, 4)}
                                </p>
                                {q.currencyCode !== "PHP" ? (
                                    <p className="text-[11px] text-muted-foreground">
                                        {formatCurrencyAmount(q.inputAmount, q.currencyCode, 4)} @ {q.fxRate}
                                    </p>
                                ) : null}
                            </TooltipContent>
                        </Tooltip>
                    );
                })}
            </div>
        </div>
    );
}
