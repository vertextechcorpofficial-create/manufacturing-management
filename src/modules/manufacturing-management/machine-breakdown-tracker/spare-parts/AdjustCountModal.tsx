"use client";

import React, { useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { ADJUST_REASONS } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.constants";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";
import { custodyTotalForPart } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import type {
    SparePart,
    SparePartCustody,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";
import type { PartPatchInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.schema";

interface AdjustCountModalProps {
    part: SparePart;
    custody: SparePartCustody[];
    onClose: () => void;
    onPatch: (partId: number, input: PartPatchInput) => Promise<SparePart>;
    onSaved: (partId: number) => void;
}

export function AdjustCountModal({
    part,
    custody,
    onClose,
    onPatch,
    onSaved,
}: AdjustCountModalProps) {
    const [counted, setCounted] = useState("");
    const [reason, setReason] = useState("");
    const [note, setNote] = useState("");
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    const parsed = counted === "" ? NaN : parseInt(counted, 10);
    const diff = Number.isNaN(parsed) ? null : parsed - part.storeroomQty;
    const withTechs = custodyTotalForPart(part.id, custody);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErr(null);
        if (Number.isNaN(parsed) || parsed < 0) {
            setErr("Enter the counted quantity.");
            return;
        }
        if (!reason) {
            setErr("Pick a reason.");
            return;
        }
        if (parsed === part.storeroomQty) {
            setErr("The count matches the storeroom — nothing to adjust.");
            return;
        }
        setSaving(true);
        try {
            await onPatch(part.id, {
                action: "adjust",
                countedQty: parsed,
                reason,
                note: note.trim(),
            });
            toast.success(`${part.itemCode} storeroom set to ${parsed} ${part.unit}`);
            onSaved(part.id);
        } catch (error) {
            setErr(error instanceof Error ? error.message : "Failed to save adjustment.");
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
            <div className="w-full max-w-md overflow-hidden rounded-2xl bg-background shadow-2xl">
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <div className="font-mono text-xs text-muted-foreground">
                            {part.itemCode}
                        </div>
                        <h2 className="text-lg font-semibold">Adjust count</h2>
                        <p className="text-xs text-muted-foreground">
                            {part.name} · storeroom {part.storeroomQty} {part.unit}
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

                <form onSubmit={handleSubmit} className="space-y-4 p-5">
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Counted on shelf ({part.unit}){" "}
                                <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="number"
                                min={0}
                                value={counted}
                                onChange={(e) => setCounted(e.target.value)}
                                placeholder={String(part.storeroomQty)}
                                className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold">Difference</label>
                            <div
                                className={`py-2 font-mono text-sm ${
                                    diff === null || diff === 0
                                        ? "text-muted-foreground"
                                        : diff > 0
                                          ? "text-emerald-700"
                                          : "text-red-600"
                                }`}
                            >
                                {diff === null
                                    ? "—"
                                    : diff === 0
                                      ? "No difference"
                                      : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} ${part.unit}`}
                            </div>
                        </div>
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-semibold">
                            Reason <span className="text-red-500">*</span>
                        </label>
                        <SearchableCombobox
                            value={reason}
                            onChange={setReason}
                            placeholder="Select..."
                            searchPlaceholder="Search reason..."
                            clearable
                            options={ADJUST_REASONS.map((r) => ({ value: r, label: r }))}
                        />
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

                    <p className="text-[11px] text-muted-foreground">
                        Count only what is in the storeroom.
                        {withTechs > 0
                            ? ` The ${withTechs} ${part.unit} issued to technicians are tracked under With technicians.`
                            : ""}
                    </p>

                    {err && (
                        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {err}
                        </div>
                    )}

                    <div className="flex justify-end gap-2">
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
                            Save adjustment
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
