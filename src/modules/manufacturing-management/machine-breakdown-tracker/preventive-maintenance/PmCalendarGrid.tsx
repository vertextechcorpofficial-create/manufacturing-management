"use client";

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PM_OCC_STATUS_META } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.constants";
import type { MachineItem } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type {
    PmHoliday,
    PmOccurrence,
    PmRegistration,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import {
    findHolidayOnDate,
    formatYmdLocal,
    getPmOccurrenceStatus,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";

interface PmCalendarGridProps {
    monthAnchor: Date;
    occurrences: PmOccurrence[];
    regById: Map<number, PmRegistration>;
    machineById: Map<number, MachineItem>;
    holidays: PmHoliday[];
    nowMs: number;
    onChangeMonth: (next: Date) => void;
    onOpenOccurrence: (occId: number) => void;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function PmCalendarGrid({
    monthAnchor,
    occurrences,
    regById,
    machineById,
    holidays,
    nowMs,
    onChangeMonth,
    onOpenOccurrence,
}: PmCalendarGridProps) {
    const year = monthAnchor.getFullYear();
    const month = monthAnchor.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Mon = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const today = todayYmd(new Date(nowMs));

    const occByDate = new Map<string, PmOccurrence[]>();
    for (const o of occurrences) {
        const list = occByDate.get(o.dueDate) ?? [];
        list.push(o);
        occByDate.set(o.dueDate, list);
    }

    const cells: Date[] = [];
    for (let i = 0; i < totalCells; i++) {
        cells.push(new Date(year, month, 1 - startOffset + i));
    }

    const monthLabel = firstOfMonth.toLocaleDateString("en-PH", {
        month: "long",
        year: "numeric",
    });

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{monthLabel}</h3>
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => onChangeMonth(new Date(year, month - 1, 1))}
                        className="rounded-md border border-input p-1.5 hover:bg-muted"
                        aria-label="Previous month"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            const now = new Date(nowMs);
                            onChangeMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                        }}
                        className="rounded-md border border-input px-2.5 py-1 text-xs font-medium hover:bg-muted"
                    >
                        Today
                    </button>
                    <button
                        type="button"
                        onClick={() => onChangeMonth(new Date(year, month + 1, 1))}
                        className="rounded-md border border-input p-1.5 hover:bg-muted"
                        aria-label="Next month"
                    >
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="grid min-w-[720px] grid-cols-7 gap-px bg-slate-200">
                    {WEEKDAYS.map((d) => (
                        <div
                            key={d}
                            className="bg-slate-50 px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                        >
                            {d}
                        </div>
                    ))}
                    {cells.map((cellDate) => {
                        const ymd = formatYmdLocal(cellDate);
                        const inMonth = cellDate.getMonth() === month;
                        const isToday = ymd === today;
                        const hol = findHolidayOnDate(ymd, holidays);
                        const dayOccs = occByDate.get(ymd) ?? [];
                        return (
                            <div
                                key={ymd}
                                className={`min-h-[104px] p-1.5 ${
                                    hol
                                        ? "bg-rose-50/60"
                                        : inMonth
                                          ? "bg-white"
                                          : "bg-slate-50/60 text-slate-400"
                                }`}
                            >
                                <div className="mb-1 flex items-center justify-between gap-1">
                                    <span
                                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs ${
                                            isToday
                                                ? "bg-slate-900 font-semibold text-white"
                                                : "font-medium"
                                        }`}
                                    >
                                        {cellDate.getDate()}
                                    </span>
                                    {hol && (
                                        <span
                                            title={`${hol.name} — PM date is not moved`}
                                            className="truncate rounded bg-rose-100 px-1 py-0.5 text-[10px] font-medium text-rose-700"
                                        >
                                            🎌 {hol.name}
                                        </span>
                                    )}
                                </div>
                                <div className="space-y-1">
                                    {dayOccs.slice(0, 3).map((o) => {
                                        const st = getPmOccurrenceStatus(o, nowMs);
                                        const meta = PM_OCC_STATUS_META[st];
                                        const m = machineById.get(o.assetId);
                                        const reg = regById.get(o.regId);
                                        return (
                                            <button
                                                key={o.id}
                                                type="button"
                                                onClick={() => onOpenOccurrence(o.id)}
                                                title={`${m?.name ?? `Asset #${o.assetId}`} — ${reg?.title ?? o.occCode}`}
                                                className={`block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium transition hover:opacity-80 ${meta.badgeClass}`}
                                            >
                                                {m?.name ?? `Asset #${o.assetId}`}
                                            </button>
                                        );
                                    })}
                                    {dayOccs.length > 3 && (
                                        <div className="px-1 text-[10px] text-muted-foreground">
                                            +{dayOccs.length - 3} more
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
