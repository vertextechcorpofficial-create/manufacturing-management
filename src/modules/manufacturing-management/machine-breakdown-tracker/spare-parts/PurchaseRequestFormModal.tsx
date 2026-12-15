"use client";

import React, { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
    PR_ADJUSTMENT_TYPES,
    PR_PAYMENT_TERMS,
    PR_SOURCES,
    PR_URGENCIES,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.constants";
import {
    addDaysYmd,
    daysBetweenYmd,
    formatMoney,
    isPartLowStock,
    lastPurchaseForPart,
    onHandForPart,
    partParticularDefault,
    prTotals,
    todayYmd,
    toOrderForPart,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { formatPeso } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/breakdown.helpers";
import type {
    AuthenticatedActor,
    MediaAttachmentInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/breakdown.types";
import type {
    PurchaseRequest,
    PurchaseRequestAdjustment,
    PurchaseRequestAttachment,
    PurchaseRequestSource,
    PurchaseRequestUrgency,
    SparePartsSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";
import type {
    CreatePurchaseRequestInput,
    PurchaseRequestPatchInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.schema";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";

interface DraftPrLine {
    partId: number;
    particular: string;
    qty: string;
    unitCost: string;
}

interface PurchaseRequestFormModalProps {
    editingPr: PurchaseRequest | null;
    presetSupplier?: string;
    snapshot: SparePartsSnapshot;
    currentUser: AuthenticatedActor;
    onClose: () => void;
    onCreate: (input: CreatePurchaseRequestInput) => Promise<PurchaseRequest>;
    onPatch: (prId: number, input: PurchaseRequestPatchInput) => Promise<PurchaseRequest>;
    onUploadMedia: (file: File) => Promise<MediaAttachmentInput>;
    onSaved: (prId: number) => void;
}

function suggestNextPrNo(existing: PurchaseRequest[]): string {
    const d = new Date();
    const prefix = `PR-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}-`;
    let maxSeq = 0;
    for (const r of existing) {
        if (r.requestNo.startsWith(prefix)) {
            const tail = Number(r.requestNo.slice(prefix.length));
            if (Number.isFinite(tail) && tail > maxSeq) maxSeq = tail;
        }
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

export function PurchaseRequestFormModal({
    editingPr,
    presetSupplier = "",
    snapshot,
    currentUser,
    onClose,
    onCreate,
    onPatch,
    onUploadMedia,
    onSaved,
}: PurchaseRequestFormModalProps) {
    const today = todayYmd();
    const lastPr = snapshot.purchaseRequests[0] ?? null;

    const initialSupplier = editingPr?.supplierName ?? presetSupplier;
    const initialLines: DraftPrLine[] = useMemo(() => {
        if (editingPr) {
            return editingPr.lines.map((l) => ({
                partId: l.partId,
                particular: l.particular,
                qty: String(l.qty),
                unitCost: String(l.unitCost),
            }));
        }
        if (!presetSupplier) return [];
        return snapshot.parts
            .filter(
                (p) =>
                    p.supplierName === presetSupplier &&
                    toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests) > 0
            )
            .map((p) => {
                const lp = lastPurchaseForPart(p.id, snapshot.receipts);
                return {
                    partId: p.id,
                    particular: partParticularDefault(p),
                    qty: String(toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests)),
                    unitCost: String(lp ? lp.unitCost : p.unitCost),
                };
            });
    }, [editingPr, presetSupplier, snapshot]);

    const partById = useMemo(
        () => new Map(snapshot.parts.map((p) => [p.id, p])),
        [snapshot.parts]
    );

    const buildAutoJustification = (draftLines: DraftPrLine[]) => {
        const low = draftLines
            .map((l) => partById.get(l.partId))
            .filter((p): p is NonNullable<typeof p> => Boolean(p && isPartLowStock(p, snapshot.custody)));
        if (low.length === 0) {
            return "Spare parts for maintenance and repair of production equipment.";
        }
        return `To restore stock of maintenance spare parts below maintaining level: ${low
            .map(
                (p) =>
                    `${p.name} (on hand ${onHandForPart(p, snapshot.custody)}, maintaining ${p.maintainingLevel} ${p.unit})`
            )
            .join("; ")}.`;
    };

    const [requestNo, setRequestNo] = useState(
        editingPr?.requestNo ?? suggestNextPrNo(snapshot.purchaseRequests)
    );
    const [requestDate, setRequestDate] = useState(editingPr?.requestDate ?? today);
    const [requestingDept, setRequestingDept] = useState(
        editingPr?.requestingDept ?? lastPr?.requestingDept ?? "Maintenance Department"
    );
    const [supplierName, setSupplierName] = useState(initialSupplier);
    const [sourceType, setSourceType] = useState<PurchaseRequestSource>(
        editingPr?.sourceType ?? lastPr?.sourceType ?? "Local"
    );
    const [poRefNo, setPoRefNo] = useState(
        editingPr && editingPr.poRefNo !== editingPr.requestNo ? editingPr.poRefNo : ""
    );
    const [subtitle, setSubtitle] = useState(
        editingPr?.subtitle ?? lastPr?.subtitle ?? "MAINTENANCE SPARE PARTS"
    );

    const [lines, setLines] = useState<DraftPrLine[]>(initialLines);
    const [adjustments, setAdjustments] = useState<PurchaseRequestAdjustment[]>(
        editingPr?.adjustments ?? []
    );

    const [plannedDate, setPlannedDate] = useState(editingPr?.plannedPurchaseDate ?? today);
    const [targetDate, setTargetDate] = useState(
        editingPr?.targetDeliveryDate ?? addDaysYmd(today, 5)
    );
    const [neededByDate, setNeededByDate] = useState(
        editingPr?.neededByDate ?? addDaysYmd(today, 7)
    );
    const [urgency, setUrgency] = useState<PurchaseRequestUrgency>(editingPr?.urgency ?? "Normal");
    const [paymentTerms, setPaymentTerms] = useState(
        editingPr?.paymentTerms ?? lastPr?.paymentTerms ?? "Cash on Delivery"
    );
    const [justification, setJustification] = useState(
        editingPr?.justification ?? buildAutoJustification(initialLines)
    );
    const [reqPos, setReqPos] = useState(
        editingPr?.signatories.req.pos ?? lastPr?.signatories.req.pos ?? "Maintenance Supervisor"
    );
    const [verName, setVerName] = useState(
        editingPr?.signatories.ver.name ?? lastPr?.signatories.ver.name ?? ""
    );
    const [verPos, setVerPos] = useState(
        editingPr?.signatories.ver.pos ?? lastPr?.signatories.ver.pos ?? "Purchasing Officer"
    );
    const [noteName, setNoteName] = useState(
        editingPr?.signatories.note.name ?? lastPr?.signatories.note.name ?? ""
    );
    const [notePos, setNotePos] = useState(
        editingPr?.signatories.note.pos ?? lastPr?.signatories.note.pos ?? "Finance Manager"
    );
    const [attachments, setAttachments] = useState<PurchaseRequestAttachment[]>(
        editingPr?.attachments ?? []
    );

    const [uploading, setUploading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    const remainingSuggestions = useMemo(() => {
        if (!supplierName.trim()) return [];
        return snapshot.parts.filter(
            (p) =>
                p.supplierName === supplierName.trim() &&
                toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests) > 0 &&
                !lines.some((l) => l.partId === p.id)
        );
    }, [supplierName, snapshot, lines]);

    const addPartOptions = useMemo(() => {
        const usedIds = new Set(lines.map((l) => l.partId));
        return snapshot.parts
            .filter((p) => !usedIds.has(p.id))
            .sort(
                (a, b) =>
                    Number(b.supplierName === supplierName) -
                        Number(a.supplierName === supplierName) ||
                    a.itemCode.localeCompare(b.itemCode)
            )
            .map((p) => {
                const sugg = toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests);
                return {
                    value: String(p.id),
                    label: `${p.itemCode} — ${p.name}`,
                    sub: [
                        p.supplierName === supplierName ? "this supplier" : p.supplierName,
                        sugg > 0 ? `below level · suggest ${sugg}` : `storeroom ${p.storeroomQty}`,
                    ]
                        .filter(Boolean)
                        .join(" · "),
                };
            });
    }, [snapshot, lines, supplierName]);

    const sums = useMemo(
        () =>
            prTotals(
                lines.map((l) => ({ qty: Number(l.qty) || 0, unitCost: Number(l.unitCost) || 0 })),
                adjustments
            ),
        [lines, adjustments]
    );

    const bufferDays = daysBetweenYmd(plannedDate, neededByDate);

    const addPartById = (partId: number) => {
        const p = partById.get(partId);
        if (!p || lines.some((l) => l.partId === partId)) return;
        const lp = lastPurchaseForPart(p.id, snapshot.receipts);
        const sugg = Math.max(1, toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests));
        setLines((prev) => [
            ...prev,
            {
                partId: p.id,
                particular: partParticularDefault(p),
                qty: String(sugg),
                unitCost: String(lp ? lp.unitCost : p.unitCost),
            },
        ]);
    };

    const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (!files.length) return;
        setUploading(true);
        try {
            const uploaded: PurchaseRequestAttachment[] = [];
            for (const f of files) {
                const res = await onUploadMedia(f);
                uploaded.push({
                    directusFileId: res.directusFileId,
                    fileName: res.fileName || f.name,
                });
            }
            setAttachments((prev) => [...prev, ...uploaded]);
        } catch (error) {
            setErr(error instanceof Error ? error.message : "Upload failed.");
        } finally {
            setUploading(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErr(null);

        if (!requestNo.trim()) return setErr("Enter the Request No.");
        if (!supplierName.trim()) return setErr("Enter the supplier.");
        if (lines.length === 0) return setErr("Add at least one spare part.");
        if (targetDate < plannedDate) {
            return setErr("Target delivery cannot be before planned purchase date.");
        }
        if (neededByDate < plannedDate) {
            return setErr("Required / need date cannot be before planned purchase date.");
        }
        if (sums.total < 0) return setErr("Total request cannot be below zero.");

        const payload: CreatePurchaseRequestInput = {
            requestNo: requestNo.trim(),
            supplierName: supplierName.trim(),
            subtitle: subtitle.trim() || "MAINTENANCE SPARE PARTS",
            requestDate,
            requestingDept: requestingDept.trim(),
            sourceType,
            poRefNo: poRefNo.trim(),
            plannedPurchaseDate: plannedDate,
            targetDeliveryDate: targetDate,
            neededByDate,
            urgency,
            paymentTerms: paymentTerms.trim(),
            justification: justification.trim(),
            lines: lines.map((l) => ({
                partId: l.partId,
                particular: l.particular.trim(),
                qty: parseInt(l.qty, 10) || 0,
                unitCost: parseFloat(l.unitCost) || 0,
            })),
            adjustments,
            signatories: {
                req: { name: currentUser.name, pos: reqPos.trim() },
                ver: { name: verName.trim(), pos: verPos.trim() },
                note: { name: noteName.trim(), pos: notePos.trim() },
            },
            attachments,
        };

        setSaving(true);
        try {
            if (editingPr) {
                const updated = await onPatch(editingPr.id, { action: "edit", ...payload });
                toast.success(`${updated.requestNo} updated`);
                onSaved(updated.id);
            } else {
                const created = await onCreate(payload);
                toast.success(`${created.requestNo} created`);
                onSaved(created.id);
            }
        } catch (error) {
            setErr(error instanceof Error ? error.message : "Failed to save purchase request.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 sm:items-center sm:p-4"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex h-full w-full flex-col overflow-hidden bg-background shadow-2xl sm:h-auto sm:max-h-[92vh] sm:max-w-5xl sm:rounded-2xl">
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <h2 className="text-lg font-semibold">
                            {editingPr ? `Edit ${editingPr.requestNo}` : "New purchase request"}
                        </h2>
                        <p className="text-xs text-muted-foreground">
                            Everything here prints on the Purchase Order Request Form (Excel / PDF).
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

                <form
                    onSubmit={handleSubmit}
                    className="grid flex-1 items-start gap-5 overflow-y-auto bg-muted/30 p-5 lg:grid-cols-[minmax(0,1fr)_240px]"
                >
                    <div className="space-y-4">
                        {/* 1. Request info */}
                        <section className="rounded-xl border bg-card p-4">
                            <h3 className="mb-3 text-sm font-semibold">1. Request information</h3>
                            <div className="grid gap-3 sm:grid-cols-3">
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        Request No. <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        value={requestNo}
                                        onChange={(e) => setRequestNo(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        Request date <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="date"
                                        value={requestDate}
                                        onChange={(e) => setRequestDate(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        Source <span className="text-red-500">*</span>
                                    </label>
                                    <SearchableCombobox
                                        value={sourceType}
                                        onChange={(v) => {
                                            if (v) setSourceType(v as PurchaseRequestSource);
                                        }}
                                        searchPlaceholder="Search source..."
                                        options={PR_SOURCES.map((s) => ({ value: s, label: s }))}
                                    />
                                </div>
                                <div className="sm:col-span-2">
                                    <label className="mb-1 block text-xs font-semibold">
                                        Supplier <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        list="pr-sup-list"
                                        value={supplierName}
                                        onChange={(e) => setSupplierName(e.target.value)}
                                        placeholder="Pick or type supplier"
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    />
                                    <datalist id="pr-sup-list">
                                        {snapshot.suppliers.map((s) => (
                                            <option key={s} value={s} />
                                        ))}
                                    </datalist>
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        PO / Reference No.
                                    </label>
                                    <input
                                        value={poRefNo}
                                        onChange={(e) => setPoRefNo(e.target.value)}
                                        placeholder="Same as request no."
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        Requesting department{" "}
                                        <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        value={requestingDept}
                                        onChange={(e) => setRequestingDept(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    />
                                </div>
                                <div className="sm:col-span-2">
                                    <label className="mb-1 block text-xs font-semibold">
                                        Form subtitle
                                    </label>
                                    <input
                                        value={subtitle}
                                        onChange={(e) => setSubtitle(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    />
                                </div>
                            </div>
                        </section>

                        {/* 2. Items & adjustments */}
                        <section className="rounded-xl border bg-card p-4">
                            <h3 className="mb-3 text-sm font-semibold">
                                2. Purchase details ({lines.length} item
                                {lines.length === 1 ? "" : "s"})
                            </h3>

                            {lines.length > 0 && (
                                <div className="mb-3 overflow-x-auto">
                                    <table className="w-full min-w-[540px] text-sm">
                                        <thead className="text-[11px] text-muted-foreground">
                                            <tr>
                                                <th className="pb-2 text-left">Particular *</th>
                                                <th className="w-24 pb-2 text-left">Qty *</th>
                                                <th className="w-32 pb-2 text-right">
                                                    Unit cost *
                                                </th>
                                                <th className="w-24 pb-2 text-right">Total</th>
                                                <th className="w-8" />
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {lines.map((l, idx) => {
                                                const p = partById.get(l.partId);
                                                const lp = lastPurchaseForPart(
                                                    l.partId,
                                                    snapshot.receipts
                                                );
                                                return (
                                                    <tr key={l.partId} className="border-t align-top">
                                                        <td className="py-2 pr-2">
                                                            <input
                                                                value={l.particular}
                                                                onChange={(e) =>
                                                                    setLines((prev) =>
                                                                        prev.map((x, i) =>
                                                                            i === idx
                                                                                ? {
                                                                                      ...x,
                                                                                      particular:
                                                                                          e.target
                                                                                              .value,
                                                                                  }
                                                                                : x
                                                                        )
                                                                    )
                                                                }
                                                                className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm"
                                                            />
                                                            {p && (
                                                                <div className="mt-0.5 text-[10px] text-muted-foreground">
                                                                    {p.itemCode} · storeroom{" "}
                                                                    {p.storeroomQty} / maintaining{" "}
                                                                    {p.maintainingLevel} {p.unit}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="py-2 pr-2">
                                                            <input
                                                                type="number"
                                                                min={1}
                                                                value={l.qty}
                                                                onChange={(e) =>
                                                                    setLines((prev) =>
                                                                        prev.map((x, i) =>
                                                                            i === idx
                                                                                ? {
                                                                                      ...x,
                                                                                      qty: e.target
                                                                                          .value,
                                                                                  }
                                                                                : x
                                                                        )
                                                                    )
                                                                }
                                                                className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-right font-mono text-sm"
                                                            />
                                                        </td>
                                                        <td className="py-2 pr-2">
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                step="0.01"
                                                                value={l.unitCost}
                                                                onChange={(e) =>
                                                                    setLines((prev) =>
                                                                        prev.map((x, i) =>
                                                                            i === idx
                                                                                ? {
                                                                                      ...x,
                                                                                      unitCost:
                                                                                          e.target
                                                                                              .value,
                                                                                  }
                                                                                : x
                                                                        )
                                                                    )
                                                                }
                                                                className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-right font-mono text-sm"
                                                            />
                                                            <div className="mt-0.5 text-right text-[10px] text-muted-foreground">
                                                                {lp
                                                                    ? `last ${formatPeso(lp.unitCost)}`
                                                                    : "register cost"}
                                                            </div>
                                                        </td>
                                                        <td className="py-3 pr-2 text-right font-mono text-xs">
                                                            {formatMoney(
                                                                (Number(l.qty) || 0) *
                                                                    (Number(l.unitCost) || 0)
                                                            )}
                                                        </td>
                                                        <td className="py-2 text-right">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setLines((prev) =>
                                                                        prev.filter(
                                                                            (_, i) => i !== idx
                                                                        )
                                                                    )
                                                                }
                                                                className="rounded p-1 text-muted-foreground hover:text-red-600"
                                                            >
                                                                ✕
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                                <div className="min-w-[240px] flex-1">
                                    <SearchableCombobox
                                        options={addPartOptions}
                                        value=""
                                        onChange={(v) => {
                                            if (v) addPartById(Number(v));
                                        }}
                                        placeholder="+ Add a registered spare part..."
                                        searchPlaceholder="Search item code or name..."
                                    />
                                </div>
                                {remainingSuggestions.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            remainingSuggestions.forEach((p) => addPartById(p.id))
                                        }
                                        className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                                    >
                                        + Add {remainingSuggestions.length} below maintaining level
                                    </button>
                                )}
                            </div>

                            {/* Fees & deductions */}
                            <div className="mt-4">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="mr-1 text-[11px] font-semibold uppercase text-muted-foreground">
                                        Fees &amp; deductions
                                    </span>
                                    {(
                                        Object.entries(PR_ADJUSTMENT_TYPES) as Array<
                                            [
                                                PurchaseRequestAdjustment["type"],
                                                { label: string; sign: 1 | -1 },
                                            ]
                                        >
                                    ).map(([type, cfg]) => (
                                        <button
                                            key={type}
                                            type="button"
                                            onClick={() =>
                                                setAdjustments((prev) => [
                                                    ...prev,
                                                    {
                                                        type,
                                                        label: cfg.label,
                                                        amount: 0,
                                                        sign: cfg.sign,
                                                    },
                                                ])
                                            }
                                            className={`rounded-full border px-2.5 py-0.5 text-xs ${
                                                cfg.sign > 0
                                                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                                    : "border-red-200 bg-red-50 text-red-700"
                                            }`}
                                        >
                                            {cfg.sign > 0 ? "+" : "−"} {cfg.label}
                                        </button>
                                    ))}
                                </div>

                                {adjustments.length > 0 && (
                                    <div className="mt-2 space-y-2">
                                        {adjustments.map((a, idx) => (
                                            <div key={idx} className="flex items-center gap-2">
                                                <input
                                                    value={a.label}
                                                    onChange={(e) =>
                                                        setAdjustments((prev) =>
                                                            prev.map((x, i) =>
                                                                i === idx
                                                                    ? { ...x, label: e.target.value }
                                                                    : x
                                                            )
                                                        )
                                                    }
                                                    className="flex-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-sm italic"
                                                />
                                                <span
                                                    className={`w-4 text-center font-semibold ${
                                                        a.sign < 0
                                                            ? "text-red-600"
                                                            : "text-emerald-700"
                                                    }`}
                                                >
                                                    {a.sign < 0 ? "−" : "+"}
                                                </span>
                                                <input
                                                    type="number"
                                                    min={0}
                                                    step="0.01"
                                                    value={a.amount || ""}
                                                    onChange={(e) =>
                                                        setAdjustments((prev) =>
                                                            prev.map((x, i) =>
                                                                i === idx
                                                                    ? {
                                                                          ...x,
                                                                          amount:
                                                                              parseFloat(
                                                                                  e.target.value
                                                                              ) || 0,
                                                                      }
                                                                    : x
                                                            )
                                                        )
                                                    }
                                                    placeholder="Amount"
                                                    className="w-28 rounded-md border border-input bg-background px-2 py-1.5 text-right font-mono text-sm"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setAdjustments((prev) =>
                                                            prev.filter((_, i) => i !== idx)
                                                        )
                                                    }
                                                    className="rounded p-1 text-muted-foreground hover:text-red-600"
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </section>

                        {/* 3. Delivery & urgency */}
                        <section className="rounded-xl border bg-card p-4">
                            <h3 className="mb-3 text-sm font-semibold">3. Delivery &amp; urgency</h3>
                            <div className="grid gap-3 sm:grid-cols-3">
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        Planned purchase date *
                                    </label>
                                    <input
                                        type="date"
                                        value={plannedDate}
                                        onChange={(e) => setPlannedDate(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        Target delivery date *
                                    </label>
                                    <input
                                        type="date"
                                        value={targetDate}
                                        onChange={(e) => setTargetDate(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        Required / need date *
                                    </label>
                                    <input
                                        type="date"
                                        value={neededByDate}
                                        onChange={(e) => setNeededByDate(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    />
                                    {bufferDays !== null && (
                                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                                            Days buffer: <b>{bufferDays}</b>
                                        </p>
                                    )}
                                </div>
                                <div className="sm:col-span-2">
                                    <label className="mb-1 block text-xs font-semibold">
                                        Urgency status *
                                    </label>
                                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                                        {PR_URGENCIES.map((u) => (
                                            <button
                                                key={u}
                                                type="button"
                                                onClick={() => setUrgency(u)}
                                                className={`rounded-md py-1.5 text-sm font-medium ${
                                                    urgency === u
                                                        ? u === "Critical"
                                                            ? "bg-red-600 text-white"
                                                            : u === "Urgent"
                                                              ? "bg-amber-500 text-white"
                                                              : "bg-foreground text-background"
                                                        : "text-muted-foreground hover:bg-background"
                                                }`}
                                            >
                                                {u}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-semibold">
                                        Payment terms *
                                    </label>
                                    <input
                                        list="pr-pay-terms"
                                        value={paymentTerms}
                                        onChange={(e) => setPaymentTerms(e.target.value)}
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    />
                                    <datalist id="pr-pay-terms">
                                        {PR_PAYMENT_TERMS.map((t) => (
                                            <option key={t} value={t} />
                                        ))}
                                    </datalist>
                                </div>
                            </div>
                        </section>

                        {/* 4. Justification */}
                        <section className="rounded-xl border bg-card p-4">
                            <h3 className="mb-2 text-sm font-semibold">
                                4. Justification / remarks *
                            </h3>
                            <textarea
                                rows={3}
                                value={justification}
                                onChange={(e) => setJustification(e.target.value)}
                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                            />
                        </section>

                        {/* 5. Signatories & Attachments */}
                        <section className="rounded-xl border bg-card p-4">
                            <h3 className="mb-3 text-sm font-semibold">
                                5. Approval signatories &amp; attachments
                            </h3>
                            <div className="grid gap-3 sm:grid-cols-3">
                                <div className="rounded-md border bg-muted/30 p-2.5">
                                    <div className="mb-1 text-[11px] font-semibold text-muted-foreground">
                                        Requested by
                                    </div>
                                    <input
                                        value={currentUser.name}
                                        readOnly
                                        className="w-full rounded border bg-muted px-2 py-1 text-sm text-muted-foreground"
                                    />
                                    <input
                                        value={reqPos}
                                        onChange={(e) => setReqPos(e.target.value)}
                                        placeholder="Position *"
                                        className="mt-1.5 w-full rounded border border-input bg-background px-2 py-1 text-sm"
                                    />
                                </div>
                                <div className="rounded-md border bg-muted/30 p-2.5">
                                    <div className="mb-1 text-[11px] font-semibold text-muted-foreground">
                                        Verified by
                                    </div>
                                    <input
                                        value={verName}
                                        onChange={(e) => setVerName(e.target.value)}
                                        placeholder="Name"
                                        className="w-full rounded border border-input bg-background px-2 py-1 text-sm"
                                    />
                                    <input
                                        value={verPos}
                                        onChange={(e) => setVerPos(e.target.value)}
                                        placeholder="Position"
                                        className="mt-1.5 w-full rounded border border-input bg-background px-2 py-1 text-sm"
                                    />
                                </div>
                                <div className="rounded-md border bg-muted/30 p-2.5">
                                    <div className="mb-1 text-[11px] font-semibold text-muted-foreground">
                                        Noted by
                                    </div>
                                    <input
                                        value={noteName}
                                        onChange={(e) => setNoteName(e.target.value)}
                                        placeholder="Name"
                                        className="w-full rounded border border-input bg-background px-2 py-1 text-sm"
                                    />
                                    <input
                                        value={notePos}
                                        onChange={(e) => setNotePos(e.target.value)}
                                        placeholder="Position"
                                        className="mt-1.5 w-full rounded border border-input bg-background px-2 py-1 text-sm"
                                    />
                                </div>
                            </div>

                            <div className="mt-3">
                                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed border-input px-3 py-3 text-xs text-muted-foreground hover:bg-muted/40">
                                    {uploading
                                        ? "Uploading..."
                                        : "📎 Add quotation or cart screenshots (optional)"}
                                    <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        disabled={uploading}
                                        onChange={handleUploadAttachment}
                                        className="hidden"
                                    />
                                </label>
                                {attachments.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-2">
                                        {attachments.map((att, i) => (
                                            <span
                                                key={`${att.directusFileId}-${i}`}
                                                className="inline-flex items-center gap-1 rounded border bg-muted px-2 py-1 text-xs"
                                            >
                                                {att.fileName}
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setAttachments((prev) =>
                                                            prev.filter((_, idx) => idx !== i)
                                                        )
                                                    }
                                                    className="text-muted-foreground hover:text-red-600"
                                                >
                                                    ✕
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </section>

                        {err && (
                            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                                {err}
                            </div>
                        )}
                    </div>

                    {/* Sticky Summary Sidebar */}
                    <aside className="space-y-3 lg:sticky lg:top-0">
                        <div className="rounded-xl border bg-card p-4">
                            <div className="text-[11px] font-semibold uppercase text-muted-foreground">
                                Total request
                            </div>
                            <div className="mt-1 font-mono text-2xl font-semibold">
                                {formatPeso(sums.total)}
                            </div>
                            <dl className="mt-3 space-y-1 text-xs">
                                <div className="flex justify-between">
                                    <dt className="text-muted-foreground">
                                        Items ({lines.length})
                                    </dt>
                                    <dd className="font-mono">{formatMoney(sums.subtotal)}</dd>
                                </div>
                                <div className="flex justify-between">
                                    <dt className="text-muted-foreground">Fees</dt>
                                    <dd className="font-mono text-emerald-700">
                                        +{formatMoney(sums.fees)}
                                    </dd>
                                </div>
                                <div className="flex justify-between">
                                    <dt className="text-muted-foreground">Deductions</dt>
                                    <dd className="font-mono text-red-600">
                                        −{formatMoney(sums.deductions)}
                                    </dd>
                                </div>
                            </dl>
                        </div>

                        <div className="flex flex-col gap-2">
                            <button
                                type="submit"
                                disabled={saving || uploading}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:opacity-50"
                            >
                                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                                {editingPr ? "Save changes" : "Save request"}
                            </button>
                            <button
                                type="button"
                                onClick={onClose}
                                className="w-full rounded-md border border-input bg-background px-4 py-2 text-sm"
                            >
                                Cancel
                            </button>
                        </div>
                    </aside>
                </form>
            </div>
        </div>
    );
}
