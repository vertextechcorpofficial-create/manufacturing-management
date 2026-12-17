"use client";

import React, { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
    PART_CATEGORIES,
    PART_UNITS,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.constants";
import { suggestItemCode } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";
import type { MachineItem } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/breakdown.types";
import type { SparePart } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";
import type {
    PartPatchInput,
    RegisterPartInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.schema";

interface PartFormModalProps {
    editingPart: SparePart | null;
    existingParts: SparePart[];
    machines: MachineItem[];
    suppliers: string[];
    onClose: () => void;
    onRegister: (input: RegisterPartInput) => Promise<SparePart>;
    onPatch: (partId: number, input: PartPatchInput) => Promise<SparePart>;
    onSaved: (partId: number) => void;
}

export function PartFormModal({
    editingPart,
    existingParts,
    machines,
    suppliers,
    onClose,
    onRegister,
    onPatch,
    onSaved,
}: PartFormModalProps) {
    const [name, setName] = useState(editingPart?.name ?? "");
    const [category, setCategory] = useState(editingPart?.category ?? "");
    const [itemCode, setItemCode] = useState(editingPart?.itemCode ?? "");
    const [manualCode, setManualCode] = useState(Boolean(editingPart));
    const [mfrPartNo, setMfrPartNo] = useState(editingPart?.mfrPartNo ?? "");
    const [unit, setUnit] = useState(editingPart?.unit ?? "pc");
    const [unitCost, setUnitCost] = useState(editingPart ? String(editingPart.unitCost) : "");
    const [storageLocation, setStorageLocation] = useState(editingPart?.storageLocation ?? "");
    const [openingStock, setOpeningStock] = useState(
        editingPart ? String(editingPart.storeroomQty) : "0"
    );
    const [maintainingLevel, setMaintainingLevel] = useState(
        editingPart ? String(editingPart.maintainingLevel) : ""
    );
    const [supplierName, setSupplierName] = useState(editingPart?.supplierName ?? "");
    const [isGeneralUse, setIsGeneralUse] = useState(editingPart?.isGeneralUse ?? false);
    const [machineIds, setMachineIds] = useState<number[]>(editingPart?.machineIds ?? []);
    const [machineSearch, setMachineSearch] = useState("");
    const [notes, setNotes] = useState(editingPart?.notes ?? "");
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    const filteredMachines = useMemo(() => {
        const q = machineSearch.trim().toLowerCase();
        if (!q) return machines;
        return machines.filter((m) =>
            `${m.name} ${m.classification} ${m.serial} ${m.barcode}`.toLowerCase().includes(q)
        );
    }, [machines, machineSearch]);

    const toggleMachine = (id: number) => {
        setMachineIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErr(null);
        const costNum = parseFloat(unitCost);
        const maintNum = parseInt(maintainingLevel, 10);
        const missing = [
            !name.trim() && "name",
            !category && "category",
            (Number.isNaN(costNum) || costNum < 0) && "unit cost",
            (Number.isNaN(maintNum) || maintNum < 0) && "maintaining level",
        ].filter(Boolean);

        if (missing.length > 0) {
            setErr(`Please fill in: ${missing.join(", ")}.`);
            return;
        }
        if (!isGeneralUse && machineIds.length === 0) {
            setErr('Pick the machines this part is used on, or tick "General use".');
            return;
        }

        setSaving(true);
        try {
            if (editingPart) {
                const updated = await onPatch(editingPart.id, {
                    action: "edit",
                    mfrPartNo: mfrPartNo.trim(),
                    name: name.trim(),
                    category,
                    unit,
                    unitCost: costNum,
                    maintainingLevel: maintNum,
                    storageLocation: storageLocation.trim(),
                    supplierName: supplierName.trim(),
                    isGeneralUse,
                    machineIds: isGeneralUse ? [] : machineIds,
                    notes: notes.trim(),
                });
                toast.success(`${updated.itemCode} updated`);
                onSaved(updated.id);
            } else {
                const created = await onRegister({
                    itemCode: itemCode.trim(),
                    mfrPartNo: mfrPartNo.trim(),
                    name: name.trim(),
                    category,
                    unit,
                    unitCost: costNum,
                    openingStock: Math.max(0, parseInt(openingStock, 10) || 0),
                    maintainingLevel: maintNum,
                    storageLocation: storageLocation.trim(),
                    supplierName: supplierName.trim(),
                    isGeneralUse,
                    machineIds: isGeneralUse ? [] : machineIds,
                    notes: notes.trim(),
                });
                toast.success(`${created.itemCode} registered`);
                onSaved(created.id);
            }
        } catch (error) {
            setErr(error instanceof Error ? error.message : "Failed to save spare part.");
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
                        <h2 className="text-lg font-semibold">
                            {editingPart ? "Edit spare part" : "Register spare part"}
                        </h2>
                        <p className="text-xs text-muted-foreground">
                            {editingPart
                                ? editingPart.itemCode
                                : "Add a part to the spare parts register"}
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
                    <div>
                        <label className="mb-1 block text-xs font-semibold">
                            Name / description <span className="text-red-500">*</span>
                        </label>
                        <input
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. Bearing 6205-2RS"
                            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        />
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Category <span className="text-red-500">*</span>
                            </label>
                            <SearchableCombobox
                                value={category}
                                onChange={(nextCat) => {
                                    setCategory(nextCat);
                                    if (!editingPart && !manualCode) {
                                        setItemCode(
                                            nextCat ? suggestItemCode(nextCat, existingParts) : ""
                                        );
                                    }
                                }}
                                placeholder="Select category..."
                                searchPlaceholder="Search category..."
                                clearable
                                options={PART_CATEGORIES.map((c) => ({ value: c, label: c }))}
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold">Item code</label>
                            <input
                                value={itemCode}
                                readOnly={Boolean(editingPart)}
                                onChange={(e) => {
                                    setItemCode(e.target.value.toUpperCase());
                                    setManualCode(Boolean(e.target.value.trim()));
                                }}
                                placeholder="Auto from category"
                                className={`w-full rounded-md border border-input px-3 py-2 font-mono text-sm uppercase ${
                                    editingPart
                                        ? "bg-muted text-muted-foreground"
                                        : "bg-background"
                                }`}
                            />
                            <p className="mt-0.5 text-[10px] text-muted-foreground">
                                {editingPart
                                    ? "Item codes cannot be changed."
                                    : "Auto-generated or type your own."}
                            </p>
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Manufacturer part no.
                            </label>
                            <input
                                value={mfrPartNo}
                                onChange={(e) => setMfrPartNo(e.target.value)}
                                placeholder="Optional"
                                className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
                            />
                        </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Unit <span className="text-red-500">*</span>
                            </label>
                            <SearchableCombobox
                                value={unit}
                                onChange={(v) => {
                                    if (v) setUnit(v);
                                }}
                                searchPlaceholder="Search unit..."
                                options={PART_UNITS.map((u) => ({ value: u, label: u }))}
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Unit cost (₱) <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={unitCost}
                                onChange={(e) => setUnitCost(e.target.value)}
                                className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Storage location
                            </label>
                            <input
                                value={storageLocation}
                                onChange={(e) => setStorageLocation(e.target.value)}
                                placeholder="e.g. Rack A-3"
                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                            />
                        </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                {editingPart ? "Current storeroom stock" : "Opening stock"}
                            </label>
                            <input
                                type="number"
                                min={0}
                                value={openingStock}
                                readOnly={Boolean(editingPart)}
                                onChange={(e) => setOpeningStock(e.target.value)}
                                className={`w-full rounded-md border border-input px-3 py-2 font-mono text-sm ${
                                    editingPart
                                        ? "bg-muted text-muted-foreground"
                                        : "bg-background"
                                }`}
                            />
                            {editingPart && (
                                <p className="mt-0.5 text-[10px] text-muted-foreground">
                                    Change stock with Receive delivery or Adjust count.
                                </p>
                            )}
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold">
                                Maintaining level <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="number"
                                min={0}
                                value={maintainingLevel}
                                onChange={(e) => setMaintainingLevel(e.target.value)}
                                placeholder="Qty to keep on hand"
                                className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-semibold">Supplier</label>
                        <input
                            list="sp-suppliers-list"
                            value={supplierName}
                            onChange={(e) => setSupplierName(e.target.value)}
                            placeholder="Pick or type supplier name"
                            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        />
                        <datalist id="sp-suppliers-list">
                            {suppliers.map((s) => (
                                <option key={s} value={s} />
                            ))}
                        </datalist>
                    </div>

                    <div>
                        <div className="mb-1 flex items-center justify-between">
                            <label className="text-xs font-semibold">Used on machines</label>
                            <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                                <input
                                    type="checkbox"
                                    checked={isGeneralUse}
                                    onChange={(e) => {
                                        setIsGeneralUse(e.target.checked);
                                        if (e.target.checked) setMachineIds([]);
                                    }}
                                />
                                General use (any machine)
                            </label>
                        </div>
                        {!isGeneralUse && (
                            <div className="rounded-md border border-input p-2">
                                <input
                                    value={machineSearch}
                                    onChange={(e) => setMachineSearch(e.target.value)}
                                    placeholder="Filter machines..."
                                    className="mb-2 w-full rounded border border-input bg-background px-2.5 py-1 text-xs"
                                />
                                <div className="max-h-36 space-y-1 overflow-y-auto">
                                    {filteredMachines.map((m) => (
                                        <label
                                            key={m.id}
                                            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-muted"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={machineIds.includes(m.id)}
                                                onChange={() => toggleMachine(m.id)}
                                            />
                                            <span className="font-medium">{m.name}</span>
                                            <span className="text-muted-foreground">
                                                · {m.classification}
                                            </span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-semibold">Notes</label>
                        <textarea
                            rows={2}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Optional notes"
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
                            {editingPart ? "Save changes" : "Register part"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
