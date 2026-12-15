"use client";

import React, { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { CUSTODY_PURPOSE_LABELS } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.constants";
import { BOARD_COLUMNS, STAGE_INDEX } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/breakdown.constants";
import { custodyForTechnician } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { isTicketOpen } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/breakdown.helpers";
import type {
    AuthenticatedActor,
    BreakdownTicket,
    MachineItem,
    TechnicianOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/breakdown.types";
import type {
    CustodyPurpose,
    SparePartCustodyDoc,
    SparePartsSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";
import type { CustodyActionInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.schema";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";

interface IssuePartsModalProps {
    presetPartId?: number | null;
    presetTechName?: string;
    snapshot: SparePartsSnapshot;
    technicians: TechnicianOption[];
    tickets: BreakdownTicket[];
    machines: MachineItem[];
    currentUser: AuthenticatedActor;
    onClose: () => void;
    onCustodyAction: (input: CustodyActionInput) => Promise<SparePartCustodyDoc>;
    onSaved: (techName: string) => void;
}

export function IssuePartsModal({
    presetPartId = null,
    presetTechName = "",
    snapshot,
    technicians,
    tickets,
    machines,
    currentUser,
    onClose,
    onCustodyAction,
    onSaved,
}: IssuePartsModalProps) {
    const [techName, setTechName] = useState(presetTechName);
    const [purpose, setPurpose] = useState<CustodyPurpose | "">("");
    const [ticketIdStr, setTicketIdStr] = useState("");
    const [note, setNote] = useState("");
    const [lines, setLines] = useState<Array<{ partId: string; qty: string }>>([
        { partId: presetPartId ? String(presetPartId) : "", qty: "" },
    ]);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    const openTickets = useMemo(() => tickets.filter(isTicketOpen), [tickets]);
    const machineNameById = useMemo(
        () => new Map(machines.map((m) => [m.id, m.name])),
        [machines]
    );
    const partById = useMemo(
        () => new Map(snapshot.parts.map((p) => [p.id, p])),
        [snapshot.parts]
    );

    const partOptions = useMemo(() => {
        return snapshot.parts
            .filter((p) => p.storeroomQty > 0 || lines.some((l) => Number(l.partId) === p.id))
            .map((p) => ({
                value: String(p.id),
                label: `${p.itemCode} — ${p.name}`,
                sub: `${p.storeroomQty} ${p.unit} in storeroom`,
            }));
    }, [snapshot.parts, lines]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErr(null);
        if (!techName) return setErr("Pick the technician.");
        if (!purpose) return setErr("Pick the purpose.");
        if (purpose === "ticket" && !ticketIdStr) return setErr("Pick the repair ticket.");

        const parsedLines: Array<{ partId: number; qty: number }> = [];
        const seen = new Set<number>();
        for (let i = 0; i < lines.length; i++) {
            const pid = Number(lines[i].partId);
            const q = Number(lines[i].qty);
            if (!pid) return setErr(`Pick the part on line ${i + 1}.`);
            if (seen.has(pid)) return setErr("A part cannot be listed twice.");
            seen.add(pid);
            if (!Number.isInteger(q) || q < 1) {
                return setErr(`Enter a whole quantity of 1 or more on line ${i + 1}.`);
            }
            const part = partById.get(pid);
            if (part && q > part.storeroomQty) {
                return setErr(
                    `Only ${part.storeroomQty} ${part.unit} of ${part.itemCode} in the storeroom.`
                );
            }
            parsedLines.push({ partId: pid, qty: q });
        }

        const techObj = technicians.find((t) => t.name === techName);
        const ticketObj = ticketIdStr ? openTickets.find((t) => t.id === Number(ticketIdStr)) : null;

        setSaving(true);
        try {
            const doc = await onCustodyAction({
                action: "issue",
                technicianId: techObj?.userId ?? null,
                technicianName: techName,
                purpose,
                ticketId: ticketObj?.id ?? null,
                refCode: ticketObj?.ticketNo ?? "",
                note: note.trim(),
                lines: parsedLines,
            });
            toast.success(`${doc.docNo} — parts issued to ${techName}`);
            onSaved(techName);
        } catch (error) {
            setErr(error instanceof Error ? error.message : "Failed to issue parts.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 sm:items-center sm:p-6"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex h-full w-full flex-col overflow-hidden bg-background shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-xl sm:rounded-2xl">
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <h2 className="text-lg font-semibold">Issue parts to technician</h2>
                        <p className="text-xs text-muted-foreground">
                            Released parts are used first when the technician logs parts on a ticket.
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

                <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Technician <span className="text-red-500">*</span>
                            </label>
                            <SearchableCombobox
                                value={techName}
                                onChange={setTechName}
                                placeholder="Select technician..."
                                searchPlaceholder="Search technician..."
                                clearable
                                options={Array.from(
                                    new Map(
                                        technicians.map((t) => [
                                            t.name.trim().toLowerCase(),
                                            {
                                                value: t.name,
                                                label: t.name,
                                                sub: t.position || undefined,
                                            },
                                        ])
                                    ).values()
                                )}
                            />
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Purpose <span className="text-red-500">*</span>
                            </label>
                            <SearchableCombobox
                                value={purpose}
                                onChange={(v) => {
                                    setPurpose(v as CustodyPurpose | "");
                                    setTicketIdStr("");
                                }}
                                placeholder="Select purpose..."
                                searchPlaceholder="Search purpose..."
                                clearable
                                options={(
                                    Object.entries(CUSTODY_PURPOSE_LABELS) as Array<
                                        [CustodyPurpose, string]
                                    >
                                ).map(([k, label]) => ({ value: k, label }))}
                            />
                        </div>

                        {purpose === "ticket" && (
                            <div className="sm:col-span-2">
                                <label className="mb-1 block text-xs font-semibold">
                                    Repair ticket <span className="text-red-500">*</span>
                                </label>
                                <SearchableCombobox
                                    value={ticketIdStr}
                                    onChange={setTicketIdStr}
                                    placeholder="Select repair ticket..."
                                    searchPlaceholder="Search ticket or machine..."
                                    clearable
                                    options={openTickets.map((t) => ({
                                        value: String(t.id),
                                        label: `${t.ticketNo} — ${machineNameById.get(t.assetId) ?? `Asset #${t.assetId}`}`,
                                        sub: BOARD_COLUMNS[STAGE_INDEX[t.stage]].label,
                                    }))}
                                />
                            </div>
                        )}

                        <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs font-semibold">Released by</label>
                            <input
                                value={currentUser.name}
                                readOnly
                                className="w-full rounded-md border border-input bg-muted px-3 py-2 text-sm text-muted-foreground"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-semibold">
                            Parts <span className="text-red-500">*</span>
                        </label>
                        <div className="divide-y rounded-md border">
                            {lines.map((l, idx) => {
                                const part = l.partId ? partById.get(Number(l.partId)) : null;
                                const alreadyHeld =
                                    part && techName
                                        ? custodyForTechnician(part.id, techName, snapshot.custody)
                                        : 0;
                                return (
                                    <div
                                        key={idx}
                                        className="grid grid-cols-12 items-start gap-2 p-2"
                                    >
                                        <div className="col-span-12 sm:col-span-8">
                                            <SearchableCombobox
                                                options={partOptions}
                                                value={l.partId}
                                                onChange={(v) =>
                                                    setLines((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx ? { ...row, partId: v } : row
                                                        )
                                                    )
                                                }
                                                placeholder="Select part..."
                                            />
                                        </div>
                                        <div className="col-span-9 sm:col-span-3">
                                            <input
                                                type="number"
                                                min={1}
                                                value={l.qty}
                                                onChange={(e) =>
                                                    setLines((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? { ...row, qty: e.target.value }
                                                                : row
                                                        )
                                                    )
                                                }
                                                placeholder="Qty"
                                                className="w-full rounded-md border border-input bg-background px-2.5 py-2 font-mono text-sm"
                                            />
                                            {part && (
                                                <div className="mt-0.5 text-[10px] text-muted-foreground">
                                                    {part.storeroomQty} {part.unit} avail
                                                    {alreadyHeld > 0 ? ` · ${alreadyHeld} held` : ""}
                                                </div>
                                            )}
                                        </div>
                                        <div className="col-span-3 pt-2 text-right sm:col-span-1">
                                            {lines.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setLines((prev) =>
                                                            prev.filter((_, i) => i !== idx)
                                                        )
                                                    }
                                                    className="text-muted-foreground hover:text-red-600"
                                                >
                                                    ✕
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <button
                            type="button"
                            onClick={() => setLines((prev) => [...prev, { partId: "", qty: "" }])}
                            className="mt-2 text-xs underline"
                        >
                            + Add part
                        </button>
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-semibold">Note</label>
                        <input
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Optional"
                            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        />
                    </div>

                    {err && (
                        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {err}
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-md border border-input px-4 py-2 text-sm"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-md bg-foreground px-5 py-2 text-sm font-semibold text-background disabled:opacity-50"
                        >
                            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                            Issue parts
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
