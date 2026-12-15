"use client";

import React, { useMemo, useState } from "react";
import { Camera, Loader2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type {
    MachineItem,
    MediaAttachmentInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type { SparePartsSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import type {
    PmChecklistResult,
    PmOccurrence,
    PmRegistration,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import type { PmOccurrencePatchInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import {
    formatPeso,
    mediaFileUrl,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";
import { flattenChecklistItems } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";
import {
    availableForTechnician,
    custodyForTechnician,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import {
    SearchableCombobox,
    type ComboboxOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/SearchableCombobox";

interface PmCompleteModalProps {
    occurrence: PmOccurrence;
    registration: PmRegistration | undefined;
    machine: MachineItem | undefined;
    spareParts: SparePartsSnapshot;
    onClose: () => void;
    onComplete: (
        occId: number,
        input: PmOccurrencePatchInput
    ) => Promise<{ occurrence: PmOccurrence; followUpTicketNo: string | null }>;
    onUploadMedia: (file: File) => Promise<MediaAttachmentInput>;
}

interface DraftUsedPart {
    partId: number;
    itemCode: string;
    partName: string;
    unit: string;
    qty: number;
    unitCost: number;
}

export function PmCompleteModal({
    occurrence,
    registration,
    machine,
    spareParts,
    onClose,
    onComplete,
    onUploadMedia,
}: PmCompleteModalProps) {
    const techName = occurrence.assignedTechName ?? "";

    const [checks, setChecks] = useState<PmChecklistResult[]>(() => {
        const items = registration ? flattenChecklistItems(registration.checklists) : [];
        if (items.length === 0) {
            return [{ checklist: "General", item: "General inspection", ok: true, note: "" }];
        }
        return items.map((x) => ({
            checklist: x.checklist,
            item: x.item,
            ok: true,
            note: "",
            extra: false,
        }));
    });

    const [partsUsed, setPartsUsed] = useState<DraftUsedPart[]>(() => {
        const planned = registration?.plannedParts ?? [];
        const out: DraftUsedPart[] = [];
        for (const pp of planned) {
            const p = spareParts.parts.find((x) => x.id === pp.partId);
            if (p) {
                out.push({
                    partId: p.id,
                    itemCode: p.itemCode,
                    partName: p.name,
                    unit: p.unit,
                    qty: pp.qty,
                    unitCost: p.unitCost,
                });
            }
        }
        return out;
    });

    const [pickPartId, setPickPartId] = useState("");
    const [pickQty, setPickQty] = useState("1");
    const [partError, setPartError] = useState<string | null>(null);

    const [actualMinutes, setActualMinutes] = useState(
        String(registration?.estMinutes ?? 60)
    );
    const [completionMeter, setCompletionMeter] = useState(
        occurrence.dueMeter !== null ? String(occurrence.dueMeter) : ""
    );
    const [remark, setRemark] = useState("");
    const [media, setMedia] = useState<MediaAttachmentInput[]>([]);
    const [createFollowUpTicket, setCreateFollowUpTicket] = useState(true);
    const [uploading, setUploading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const checklistNames = useMemo(() => {
        const names: string[] = [];
        for (const c of checks) {
            if (!names.includes(c.checklist)) names.push(c.checklist);
        }
        return names.length > 0 ? names : ["General"];
    }, [checks]);

    const issueCount = useMemo(() => checks.filter((c) => !c.ok).length, [checks]);

    const partOptions = useMemo<ComboboxOption[]>(() => {
        const sorted = [...spareParts.parts].sort((a, b) => {
            const am = a.machineIds.includes(occurrence.assetId)
                ? 0
                : a.isGeneralUse
                  ? 1
                  : 2;
            const bm = b.machineIds.includes(occurrence.assetId)
                ? 0
                : b.isGeneralUse
                  ? 1
                  : 2;
            if (am !== bm) return am - bm;
            return a.name.localeCompare(b.name);
        });
        return sorted.map((p) => {
            const custQty = custodyForTechnician(p.id, techName, spareParts.custody);
            const avail = availableForTechnician(p, techName, spareParts.custody);
            return {
                value: String(p.id),
                label: `${p.itemCode} · ${p.name}`,
                sub: `${techName ? `With ${techName}: ${custQty} · ` : ""}Storeroom: ${p.storeroomQty} · Avail: ${avail} ${p.unit}`,
                badge: p.machineIds.includes(occurrence.assetId)
                    ? "This machine"
                    : p.isGeneralUse
                      ? "General"
                      : undefined,
            };
        });
    }, [spareParts.parts, spareParts.custody, occurrence.assetId, techName]);

    const handleAddPart = () => {
        setPartError(null);
        const pid = Number(pickPartId);
        const qty = Math.floor(Number(pickQty));
        if (!pid || qty <= 0) {
            setPartError("Select a part and quantity >= 1.");
            return;
        }
        const p = spareParts.parts.find((x) => x.id === pid);
        if (!p) return;
        const avail = availableForTechnician(p, techName, spareParts.custody);
        const curQty = partsUsed.find((x) => x.partId === pid)?.qty ?? 0;
        if (curQty + qty > avail) {
            setPartError(`Only ${Math.max(0, avail - curQty)} ${p.unit} available.`);
            return;
        }
        setPartsUsed((prev) => {
            const exists = prev.find((x) => x.partId === pid);
            if (exists) {
                return prev.map((x) => (x.partId === pid ? { ...x, qty: x.qty + qty } : x));
            }
            return [
                ...prev,
                {
                    partId: p.id,
                    itemCode: p.itemCode,
                    partName: p.name,
                    unit: p.unit,
                    qty,
                    unitCost: p.unitCost,
                },
            ];
        });
        setPickPartId("");
        setPickQty("1");
    };

    const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (!files.length) return;
        setUploading(true);
        try {
            const uploaded: MediaAttachmentInput[] = [];
            for (const f of files) uploaded.push(await onUploadMedia(f));
            setMedia((prev) => [...prev, ...uploaded]);
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Upload failed.");
        } finally {
            setUploading(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg(null);

        for (const c of checks) {
            if (!c.item.trim()) {
                setErrorMsg("Fill in or remove any empty added check.");
                return;
            }
            if (!c.ok && !c.note.trim()) {
                setErrorMsg(`Add a note for checklist issue: "${c.item}".`);
                return;
            }
        }

        setSaving(true);
        try {
            const res = await onComplete(occurrence.id, {
                action: "complete",
                actualMinutes: Math.max(1, Math.floor(Number(actualMinutes) || 1)),
                completionMeter:
                    registration?.mode === "usage" && completionMeter.trim() !== ""
                        ? Number(completionMeter)
                        : null,
                checklistResults: checks.map((c) => ({
                    checklist: c.checklist,
                    item: c.item.trim(),
                    ok: c.ok,
                    note: c.note.trim(),
                    extra: c.extra,
                })),
                partsUsed: partsUsed.map((p) => ({ partId: p.partId, qty: p.qty })),
                remark: remark.trim(),
                media,
                createFollowUpTicket: issueCount > 0 && createFollowUpTicket,
            });
            toast.success(
                res.followUpTicketNo
                    ? `${occurrence.occCode} completed · Follow-up ticket ${res.followUpTicketNo} created`
                    : `${occurrence.occCode} completed`
            );
            onClose();
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Failed to complete PM.");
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
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <div className="font-mono text-xs text-muted-foreground">
                            {occurrence.occCode} · Due {occurrence.dueDate}
                        </div>
                        <h2 className="text-base font-semibold">
                            Record PM Completion — {machine?.name ?? `Asset #${occurrence.assetId}`}
                        </h2>
                        <p className="text-xs text-muted-foreground">{registration?.title}</p>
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

                    {/* Checklists */}
                    <div className="space-y-3">
                        <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                            Checklists
                        </h3>
                        {checklistNames.map((groupName) => {
                            const groupIndices = checks
                                .map((c, idx) => ({ c, idx }))
                                .filter((x) => x.c.checklist === groupName);
                            return (
                                <div key={groupName} className="space-y-2 rounded-lg border p-3">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-semibold">{groupName}</span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setChecks((prev) => [
                                                    ...prev,
                                                    {
                                                        checklist: groupName,
                                                        item: "",
                                                        ok: true,
                                                        note: "",
                                                        extra: true,
                                                    },
                                                ])
                                            }
                                            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                                        >
                                            <Plus className="h-3.5 w-3.5" />
                                            Add check
                                        </button>
                                    </div>
                                    <div className="divide-y">
                                        {groupIndices.map(({ c, idx }) => (
                                            <div key={idx} className="space-y-1.5 py-2">
                                                <div className="flex items-center gap-2">
                                                    {c.extra ? (
                                                        <input
                                                            value={c.item}
                                                            onChange={(e) =>
                                                                setChecks((prev) =>
                                                                    prev.map((x, i) =>
                                                                        i === idx
                                                                            ? {
                                                                                  ...x,
                                                                                  item: e.target
                                                                                      .value,
                                                                              }
                                                                            : x
                                                                    )
                                                                )
                                                            }
                                                            placeholder="Describe extra check added during PM..."
                                                            className="flex-1 rounded-md border border-input bg-background px-2 py-1 text-xs"
                                                        />
                                                    ) : (
                                                        <span className="flex-1 text-xs">
                                                            {c.item}
                                                        </span>
                                                    )}
                                                    <div className="flex shrink-0 items-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setChecks((prev) =>
                                                                    prev.map((x, i) =>
                                                                        i === idx
                                                                            ? { ...x, ok: true }
                                                                            : x
                                                                    )
                                                                )
                                                            }
                                                            className={`rounded px-2 py-1 text-[11px] font-semibold ${
                                                                c.ok
                                                                    ? "bg-emerald-600 text-white"
                                                                    : "bg-muted text-muted-foreground"
                                                            }`}
                                                        >
                                                            OK
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setChecks((prev) =>
                                                                    prev.map((x, i) =>
                                                                        i === idx
                                                                            ? { ...x, ok: false }
                                                                            : x
                                                                    )
                                                                )
                                                            }
                                                            className={`rounded px-2 py-1 text-[11px] font-semibold ${
                                                                !c.ok
                                                                    ? "bg-red-600 text-white"
                                                                    : "bg-muted text-muted-foreground"
                                                            }`}
                                                        >
                                                            Issue
                                                        </button>
                                                        {c.extra && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setChecks((prev) =>
                                                                        prev.filter(
                                                                            (_, i) => i !== idx
                                                                        )
                                                                    )
                                                                }
                                                                className="rounded p-1 text-muted-foreground hover:text-red-600"
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                {!c.ok && (
                                                    <input
                                                        value={c.note}
                                                        onChange={(e) =>
                                                            setChecks((prev) =>
                                                                prev.map((x, i) =>
                                                                    i === idx
                                                                        ? {
                                                                              ...x,
                                                                              note: e.target.value,
                                                                          }
                                                                        : x
                                                                )
                                                            )
                                                        }
                                                        placeholder="Describe the issue found (required)..."
                                                        className="w-full rounded-md border border-red-300 bg-red-50/40 px-2.5 py-1 text-xs"
                                                    />
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        })}

                        {issueCount > 0 && (
                            <label className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                <input
                                    type="checkbox"
                                    checked={createFollowUpTicket}
                                    onChange={(e) => setCreateFollowUpTicket(e.target.checked)}
                                />
                                Create a Minor repair ticket linked to this PM for the {issueCount}{" "}
                                checklist issue{issueCount === 1 ? "" : "s"}
                            </label>
                        )}
                    </div>

                    {/* Spare parts used */}
                    <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                                Spare parts used ({partsUsed.length})
                            </h3>
                            {partsUsed.length > 0 && (
                                <span className="font-mono text-xs font-semibold">
                                    Total:{" "}
                                    {formatPeso(
                                        partsUsed.reduce((s, p) => s + p.qty * p.unitCost, 0)
                                    )}
                                </span>
                            )}
                        </div>
                        {partsUsed.length > 0 && (
                            <div className="divide-y rounded-md border bg-background">
                                {partsUsed.map((p) => (
                                    <div
                                        key={p.partId}
                                        className="flex items-center justify-between px-3 py-1.5 text-xs"
                                    >
                                        <span>
                                            <span className="font-mono text-muted-foreground">
                                                {p.itemCode}
                                            </span>{" "}
                                            {p.partName}
                                        </span>
                                        <div className="flex items-center gap-3">
                                            <span className="font-mono">
                                                {p.qty} {p.unit} ·{" "}
                                                {formatPeso(p.qty * p.unitCost)}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setPartsUsed((prev) =>
                                                        prev.filter((x) => x.partId !== p.partId)
                                                    )
                                                }
                                                className="rounded p-1 text-muted-foreground hover:text-red-600"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <div className="flex-1">
                                <SearchableCombobox
                                    options={partOptions}
                                    value={pickPartId}
                                    onChange={(v) => {
                                        setPickPartId(v);
                                        setPartError(null);
                                    }}
                                    placeholder="Add spare part used..."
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
                                    onClick={handleAddPart}
                                    className="rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
                                >
                                    Add
                                </button>
                            </div>
                        </div>
                        {partError && <p className="text-xs text-red-600">{partError}</p>}
                    </div>

                    {/* Time, Meter, Remarks, Media */}
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Actual minutes * (est. {registration?.estMinutes ?? 60} min)
                            </label>
                            <input
                                type="number"
                                min={1}
                                required
                                value={actualMinutes}
                                onChange={(e) => setActualMinutes(e.target.value)}
                                className="w-full rounded-md border border-input bg-background px-3 py-1.5 font-mono text-sm"
                            />
                        </div>
                        {registration?.mode === "usage" && (
                            <div>
                                <label className="mb-1 block text-xs font-semibold">
                                    Counter reading at completion ({registration.meterUnit})
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    value={completionMeter}
                                    onChange={(e) => setCompletionMeter(e.target.value)}
                                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 font-mono text-sm"
                                />
                            </div>
                        )}
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-semibold">Remarks</label>
                        <textarea
                            rows={2}
                            value={remark}
                            onChange={(e) => setRemark(e.target.value)}
                            placeholder="Observations, adjustments made..."
                            className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                        />
                    </div>

                    <div>
                        <label className="flex cursor-pointer items-center gap-2 rounded-md border-2 border-dashed border-input px-3 py-2 text-xs text-muted-foreground hover:bg-muted/40">
                            {uploading ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <Camera className="h-4 w-4" />
                            )}
                            {uploading ? "Uploading..." : "Attach photos or videos (max 20 MB)"}
                            <input
                                type="file"
                                accept="image/*,video/*"
                                multiple
                                disabled={uploading}
                                onChange={handleUpload}
                                className="hidden"
                            />
                        </label>
                        {media.length > 0 && (
                            <div className="mt-2 grid grid-cols-5 gap-2">
                                {media.map((m, idx) => (
                                    <div
                                        key={`${m.directusFileId}-${idx}`}
                                        className="relative aspect-square overflow-hidden rounded bg-muted"
                                    >
                                        {m.mediaType === "video" ? (
                                            <video
                                                src={mediaFileUrl(m.directusFileId)}
                                                className="h-full w-full object-cover"
                                                muted
                                            />
                                        ) : (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={mediaFileUrl(m.directusFileId)}
                                                alt={m.fileName || "PM attachment"}
                                                className="h-full w-full object-cover"
                                            />
                                        )}
                                        <button
                                            type="button"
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
                        disabled={saving || uploading}
                        className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                        {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                        Save completion
                    </button>
                </div>
            </form>
        </div>
    );
}
