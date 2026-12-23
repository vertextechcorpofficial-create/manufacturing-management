"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { PM_METER_UNITS } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.constants";
import type {
    MachineItem,
    TechnicianOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type { SparePart } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import type {
    PmChecklistGroup,
    PmFrequencyMode,
    PmHoliday,
    PmIntervalUnit,
    PmLateBasis,
    PmPeriodUnit,
    PmPlannedPart,
    PmRegistration,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import type {
    CreatePmRegistrationInput,
    PmRegistrationPatchInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import {
    addDaysYmdLocal,
    findHolidayOnDate,
    generateScheduleDates,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import {
    SearchableCombobox,
    type ComboboxOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/SearchableCombobox";

interface PmRegisterModalProps {
    revisingReg: PmRegistration | null;
    preselectedAssetId?: number | null;
    machines: MachineItem[];
    technicians: TechnicianOption[];
    parts: SparePart[];
    holidays: PmHoliday[];
    onClose: () => void;
    onCreate: (input: CreatePmRegistrationInput) => Promise<PmRegistration>;
    onRevise: (regId: number, input: PmRegistrationPatchInput) => Promise<PmRegistration>;
}

export function PmRegisterModal({
    revisingReg,
    preselectedAssetId = null,
    machines,
    technicians,
    parts,
    holidays,
    onClose,
    onCreate,
    onRevise,
}: PmRegisterModalProps) {
    const isRevise = Boolean(revisingReg);

    const [assetId, setAssetId] = useState<string>(() =>
        revisingReg
            ? String(revisingReg.assetId)
            : preselectedAssetId
              ? String(preselectedAssetId)
              : ""
    );
    const [title, setTitle] = useState(revisingReg?.title ?? "");
    const [mode, setMode] = useState<PmFrequencyMode>(revisingReg?.mode ?? "interval");
    const [timesPerPeriod, setTimesPerPeriod] = useState(
        String(revisingReg?.timesPerPeriod ?? 4)
    );
    const [periodUnit, setPeriodUnit] = useState<PmPeriodUnit>(
        revisingReg?.periodUnit ?? "year"
    );
    const [everyN, setEveryN] = useState(String(revisingReg?.everyN ?? 1));
    const [intervalUnit, setIntervalUnit] = useState<PmIntervalUnit>(
        revisingReg?.intervalUnit ?? "months"
    );
    const [specificDays, setSpecificDays] = useState<number[]>(
        revisingReg?.specificDays ?? []
    );
    const [maxDaysPerCycle, setMaxDaysPerCycle] = useState(
        String(revisingReg?.maxDaysPerCycle ?? 2)
    );
    const [clampToMonthEnd, setClampToMonthEnd] = useState<boolean>(
        revisingReg?.clampToMonthEnd ?? true
    );
    const [calMonthAnchor, setCalMonthAnchor] = useState<Date>(() => {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), 1);
    });
    const [previewExpanded, setPreviewExpanded] = useState(false);
    const [usageEvery, setUsageEvery] = useState(String(revisingReg?.usageEvery ?? 250000));
    const [meterUnit, setMeterUnit] = useState(revisingReg?.meterUnit ?? "shots");
    const [meterBaseline, setMeterBaseline] = useState(
        String(revisingReg?.meterBaseline ?? 0)
    );
    const [meterPerDay, setMeterPerDay] = useState(
        revisingReg?.meterPerDay ? String(revisingReg.meterPerDay) : "1000"
    );
    const [effFrom, setEffFrom] = useState(() =>
        revisingReg
            ? addDaysYmdLocal(
                  revisingReg.effFrom >= todayYmd() ? revisingReg.effFrom : todayYmd(),
                  1
              )
            : todayYmd()
    );
    const [techName, setTechName] = useState(revisingReg?.defaultTechName ?? "");
    const [estMinutes, setEstMinutes] = useState(String(revisingReg?.estMinutes ?? 60));
    const [lateBasis, setLateBasis] = useState<PmLateBasis>(
        revisingReg?.lateBasis ?? "fixed"
    );
    const [checklists, setChecklists] = useState<PmChecklistGroup[]>(() =>
        revisingReg && revisingReg.checklists.length > 0
            ? revisingReg.checklists.map((g) => ({ name: g.name, items: [...g.items] }))
            : [{ name: "General", items: [""] }]
    );
    const [plannedParts, setPlannedParts] = useState<PmPlannedPart[]>(
        revisingReg?.plannedParts ?? []
    );
    const [pickPartId, setPickPartId] = useState("");
    const [pickQty, setPickQty] = useState("1");
    const [notes, setNotes] = useState(revisingReg?.notes ?? "");
    const [reason, setReason] = useState(isRevise ? "" : "Initial registration");
    const [saving, setSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

    const clearFieldError = (key: string) => {
        setFieldErrors((prev) => {
            if (!prev[key]) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
        });
    };

    const machineOptions = useMemo<ComboboxOption[]>(
        () =>
            machines.map((m) => ({
                value: String(m.id),
                label: m.name,
                sub: `${m.classification} · ${m.departmentName}`,
                searchText: `${m.name} ${m.serial} ${m.barcode} ${m.classification} ${m.departmentName}`,
            })),
        [machines]
    );

    const technicianOptions = useMemo<ComboboxOption[]>(() => {
        const seen = new Set<string>();
        const opts: ComboboxOption[] = [];
        for (const t of technicians) {
            const key = t.name.trim().toLowerCase();
            if (!t.name.trim() || seen.has(key)) continue;
            seen.add(key);
            opts.push({
                value: t.name,
                label: t.name,
                sub: t.position || undefined,
                searchText: `${t.name} ${t.position}`,
            });
        }
        return opts;
    }, [technicians]);

    const partOptions = useMemo<ComboboxOption[]>(() => {
        const aid = Number(assetId);
        const sorted = [...parts].sort((a, b) => {
            const am = a.machineIds.includes(aid) ? 0 : a.isGeneralUse ? 1 : 2;
            const bm = b.machineIds.includes(aid) ? 0 : b.isGeneralUse ? 1 : 2;
            if (am !== bm) return am - bm;
            return a.name.localeCompare(b.name);
        });
        return sorted.map((p) => ({
            value: String(p.id),
            label: `${p.itemCode} · ${p.name}`,
            sub: `Storeroom: ${p.storeroomQty} ${p.unit}`,
            badge: p.machineIds.includes(aid)
                ? "This machine"
                : p.isGeneralUse
                  ? "General"
                  : undefined,
        }));
    }, [parts, assetId]);

    const effectiveStartYmd = mode === "specific_days" ? todayYmd() : effFrom;

    const previewDates = useMemo(() => {
        if (!effectiveStartYmd) return [];
        const until = addDaysYmdLocal(effectiveStartYmd, 366);
        return generateScheduleDates(
            {
                mode,
                timesPerPeriod: Number(timesPerPeriod) || 1,
                periodUnit,
                everyN: Number(everyN) || 1,
                intervalUnit,
                specificDays,
                clampToMonthEnd,
                usageEvery: Number(usageEvery) || 1000,
                meterPerDay: Number(meterPerDay) || null,
            },
            effectiveStartYmd,
            until
        );
    }, [
        mode,
        timesPerPeriod,
        periodUnit,
        everyN,
        intervalUnit,
        specificDays,
        clampToMonthEnd,
        usageEvery,
        meterPerDay,
        effectiveStartYmd,
    ]);

    const maxCycleLimit = Math.min(31, Math.max(1, Number(maxDaysPerCycle) || 1));
    const limitReached = specificDays.length >= maxCycleLimit;

    const handleMaxDaysChange = (val: string) => {
        setMaxDaysPerCycle(val);
        const parsed = Math.min(31, Math.max(1, Number(val) || 1));
        if (specificDays.length > parsed) {
            setSpecificDays((prev) => prev.slice(0, parsed));
        }
    };

    const toggleSpecificDay = (day: number) => {
        setSpecificDays((prev) => {
            if (prev.includes(day)) return prev.filter((d) => d !== day);
            if (prev.length >= maxCycleLimit) return prev;
            return [...prev, day].sort((a, b) => a - b);
        });
        setErrorMsg(null);
        clearFieldError("specificDays");
    };

    const calYear = calMonthAnchor.getFullYear();
    const calMonth = calMonthAnchor.getMonth();
    const startMonthDate = new Date();
    const monthOffset =
        (calYear - startMonthDate.getFullYear()) * 12 + (calMonth - startMonthDate.getMonth());
    const cycleMonths = Math.max(1, Number(everyN) || 1);
    const isCycleActiveMonth = monthOffset >= 0 && monthOffset % cycleMonths === 0;
    const firstOfCalMonth = new Date(calYear, calMonth, 1);
    const calStartOffset = firstOfCalMonth.getDay(); // Sun = 0
    const daysInCalMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const calTotalCells = Math.ceil((calStartOffset + daysInCalMonth) / 7) * 7;
    const calMonthLabel = firstOfCalMonth.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
    });

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg(null);

        const nextErrors: Record<string, string> = {};
        const missingLabels: string[] = [];

        const aid = Number(assetId);
        if (!aid) {
            nextErrors.assetId = "Select a machine.";
            missingLabels.push("Machine");
        }
        if (title.trim().length < 2) {
            nextErrors.title = "Enter a maintenance task title (at least 2 characters).";
            missingLabels.push("Maintenance task");
        }
        if (mode === "specific_days" && specificDays.length === 0) {
            nextErrors.specificDays = "Select at least one calendar day.";
            missingLabels.push("Specific days");
        }
        if (mode !== "specific_days" && !effFrom) {
            nextErrors.effFrom = "Select a date.";
            missingLabels.push(isRevise ? "Effective date" : "First due date");
        }
        const parsedEst = Number(estMinutes);
        if (!Number.isFinite(parsedEst) || parsedEst < 5) {
            nextErrors.estMinutes = "Enter an estimated duration of at least 5 minutes.";
            missingLabels.push("Est. duration (min)");
        }
        const cleanedChecklists = checklists
            .map((g) => ({
                name: g.name.trim(),
                items: g.items.map((x) => x.trim()).filter(Boolean),
            }))
            .filter((g) => g.items.length > 0 || checklists.length > 1);

        if (cleanedChecklists.length === 0 || cleanedChecklists.every((g) => g.items.length === 0)) {
            nextErrors.checklists = "Add at least one checklist item.";
            missingLabels.push("Checklist");
        }
        if (isRevise && reason.trim().length < 3) {
            nextErrors.reason = "Enter a reason for this revision (at least 3 characters).";
            missingLabels.push("Reason for change");
        }

        if (Object.keys(nextErrors).length > 0) {
            setFieldErrors(nextErrors);
            setErrorMsg(`Please complete the required fields: ${missingLabels.join(", ")}.`);
            return;
        }
        setFieldErrors({});

        const techObj = technicians.find((t) => t.name === techName);
        const shared = {
            title: title.trim(),
            mode,
            timesPerPeriod: mode === "count" ? Number(timesPerPeriod) || 1 : null,
            periodUnit: mode === "count" ? periodUnit : null,
            everyN:
                mode === "interval" || mode === "specific_days" ? Number(everyN) || 1 : null,
            intervalUnit:
                mode === "interval"
                    ? intervalUnit
                    : mode === "specific_days"
                      ? ("months" as PmIntervalUnit)
                      : null,
            specificDays: mode === "specific_days" ? specificDays : null,
            maxDaysPerCycle: mode === "specific_days" ? maxCycleLimit : null,
            clampToMonthEnd: mode === "specific_days" ? clampToMonthEnd : true,
            usageEvery: mode === "usage" ? Number(usageEvery) || 1000 : null,
            meterUnit: mode === "usage" ? meterUnit : null,
            meterBaseline: mode === "usage" ? Number(meterBaseline) || 0 : null,
            meterPerDay: mode === "usage" && Number(meterPerDay) > 0 ? Number(meterPerDay) : null,
            defaultTechId: techObj?.userId ?? null,
            defaultTechName: techName || null,
            estMinutes: Math.max(5, Number(estMinutes) || 60),
            lateBasis: mode === "usage" ? "shift" : lateBasis,
            checklists: cleanedChecklists,
            plannedParts,
            notes: notes.trim(),
            effFrom: effectiveStartYmd,
            reason: reason.trim() || "Initial registration",
        };

        setSaving(true);
        try {
            if (isRevise && revisingReg) {
                const updated = await onRevise(revisingReg.id, {
                    action: "revise",
                    ...shared,
                });
                toast.success(`${updated.regCode} (Rev ${updated.revNo}) created`);
            } else {
                const created = await onCreate({
                    assetId: aid,
                    ...shared,
                });
                toast.success(`${created.regCode} registered — schedule generated`);
            }
            onClose();
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Failed to save PM registration.");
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
            <form
                noValidate
                onSubmit={(e) => void handleSubmit(e)}
                className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-background shadow-2xl"
            >
                <div className="flex items-center justify-between border-b px-5 py-4">
                    <div>
                        <h2 className="text-base font-semibold">
                            {isRevise
                                ? `Change PM Registration (${revisingReg?.regCode} → Rev ${(revisingReg?.revNo ?? 1) + 1})`
                                : "Register Preventive Maintenance"}
                        </h2>
                        <p className="text-xs text-muted-foreground">
                            {isRevise
                                ? "Creates a new revision effective on the chosen date; the current revision is preserved as Superseded."
                                : "Schedules ~12 months ahead from the start date."}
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

                <div className="flex-1 space-y-5 overflow-y-auto p-5">
                    {errorMsg && (
                        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                            {errorMsg}
                        </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Machine <span className="text-red-500">*</span>
                            </label>
                            <div
                                className={
                                    fieldErrors.assetId ? "rounded-md ring-1 ring-red-500" : ""
                                }
                            >
                                <SearchableCombobox
                                    options={machineOptions}
                                    value={assetId}
                                    onChange={(v) => {
                                        setAssetId(v);
                                        clearFieldError("assetId");
                                    }}
                                    disabled={isRevise}
                                    placeholder="Select machine..."
                                    searchPlaceholder="Search machine..."
                                />
                            </div>
                            {fieldErrors.assetId && (
                                <p className="mt-1 text-[11px] font-medium text-red-600">
                                    {fieldErrors.assetId}
                                </p>
                            )}
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Maintenance task <span className="text-red-500">*</span>
                            </label>
                            <input
                                value={title}
                                onChange={(e) => {
                                    setTitle(e.target.value);
                                    clearFieldError("title");
                                }}
                                placeholder="e.g. Hydraulic oil & filter check"
                                className={`w-full rounded-md border bg-background px-3 py-2 text-sm outline-none ${
                                    fieldErrors.title
                                        ? "border-red-500 ring-1 ring-red-200"
                                        : "border-input"
                                }`}
                            />
                            {fieldErrors.title && (
                                <p className="mt-1 text-[11px] font-medium text-red-600">
                                    {fieldErrors.title}
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Frequency */}
                    <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold uppercase text-muted-foreground">
                                How often
                            </span>
                            {(
                                [
                                    ["interval", "Interval"],
                                    ["count", "Times per period"],
                                    ["usage", "Counter-based"],
                                    ["specific_days", "Specific days"],
                                ] as Array<[PmFrequencyMode, string]>
                            ).map(([m, label]) => (
                                <button
                                    key={m}
                                    type="button"
                                    onClick={() => setMode(m)}
                                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                                        mode === m
                                            ? "bg-foreground text-background"
                                            : "bg-background border border-input text-muted-foreground"
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        {mode === "interval" && (
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                                <span>Every</span>
                                <input
                                    type="number"
                                    min={1}
                                    value={everyN}
                                    onChange={(e) => setEveryN(e.target.value)}
                                    className="w-20 rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-sm"
                                />
                                <SearchableCombobox
                                    size="sm"
                                    className="w-32"
                                    value={intervalUnit}
                                    onChange={(v) => {
                                        if (v) setIntervalUnit(v as PmIntervalUnit);
                                    }}
                                    searchPlaceholder="Unit..."
                                    options={[
                                        { value: "days", label: "days" },
                                        { value: "weeks", label: "weeks" },
                                        { value: "months", label: "months" },
                                        { value: "years", label: "years" },
                                    ]}
                                />
                            </div>
                        )}

                        {mode === "count" && (
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                                <input
                                    type="number"
                                    min={1}
                                    value={timesPerPeriod}
                                    onChange={(e) => setTimesPerPeriod(e.target.value)}
                                    className="w-20 rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-sm"
                                />
                                <span>times per</span>
                                <SearchableCombobox
                                    size="sm"
                                    className="w-32"
                                    value={periodUnit}
                                    onChange={(v) => {
                                        if (v) setPeriodUnit(v as PmPeriodUnit);
                                    }}
                                    searchPlaceholder="Period..."
                                    options={[
                                        { value: "week", label: "week" },
                                        { value: "month", label: "month" },
                                        { value: "year", label: "year" },
                                    ]}
                                />
                            </div>
                        )}

                        {mode === "usage" && (
                            <div className="grid gap-2 sm:grid-cols-4">
                                <div>
                                    <label className="mb-1 block text-[11px] text-muted-foreground">
                                        Every
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        value={usageEvery}
                                        onChange={(e) => setUsageEvery(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-[11px] text-muted-foreground">
                                        Unit
                                    </label>
                                    <SearchableCombobox
                                        size="sm"
                                        value={meterUnit}
                                        onChange={(v) => {
                                            if (v) setMeterUnit(v);
                                        }}
                                        searchPlaceholder="Unit..."
                                        options={PM_METER_UNITS.map((u) => ({
                                            value: u,
                                            label: u,
                                        }))}
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-[11px] text-muted-foreground">
                                        Current reading
                                    </label>
                                    <input
                                        type="number"
                                        min={0}
                                        value={meterBaseline}
                                        onChange={(e) => setMeterBaseline(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-[11px] text-muted-foreground">
                                        Est. avg / day
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        value={meterPerDay}
                                        onChange={(e) => setMeterPerDay(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-sm"
                                    />
                                </div>
                            </div>
                        )}

                        {mode === "specific_days" && (
                            <div
                                className={`space-y-3 rounded-lg border bg-white p-3 ${
                                    fieldErrors.specificDays
                                        ? "border-red-500 ring-1 ring-red-200"
                                        : "border-slate-200"
                                }`}
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-slate-600">Every</span>
                                        <input
                                            type="number"
                                            min={1}
                                            value={everyN}
                                            onChange={(e) => setEveryN(e.target.value)}
                                            className="w-16 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                                        />
                                        <span className="text-slate-600">month(s)</span>
                                        <span className="mx-1 text-slate-300">|</span>
                                        <span className="text-slate-600">Max days per cycle</span>
                                        <input
                                            type="number"
                                            min={1}
                                            max={31}
                                            value={maxDaysPerCycle}
                                            onChange={(e) => handleMaxDaysChange(e.target.value)}
                                            className="w-16 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                                        />
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span
                                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                                specificDays.length === 0
                                                    ? "bg-rose-100 text-rose-700"
                                                    : limitReached
                                                      ? "border border-slate-300 bg-slate-100 text-slate-800"
                                                      : "bg-emerald-50 text-emerald-700"
                                            }`}
                                        >
                                            {specificDays.length} of {maxCycleLimit} days selected
                                        </span>
                                        {specificDays.length > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setSpecificDays([])}
                                                className="text-[11px] font-medium text-slate-500 underline hover:text-slate-800"
                                            >
                                                Clear
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="text-[11px] text-slate-500">
                                    {limitReached
                                        ? "Limit reached — deselect a day to swap"
                                        : `Select ${maxCycleLimit - specificDays.length} more day(s) or leave as is`}
                                </div>
                                {fieldErrors.specificDays && (
                                    <p className="text-[11px] font-medium text-red-600">
                                        {fieldErrors.specificDays}
                                    </p>
                                )}

                                {/* Calendar header */}
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm font-semibold text-slate-900">
                                            {calMonthLabel}
                                        </span>
                                        <span
                                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                                isCycleActiveMonth
                                                    ? "bg-emerald-100 text-emerald-800"
                                                    : "bg-slate-100 text-slate-500"
                                            }`}
                                        >
                                            {isCycleActiveMonth
                                                ? "Active cycle month"
                                                : "Skipped month"}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setCalMonthAnchor(
                                                    new Date(calYear, calMonth - 1, 1)
                                                )
                                            }
                                            className="rounded border border-slate-200 p-1 hover:bg-slate-50"
                                            aria-label="Previous month"
                                        >
                                            <ChevronLeft className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const now = new Date();
                                                setCalMonthAnchor(
                                                    new Date(now.getFullYear(), now.getMonth(), 1)
                                                );
                                            }}
                                            className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium hover:bg-slate-50"
                                        >
                                            Start
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setCalMonthAnchor(
                                                    new Date(calYear, calMonth + 1, 1)
                                                )
                                            }
                                            className="rounded border border-slate-200 p-1 hover:bg-slate-50"
                                            aria-label="Next month"
                                        >
                                            <ChevronRight className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                </div>

                                {/* Sun–Sat Calendar Grid */}
                                <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
                                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                                        (d) => (
                                            <div
                                                key={d}
                                                className="py-1 font-medium text-slate-400"
                                            >
                                                {d}
                                            </div>
                                        )
                                    )}
                                    {Array.from({ length: calTotalCells }).map((_, idx) => {
                                        const cellDate = new Date(
                                            calYear,
                                            calMonth,
                                            1 - calStartOffset + idx
                                        );
                                        const inMonth = cellDate.getMonth() === calMonth;
                                        const dayNum = cellDate.getDate();
                                        const selected = inMonth && specificDays.includes(dayNum);
                                        const disabled = !inMonth || (limitReached && !selected);
                                        return (
                                            <button
                                                key={idx}
                                                type="button"
                                                disabled={disabled}
                                                onClick={() => inMonth && toggleSpecificDay(dayNum)}
                                                className={`h-8 rounded-md font-mono text-xs transition ${
                                                    !inMonth
                                                        ? "cursor-default text-slate-300"
                                                        : selected
                                                          ? "bg-slate-900 font-semibold text-white"
                                                          : limitReached
                                                            ? "cursor-not-allowed bg-slate-50 text-slate-400 opacity-60"
                                                            : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                                }`}
                                            >
                                                {dayNum}
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Calendar Options */}
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs">
                                    <button
                                        type="button"
                                        disabled={limitReached && !specificDays.includes(31)}
                                        onClick={() => toggleSpecificDay(31)}
                                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                            specificDays.includes(31)
                                                ? "border-slate-900 bg-slate-900 text-white"
                                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                        }`}
                                    >
                                        Last day of month
                                    </button>
                                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600">
                                        <input
                                            type="checkbox"
                                            checked={clampToMonthEnd}
                                            onChange={(e) => setClampToMonthEnd(e.target.checked)}
                                        />
                                        Clamp to last day of month (e.g. Feb 28/29)
                                    </label>
                                </div>
                            </div>
                        )}

                        <div
                            className={`grid gap-3 pt-1 ${
                                mode === "specific_days" ? "sm:grid-cols-2" : "sm:grid-cols-3"
                            }`}
                        >
                            {mode !== "specific_days" && (
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        {isRevise ? "Effective date" : "First due date"} *
                                    </label>
                                    <input
                                        type="date"
                                        value={effFrom}
                                        onChange={(e) => {
                                            setEffFrom(e.target.value);
                                            clearFieldError("effFrom");
                                        }}
                                        className={`w-full rounded-md border bg-background px-2.5 py-1.5 text-sm outline-none ${
                                            fieldErrors.effFrom
                                                ? "border-red-500 ring-1 ring-red-200"
                                                : "border-input"
                                        }`}
                                    />
                                    {fieldErrors.effFrom && (
                                        <p className="mt-1 text-[11px] font-medium text-red-600">
                                            {fieldErrors.effFrom}
                                        </p>
                                    )}
                                </div>
                            )}
                            <div>
                                <label className="mb-1 block text-xs font-semibold">
                                    Default technician
                                </label>
                                <SearchableCombobox
                                    options={technicianOptions}
                                    value={techName}
                                    onChange={setTechName}
                                    placeholder="Unassigned"
                                    searchPlaceholder="Search technician..."
                                    clearable
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-semibold">
                                    Est. duration (min) *
                                </label>
                                <input
                                    type="number"
                                    min={5}
                                    value={estMinutes}
                                    onChange={(e) => {
                                        setEstMinutes(e.target.value);
                                        clearFieldError("estMinutes");
                                    }}
                                    className={`w-full rounded-md border bg-background px-2.5 py-1.5 font-mono text-sm outline-none ${
                                        fieldErrors.estMinutes
                                            ? "border-red-500 ring-1 ring-red-200"
                                            : "border-input"
                                    }`}
                                />
                                {fieldErrors.estMinutes && (
                                    <p className="mt-1 text-[11px] font-medium text-red-600">
                                        {fieldErrors.estMinutes}
                                    </p>
                                )}
                            </div>
                        </div>

                        {mode !== "usage" && (
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                                <span className="font-semibold text-muted-foreground">
                                    If done late:
                                </span>
                                <label className="inline-flex items-center gap-1.5">
                                    <input
                                        type="radio"
                                        checked={lateBasis === "fixed"}
                                        onChange={() => setLateBasis("fixed")}
                                    />
                                    Keep planned dates (fixed calendar)
                                </label>
                                <label className="inline-flex items-center gap-1.5">
                                    <input
                                        type="radio"
                                        checked={lateBasis === "shift"}
                                        onChange={() => setLateBasis("shift")}
                                    />
                                    Shift next dates from completion
                                </label>
                            </div>
                        )}

                        {previewDates.length > 0 && (
                            <div className="rounded-md border bg-background p-2.5 text-xs">
                                <div className="mb-1 font-medium text-muted-foreground">
                                    Preview ({previewDates.length} scheduled in next 12 months):
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {(previewExpanded
                                        ? previewDates
                                        : previewDates.slice(0, 8)
                                    ).map((d) => {
                                        const hol = findHolidayOnDate(d, holidays);
                                        return (
                                            <span
                                                key={d}
                                                className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-[11px]"
                                            >
                                                {d}
                                                {hol && (
                                                    <span title={hol.name} className="text-rose-700">
                                                        🎌
                                                    </span>
                                                )}
                                            </span>
                                        );
                                    })}
                                    {previewDates.length > 8 && (
                                        <button
                                            type="button"
                                            onClick={() => setPreviewExpanded((v) => !v)}
                                            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 underline hover:text-slate-900"
                                        >
                                            {previewExpanded
                                                ? "Show less"
                                                : `+${previewDates.length - 8} more`}
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Checklists builder */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                                Checklists *
                            </h3>
                            <button
                                type="button"
                                onClick={() =>
                                    setChecklists((prev) => [...prev, { name: "", items: [""] }])
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-input px-2.5 py-1 text-xs font-medium hover:bg-muted"
                            >
                                <Plus className="h-3.5 w-3.5" />
                                Add checklist
                            </button>
                        </div>

                        {checklists.map((group, gIdx) => (
                            <div key={gIdx} className="space-y-2 rounded-lg border p-3">
                                <div className="flex items-center gap-2">
                                    <input
                                        value={group.name}
                                        onChange={(e) =>
                                            setChecklists((prev) =>
                                                prev.map((g, i) =>
                                                    i === gIdx ? { ...g, name: e.target.value } : g
                                                )
                                            )
                                        }
                                        placeholder={
                                            checklists.length > 1
                                                ? "Checklist name (e.g. Mechanical, Safety) *"
                                                : "Checklist name (default: General)"
                                        }
                                        className="flex-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-semibold"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (checklists.length === 1) {
                                                setChecklists([{ name: "General", items: [""] }]);
                                            } else {
                                                setChecklists((prev) =>
                                                    prev.filter((_, i) => i !== gIdx)
                                                );
                                            }
                                        }}
                                        className="rounded px-2 py-1 text-xs text-muted-foreground hover:bg-red-50 hover:text-red-600"
                                    >
                                        Remove
                                    </button>
                                </div>
                                <div className="space-y-1.5">
                                    {group.items.map((item, iIdx) => (
                                        <div key={iIdx} className="flex items-center gap-2">
                                            <span className="w-5 text-right font-mono text-[11px] text-muted-foreground">
                                                {iIdx + 1}.
                                            </span>
                                            <input
                                                value={item}
                                                onChange={(e) =>
                                                    setChecklists((prev) =>
                                                        prev.map((g, gi) =>
                                                            gi === gIdx
                                                                ? {
                                                                      ...g,
                                                                      items: g.items.map((x, ii) =>
                                                                          ii === iIdx
                                                                              ? e.target.value
                                                                              : x
                                                                      ),
                                                                  }
                                                                : g
                                                        )
                                                    )
                                                }
                                                placeholder="Check item..."
                                                className="flex-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                                            />
                                            {group.items.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setChecklists((prev) =>
                                                            prev.map((g, gi) =>
                                                                gi === gIdx
                                                                    ? {
                                                                          ...g,
                                                                          items: g.items.filter(
                                                                              (_, ii) => ii !== iIdx
                                                                          ),
                                                                      }
                                                                    : g
                                                            )
                                                        )
                                                    }
                                                    className="rounded p-1 text-muted-foreground hover:text-red-600"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setChecklists((prev) =>
                                            prev.map((g, gi) =>
                                                gi === gIdx ? { ...g, items: [...g.items, ""] } : g
                                            )
                                        )
                                    }
                                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    Add check
                                </button>
                            </div>
                        ))}
                    </div>

                    {/* Planned spare parts */}
                    <div className="space-y-2">
                        <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                            Planned spare parts (optional)
                        </h3>
                        {plannedParts.length > 0 && (
                            <div className="divide-y rounded-md border">
                                {plannedParts.map((pp) => {
                                    const p = parts.find((x) => x.id === pp.partId);
                                    return (
                                        <div
                                            key={pp.partId}
                                            className="flex items-center justify-between px-3 py-1.5 text-xs"
                                        >
                                            <span>
                                                <span className="font-mono text-muted-foreground">
                                                    {p?.itemCode ?? `#${pp.partId}`}
                                                </span>{" "}
                                                {p?.name ?? `Part #${pp.partId}`}
                                            </span>
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono">
                                                    {pp.qty} {p?.unit ?? "pcs"}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setPlannedParts((prev) =>
                                                            prev.filter(
                                                                (x) => x.partId !== pp.partId
                                                            )
                                                        )
                                                    }
                                                    className="rounded p-1 text-muted-foreground hover:text-red-600"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <div className="flex-1">
                                <SearchableCombobox
                                    options={partOptions}
                                    value={pickPartId}
                                    onChange={setPickPartId}
                                    placeholder="Add planned spare part..."
                                    clearable
                                />
                            </div>
                            <div className="flex gap-2">
                                <input
                                    type="number"
                                    min={1}
                                    value={pickQty}
                                    onChange={(e) => setPickQty(e.target.value)}
                                    className="w-20 rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-sm"
                                />
                                <button
                                    type="button"
                                    onClick={() => {
                                        const pid = Number(pickPartId);
                                        const q = Math.floor(Number(pickQty));
                                        if (!pid || q <= 0) return;
                                        setPlannedParts((prev) => {
                                            const exists = prev.find((x) => x.partId === pid);
                                            if (exists) {
                                                return prev.map((x) =>
                                                    x.partId === pid ? { ...x, qty: x.qty + q } : x
                                                );
                                            }
                                            return [...prev, { partId: pid, qty: q }];
                                        });
                                        setPickPartId("");
                                        setPickQty("1");
                                    }}
                                    className="rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-muted"
                                >
                                    Add
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-semibold">Notes</label>
                            <textarea
                                rows={2}
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="Safety lockout instructions, special tools..."
                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                {isRevise ? "Reason for change *" : "Registration remark"}
                            </label>
                            <textarea
                                rows={2}
                                value={reason}
                                onChange={(e) => {
                                    setReason(e.target.value);
                                    clearFieldError("reason");
                                }}
                                placeholder={
                                    isRevise
                                        ? "Why is this PM plan being revised?"
                                        : "e.g. Per manufacturer maintenance manual"
                                }
                                className={`w-full rounded-md border bg-background px-3 py-2 text-xs outline-none ${
                                    fieldErrors.reason
                                        ? "border-red-500 ring-1 ring-red-200"
                                        : "border-input"
                                }`}
                            />
                            {fieldErrors.reason && (
                                <p className="mt-1 text-[11px] font-medium text-red-600">
                                    {fieldErrors.reason}
                                </p>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-muted"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-background disabled:opacity-50"
                    >
                        {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                        {isRevise ? "Save new revision" : "Register PM"}
                    </button>
                </div>
            </form>
        </div>
    );
}
