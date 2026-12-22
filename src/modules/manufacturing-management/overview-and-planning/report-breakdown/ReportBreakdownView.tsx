"use client";

import React, { useMemo, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
    BOARD_COLUMNS,
    MACHINE_STATUS_CONFIG,
    PROBLEM_CATEGORIES,
    SEVERITY_CONFIG,
    STAGE_INDEX,
} from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/types/breakdown.constants";
import {
    findOpenTicketForMachine,
    formatDuration,
    getDowntimeMs,
    machineSearchKey,
    mediaFileUrl,
    parseTs,
} from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
    MediaAttachmentInput,
    TicketSeverity,
} from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/types/breakdown.types";
import type {
    CreateTicketInput,
    TicketPatchInput,
} from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/types/breakdown.schema";
import {
    type ComboboxOption,
    SearchableCombobox,
} from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/components/shared/SearchableCombobox";

interface ReportBreakdownViewProps {
    machines: MachineItem[];
    tickets: BreakdownTicket[];
    nowMs: number;
    initialMachineId?: number | null;
    initialDescription?: string;
    onCreateTicket: (input: CreateTicketInput) => Promise<BreakdownTicket>;
    onPatchTicket: (ticketId: number, input: TicketPatchInput) => Promise<BreakdownTicket>;
    onUploadMedia: (file: File) => Promise<MediaAttachmentInput>;
    onOpenTicket: (ticketId: number) => void;
    onSubmitted: () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function ReportBreakdownView({
    machines,
    tickets,
    nowMs,
    initialMachineId = null,
    initialDescription = "",
    onCreateTicket,
    onPatchTicket,
    onUploadMedia,
    onOpenTicket,
    onSubmitted,
}: ReportBreakdownViewProps) {
    const [machineIdStr, setMachineIdStr] = useState(() =>
        initialMachineId && initialMachineId > 0 ? String(initialMachineId) : ""
    );
    const [category, setCategory] = useState("");
    const [severity, setSeverity] = useState<TicketSeverity | "">("");
    const [description, setDescription] = useState(() => initialDescription);
    const [productionStopped, setProductionStopped] = useState(true);
    const [media, setMedia] = useState<MediaAttachmentInput[]>([]);
    const [uploading, setUploading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const machineOptions = useMemo<ComboboxOption[]>(() => {
        return [...machines]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((m) => {
                const openT = findOpenTicketForMachine(m.id, tickets);
                return {
                    value: String(m.id),
                    label: m.name,
                    sub: `${m.classification}${m.serial ? ` · ${m.serial}` : ""}`,
                    searchText: machineSearchKey(m),
                    dotClass: MACHINE_STATUS_CONFIG[m.status].dot,
                    badge: openT ? `${openT.ticketNo} open` : undefined,
                };
            });
    }, [machines, tickets]);

    const categoryOptions = useMemo<ComboboxOption[]>(
        () => PROBLEM_CATEGORIES.map((c) => ({ value: c, label: c })),
        []
    );

    const selectedMachineId = machineIdStr ? Number(machineIdStr) : null;
    const openTicket = selectedMachineId
        ? findOpenTicketForMachine(selectedMachineId, tickets)
        : null;

    const recentResolved = useMemo(() => {
        if (!selectedMachineId || openTicket) return [];
        const cutoff = nowMs - 7 * DAY_MS;
        return tickets.filter(
            (t) =>
                t.assetId === selectedMachineId &&
                t.resolvedAt !== null &&
                parseTs(t.resolvedAt) >= cutoff
        );
    }, [selectedMachineId, openTicket, tickets, nowMs]);

    const resetForm = () => {
        setMachineIdStr("");
        setCategory("");
        setSeverity("");
        setDescription("");
        setProductionStopped(true);
        setMedia([]);
        setFormError(null);
    };

    const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length === 0) return;
        setUploading(true);
        setFormError(null);
        try {
            const uploaded: MediaAttachmentInput[] = [];
            for (const f of files) {
                const item = await onUploadMedia(f);
                uploaded.push(item);
            }
            setMedia((prev) => [...prev, ...uploaded]);
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to upload attachment.");
        } finally {
            setUploading(false);
        }
    };

