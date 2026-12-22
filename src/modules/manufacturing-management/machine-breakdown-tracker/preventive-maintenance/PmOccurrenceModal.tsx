"use client";

import React, { useMemo, useState } from "react";
import { Loader2, Play, X } from "lucide-react";
import { toast } from "sonner";
import {
    SearchableCombobox,
    type ComboboxOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/SearchableCombobox";
import { PM_OCC_STATUS_META } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.constants";
import type {
    MachineItem,
    TechnicianOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type { SparePartsSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import type {
    PmHoliday,
    PmOccurrence,
    PmRegistration,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import type { PmOccurrencePatchInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import {
    formatPeso,
    formatStamp,
    mediaFileUrl,
    stationLabel,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";
import {
    findHolidayOnDate,
    formatDueRelative,
    formatPmFrequency,
    getPmOccurrenceStatus,
    isPmCompletedOnTime,
    pmDaysLate,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";
import { availableForTechnician } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";

interface PmOccurrenceModalProps {
    occurrence: PmOccurrence;
    registration: PmRegistration | undefined;
    machine: MachineItem | undefined;
    technicians: TechnicianOption[];
    spareParts: SparePartsSnapshot;
    holidays: PmHoliday[];
    nowMs: number;
    onClose: () => void;
    onOpenComplete: () => void;
    onPatchOccurrence: (
        occId: number,
        input: PmOccurrencePatchInput
    ) => Promise<{ occurrence: PmOccurrence; followUpTicketNo: string | null }>;
    onViewTicket: (ticketId: number) => void;
}

function formatDueShort(ymd: string): string {
    const parts = ymd.split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

function formatDueLong(ymd: string): string {
    const parts = ymd.split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatEstHours(minutes: number): string {
    if (minutes >= 60) {
        const hrs = minutes / 60;
        return `${Number.isInteger(hrs) ? hrs.toFixed(1) : hrs.toFixed(1)} h`;
    }
    return `${minutes} min`;
}

export function PmOccurrenceModal({
    occurrence,
    registration,
    machine,
    technicians,
    spareParts,
    holidays,
    nowMs,
    onClose,
    onOpenComplete,
    onPatchOccurrence,
    onViewTicket,
}: PmOccurrenceModalProps) {
    const [showSkipForm, setShowSkipForm] = useState(false);
    const [newDate, setNewDate] = useState(occurrence.dueDate);
    const [moveReason, setMoveReason] = useState("");
    const [skipReason, setSkipReason] = useState("");
    const [techName, setTechName] = useState(occurrence.assignedTechName ?? "");
    const [saving, setSaving] = useState(false);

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

    const displayStatus = getPmOccurrenceStatus(occurrence, nowMs);
    const statusMeta = PM_OCC_STATUS_META[displayStatus];
    const holiday = findHolidayOnDate(occurrence.dueDate, holidays);
    const onTime = isPmCompletedOnTime(occurrence);
    const daysLate = pmDaysLate(occurrence);

    const handleStart = async () => {
        setSaving(true);
        try {
            await onPatchOccurrence(occurrence.id, { action: "start" });
            toast.success(`${occurrence.occCode} started — machine set to Planned PM`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to start PM.");
        } finally {
            setSaving(false);
        }
    };

    const handleSaveChanges = async (e: React.FormEvent) => {
        e.preventDefault();
        const techChanged = (techName || null) !== (occurrence.assignedTechName || null);
        const dateChanged = newDate !== occurrence.dueDate;
        if (!techChanged && !dateChanged) {
            toast.info("No changes to save.");
            return;
        }
        if (dateChanged && !moveReason.trim()) {
            toast.error("Please provide a reason when moving the due date.");
            return;
        }
        setSaving(true);
        try {
            if (techChanged) {
                const t = technicians.find((x) => x.name === techName);
                await onPatchOccurrence(occurrence.id, {
                    action: "reassign",
                    techId: t?.userId ?? null,
                    techName: techName || null,
                });
            }
            if (dateChanged) {
                await onPatchOccurrence(occurrence.id, {
                    action: "move",
                    newDueDate: newDate,
                    reason: moveReason.trim(),
                });
                setMoveReason("");
            }
            toast.success(`${occurrence.occCode} updated`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to save changes.");
        } finally {
            setSaving(false);
        }
    };

    const handleSkipSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!skipReason.trim()) return;
        setSaving(true);
        try {
            await onPatchOccurrence(occurrence.id, {
                action: "skip",
                reason: skipReason.trim(),
            });
            toast.info(`${occurrence.occCode} skipped`);
            setShowSkipForm(false);
            setSkipReason("");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to skip PM.");
        } finally {
            setSaving(false);
        }
    };

    const totalChecklistItems = registration
        ? registration.checklists.reduce((s, g) => s + g.items.length, 0)
        : 0;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
                <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs text-slate-500">
                                {occurrence.occCode}
                            </span>
                            <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                            >
                                {statusMeta.label}
                            </span>
                            {holiday && (
                                <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] text-rose-700">
                                    🎌 {holiday.name}
                                </span>
                            )}
                            {onTime === true && (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
                                    On time
                                </span>
                            )}
                            {onTime === false && (
                                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                                    {daysLate} day{daysLate === 1 ? "" : "s"} late
                                </span>
                            )}
                        </div>
                        <h2 className="mt-1 truncate text-base font-semibold text-slate-900">
                            {registration?.title ?? "Preventive Maintenance"}
                        </h2>
                        <p className="text-xs text-slate-500">
                            {machine
                                ? `${machine.name} · ${machine.classification} · ${stationLabel(machine)}`
                                : `Asset #${occurrence.assetId}`}
                        </p>
                    </div>
                    <div className="flex shrink-0 items-start gap-3">
                        <div className="text-right">
                            <div className="text-[11px] text-slate-400">Due</div>
                            <div className="text-sm font-semibold text-slate-900">
                                {formatDueShort(occurrence.dueDate)}
                            </div>
                            <div
                                className={`text-[11px] ${
                                    displayStatus === "overdue"
                                        ? "font-medium text-rose-600"
                                        : "text-slate-500"
                                }`}
                            >
                                {formatDueRelative(occurrence.dueDate, nowMs)}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                </div>

                <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-sm">
                    {registration && (
                        <div className="text-xs text-slate-500">
                            From registration{" "}
                            <span className="font-mono font-medium text-slate-700 underline decoration-dotted">
                                {registration.regCode}
                            </span>{" "}
                            (rev {registration.revNo})
                        </div>
                    )}

                    {/* Inline Edit Card for planned / in-progress */}
                    {(occurrence.status === "planned" || occurrence.status === "inprogress") && (
                        <form
                            onSubmit={(e) => void handleSaveChanges(e)}
                            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
                        >
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-700">
                                        Technician
                                    </label>
                                    <SearchableCombobox
                                        size="sm"
                                        options={technicianOptions}
                                        value={techName}
                                        onChange={setTechName}
                                        placeholder="Unassigned"
                                        searchPlaceholder="Search technician..."
                                        clearable
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-700">
                                        Due date
                                    </label>
                                    <input
                                        type="date"
                                        value={newDate}
                                        disabled={occurrence.status === "inprogress"}
                                        onChange={(e) => setNewDate(e.target.value)}
                                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-slate-300 disabled:bg-slate-50 disabled:text-slate-400"
                                    />
                                </div>
                            </div>
                            {occurrence.status === "planned" && (
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-700">
                                        Reason (needed when moving the date)
                                    </label>
                                    <input
                                        value={moveReason}
                                        onChange={(e) => setMoveReason(e.target.value)}
                                        placeholder="e.g. Production run until Friday"
                                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-slate-300"
                                    />
                                </div>
                            )}
                            <div className="flex justify-end">
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
                                >
                                    {saving ? "Saving..." : "Save changes"}
                                </button>
                            </div>
                        </form>
                    )}

                    {/* 6-Cell Info Grid */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        <div className="rounded-lg bg-slate-50 p-3">
                            <div className="text-[11px] text-slate-400">Machine</div>
                            <div className="mt-0.5 text-xs font-semibold text-slate-900">
                                {machine?.name ?? `Asset #${occurrence.assetId}`}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                                {machine
                                    ? `${machine.departmentName} · ${machine.classification}`
                                    : ""}
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-3">
                            <div className="text-[11px] text-slate-400">Department / station</div>
                            <div className="mt-0.5 text-xs font-semibold text-slate-900">
                                {machine?.departmentName || "—"}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                                {machine ? stationLabel(machine) : "—"}
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-3">
                            <div className="text-[11px] text-slate-400">Frequency</div>
                            <div className="mt-0.5 text-xs font-semibold text-slate-900">
                                {registration ? formatPmFrequency(registration) : "—"}
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-3">
                            <div className="text-[11px] text-slate-400">Estimated time</div>
                            <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
                                {formatEstHours(registration?.estMinutes ?? 60)}
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-3">
                            <div className="text-[11px] text-slate-400">Assigned technician</div>
                            <div className="mt-0.5 truncate text-xs font-semibold text-slate-900">
                                {occurrence.assignedTechName || "Unassigned"}
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-3">
                            <div className="text-[11px] text-slate-400">Due</div>
                            <div className="mt-0.5 text-xs font-semibold text-slate-900">
                                {formatDueLong(occurrence.dueDate)}
                            </div>
                        </div>
                    </div>

                    {/* Inline skip form */}
                    {showSkipForm && (
                        <form
                            onSubmit={(e) => void handleSkipSubmit(e)}
                            className="space-y-2 rounded-lg border border-rose-200 bg-rose-50/50 p-3 text-xs"
                        >
                            <div className="font-semibold text-rose-900">
                                Skip this PM occurrence
                            </div>
                            <input
                                required
                                value={skipReason}
                                onChange={(e) => setSkipReason(e.target.value)}
                                placeholder="Reason (required)..."
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowSkipForm(false)}
                                    className="rounded border border-slate-200 bg-white px-3 py-1 text-slate-700"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="rounded bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
                                >
                                    Confirm skip
                                </button>
                            </div>
                        </form>
                    )}

                    {/* Completed PM view */}
                    {occurrence.status === "done" && (
                        <>
                            <div className="rounded-lg border bg-emerald-50/40 p-3 text-xs">
                                Completed by <b>{occurrence.completedByName || "Technician"}</b> ·{" "}
                                {occurrence.completedAt
                                    ? formatStamp(occurrence.completedAt, nowMs)
                                    : ""}
                                {occurrence.completionMeter !== null && (
                                    <>
                                        {" "}
                                        · Counter:{" "}
                                        <span className="font-mono font-semibold">
                                            {occurrence.completionMeter.toLocaleString()}{" "}
                                            {registration?.meterUnit ?? ""}
                                        </span>
                                    </>
                                )}
                                {occurrence.followUpTicketId && (
                                    <div className="mt-1.5">
                                        Follow-up ticket:{" "}
                                        <button
                                            type="button"
                                            onClick={() =>
                                                onViewTicket(occurrence.followUpTicketId!)
                                            }
                                            className="font-mono font-semibold underline"
                                        >
                                            View ticket #{occurrence.followUpTicketId}
                                        </button>
                                    </div>
                                )}
                            </div>

                            <section className="space-y-2">
                                <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                                    Checklist results ({occurrence.checklistResults.length})
                                </h3>
                                <div className="divide-y rounded-lg border">
                                    {occurrence.checklistResults.map((c, idx) => (
                                        <div
                                            key={idx}
                                            className="flex items-start justify-between gap-3 px-3 py-2 text-xs"
                                        >
                                            <div>
                                                <span className="font-medium text-muted-foreground">
                                                    [{c.checklist}]
                                                </span>{" "}
                                                <span>{c.item}</span>
                                                {c.extra && (
                                                    <span className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] text-sky-700">
                                                        added during PM
                                                    </span>
                                                )}
                                                {c.note && (
                                                    <div className="mt-0.5 text-red-700">
                                                        Note: {c.note}
                                                    </div>
                                                )}
                                            </div>
                                            <span
                                                className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                                    c.ok
                                                        ? "bg-emerald-100 text-emerald-800"
                                                        : "bg-red-100 text-red-700"
                                                }`}
                                            >
                                                {c.ok ? "OK" : "Issue"}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </section>

                            {occurrence.partsUsed.length > 0 && (
                                <section className="space-y-1.5">
                                    <div className="flex items-center justify-between text-xs font-semibold uppercase text-muted-foreground">
                                        <span>Spare parts used</span>
                                        <span className="font-mono text-foreground">
                                            {formatPeso(
                                                occurrence.partsUsed.reduce(
                                                    (s, p) => s + p.qty * p.unitCost,
                                                    0
                                                )
                                            )}
                                        </span>
                                    </div>
                                    <div className="divide-y rounded-lg border text-xs">
                                        {occurrence.partsUsed.map((p) => (
                                            <div
                                                key={p.partId}
                                                className="flex justify-between px-3 py-1.5"
                                            >
                                                <span>
                                                    <span className="font-mono text-muted-foreground">
                                                        {p.itemCode}
                                                    </span>{" "}
                                                    {p.partName}
                                                </span>
                                                <span className="font-mono">
                                                    {p.qty} {p.unit} ·{" "}
                                                    {formatPeso(p.qty * p.unitCost)}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </section>
                            )}

                            {occurrence.remark && (
                                <div className="rounded-lg border bg-muted/30 p-3 text-xs">
                                    <b>Remarks:</b> {occurrence.remark}
                                </div>
                            )}

                            {occurrence.media.length > 0 && (
                                <div className="grid grid-cols-5 gap-2">
                                    {occurrence.media.map((m, idx) => (
                                        <a
                                            key={`${m.directusFileId}-${idx}`}
                                            href={mediaFileUrl(m.directusFileId)}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="relative aspect-square overflow-hidden rounded bg-muted"
                                        >
                                            {m.mediaType === "video" ? (
                                                <div className="grid h-full w-full place-items-center bg-slate-900 text-white">
                                                    <Play className="h-5 w-5" />
                                                </div>
                                            ) : (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={mediaFileUrl(m.directusFileId)}
                                                    alt={m.fileName || "PM file"}
                                                    className="h-full w-full object-cover"
                                                />
                                            )}
                                        </a>
                                    ))}
                                </div>
                            )}
                        </>
                    )}

                    {/* Planned / In progress checklists & planned parts */}
                    {occurrence.status !== "done" && registration && (
                        <>
                            <section className="space-y-2">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                    Checklist ({totalChecklistItems})
                                </h3>
                                <div className="space-y-2 text-[13px] text-slate-700">
                                    {registration.checklists.map((g, gi) => (
                                        <div key={gi}>
                                            {registration.checklists.length > 1 && (
                                                <div className="mb-1 font-semibold text-slate-800">
                                                    {g.name}
                                                </div>
                                            )}
                                            <ol className="list-inside list-decimal space-y-1">
                                                {g.items.map((it, ii) => (
                                                    <li key={ii}>{it}</li>
                                                ))}
                                            </ol>
                                        </div>
                                    ))}
                                </div>
                            </section>

                            {registration.plannedParts.length > 0 && (
                                <section className="space-y-1.5">
                                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                        Planned spare parts
                                    </h3>
                                    <table className="w-full text-left text-xs">
                                        <thead className="border-b border-slate-200 text-[11px] text-slate-400">
                                            <tr>
                                                <th className="py-1.5 font-medium">Part</th>
                                                <th className="py-1.5 text-right font-medium">
                                                    Qty
                                                </th>
                                                <th className="py-1.5 text-right font-medium">
                                                    Unit cost
                                                </th>
                                                <th className="py-1.5 text-right font-medium">
                                                    Amount
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {registration.plannedParts.map((pp) => {
                                                const p = spareParts.parts.find(
                                                    (x) => x.id === pp.partId
                                                );
                                                const avail = p
                                                    ? availableForTechnician(
                                                          p,
                                                          occurrence.assignedTechName,
                                                          spareParts.custody
                                                      )
                                                    : 0;
                                                const short = p ? avail < pp.qty : false;
                                                const unitCost = p?.unitCost ?? 0;
                                                return (
                                                    <tr key={pp.partId}>
                                                        <td className="py-2 text-slate-800">
                                                            <span className="mr-1.5 font-mono text-[11px] text-slate-400">
                                                                {p?.itemCode ?? `#${pp.partId}`}
                                                            </span>
                                                            <span className="font-medium">
                                                                {p?.name ?? `Part #${pp.partId}`}
                                                            </span>
                                                            {short && (
                                                                <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                                                    Shortage (avail {avail})
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="py-2 text-right font-mono text-slate-700">
                                                            {pp.qty} {p?.unit ?? "pc"}
                                                        </td>
                                                        <td className="py-2 text-right font-mono text-slate-600">
                                                            {formatPeso(unitCost)}
                                                        </td>
                                                        <td className="py-2 text-right font-mono font-medium text-slate-900">
                                                            {formatPeso(pp.qty * unitCost)}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </section>
                            )}
                        </>
                    )}

                    {registration?.notes && (
                        <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                            <b>Registration notes:</b> {registration.notes}
                        </div>
                    )}

                    {/* Audit log */}
                    {occurrence.logs.length > 0 && (
                        <section>
                            <h3 className="mb-1.5 text-xs font-semibold uppercase text-muted-foreground">
                                Activity log
                            </h3>
                            <ul className="space-y-1 border-l-2 border-border pl-3 text-xs text-muted-foreground">
                                {[...occurrence.logs].reverse().map((l, i) => (
                                    <li key={i}>
                                        <span className="mr-2 font-mono">
                                            {formatStamp(l.at, nowMs)}
                                        </span>
                                        {l.message}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </div>

                {/* Footer actions */}
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-6 py-3.5">
                    {occurrence.status === "planned" && (
                        <>
                            <button
                                type="button"
                                onClick={() => setShowSkipForm((v) => !v)}
                                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                            >
                                Skip...
                            </button>
                            <div className="ml-auto flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void handleStart()}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
                                >
                                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    Start PM
                                </button>
                                <button
                                    type="button"
                                    onClick={onOpenComplete}
                                    className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                                >
                                    Record completion
                                </button>
                            </div>
                        </>
                    )}

                    {occurrence.status === "inprogress" && (
                        <button
                            type="button"
                            onClick={onOpenComplete}
                            className="ml-auto rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                        >
                            Record completion
                        </button>
                    )}

                    {(occurrence.status === "done" || occurrence.status === "skipped") && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="ml-auto rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                        >
                            Close
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
