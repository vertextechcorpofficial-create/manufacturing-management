"use client";

import React, { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { PM_HOLIDAY_TYPE_LABELS } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.constants";
import type {
    PmHoliday,
    PmHolidayType,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import type { CreatePmHolidayInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/SearchableCombobox";

interface PmHolidaysModalProps {
    holidays: PmHoliday[];
    onClose: () => void;
    onAddHoliday: (input: CreatePmHolidayInput) => Promise<PmHoliday>;
    onDeleteHoliday: (holidayId: number) => Promise<void>;
}

export function PmHolidaysModal({
    holidays,
    onClose,
    onAddHoliday,
    onDeleteHoliday,
}: PmHolidaysModalProps) {
    const [date, setDate] = useState(todayYmd());
    const [name, setName] = useState("");
    const [type, setType] = useState<PmHolidayType>("company");
    const [yearFilter, setYearFilter] = useState<string>("all");
    const [saving, setSaving] = useState(false);

    const years = Array.from(new Set(holidays.map((h) => h.date.slice(0, 4)))).sort();
    const visible = holidays.filter((h) =>
        yearFilter === "all" ? true : h.date.startsWith(yearFilter)
    );

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
            toast.error("Enter a holiday name.");
            return;
        }
        setSaving(true);
        try {
            await onAddHoliday({ date, name: name.trim(), type });
            toast.success("Holiday added");
            setName("");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to add holiday.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-background shadow-2xl">
                <div className="flex items-center justify-between border-b px-5 py-4">
                    <div>
                        <h2 className="text-base font-semibold">🎌 Holidays</h2>
                        <p className="text-xs text-muted-foreground">
                            PH 2026–2027 national holidays are preloaded. Holidays are marked on the
                            schedule only — PM dates are never auto-moved.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <form
                    onSubmit={(e) => void handleAdd(e)}
                    className="grid gap-2 border-b bg-muted/30 px-5 py-3 sm:grid-cols-12"
                >
                    <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                        className="rounded-md border border-input bg-background px-2.5 py-1.5 text-sm sm:col-span-3"
                    />
                    <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Eid'l Fitr / Company Foundation Day"
                        className="rounded-md border border-input bg-background px-2.5 py-1.5 text-sm sm:col-span-5"
                    />
                    <SearchableCombobox
                        size="sm"
                        className="sm:col-span-2"
                        value={type}
                        onChange={(v) => {
                            if (v) setType(v as PmHolidayType);
                        }}
                        searchPlaceholder="Type..."
                        options={[
                            { value: "company", label: "Company" },
                            { value: "regular", label: "Regular" },
                            { value: "special", label: "Special" },
                        ]}
                    />
                    <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center justify-center gap-1 rounded-md bg-foreground px-3 py-1.5 text-xs font-semibold text-background disabled:opacity-50 sm:col-span-2"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                    </button>
                </form>

                <div className="flex items-center justify-between border-b px-5 py-2 text-xs">
                    <span className="text-muted-foreground">{visible.length} holidays</span>
                    <div className="flex gap-1">
                        <button
                            type="button"
                            onClick={() => setYearFilter("all")}
                            className={`rounded px-2 py-1 ${
                                yearFilter === "all"
                                    ? "bg-foreground text-background"
                                    : "bg-muted text-muted-foreground"
                            }`}
                        >
                            All
                        </button>
                        {years.map((y) => (
                            <button
                                key={y}
                                type="button"
                                onClick={() => setYearFilter(y)}
                                className={`rounded px-2 py-1 ${
                                    yearFilter === y
                                        ? "bg-foreground text-background"
                                        : "bg-muted text-muted-foreground"
                                }`}
                            >
                                {y}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex-1 divide-y overflow-y-auto px-5">
                    {visible.map((h) => (
                        <div
                            key={`${h.date}-${h.id ?? "builtin"}`}
                            className="flex items-center justify-between gap-3 py-2.5 text-sm"
                        >
                            <div className="flex min-w-0 items-center gap-3">
                                <span className="font-mono text-xs text-muted-foreground">
                                    {h.date}
                                </span>
                                <span className="truncate font-medium">{h.name}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                                <span className="rounded bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700">
                                    {PM_HOLIDAY_TYPE_LABELS[h.type]}
                                </span>
                                {!h.isBuiltIn && h.id !== null && (
                                    <button
                                        type="button"
                                        aria-label={`Delete ${h.name}`}
                                        onClick={async () => {
                                            try {
                                                await onDeleteHoliday(h.id!);
                                                toast.success("Holiday removed");
                                            } catch (err) {
                                                toast.error(
                                                    err instanceof Error
                                                        ? err.message
                                                        : "Failed to remove holiday."
                                                );
                                            }
                                        }}
                                        className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-600"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}