    const handleAddToExisting = async () => {
        if (!openTicket) return;
        if (!description.trim()) {
            setFormError('Fill in "What happened?" so your details can be added.');
            return;
        }
        setSubmitting(true);
        setFormError(null);
        try {
            await onPatchTicket(openTicket.id, {
                action: "add_details",
                description: description.trim(),
                severity: severity || undefined,
                media,
            });
            toast.success(`Details added to ${openTicket.ticketNo}`);
            const id = openTicket.id;
            resetForm();
            onOpenTicket(id);
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to add details.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const missing = [
            !selectedMachineId && "machine",
            !category && "problem type",
            !severity && "severity",
            !description.trim() && "description",
        ].filter(Boolean);

        if (missing.length > 0) {
            setFormError(`Please fill in: ${missing.join(", ")}.`);
            return;
        }

        setSubmitting(true);
        setFormError(null);
        try {
            const created = await onCreateTicket({
                assetId: selectedMachineId as number,
                category,
                severity: severity as TicketSeverity,
                description: description.trim(),
                productionStopped,
                media,
            });
            const mName = machines.find((m) => m.id === created.assetId)?.name ?? "Machine";
            toast.success(`${created.ticketNo} logged for ${mName} — maintenance notified`);
            resetForm();
            onSubmitted();
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to submit breakdown.");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-6 py-4">
                <h2 className="text-lg font-semibold text-slate-900">Report a breakdown</h2>
                <p className="text-sm text-slate-500">
                    For problems Shop Floor Execution didn&apos;t catch, or to add operator details
                    to one it did. Downtime starts counting when you submit.
                </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5 p-6" noValidate>
                {/* Machine picker */}
                <div>
                    <label className="mb-1 block text-sm font-medium">
                        Machine <span className="text-red-500">*</span>
                    </label>
                    <SearchableCombobox
                        options={machineOptions}
                        value={machineIdStr}
                        onChange={(v) => {
                            setMachineIdStr(v);
                            setFormError(null);
                        }}
                        placeholder="Select machine..."
                        searchPlaceholder="Search machine name, serial no. or barcode..."
                        emptyText="No machine matches."
                        clearable
                    />

                    {/* Duplicate prevention banner */}
                    {openTicket && (
                        <div className="mt-2 rounded-md border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-950">
                            <div className="font-semibold">
                                {openTicket.source === "sfe"
                                    ? "⚡ Shop Floor Execution already flagged this machine"
                                    : "This machine already has an open ticket"}
                            </div>
                            <div className="mt-0.5 text-xs">
                                {openTicket.ticketNo}
                                {openTicket.sfeReason ? ` · ${openTicket.sfeReason}` : ""} ·{" "}
                                {openTicket.category} ·{" "}
                                {BOARD_COLUMNS[STAGE_INDEX[openTicket.stage]].label} ·{" "}
                                {formatDuration(getDowntimeMs(openTicket, nowMs))} ago
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={handleAddToExisting}
                                    className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                >
                                    Add my details to {openTicket.ticketNo}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onOpenTicket(openTicket.id)}
                                    className="rounded-md border border-indigo-300 bg-white px-3 py-1.5 text-xs font-medium text-indigo-900 hover:bg-indigo-100/50"
                                >
                                    View ticket
                                </button>
                            </div>
                            <div className="mt-2 text-[11px] text-indigo-700">
                                Or submit below to open a separate ticket for a different problem.
                            </div>
                        </div>
                    )}

                    {/* Recent 7-day repeat warning */}
                    {!openTicket && recentResolved.length > 0 && (
                        <div className="mt-2 rounded-md border border-fuchsia-200 bg-fuchsia-50 p-3 text-xs text-fuchsia-950">
                            🔁 {recentResolved.length} breakdown
                            {recentResolved.length > 1 ? "s" : ""} on this machine in the last 7
                            days:{" "}
                            {recentResolved
                                .slice(0, 3)
                                .map(
                                    (x) =>
                                        `${x.ticketNo} (${x.sfeReason || x.category}${x.rootCause ? ` — ${x.rootCause}` : ""})`
                                )
                                .join(", ")}
                            . If it&apos;s the same problem, the ticket will be flagged as a repeat.
                        </div>
                    )}
                </div>

                {/* Problem type */}
                <div>
                    <label className="mb-1 block text-sm font-medium">
                        Problem type <span className="text-red-500">*</span>
                    </label>
                    <SearchableCombobox
                        options={categoryOptions}
                        value={category}
                        onChange={(v) => {
                            setCategory(v);
                            setFormError(null);
                        }}
                        placeholder="Select problem type..."
                        searchPlaceholder="Search problem type..."
                        clearable
                    />
                </div>

                {/* Severity */}
                <div>
                    <label className="mb-2 block text-sm font-medium">
                        Severity <span className="text-red-500">*</span>
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                        {(["Critical", "Major", "Minor"] as const).map((sev) => {
                            const cfg = SEVERITY_CONFIG[sev];
                            const selected = severity === sev;
                            return (
                                <button
                                    key={sev}
                                    type="button"
                                    onClick={() => {
                                        setSeverity(sev);
                                        setFormError(null);
                                    }}
                                    className={`rounded-md border-2 px-3 py-2 text-left transition ${
                                        selected
                                            ? cfg.pickClass
                                            : "border-border bg-background hover:bg-muted/50"
                                    }`}
                                >
                                    <div className="text-sm font-semibold">{sev}</div>
                                    <div className="text-[11px] opacity-75">{cfg.hint}</div>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Description */}
                <div>
                    <label className="mb-1 block text-sm font-medium">
                        What happened? <span className="text-red-500">*</span>
                    </label>
                    <textarea
                        rows={3}
                        value={description}
                        onChange={(e) => {
                            setDescription(e.target.value);
                            setFormError(null);
                        }}
                        placeholder="e.g. Loud grinding from spindle, then motor tripped."
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                    />
                </div>

                {/* Production stopped */}
                <div>
                    <label className="mb-1 block text-sm font-medium">Production stopped?</label>
                    <div className="grid grid-cols-2 gap-2 sm:max-w-md">
                        <button
                            type="button"
                            onClick={() => setProductionStopped(true)}
                            className={`rounded-lg border py-2 text-sm font-medium transition ${
                                productionStopped
                                    ? "border-slate-900 bg-slate-900 text-white"
                                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                        >
                            Yes, machine stopped
                        </button>
                        <button
                            type="button"
                            onClick={() => setProductionStopped(false)}
                            className={`rounded-lg border py-2 text-sm font-medium transition ${
                                !productionStopped
                                    ? "border-slate-900 bg-slate-900 text-white"
                                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                        >
                            No, running slow
                        </button>
                    </div>
                </div>

                {/* Media upload */}
                <div>
                    <label className="mb-1 block text-sm font-medium">
                        Photos &amp; videos (optional)
                    </label>
                    <label className="flex cursor-pointer items-center gap-3 rounded-md border-2 border-dashed border-input px-4 py-3 transition hover:bg-muted/40">
                        {uploading ? (
                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        ) : (
                            <Camera className="h-5 w-5 text-muted-foreground" />
                        )}
                        <span className="text-sm text-muted-foreground">
                            {uploading
                                ? "Uploading..."
                                : media.length > 0
                                  ? `${media.length} file(s) attached — add more`
                                  : "Add photos or videos — you can pick several"}
                        </span>
                        <input
                            type="file"
                            accept="image/*,video/*"
                            multiple
                            disabled={uploading}
                            onChange={handleFilesSelected}
                            className="hidden"
                        />
                    </label>
                    {media.length > 0 && (
                        <div className="mt-2 grid grid-cols-4 gap-2">
                            {media.map((item, idx) => (
                                <div
                                    key={`${item.directusFileId}-${idx}`}
                                    className="relative aspect-square overflow-hidden rounded-md bg-muted"
                                >
                                    {item.mediaType === "video" ? (
                                        <>
                                            <video
                                                src={mediaFileUrl(item.directusFileId)}
                                                className="h-full w-full object-cover"
                                                muted
                                                preload="metadata"
                                            />
                                            <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[10px] text-white">
                                                ▶ video
                                            </span>
                                        </>
                                    ) : (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={mediaFileUrl(item.directusFileId)}
                                            alt={item.fileName || "Attachment"}
                                            className="h-full w-full object-cover"
                                        />
                                    )}
                                    <button
                                        type="button"
                                        aria-label="Remove attachment"
                                        onClick={() =>
                                            setMedia((prev) => prev.filter((_, i) => i !== idx))
                                        }
                                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"
                                    >
                                        <X className="h-3 w-3" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {formError && (
                    <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                        {formError}
                    </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                    <button
                        type="button"
                        onClick={resetForm}
                        disabled={submitting}
                        className="rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
                    >
                        Clear
                    </button>
                    <button
                        type="submit"
                        disabled={submitting || uploading}
                        className="inline-flex items-center gap-2 rounded-md bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                        {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                        Submit breakdown
                    </button>
                </div>
            </form>
        </div>
    );
}
