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
    const [inlineAction, setInlineAction] = useState<"none" | "move" | "reassign" | "skip">("none");
    const [newDate, setNewDate] = useState(occurrence.dueDate);
    const [reason, setReason] = useState("");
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

    const handleInlineSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            if (inlineAction === "move") {
                await onPatchOccurrence(occurrence.id, {
                    action: "move",
                    newDueDate: newDate,
                    reason: reason.trim(),
                });
                toast.success(`${occurrence.occCode} moved to ${newDate}`);
            } else if (inlineAction === "reassign") {
                const t = technicians.find((x) => x.name === techName);
                await onPatchOccurrence(occurrence.id, {
                    action: "reassign",
                    techId: t?.userId ?? null,
                    techName: techName || null,
                });
                toast.success(`${occurrence.occCode} reassigned`);
            } else if (inlineAction === "skip") {
                await onPatchOccurrence(occurrence.id, {
                    action: "skip",
                    reason: reason.trim(),
                });
                toast.info(`${occurrence.occCode} skipped`);
            }
            setInlineAction("none");
            setReason("");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Action failed.");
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
            <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-background shadow-2xl">
                <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs text-muted-foreground">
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
                        <h2 className="mt-1 truncate text-base font-semibold">
                            {machine?.name ?? `Asset #${occurrence.assetId}`} —{" "}
                            {registration?.title ?? "Preventive Maintenance"}
                        </h2>
                        <p className="text-xs text-muted-foreground">
                            {machine
                                ? `${machine.classification} · ${stationLabel(machine)} · ${machine.departmentName}`
                                : ""}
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

                <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
                    {/* Summary Grid */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div className="rounded-lg bg-muted/40 p-2.5">
                            <div className="text-[11px] text-muted-foreground">Due date</div>
                            <div className="font-mono text-xs font-semibold">
                                {occurrence.dueDate}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                                {occurrence.dueDate !== occurrence.origDueDate
                                    ? `orig ${occurrence.origDueDate}`
                                    : formatDueRelative(occurrence.dueDate, nowMs)}
                            </div>
                        </div>
                        <div className="rounded-lg bg-muted/40 p-2.5">
                            <div className="text-[11px] text-muted-foreground">Frequency</div>
                            <div className="text-xs font-semibold">
                                {registration ? formatPmFrequency(registration) : "—"}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                                Est. {registration?.estMinutes ?? 60} min
                            </div>
                        </div>
                        <div className="rounded-lg bg-muted/40 p-2.5">
                            <div className="text-[11px] text-muted-foreground">Technician</div>
                            <div className="truncate text-xs font-semibold">
                                {occurrence.assignedTechName || "Unassigned"}
                            </div>
                        </div>
                        <div className="rounded-lg bg-muted/40 p-2.5">
                            <div className="text-[11px] text-muted-foreground">
                                {occurrence.status === "done" ? "Actual time" : "Started"}
                            </div>
                            <div className="text-xs font-semibold">
                                {occurrence.status === "done"
                                    ? `${occurrence.actualMinutes ?? "—"} min`
                                    : occurrence.startedAt
                                      ? formatStamp(occurrence.startedAt, nowMs)
                                      : "Not started"}
                            </div>
                            {occurrence.startedByName && occurrence.status !== "done" && (
                                <div className="text-[10px] text-muted-foreground">
                                    by {occurrence.startedByName}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Inline action drawer (move / reassign / skip) */}
                    {inlineAction !== "none" && (
                        <form
                            onSubmit={(e) => void handleInlineSubmit(e)}
                            className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs"
                        >
                            <div className="font-semibold">
                                {inlineAction === "move"
                                    ? "Move PM due date"
                                    : inlineAction === "reassign"
                                      ? "Reassign technician"
                                      : "Skip this PM occurrence"}
                            </div>
                            {inlineAction === "move" && (
                                <input
                                    type="date"
                                    required
                                    value={newDate}
                                    onChange={(e) => setNewDate(e.target.value)}
                                    className="rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                                />
                            )}
                            {inlineAction === "reassign" && (
                                <SearchableCombobox
                                    options={technicianOptions}
                                    value={techName}
                                    onChange={setTechName}
                                    placeholder="Unassigned"
                                    searchPlaceholder="Search technician..."
                                    clearable
                                />
                            )}
                            {(inlineAction === "move" || inlineAction === "skip") && (
                                <input
                                    required
                                    value={reason}
                                    onChange={(e) => setReason(e.target.value)}
                                    placeholder="Reason (required)..."
                                    className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                                />
                            )}
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setInlineAction("none")}
                                    className="rounded border border-input bg-background px-3 py-1"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="rounded bg-foreground px-3 py-1 font-semibold text-background"
                                >
                                    Confirm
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
                                <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                                    Checklist
                                </h3>
                                <div className="space-y-2 rounded-lg border p-3 text-xs">
                                    {registration.checklists.map((g, gi) => (
                                        <div key={gi}>
                                            {registration.checklists.length > 1 && (
                                                <div className="mb-1 font-semibold">{g.name}</div>
                                            )}
                                            <ol className="list-inside list-decimal space-y-0.5 text-muted-foreground">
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
                                    <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                                        Planned spare parts
                                    </h3>
                                    <div className="divide-y rounded-lg border text-xs">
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
                                            return (
                                                <div
                                                    key={pp.partId}
                                                    className="flex items-center justify-between px-3 py-1.5"
                                                >
                                                    <span>
                                                        <span className="font-mono text-muted-foreground">
                                                            {p?.itemCode ?? `#${pp.partId}`}
                                                        </span>{" "}
                                                        {p?.name ?? `Part #${pp.partId}`}
                                                        {short && (
                                                            <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                                                                Shortage (avail {avail})
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="font-mono">
                                                        {pp.qty} {p?.unit ?? "pcs"} ·{" "}
                                                        {formatPeso(pp.qty * (p?.unitCost ?? 0))}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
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
                <div className="flex flex-wrap items-center gap-2 border-t px-5 py-3">
                    {occurrence.status === "planned" && (
                        <>
                            <button
                                type="button"
                                onClick={() => setInlineAction("move")}
                                className="rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-muted"
                            >
                                Move date
                            </button>
                            <button
                                type="button"
                                onClick={() => setInlineAction("reassign")}
                                className="rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-muted"
                            >
                                Reassign
                            </button>
                            <button
                                type="button"
                                onClick={() => setInlineAction("skip")}
                                className="rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                                Skip
                            </button>
                            <div className="ml-auto flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void handleStart()}
                                    className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-4 py-2 text-xs font-semibold text-background disabled:opacity-50"
                                >
                                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    Start PM
                                </button>
                                <button
                                    type="button"
                                    onClick={onOpenComplete}
                                    className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                                >
                                    Record completion
                                </button>
                            </div>
                        </>
                    )}

                    {occurrence.status === "inprogress" && (
                        <>
                            <button
                                type="button"
                                onClick={() => setInlineAction("reassign")}
                                className="rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-muted"
                            >
                                Reassign
                            </button>
                            <button
                                type="button"
                                onClick={onOpenComplete}
                                className="ml-auto rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                                Record completion
                            </button>
                        </>
                    )}

                    {(occurrence.status === "done" || occurrence.status === "skipped") && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="ml-auto rounded-md bg-foreground px-4 py-2 text-xs font-semibold text-background"
                        >
                            Close
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
