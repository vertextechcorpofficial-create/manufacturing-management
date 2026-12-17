"use client";

import React, { useMemo, useState } from "react";
import { History, Pencil, Plus, StopCircle } from "lucide-react";
import { toast } from "sonner";
import { PM_REG_STATUS_META } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.constants";
import type {
    MachineItem,
    TechnicianOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type {
    PmRegistration,
    PmRegistrationStatus,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import type { PmRegistrationPatchInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import { formatPmFrequency } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import {
    SearchableCombobox,
    type ComboboxOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/SearchableCombobox";

interface PmRegistrationTabProps {
    registrations: PmRegistration[];
    machines: MachineItem[];
    technicians: TechnicianOption[];
    onOpenRegister: (assetId?: number | null) => void;
    onOpenRevise: (reg: PmRegistration) => void;
    onOpenHistory: (seriesCode: string) => void;
    onEndRegistration: (regId: number, input: PmRegistrationPatchInput) => Promise<PmRegistration>;
}

export function PmRegistrationTab({
    registrations,
    machines,
    technicians,
    onOpenRegister,
    onOpenRevise,
    onOpenHistory,
    onEndRegistration,
}: PmRegistrationTabProps) {
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"" | PmRegistrationStatus>("active");
    const [clsFilter, setClsFilter] = useState("");
    const [techFilter, setTechFilter] = useState("");
    const [endingReg, setEndingReg] = useState<PmRegistration | null>(null);
    const [endDate, setEndDate] = useState(todayYmd());
    const [endReason, setEndReason] = useState("");
    const [savingEnd, setSavingEnd] = useState(false);

    const machineById = useMemo(
        () => new Map(machines.map((m) => [m.id, m])),
        [machines]
    );

    const activeAssetIds = useMemo(
        () => new Set(registrations.filter((r) => r.status === "active").map((r) => r.assetId)),
        [registrations]
    );
    const unregisteredMachines = useMemo(
        () => machines.filter((m) => !activeAssetIds.has(m.id)),
        [machines, activeAssetIds]
    );

    const classifications = useMemo(
        () => Array.from(new Set(machines.map((m) => m.classification).filter(Boolean))).sort(),
        [machines]
    );
    const technicianOptions = useMemo<ComboboxOption[]>(() => {
        const seen = new Set<string>();
        const opts: ComboboxOption[] = [];
        for (const t of technicians) {
            const key = t.name.trim().toLowerCase();
            if (!t.name.trim() || seen.has(key)) continue;
            seen.add(key);
            opts.push({ value: t.name, label: t.name, sub: t.position || undefined });
        }
        return opts;
    }, [technicians]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return registrations.filter((r) => {
            const m = machineById.get(r.assetId);
            if (statusFilter && r.status !== statusFilter) return false;
            if (clsFilter && (m?.classification ?? "") !== clsFilter) return false;
            if (techFilter && (r.defaultTechName ?? "") !== techFilter) return false;
            if (q) {
                const hay =
                    `${r.regCode} ${r.seriesCode} ${r.title} ${m?.name ?? ""} ${r.defaultTechName ?? ""}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [registrations, machineById, statusFilter, clsFilter, techFilter, search]);

    const handleConfirmEnd = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!endingReg) return;
        setSavingEnd(true);
        try {
            await onEndRegistration(endingReg.id, {
                action: "end",
                endDate,
                endReason: endReason.trim(),
            });
            toast.success(`${endingReg.regCode} ended`);
            setEndingReg(null);
            setEndReason("");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to end PM registration.");
        } finally {
            setSavingEnd(false);
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search registration, machine, task..."
                    className="w-56 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                />
                <SearchableCombobox
                    size="xs"
                    className="w-36"
                    value={statusFilter}
                    onChange={(v) => setStatusFilter(v as "" | PmRegistrationStatus)}
                    placeholder="All statuses"
                    searchPlaceholder="Search status..."
                    clearable
                    options={[
                        { value: "active", label: "Active" },
                        { value: "superseded", label: "Superseded" },
                        { value: "ended", label: "Ended" },
                    ]}
                />
                <SearchableCombobox
                    size="xs"
                    className="w-40"
                    value={clsFilter}
                    onChange={setClsFilter}
                    placeholder="All classifications"
                    searchPlaceholder="Search classification..."
                    clearable
                    options={classifications.map((c) => ({ value: c, label: c }))}
                />
                <SearchableCombobox
                    size="xs"
                    className="w-40"
                    value={techFilter}
                    onChange={setTechFilter}
                    placeholder="All technicians"
                    searchPlaceholder="Search technician..."
                    clearable
                    options={technicianOptions}
                />
                <button
                    type="button"
                    onClick={() => onOpenRegister(null)}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs font-semibold text-background"
                >
                    <Plus className="h-3.5 w-3.5" />
                    Register PM
                </button>
            </div>

            {endingReg && (
                <form
                    onSubmit={(e) => void handleConfirmEnd(e)}
                    className="flex flex-wrap items-end gap-2 rounded-xl border border-red-200 bg-red-50/50 p-3 text-xs"
                >
                    <div className="min-w-[200px] flex-1">
                        <div className="font-semibold text-red-900">
                            End {endingReg.regCode} — {endingReg.title}
                        </div>
                        <p className="text-[11px] text-red-700">
                            Planned PM dates after the end date will be removed.
                        </p>
                    </div>
                    <div>
                        <label className="mb-1 block text-[11px] font-medium">End date</label>
                        <input
                            type="date"
                            required
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className="rounded-md border border-input bg-background px-2 py-1 text-xs"
                        />
                    </div>
                    <div className="min-w-[220px] flex-1">
                        <label className="mb-1 block text-[11px] font-medium">Reason *</label>
                        <input
                            required
                            value={endReason}
                            onChange={(e) => setEndReason(e.target.value)}
                            placeholder="Why is this PM ending?"
                            className="w-full rounded-md border border-input bg-background px-2 py-1 text-xs"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={() => setEndingReg(null)}
                        className="rounded-md border border-input bg-background px-3 py-1.5"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={savingEnd}
                        className="rounded-md bg-red-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
                    >
                        Confirm end
                    </button>
                </form>
            )}

            {filtered.length === 0 ? (
                <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                    No PM registrations found. Click <b>Register PM</b> to create one.
                </div>
            ) : (
                <div className="overflow-x-auto rounded-xl border">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b bg-muted/40 text-[11px] uppercase text-muted-foreground">
                            <tr>
                                <th className="px-3 py-2.5">Code / Rev</th>
                                <th className="px-3 py-2.5">Machine</th>
                                <th className="px-3 py-2.5">Task</th>
                                <th className="px-3 py-2.5">Frequency</th>
                                <th className="px-3 py-2.5">Effective</th>
                                <th className="px-3 py-2.5">Status</th>
                                <th className="px-3 py-2.5 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {filtered.map((r) => {
                                const m = machineById.get(r.assetId);
                                const meta = PM_REG_STATUS_META[r.status];
                                return (
                                    <tr key={r.id} className="hover:bg-muted/30">
                                        <td className="whitespace-nowrap px-3 py-2.5">
                                            <div className="font-mono font-semibold">
                                                {r.regCode}
                                            </div>
                                            <div className="text-[11px] text-muted-foreground">
                                                {r.seriesCode} · Rev {r.revNo}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5">
                                            <div className="font-medium">
                                                {m?.name ?? `Asset #${r.assetId}`}
                                            </div>
                                            <div className="text-[11px] text-muted-foreground">
                                                {m?.classification} · {m?.departmentName}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5">
                                            <div className="font-medium">{r.title}</div>
                                            <div className="text-[11px] text-muted-foreground">
                                                {r.defaultTechName || "Unassigned"} · {r.estMinutes}{" "}
                                                min
                                            </div>
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                                            {formatPmFrequency(r)}
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
                                            {r.effFrom} → {r.effTo ?? "ongoing"}
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2.5">
                                            <span
                                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                                            >
                                                {meta.label}
                                            </span>
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                                            <div className="inline-flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenHistory(r.seriesCode)}
                                                    title="Revision history"
                                                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                                >
                                                    <History className="h-3.5 w-3.5" />
                                                </button>
                                                {r.status === "active" && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => onOpenRevise(r)}
                                                            title="Change registration (new revision)"
                                                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                                        >
                                                            <Pencil className="h-3.5 w-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEndingReg(r);
                                                                setEndDate(todayYmd());
                                                                setEndReason("");
                                                            }}
                                                            title="End registration"
                                                            className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-600"
                                                        >
                                                            <StopCircle className="h-3.5 w-3.5" />
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Unregistered machines callout */}
            {unregisteredMachines.length > 0 && (
                <div className="rounded-xl border bg-muted/20 p-4">
                    <div className="mb-2 text-xs font-semibold">
                        Machines with no active PM ({unregisteredMachines.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {unregisteredMachines.slice(0, 20).map((m) => (
                            <button
                                key={m.id}
                                type="button"
                                onClick={() => onOpenRegister(m.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs hover:bg-muted"
                            >
                                <Plus className="h-3 w-3 text-muted-foreground" />
                                {m.name}
                            </button>
                        ))}
                        {unregisteredMachines.length > 20 && (
                            <span className="self-center text-xs text-muted-foreground">
                                +{unregisteredMachines.length - 20} more
                            </span>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
