"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Cpu, GitBranch, Search, X } from "lucide-react";
import type { FinishedGoodOption, ScheduledRun, WorkCenterOption } from "../types";

interface SearchableWorkCenterSelectProps {
    value: number;
    workCenters: WorkCenterOption[];
    disabled?: boolean;
    onChange: (workCenterId: number) => void;
}

function SearchableWorkCenterSelect({
    value,
    workCenters,
    disabled,
    onChange
}: SearchableWorkCenterSelectProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const handleOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener("mousedown", handleOutside);
        return () => document.removeEventListener("mousedown", handleOutside);
    }, [open]);

    const selected = workCenters.find((w) => w.id === value);
    const filtered = query.trim()
        ? workCenters.filter((w) => w.name.toLowerCase().includes(query.trim().toLowerCase()))
        : workCenters;

    return (
        <div ref={containerRef} className="relative w-full min-w-[220px]">
            <button
                type="button"
                disabled={disabled}
                onClick={() => {
                    setOpen((prev) => !prev);
                    setQuery("");
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5 text-left text-xs font-medium text-foreground hover:bg-muted/30 disabled:opacity-50 disabled:cursor-not-allowed"
            >
                <span className="truncate">{selected?.name ?? `Work Center #${value}`}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>

            {open && (
                <div className="absolute right-0 z-50 mt-1 w-full min-w-[240px] rounded-lg border bg-popover shadow-lg overflow-hidden">
                    <div className="flex items-center gap-1.5 border-b px-2.5 py-1.5 bg-background">
                        <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <input
                            type="text"
                            autoFocus
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Search work center..."
                            className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                        />
                    </div>
                    <div className="max-h-48 overflow-y-auto p-1">
                        {filtered.length === 0 ? (
                            <div className="px-2.5 py-2 text-center text-[11px] text-muted-foreground">
                                No matching work center
                            </div>
                        ) : (
                            filtered.map((wc) => {
                                const isSelected = wc.id === value;
                                return (
                                    <button
                                        key={wc.id}
                                        type="button"
                                        onClick={() => {
                                            onChange(wc.id);
                                            setOpen(false);
                                        }}
                                        className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                                            isSelected
                                                ? "bg-primary/10 font-semibold text-primary"
                                                : "text-foreground hover:bg-muted"
                                        }`}
                                    >
                                        <span className="truncate">{wc.name}</span>
                                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

interface MachineAssignmentModalProps {
    run: ScheduledRun;
    product: FinishedGoodOption | undefined;
    workCenters: WorkCenterOption[];
    onClose: () => void;
    onSaveRouteAssignments: (
        runId: string,
        assignments: { routeId: number; workCenterId: number }[]
    ) => Promise<void> | void;
}

export function MachineAssignmentModal({
    run,
    product,
    workCenters,
    onClose,
    onSaveRouteAssignments
}: MachineAssignmentModalProps) {
    const routes = product?.routes ?? [];
    const isPosted = run.status === "Released";

    const [routeSelections, setRouteSelections] = useState<Record<number, number>>(() => {
        const initial: Record<number, number> = {};
        for (const step of routes) {
            initial[step.routeId] =
                run.routeWorkCenters?.[step.routeId] ?? step.defaultWorkCenterId;
        }
        return initial;
    });
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (routes.length === 0) {
            onClose();
            return;
        }
        setSaving(true);
        try {
            const payload = routes.map((step) => ({
                routeId: step.routeId,
                workCenterId: routeSelections[step.routeId] ?? step.defaultWorkCenterId
            }));
            await onSaveRouteAssignments(run.id, payload);
            onClose();
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-3xl rounded-xl border bg-card shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
                <div className="flex items-center justify-between border-b px-5 py-4">
                    <div>
                        <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                            <Cpu className="h-4 w-4 text-primary" />
                            Routes &amp; Work Center Assignment — {run.productCode}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            {run.productName} · Date: {run.date} · {run.targetQty.toLocaleString()} units · {run.plannedHours}h ({run.shift})
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label="Close modal"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
                    <div className="p-5 overflow-y-auto space-y-3 text-xs">
                        <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <GitBranch className="h-3.5 w-3.5 text-primary" />
                            Production Routes &amp; Work Centers ({routes.length})
                        </h4>

                        {routes.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
                                No active routes configured for this product in <code>manufacturing_routes</code>.
                            </div>
                        ) : (
                            <div className="rounded-lg border overflow-visible">
                                <table className="w-full text-left text-xs">
                                    <thead className="border-b bg-muted/20 text-[10px] uppercase text-muted-foreground">
                                        <tr>
                                            <th className="px-3 py-2.5 font-bold w-16">Seq</th>
                                            <th className="px-3 py-2.5 font-bold">Production Line</th>
                                            <th className="px-3 py-2.5 font-bold w-72">Work Center</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {routes.map((step) => (
                                            <tr key={step.routeId}>
                                                <td className="px-3 py-2.5 font-semibold">{step.sequenceOrder}</td>
                                                <td className="px-3 py-2.5 font-bold text-foreground">
                                                    {step.operationName}
                                                </td>
                                                <td className="px-3 py-2.5">
                                                    <SearchableWorkCenterSelect
                                                        value={
                                                            routeSelections[step.routeId] ??
                                                            step.defaultWorkCenterId
                                                        }
                                                        workCenters={workCenters}
                                                        disabled={isPosted}
                                                        onChange={(wcId) =>
                                                            setRouteSelections((prev) => ({
                                                                ...prev,
                                                                [step.routeId]: wcId
                                                            }))
                                                        }
                                                    />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    <div className="flex justify-end gap-2 border-t px-5 py-3.5 bg-muted/10">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg border px-4 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted"
                        >
                            Cancel
                        </button>
                        {!isPosted && (
                            <button
                                type="submit"
                                disabled={saving || routes.length === 0}
                                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                            >
                                {saving ? "Saving..." : "Save Assignment"}
                            </button>
                        )}
                    </div>
                </form>
            </div>
        </div>
    );
}
