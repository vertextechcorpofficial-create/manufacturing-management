"use client";

import React, { useMemo, useState } from "react";
import { Loader2, Plus, Trash2, X } from "lucide-react";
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

    const previewDates = useMemo(() => {
        if (!effFrom) return [];
        const until = addDaysYmdLocal(effFrom, 366);
        return generateScheduleDates(
            {
                mode,
                timesPerPeriod: Number(timesPerPeriod) || 1,
                periodUnit,
                everyN: Number(everyN) || 1,
                intervalUnit,
                usageEvery: Number(usageEvery) || 1000,
                meterPerDay: Number(meterPerDay) || null,
            },
            effFrom,
            until
        );
    }, [mode, timesPerPeriod, periodUnit, everyN, intervalUnit, usageEvery, meterPerDay, effFrom]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg(null);

        const aid = Number(assetId);
        if (!aid) {
            setErrorMsg("Select a machine.");
            return;
        }
        const cleanedChecklists = checklists
            .map((g) => ({
                name: g.name.trim(),
                items: g.items.map((x) => x.trim()).filter(Boolean),
            }))
            .filter((g) => g.items.length > 0 || checklists.length > 1);

        if (cleanedChecklists.length === 0 || cleanedChecklists.every((g) => g.items.length === 0)) {
            setErrorMsg("Add at least one checklist item.");
            return;
        }
        if (isRevise && reason.trim().length < 3) {
            setErrorMsg("Enter a reason for this revision.");
            return;
        }

        const techObj = technicians.find((t) => t.name === techName);
        const shared = {
            title: title.trim(),
            mode,
            timesPerPeriod: mode === "count" ? Number(timesPerPeriod) || 1 : null,
            periodUnit: mode === "count" ? periodUnit : null,
            everyN: mode === "interval" ? Number(everyN) || 1 : null,
            intervalUnit: mode === "interval" ? intervalUnit : null,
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
            effFrom,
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
                            <SearchableCombobox
                                options={machineOptions}
                                value={assetId}
                                onChange={setAssetId}
                                disabled={isRevise}
                                placeholder="Select machine..."
                                searchPlaceholder="Search machine..."
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Maintenance task <span className="text-red-500">*</span>
                            </label>
                            <input
                                required
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="e.g. Hydraulic oil & filter check"
                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                            />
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

                        <div className="grid gap-3 pt-1 sm:grid-cols-3">
                            <div>
                                <label className="mb-1 block text-xs font-semibold">
                                    {isRevise ? "Effective date" : "First due date"} *
                                </label>
                                <input
                                    type="date"
                                    required
                                    value={effFrom}
                                    onChange={(e) => setEffFrom(e.target.value)}
                                    className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm"
                                />
                            </div>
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
                                    required
                                    value={estMinutes}
                                    onChange={(e) => setEstMinutes(e.target.value)}
                                    className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-sm"
                                />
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
                                    {previewDates.slice(0, 8).map((d) => {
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
                                        <span className="text-muted-foreground">
                                            +{previewDates.length - 8} more
                                        </span>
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
                                required={isRevise}
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                placeholder={
                                    isRevise
                                        ? "Why is this PM plan being revised?"
                                        : "e.g. Per manufacturer maintenance manual"
                                }
                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                            />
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
