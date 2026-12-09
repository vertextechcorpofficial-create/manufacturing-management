"use client";

import React from "react";

export function FilterBarSkeleton() {
    return (
        <div className="rounded-xl border bg-card p-3.5 shadow-2xs space-y-2.5 animate-pulse">
            <div className="flex items-center justify-between">
                <div className="h-3.5 w-16 rounded bg-muted" />
                <div className="h-4 w-20 rounded bg-muted/60" />
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                    <div key={`r1-${i}`} className="h-8 w-full rounded-md bg-muted" />
                ))}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                {Array.from({ length: 5 }).map((_, i) => (
                    <div key={`r2-${i}`} className="h-8 w-full rounded-md bg-muted" />
                ))}
            </div>
        </div>
    );
}

export function KpiSummaryCardsSkeleton() {
    return (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
                <div
                    key={i}
                    className="rounded-xl border border-t-2 border-t-muted bg-card p-4 shadow-2xs animate-pulse space-y-2.5"
                >
                    <div className="flex items-center justify-between">
                        <div className="h-3 w-20 rounded bg-muted" />
                        <div className="h-7 w-7 rounded-md bg-muted" />
                    </div>
                    <div className="h-6 w-24 rounded bg-muted" />
                    <div className="space-y-1.5 pt-0.5">
                        <div className="h-2.5 w-32 rounded bg-muted/80" />
                        <div className="h-2.5 w-24 rounded bg-muted/60" />
                    </div>
                </div>
            ))}
        </div>
    );
}

export function ChartsRowSkeleton() {
    return (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-stretch">
            {/* Performance Tendency Skeleton */}
            <div className="lg:col-span-7 flex flex-col">
                <div className="h-full rounded-xl border bg-card p-4 shadow-2xs flex flex-col animate-pulse">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-3">
                        <div className="space-y-1.5">
                            <div className="h-4 w-36 rounded bg-muted" />
                            <div className="h-3 w-56 rounded bg-muted/70" />
                        </div>
                        <div className="h-7 w-56 rounded-md bg-muted" />
                    </div>
                    <div className="h-[250px] flex-1 rounded-lg bg-muted/50 flex items-end gap-3 p-4">
                        {[42, 58, 50, 72, 65, 80, 74, 88, 82, 92, 86, 78].map((h, idx) => (
                            <div
                                key={idx}
                                className="flex-1 rounded-t bg-muted"
                                style={{ height: `${h}%` }}
                            />
                        ))}
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t pt-2.5">
                        <div className="h-3 w-40 rounded bg-muted/70" />
                        <div className="h-3 w-24 rounded bg-muted/70" />
                    </div>
                </div>
            </div>

            {/* Source of Origin Skeleton */}
            <div className="lg:col-span-5 flex flex-col">
                <div className="h-full rounded-xl border bg-card p-4 shadow-2xs flex flex-col animate-pulse">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-3">
                        <div className="space-y-1.5">
                            <div className="h-4 w-32 rounded bg-muted" />
                            <div className="h-3 w-48 rounded bg-muted/70" />
                        </div>
                        <div className="h-7 w-40 rounded-md bg-muted" />
                    </div>
                    <div className="h-[250px] flex-1 space-y-3.5 py-1">
                        {[92, 60, 42, 28, 18].map((w, idx) => (
                            <div key={idx} className="space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <div className="h-3 w-24 rounded bg-muted" />
                                    <div className="h-3 w-16 rounded bg-muted/80" />
                                </div>
                                <div className="h-2 w-full rounded-full bg-muted/50 overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-muted"
                                        style={{ width: `${w}%` }}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t pt-2.5">
                        <div className="h-3 w-32 rounded bg-muted/70" />
                        <div className="h-3 w-24 rounded bg-muted/70" />
                    </div>
                </div>
            </div>
        </div>
    );
}

export function RegistryTableSkeleton() {
    return (
        <div className="rounded-xl border bg-card shadow-2xs overflow-hidden animate-pulse">
            <div className="border-b px-4 py-3 space-y-1.5">
                <div className="h-4 w-44 rounded bg-muted" />
                <div className="h-3 w-72 rounded bg-muted/70" />
            </div>
            <div className="divide-y">
                <div className="grid grid-cols-10 gap-3 bg-muted/40 px-4 py-2.5">
                    {Array.from({ length: 10 }).map((_, idx) => (
                        <div key={idx} className="h-3 rounded bg-muted" />
                    ))}
                </div>
                {Array.from({ length: 8 }).map((_, rowIdx) => (
                    <div key={rowIdx} className="grid grid-cols-10 items-center gap-3 px-4 py-3">
                        <div className="col-span-2 flex items-center gap-2.5">
                            <div className="h-7 w-7 shrink-0 rounded-md bg-muted" />
                            <div className="space-y-1.5 flex-1">
                                <div className="h-3 w-28 rounded bg-muted" />
                                <div className="h-2.5 w-20 rounded bg-muted/70" />
                            </div>
                        </div>
                        <div className="h-3 w-16 rounded bg-muted" />
                        <div className="h-3 w-20 rounded bg-muted/80" />
                        <div className="h-3 w-12 rounded bg-muted ml-auto" />
                        <div className="h-3 w-12 rounded bg-muted ml-auto" />
                        <div className="h-3 w-12 rounded bg-muted ml-auto" />
                        <div className="h-3 w-16 rounded bg-muted" />
                        <div className="h-5 w-16 rounded-full bg-muted" />
                        <div className="h-6 w-12 rounded bg-muted ml-auto" />
                    </div>
                ))}
            </div>
        </div>
    );
}

export function AlertsExceptionsSkeleton() {
    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 animate-pulse">
            {Array.from({ length: 2 }).map((_, colIdx) => (
                <div key={colIdx} className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                    <div className="border-b px-4 py-3 space-y-1.5">
                        <div className="h-4 w-44 rounded bg-muted" />
                        <div className="h-3 w-64 rounded bg-muted/70" />
                    </div>
                    <div className="divide-y">
                        {Array.from({ length: 5 }).map((_, rowIdx) => (
                            <div key={rowIdx} className="flex items-start gap-3 px-4 py-3">
                                <div className="h-4 w-4 shrink-0 rounded-full bg-muted mt-0.5" />
                                <div className="flex-1 space-y-1.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="h-3 w-44 rounded bg-muted" />
                                        <div className="h-4 w-16 rounded-full bg-muted/80" />
                                    </div>
                                    <div className="h-2.5 w-3/4 rounded bg-muted/70" />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}
