"use client";

import React from "react";
import { X } from "lucide-react";
import { PM_REG_STATUS_META } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.constants";
import type { PmRegistration } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import {
    computeRevisionDiff,
    formatPmFrequency,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";

interface PmRevisionHistoryModalProps {
    seriesRevisions: PmRegistration[];
    machineName: string;
    onClose: () => void;
}

export function PmRevisionHistoryModal({
    seriesRevisions,
    machineName,
    onClose,
}: PmRevisionHistoryModalProps) {
    const sorted = [...seriesRevisions].sort((a, b) => a.revNo - b.revNo);
    const latest = sorted[sorted.length - 1];

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-background shadow-2xl">
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <div className="font-mono text-xs text-muted-foreground">
                            Series {latest?.seriesCode} · {sorted.length} revision
                            {sorted.length === 1 ? "" : "s"}
                        </div>
                        <h2 className="text-base font-semibold">
                            {machineName} — {latest?.title}
                        </h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto p-5">
                    {[...sorted].reverse().map((rev) => {
                        const prev = sorted.find((r) => r.revNo === rev.revNo - 1);
                        const diff = prev ? computeRevisionDiff(prev, rev) : [];
                        const meta = PM_REG_STATUS_META[rev.status];
                        return (
                            <div key={rev.id} className="rounded-xl border p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <span className="font-mono text-xs font-semibold">
                                            {rev.regCode}
                                        </span>
                                        <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold">
                                            Rev {rev.revNo}
                                        </span>
                                        <span
                                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                                        >
                                            {meta.label}
                                        </span>
                                    </div>
                                    <span className="font-mono text-xs text-muted-foreground">
                                        {rev.effFrom} → {rev.effTo ?? "ongoing"}
                                    </span>
                                </div>

                                <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                                    <div>
                                        Frequency:{" "}
                                        <span className="font-medium text-foreground">
                                            {formatPmFrequency(rev)}
                                        </span>
                                    </div>
                                    <div>
                                        Technician:{" "}
                                        <span className="font-medium text-foreground">
                                            {rev.defaultTechName || "Unassigned"}
                                        </span>
                                    </div>
                                    <div>
                                        Estimated time:{" "}
                                        <span className="font-medium text-foreground">
                                            {rev.estMinutes} min
                                        </span>
                                    </div>
                                    <div>
                                        Registered by:{" "}
                                        <span className="font-medium text-foreground">
                                            {rev.registeredByName}
                                        </span>
                                    </div>
                                </div>

                                {rev.reason && (
                                    <p className="mt-2 rounded bg-muted/50 px-2.5 py-1.5 text-xs">
                                        <b>Reason:</b> {rev.reason}
                                    </p>
                                )}

                                {diff.length > 0 && (
                                    <ul className="mt-2 space-y-0.5 border-l-2 border-amber-300 pl-3 text-xs">
                                        {diff.map((d, i) => (
                                            <li key={i}>{d}</li>
                                        ))}
                                    </ul>
                                )}

                                {rev.status === "ended" && rev.endReason && (
                                    <p className="mt-2 rounded bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
                                        <b>Ended ({rev.effTo})</b> by {rev.endedByName || "User"}:{" "}
                                        {rev.endReason}
                                    </p>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
