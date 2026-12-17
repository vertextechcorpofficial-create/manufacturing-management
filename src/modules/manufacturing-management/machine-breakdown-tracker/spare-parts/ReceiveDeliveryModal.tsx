"use client";

import React, { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
    isPrOpen,
    prLineOutstanding,
    todayYmd,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { formatPeso } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/breakdown.helpers";
import type { AuthenticatedActor } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/breakdown.types";
import type {
    SparePartReceipt,
    SparePartsSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";
import type { ReceiveDeliveryInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.schema";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";

interface DraftReceiveLine {
    partId: string;
    qty: string;
    unitCost: string;
}

interface ReceiveDeliveryModalProps {
    presetPartId?: number | null;
    presetPrId?: number | null;
    snapshot: SparePartsSnapshot;
    currentUser: AuthenticatedActor;
    onClose: () => void;
    onReceive: (input: ReceiveDeliveryInput) => Promise<SparePartReceipt>;
    onSaved: (receiptId: number) => void;
}

export function ReceiveDeliveryModal({
    presetPartId = null,
    presetPrId = null,
    snapshot,
    currentUser,
    onClose,
    onReceive,
    onSaved,
}: ReceiveDeliveryModalProps) {
    const today = todayYmd();
    const openPrs = useMemo(
        () => snapshot.purchaseRequests.filter(isPrOpen),
        [snapshot.purchaseRequests]
    );
    const partById = useMemo(
        () => new Map(snapshot.parts.map((p) => [p.id, p])),
        [snapshot.parts]
    );

    const initPr = presetPrId ? openPrs.find((r) => r.id === presetPrId) ?? null : null;
    const initPart = presetPartId ? partById.get(presetPartId) ?? null : null;

    const [prIdStr, setPrIdStr] = useState(initPr ? String(initPr.id) : "");
    const [supplierName, setSupplierName] = useState(
        initPr?.supplierName ?? initPart?.supplierName ?? ""
    );
    const [drNo, setDrNo] = useState("");
    const [poNo, setPoNo] = useState("");
    const [receivedDate, setReceivedDate] = useState(today);
    const [updateCost, setUpdateCost] = useState(true);
    const [note, setNote] = useState("");
    const [lines, setLines] = useState<DraftReceiveLine[]>(() => {
        if (initPr) {
            return initPr.lines
                .filter((l) => prLineOutstanding(l) > 0)
                .map((l) => ({
                    partId: String(l.partId),
                    qty: String(prLineOutstanding(l)),
                    unitCost: String(l.unitCost),
                }));
        }
        return [
            {
                partId: initPart ? String(initPart.id) : "",
                qty: "",
                unitCost: initPart ? String(initPart.unitCost) : "",
            },
        ];
    });
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    const linkedPr = prIdStr ? openPrs.find((r) => r.id === Number(prIdStr)) ?? null : null;

    const partOptions = useMemo(() => {
        return snapshot.parts
            .filter((p) => !linkedPr || linkedPr.lines.some((l) => l.partId === p.id))
            .map((p) => ({
                value: String(p.id),
                label: `${p.itemCode} — ${p.name}`,
                sub: `${p.storeroomQty} ${p.unit} in storeroom`,
            }));
    }, [snapshot.parts, linkedPr]);

    const total = lines.reduce(
        (sum, l) => sum + (Number(l.qty) || 0) * (Number(l.unitCost) || 0),
        0
    );

    const handlePrChange = (nextPrId: string) => {
        setPrIdStr(nextPrId);
        const r = nextPrId ? openPrs.find((x) => x.id === Number(nextPrId)) ?? null : null;
        if (r) {
            setSupplierName(r.supplierName);
            setLines(
                r.lines
                    .filter((l) => prLineOutstanding(l) > 0)
                    .map((l) => ({
                        partId: String(l.partId),
                        qty: String(prLineOutstanding(l)),
                        unitCost: String(l.unitCost),
                    }))
            );
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErr(null);
        if (!supplierName.trim()) return setErr("Enter the supplier.");
        if (!drNo.trim()) return setErr("Enter the delivery receipt (DR) number.");
        if (!receivedDate) return setErr("Enter the date received.");
        if (receivedDate > today) return setErr("Date received cannot be in the future.");
        if (lines.length === 0) return setErr("Add at least one item.");

        const parsedLines: ReceiveDeliveryInput["lines"] = [];
        const seen = new Set<number>();
        for (let i = 0; i < lines.length; i++) {
            const l = lines[i];
            const pid = Number(l.partId);
            const q = Number(l.qty);
            const c = Number(l.unitCost);
            if (!pid) return setErr(`Pick the part on line ${i + 1}.`);
            if (seen.has(pid)) return setErr("A part cannot be listed twice.");
            seen.add(pid);
            if (!Number.isInteger(q) || q < 1) return setErr(`Enter a valid quantity on line ${i + 1}.`);
            if (l.unitCost === "" || Number.isNaN(c) || c < 0) {
                return setErr(`Enter a valid unit cost on line ${i + 1}.`);
            }
            parsedLines.push({ partId: pid, qty: q, unitCost: c });
        }

        setSaving(true);
        try {
            const created = await onReceive({
                supplierName: supplierName.trim(),
                drNo: drNo.trim(),
                poNo: poNo.trim(),
                purchaseRequestId: linkedPr?.id ?? null,
                receivedDate,
                updateRegisterCost: updateCost,
                note: note.trim(),
                lines: parsedLines,
            });
            toast.success(`${created.receiptNo} saved — added to storeroom`);
            onSaved(created.id);
        } catch (error) {
            setErr(error instanceof Error ? error.message : "Failed to save receipt.");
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
            <div className="flex h-full w-full flex-col overflow-hidden bg-background shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-2xl">
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <h2 className="text-lg font-semibold">Receive delivery</h2>
                        <p className="text-xs text-muted-foreground">
                            Record what a supplier delivered. Each item is added to the storeroom.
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
                        <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs font-semibold">
                                Purchase request
                            </label>
                            <SearchableCombobox
                                value={prIdStr}
                                onChange={handlePrChange}
                                placeholder="None — not requested in this module"
                                searchPlaceholder="Search purchase request..."
                                clearable
                                options={openPrs.map((r) => ({
                                    value: String(r.id),
                                    label: `${r.requestNo} — ${r.supplierName}`,
                                    sub: `${r.lines.filter((l) => prLineOutstanding(l) > 0).length} item(s) outstanding`,
                                }))}
                            />
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Supplier <span className="text-red-500">*</span>
                            </label>
                            <input
                                list="rcv-sup-list"
                                value={supplierName}
                                readOnly={Boolean(linkedPr)}
                                onChange={(e) => setSupplierName(e.target.value)}
                                className={`w-full rounded-md border border-input px-3 py-2 text-sm ${
                                    linkedPr ? "bg-muted text-muted-foreground" : "bg-background"
                                }`}
                            />
                            <datalist id="rcv-sup-list">
                                {snapshot.suppliers.map((s) => (
                                    <option key={s} value={s} />
                                ))}
                            </datalist>
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Delivery receipt (DR) no. <span className="text-red-500">*</span>
                            </label>
                            <input
                                value={drNo}
                                onChange={(e) => setDrNo(e.target.value)}
                                placeholder="As printed on the DR"
                                className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
                            />
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold">PO no.</label>
                            <input
                                value={poNo}
                                onChange={(e) => setPoNo(e.target.value)}
                                placeholder="Optional"
                                className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
                            />
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Date received <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="date"
                                max={today}
                                value={receivedDate}
                                onChange={(e) => setReceivedDate(e.target.value)}
                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                            />
                        </div>

                        <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs font-semibold">Received by</label>
                            <input
                                value={currentUser.name}
                                readOnly
                                className="w-full rounded-md border border-input bg-muted px-3 py-2 text-sm text-muted-foreground"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-semibold">
                            Items received <span className="text-red-500">*</span>
                        </label>
                        <div className="divide-y rounded-md border">
                            {lines.map((l, idx) => {
                                const p = l.partId ? partById.get(Number(l.partId)) : null;
                                const prLine = linkedPr?.lines.find(
                                    (pl) => pl.partId === Number(l.partId)
                                );
                                return (
                                    <div
                                        key={idx}
                                        className="grid grid-cols-12 items-start gap-2 p-2"
                                    >
                                        <div className="col-span-12 sm:col-span-6">
                                            <SearchableCombobox
                                                options={partOptions}
                                                value={l.partId}
                                                onChange={(v) => {
                                                    const picked = v ? partById.get(Number(v)) : null;
                                                    const pl = linkedPr?.lines.find(
                                                        (x) => x.partId === Number(v)
                                                    );
                                                    setLines((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      partId: v,
                                                                      qty:
                                                                          row.qty ||
                                                                          (pl
                                                                              ? String(
                                                                                    prLineOutstanding(
                                                                                        pl
                                                                                    )
                                                                                )
                                                                              : ""),
                                                                      unitCost: picked
                                                                          ? String(picked.unitCost)
                                                                          : row.unitCost,
                                                                  }
                                                                : row
                                                        )
                                                    );
                                                }}
                                                placeholder="Select part..."
                                            />
                                        </div>
                                        <div className="col-span-5 sm:col-span-2">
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
                                            {p && (
                                                <div className="mt-0.5 text-[10px] text-muted-foreground">
                                                    {p.unit}
                                                    {prLine
                                                        ? ` · ${prLineOutstanding(prLine)} left`
                                                        : ""}
                                                </div>
                                            )}
                                        </div>
                                        <div className="col-span-5 sm:col-span-3">
                                            <input
                                                type="number"
                                                min={0}
                                                step="0.01"
                                                value={l.unitCost}
                                                onChange={(e) =>
                                                    setLines((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      ...row,
                                                                      unitCost: e.target.value,
                                                                  }
                                                                : row
                                                        )
                                                    )
                                                }
                                                placeholder="Unit cost"
                                                className="w-full rounded-md border border-input bg-background px-2.5 py-2 font-mono text-sm"
                                            />
                                        </div>
                                        <div className="col-span-2 pt-2 text-right sm:col-span-1">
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
                            onClick={() =>
                                setLines((prev) => [...prev, { partId: "", qty: "", unitCost: "" }])
                            }
                            className="mt-2 text-xs underline"
                        >
                            + Add item
                        </button>
                        <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                            <input
                                type="checkbox"
                                checked={updateCost}
                                onChange={(e) => setUpdateCost(e.target.checked)}
                            />
                            Update the register&apos;s unit cost to this delivery&apos;s price
                        </label>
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

                    <div className="flex items-center gap-2 pt-2">
                        {total > 0 && (
                            <span className="text-sm text-muted-foreground">
                                Total <b className="font-mono text-foreground">{formatPeso(total)}</b>
                            </span>
                        )}
                        <div className="ml-auto flex gap-2">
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
                                Save receipt
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
