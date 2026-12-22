/* eslint-disable */
"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Trash2, Info, Check, Building2, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OverheadType, ChartOfAccount, VersionOverheadItem } from "../types";
import { CreatableSelect } from "./CreatableSelect";
import { toast } from "sonner";

export type { VersionOverheadItem };

interface OverheadManagementTabProps {
    overheadTypes?: OverheadType[];
    setOverheadTypes?: React.Dispatch<React.SetStateAction<OverheadType[]>>;
    editedVersionDetails: any;
    setEditedVersionDetails: React.Dispatch<React.SetStateAction<any>>;
    setHasUnsavedChanges: (val: boolean) => void;
    /** When true, all fields are read-only. */
    isVersionLocked?: boolean;
}

export const OverheadManagementTab: React.FC<OverheadManagementTabProps> = ({
    overheadTypes = [],
    setOverheadTypes,
    editedVersionDetails,
    setEditedVersionDetails,
    setHasUnsavedChanges,
    isVersionLocked = false,
}) => {
    // Local list of db overhead types fetched if not passed from parent
    const [fetchedOverheadTypes, setFetchedOverheadTypes] = useState<OverheadType[]>([]);
    const [chartOfAccounts, setChartOfAccounts] = useState<ChartOfAccount[]>([]);
    const [loadingCoa, setLoadingCoa] = useState(false);

    // Modal state for formal Overhead Type Registration linked to Chart of Accounts
    const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
    const [regName, setRegName] = useState("");
    const [regCoaId, setRegCoaId] = useState("");
    const [regDescription, setRegDescription] = useState("");
    const [isSubmittingReg, setIsSubmittingReg] = useState(false);
    const hasFetchedOverheadTypesRef = useRef(false);

    useEffect(() => {
        if (overheadTypes && overheadTypes.length > 0) return;
        if (hasFetchedOverheadTypesRef.current) return;
        hasFetchedOverheadTypesRef.current = true;

        fetch("/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-overhead/overhead-types", { cache: "no-store" })
            .then(async (res) => {
                if (!res.ok) {
                    const errData = await res.json().catch(() => ({}));
                    throw new Error(errData.error || "Failed to load overhead types.");
                }
                return res.json();
            })
            .then((data) => {
                if (Array.isArray(data)) {
                    setFetchedOverheadTypes(data);
                    if (setOverheadTypes) {
                        setOverheadTypes(data);
                    }
                }
            })
            .catch((err) => {
                console.error("Failed fetching overhead types:", err);
                toast.error(err instanceof Error ? err.message : "Failed to load overhead types.");
            });
    }, [overheadTypes, setOverheadTypes]);

    // Load Chart of Accounts when registration modal opens
    useEffect(() => {
        if (isRegisterModalOpen && chartOfAccounts.length === 0) {
            setLoadingCoa(true);
            fetch("/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-overhead/chart-of-accounts", { cache: "no-store" })
                .then(async (res) => {
                    if (!res.ok) {
                        const errData = await res.json().catch(() => ({}));
                        throw new Error(errData.error || "Failed to load Chart of Accounts.");
                    }
                    return res.json();
                })
                .then((payload) => {
                    const data = Array.isArray(payload) ? payload : payload?.data || [];
                    if (Array.isArray(data)) {
                        setChartOfAccounts(data.map((account: {
                            coaId?: number;
                            coa_id?: number;
                            glCode?: string | null;
                            gl_code?: string | null;
                            accountTitle?: string;
                            account_title?: string;
                        }) => ({
                            coa_id: Number(account.coaId ?? account.coa_id),
                            gl_code: (account.glCode ?? account.gl_code) || undefined,
                            account_title: account.accountTitle || account.account_title || "Untitled Account",
                            status: "active",
                        })));
                    }
                })
                .catch((err) => {
                    console.error("Failed fetching chart of accounts:", err);
                    toast.error(err instanceof Error ? err.message : "Failed to load Chart of Accounts.");
                })
                .finally(() => setLoadingCoa(false));
        }
    }, [isRegisterModalOpen, chartOfAccounts.length]);

    const activeOverheadTypes = useMemo(() => {
        return (overheadTypes && overheadTypes.length > 0) ? overheadTypes : fetchedOverheadTypes;
    }, [overheadTypes, fetchedOverheadTypes]);

    const overheadOptions = useMemo(() => {
        return activeOverheadTypes.map((t) => {
            const coaObj = typeof t.coa_id === "object" && t.coa_id !== null ? t.coa_id : null;
            const coaLabel = coaObj?.gl_code 
                ? ` [${coaObj.gl_code}] ${coaObj.account_title || ""}`
                : coaObj?.account_title 
                    ? ` - ${coaObj.account_title}`
                    : "";
            return {
                value: String(t.id),
                label: `${t.overhead_name}${coaLabel}`
            };
        });
    }, [activeOverheadTypes]);

    const coaOptions = useMemo(() => {
        return chartOfAccounts.map((account) => {
            const glPart = account.gl_code ? `[${account.gl_code}] ` : "";
            const titlePart = account.account_title || "Untitled Account";
            return {
                value: String(account.coa_id),
                label: `${glPart}${titlePart}`
            };
        });
    }, [chartOfAccounts]);

    // Derive overhead items strictly from active version details state
    const overheadItems: VersionOverheadItem[] = useMemo(() => {
        if (editedVersionDetails?.overhead_items && Array.isArray(editedVersionDetails.overhead_items)) {
            return editedVersionDetails.overhead_items;
        }
        // If legacy custom_overhead float exists, represent it as initial version record
        const currentCustom = Number(editedVersionDetails?.custom_overhead || 0);
        if (currentCustom > 0) {
            return [
                {
                    id: "init-version-ov-1",
                    overhead_name: "General Factory Overhead",
                    cost_per_unit: currentCustom,
                    is_active: true,
                    remarks: "Configured version custom overhead"
                }
            ];
        }
        return [];
    }, [editedVersionDetails?.overhead_items, editedVersionDetails?.custom_overhead]);

    const [selectedTypeId, setSelectedTypeId] = useState<string>("");
    const [customOverheadName, setCustomOverheadName] = useState<string>("");
    const [newCostPerUnit, setNewCostPerUnit] = useState<string>("");
    const [newAllocationBasis, setNewAllocationBasis] = useState<"per_unit" | "per_batch">("per_unit");
    const [newRemarks, setNewRemarks] = useState<string>("");
    const [isAdding, setIsAdding] = useState(false);
    const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});

    const versionKey = `${editedVersionDetails?.draft_id ?? ""}-${editedVersionDetails?.version_id ?? ""}`;
    useEffect(() => {
        setCostDrafts({});
    }, [versionKey]);

    const baseQuantity = Math.max(1, Number(editedVersionDetails?.base_quantity) || 1);

    const getUnitOverheadCost = React.useCallback((item: VersionOverheadItem): number => {
        const rawCost = Number(item.cost_per_unit) || 0;
        if (!Number.isFinite(rawCost)) return 0;
        const basis = String(item.allocation_basis || "per_unit").toLowerCase().trim();
        if (basis === "per_batch") {
            return rawCost / baseQuantity;
        }
        return rawCost;
    }, [baseQuantity]);

    // Calculate total active overhead cost per unit
    const totalActiveOverhead = useMemo(() => {
        return overheadItems
            .filter((item) => item.is_active)
            .reduce((sum, item) => sum + getUnitOverheadCost(item), 0);
    }, [overheadItems, getUnitOverheadCost]);

    const updateOverheadItems = (updated: VersionOverheadItem[]) => {
        const total = updated
            .filter((item) => item.is_active)
            .reduce((sum, item) => sum + getUnitOverheadCost(item), 0);
        const roundedTotal = Math.round(total * 10000) / 10000;
        setEditedVersionDetails((prev: any) => ({
            ...prev,
            custom_overhead: roundedTotal,
            overhead_items: updated
        }));
        setHasUnsavedChanges(true);
    };

    const handleUpdateItem = (id: string, field: keyof VersionOverheadItem, value: any) => {
        const updated = overheadItems.map((item) => (item.id === id ? { ...item, [field]: value } : item));
        updateOverheadItems(updated);
    };

    const handleDeleteItem = (id: string) => {
        const updated = overheadItems.filter((item) => item.id !== id);
        updateOverheadItems(updated);
    };

    const handleToggleActive = (id: string) => {
        const updated = overheadItems.map((item) => (item.id === id ? { ...item, is_active: !item.is_active } : item));
        updateOverheadItems(updated);
    };

    // Formal Registration Handler (Linked to Chart of Accounts)
    const handleRegisterNewOverheadType = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!regName.trim()) {
            toast.error("Overhead type name is required.");
            return;
        }
        if (!regCoaId) {
            toast.error("Please select a Chart of Accounts (COA) GL account.");
            return;
        }

        setIsSubmittingReg(true);
        try {
            const res = await fetch("/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-overhead/overhead-types", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: regName.trim(),
                    coa_id: Number(regCoaId),
                    description: regDescription.trim() || undefined
                })
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || "Failed to register overhead type");
            }

            const data = await res.json();
            if (data.success && data.type) {
                const newType = data.type;
                const refreshRes = await fetch("/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-overhead/overhead-types");
                if (refreshRes.ok) {
                    const newTypes = await refreshRes.json();
                    setFetchedOverheadTypes(newTypes);
                    if (setOverheadTypes) setOverheadTypes(newTypes);
                }
                setSelectedTypeId(String(newType.id));
                setCustomOverheadName(newType.overhead_name);
                toast.success(`Registered overhead type "${newType.overhead_name}" linked to COA!`);
                setIsRegisterModalOpen(false);
                setRegName("");
                setRegCoaId("");
                setRegDescription("");
            }
        } catch (err) {
            console.error("Error registering new overhead type:", err);
            toast.error(err instanceof Error ? err.message : "Failed to register overhead type.");
        } finally {
            setIsSubmittingReg(false);
        }
    };

    const handleAddOverhead = (e: React.FormEvent) => {
        e.preventDefault();

        let finalName = customOverheadName.trim();
        let finalTypeId: number | undefined = undefined;

        const matched = activeOverheadTypes.find((t) => String(t.id) === selectedTypeId);
        if (matched) {
            finalName = matched.overhead_name;
            finalTypeId = matched.id;
        }

        if (!finalName) {
            toast.error("Please select an overhead type from the catalog.");
            return;
        }

        const duplicateExists = overheadItems.some((existing) => {
            if (finalTypeId && existing.overhead_type_id && Number(existing.overhead_type_id) === finalTypeId) {
                return true;
            }
            return existing.overhead_name.trim().toLowerCase() === finalName.toLowerCase();
        });
        if (duplicateExists) {
            toast.error(`"${finalName}" is already in this version's overhead list.`);
            return;
        }

        const costVal = parseFloat(newCostPerUnit);
        if (newCostPerUnit.trim() === "" || !Number.isFinite(costVal) || costVal <= 0) {
            toast.error("Overhead cost must be greater than 0.");
            return;
        }

        const newItem: VersionOverheadItem = {
            id: `ov-${Date.now()}`,
            overhead_type_id: finalTypeId,
            overhead_name: finalName,
            cost_per_unit: costVal,
            allocation_basis: newAllocationBasis,
            is_active: true,
            remarks: newRemarks.trim() || undefined
        };

        const updated = [...overheadItems, newItem];
        updateOverheadItems(updated);
        setSelectedTypeId("");
        setCustomOverheadName("");
        setNewCostPerUnit("");
        setNewAllocationBasis("per_unit");
        setNewRemarks("");
        setIsAdding(false);
    };

    return (
        <div className="space-y-4">
            {/* Compact Summary & Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 bg-card border border-border rounded-xl p-4 shadow-2xs">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <div className="space-y-0.5">
                        <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">
                            Total Manufacturing Overhead
                        </span>
                        <div className="flex items-baseline gap-2">
                            <span className="text-xl font-black text-foreground font-mono">
                                ₱{totalActiveOverhead.toFixed(4)}
                            </span>
                            <span className="text-xs font-semibold text-muted-foreground">/ unit</span>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground border-l pl-4 border-border/60">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {overheadItems.filter((i) => i.is_active).length} active item(s)
                        </span>
                        <span>•</span>
                        <span className="rounded-full border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-foreground">
                            Per Unit / Per Batch
                        </span>
                        <span>•</span>
                        <span>Batch: {baseQuantity.toLocaleString()} units</span>
                    </div>
                </div>
                {!isVersionLocked && (
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant="outline"
                            onClick={() => setIsRegisterModalOpen(true)}
                            className="inline-flex items-center gap-1.5 h-9 text-xs rounded-lg shadow-2xs border-primary/30 text-primary hover:bg-primary/10"
                        >
                            <BookOpen className="h-3.5 w-3.5" /> Register Overhead Type to COA
                        </Button>
                        <Button
                            onClick={() => setIsAdding(true)}
                            className="inline-flex items-center gap-1.5 h-9 text-xs rounded-lg shadow-2xs"
                        >
                            <Plus className="h-3.5 w-3.5" /> Add Overhead Item
                        </Button>
                    </div>
                )}
            </div>

            {/* Add New Item Form */}
            <AnimatePresence>
            {isAdding && (
                <motion.form
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.15 }}
                    onSubmit={handleAddOverhead}
                    className="bg-card border border-primary/30 rounded-xl p-4 shadow-md space-y-4"
                >
                    <div className="flex justify-between items-center border-b pb-2">
                        <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                            <Plus className="h-3.5 w-3.5 text-primary" /> Add Overhead Item from Catalog
                        </h4>
                        <span className="text-[10px] text-muted-foreground font-semibold">
                            Allocation: {newAllocationBasis === "per_batch" ? `Per Batch (${baseQuantity.toLocaleString()} units)` : "Per Unit"}
                        </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div className="space-y-1 sm:col-span-2">
                            <div className="flex justify-between items-center">
                                <label className="text-[11px] font-semibold text-muted-foreground">Search / Select Overhead Type *</label>
                                <button
                                    type="button"
                                    onClick={() => setIsRegisterModalOpen(true)}
                                    className="text-[10px] text-primary hover:underline font-semibold flex items-center gap-1"
                                >
                                    + Register New Type to COA
                                </button>
                            </div>
                            <CreatableSelect
                                options={overheadOptions}
                                value={selectedTypeId}
                                onValueChange={(val) => {
                                    setSelectedTypeId(val);
                                    const matched = activeOverheadTypes.find((t) => String(t.id) === val);
                                    if (matched) {
                                        setCustomOverheadName(matched.overhead_name);
                                    }
                                }}
                                placeholder="Search catalog overhead type..."
                                className="h-9 text-xs"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-muted-foreground">Allocation Basis</label>
                            <select
                                value={newAllocationBasis}
                                onChange={(e) => setNewAllocationBasis(e.target.value === "per_batch" ? "per_batch" : "per_unit")}
                                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary h-9 font-medium"
                            >
                                <option value="per_unit">Per Unit</option>
                                <option value="per_batch">Per Batch</option>
                            </select>
                        </div>

                        <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-muted-foreground">
                                {newAllocationBasis === "per_batch" ? "Cost per Batch (₱) *" : "Cost per Unit (₱) *"}
                            </label>
                            <input
                                type="number"
                                step="0.0001"
                                min="0"
                                required
                                placeholder="0.0000"
                                value={newCostPerUnit}
                                onFocus={(e) => e.target.select()}
                                onClick={(e) => (e.target as HTMLInputElement).select()}
                                onChange={(e) => setNewCostPerUnit(e.target.value)}
                                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary h-9"
                            />
                            {newAllocationBasis === "per_batch" && Number(newCostPerUnit) > 0 && (
                                <p className="text-[10px] text-muted-foreground font-mono">
                                    = ₱{(Number(newCostPerUnit) / baseQuantity).toFixed(4)} / unit
                                </p>
                            )}
                        </div>

                        <div className="space-y-1 sm:col-span-4">
                            <label className="text-[11px] font-semibold text-muted-foreground">Remarks / Notes</label>
                            <input
                                type="text"
                                placeholder="Optional description or allocation details..."
                                value={newRemarks}
                                onChange={(e) => setNewRemarks(e.target.value)}
                                className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary"
                            />
                        </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setIsAdding(false)}
                            className="h-8 text-xs px-3"
                        >
                            Cancel
                        </Button>
                        <Button type="submit" className="h-8 text-xs px-4">
                            Add to Version
                        </Button>
                    </div>
                </motion.form>
            )}
            </AnimatePresence>

            {/* Overhead Items Table */}
            <div className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
                <div className="px-4 py-3 border-b bg-muted/20 flex justify-between items-center">
                    <span className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-primary" /> Version Overhead Allocations ({overheadItems.length})
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                        All rates in ₱ per finished unit
                    </span>
                </div>

                {overheadItems.length === 0 ? (
                    <div className="p-12 text-center text-muted-foreground space-y-2">
                        <Info className="h-8 w-8 mx-auto mb-1 opacity-40 text-primary" />
                        <p className="text-xs font-bold text-foreground">
                            {isVersionLocked
                                ? "No overhead items allocated to this version."
                                : "No overhead items allocated to this version yet."}
                        </p>
                        <p className="text-[11px] text-muted-foreground max-w-sm mx-auto">
                            {isVersionLocked
                                ? "This version is locked in read-only mode. Overhead items and allocation rates cannot be modified."
                                : "Click \"Add Overhead Item\" to select overhead types from the database catalog."}
                        </p>
                        {!isVersionLocked && (
                            <button
                                type="button"
                                onClick={() => setIsAdding(true)}
                                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/5 hover:bg-primary/10 text-primary px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs"
                            >
                                <Plus className="h-3.5 w-3.5" /> Add Overhead Item
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="border-b bg-muted/40 text-[11px] font-bold text-muted-foreground uppercase">
                                    <th className="py-2.5 px-4">Status</th>
                                    <th className="py-2.5 px-4">Overhead Type Name</th>
                                    <th className="py-2.5 px-4 text-right">Amount (₱)</th>
                                    <th className="py-2.5 px-4">Allocation Basis</th>
                                    <th className="py-2.5 px-4">Remarks</th>
                                    {!isVersionLocked && <th className="py-2.5 px-4 text-center">Action</th>}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {overheadItems.map((item) => {
                                    const itemBasis = String(item.allocation_basis || "per_unit").toLowerCase().trim();
                                    const isKnownBasis = itemBasis === "per_unit" || itemBasis === "per_batch";
                                    const displayedCostValue = costDrafts[item.id] !== undefined
                                        ? costDrafts[item.id]
                                        : String(item.cost_per_unit ?? 0);
                                    const perUnitEquivalent = getUnitOverheadCost(item);

                                    return (
                                    <tr
                                        key={item.id}
                                        className={`transition-colors ${
                                            item.is_active ? "hover:bg-muted/30" : "bg-muted/10 opacity-60"
                                        }`}
                                    >
                                        <td className="py-2.5 px-4">
                                            <button
                                                type="button"
                                                disabled={isVersionLocked}
                                                onClick={() => handleToggleActive(item.id)}
                                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                                                    item.is_active
                                                        ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                                                        : "bg-muted text-muted-foreground border-border"
                                                }`}
                                            >
                                                {item.is_active ? (
                                                    <>
                                                        <Check className="h-3 w-3" /> Active
                                                    </>
                                                ) : (
                                                    "Disabled"
                                                )}
                                            </button>
                                        </td>
                                        <td className="py-2.5 px-4 font-semibold text-foreground">
                                            <span className="truncate block font-semibold text-foreground text-xs">
                                                {item.overhead_name}
                                            </span>
                                        </td>
                                        <td className="py-2.5 px-4 text-right font-mono font-bold">
                                            <div className="inline-flex flex-col items-end gap-0.5">
                                                <input
                                                    type="number"
                                                    step="0.0001"
                                                    min="0"
                                                    disabled={isVersionLocked}
                                                    value={displayedCostValue}
                                                    onFocus={(e) => {
                                                        if (e.target.value === "0") {
                                                            setCostDrafts(prev => ({ ...prev, [item.id]: "" }));
                                                        } else {
                                                            e.target.select();
                                                        }
                                                    }}
                                                    onClick={(e) => {
                                                        const input = e.target as HTMLInputElement;
                                                        if (input.value === "0") {
                                                            setCostDrafts(prev => ({ ...prev, [item.id]: "" }));
                                                        } else {
                                                            input.select();
                                                        }
                                                    }}
                                                    onChange={(e) => {
                                                        const raw = e.target.value;
                                                        setCostDrafts(prev => ({ ...prev, [item.id]: raw }));
                                                        if (raw.trim() !== "") {
                                                            const parsed = parseFloat(raw);
                                                            if (Number.isFinite(parsed) && parsed >= 0) {
                                                                handleUpdateItem(item.id, "cost_per_unit", parsed);
                                                            }
                                                        }
                                                    }}
                                                    onBlur={(e) => {
                                                        const parsed = parseFloat(e.target.value);
                                                        const normalized = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
                                                        setCostDrafts(prev => {
                                                            const next = { ...prev };
                                                            delete next[item.id];
                                                            return next;
                                                        });
                                                        if (normalized !== item.cost_per_unit) {
                                                            handleUpdateItem(item.id, "cost_per_unit", normalized);
                                                        }
                                                    }}
                                                    className="w-28 text-right bg-background border border-border rounded px-2 py-1 text-xs font-mono font-bold outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:bg-muted/30"
                                                />
                                                {itemBasis === "per_batch" && (
                                                    <span className="text-[10px] font-normal text-muted-foreground">
                                                        = ₱{perUnitEquivalent.toFixed(4)} / unit
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="py-2.5 px-4">
                                            <select
                                                disabled={isVersionLocked}
                                                value={itemBasis}
                                                onChange={(e) => handleUpdateItem(item.id, "allocation_basis", e.target.value)}
                                                className="h-7 rounded border border-border bg-background px-2 py-0.5 text-[11px] font-semibold text-foreground outline-none focus:ring-1 focus:ring-primary disabled:opacity-60 disabled:bg-muted/30"
                                            >
                                                <option value="per_unit">Per Unit</option>
                                                <option value="per_batch">Per Batch</option>
                                                {!isKnownBasis && (
                                                    <option value={itemBasis}>{itemBasis}</option>
                                                )}
                                            </select>
                                        </td>
                                        <td className="py-2.5 px-4 text-muted-foreground text-[11px]">
                                            <input
                                                type="text"
                                                disabled={isVersionLocked}
                                                value={item.remarks || ""}
                                                placeholder="Add remarks..."
                                                onChange={(e) => handleUpdateItem(item.id, "remarks", e.target.value)}
                                                className="w-full bg-transparent border-b border-transparent hover:border-border focus:border-primary px-1 py-0.5 outline-none text-xs disabled:opacity-70"
                                            />
                                        </td>
                                        {!isVersionLocked && (
                                            <td className="py-2.5 px-4 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteItem(item.id)}
                                                    className="text-muted-foreground hover:text-red-600 p-1.5 rounded-lg hover:bg-red-500/10 transition-colors"
                                                    title="Delete item"
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </button>
                                            </td>
                                        )}
                                    </tr>
                                    );
                                })}
                            </tbody>
                            <tfoot>
                                <tr className="bg-muted/50 border-t font-bold text-foreground">
                                    <td colSpan={2} className="py-3 px-4 text-right uppercase tracking-wider text-[11px] text-muted-foreground">
                                        Total Active Version Overhead:
                                    </td>
                                    <td className="py-3 px-4 text-right font-mono text-sm text-primary">
                                        ₱{totalActiveOverhead.toFixed(4)}
                                    </td>
                                    <td colSpan={isVersionLocked ? 2 : 3} className="py-3 px-4 text-xs text-muted-foreground">
                                        Per Unit (Synced to version COGS)
                                    </td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                )}
            </div>

            {/* Formal Register New Overhead Type Modal (Linked to Chart of Accounts) */}
            <AnimatePresence>
            {isRegisterModalOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.14 }}
                    className="fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-50 p-4"
                >
                    <motion.form
                        initial={{ opacity: 0, scale: 0.96, y: -8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: -8 }}
                        transition={{ duration: 0.14, ease: "easeOut" }}
                        onSubmit={handleRegisterNewOverheadType}
                        className="bg-card border border-primary/30 rounded-xl shadow-xl w-full max-w-lg p-6 space-y-5 text-foreground"
                    >
                        <div className="flex justify-between items-start border-b pb-3">
                            <div>
                                <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                                    <BookOpen className="h-5 w-5 text-primary" /> Register Overhead Type to COA
                                </h3>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                    Map factory overhead variables directly to a General Ledger account from Chart of Accounts.
                                </p>
                            </div>
                            <span className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full border border-primary/20">
                                Catalog Admin
                            </span>
                        </div>

                        <div className="space-y-4 text-xs">
                            <div className="space-y-1">
                                <label className="text-[11px] font-bold text-foreground">Overhead Type Name *</label>
                                <input
                                    type="text"
                                    required
                                    placeholder="e.g. Cleanroom HVAC Power, Factory Water"
                                    value={regName}
                                    onChange={(e) => setRegName(e.target.value)}
                                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-[11px] font-bold text-foreground flex items-center justify-between">
                                    <span>Chart of Accounts (GL Account) *</span>
                                    {loadingCoa && <span className="text-[10px] text-muted-foreground animate-pulse">Loading GL accounts...</span>}
                                </label>
                                <CreatableSelect
                                    options={coaOptions}
                                    value={regCoaId}
                                    onValueChange={(val) => setRegCoaId(val)}
                                    placeholder="Search GL code or account title..."
                                    className="h-9 text-xs"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-[11px] font-bold text-foreground">Description / Allocation Notes</label>
                                <textarea
                                    rows={3}
                                    placeholder="Enter description, cost allocation driver, or accounting notes..."
                                    value={regDescription}
                                    onChange={(e) => setRegDescription(e.target.value)}
                                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary resize-none"
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 border-t pt-3">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setIsRegisterModalOpen(false)}
                                className="h-9 text-xs px-4"
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={isSubmittingReg}
                                className="h-9 text-xs px-5 shadow-md"
                            >
                                {isSubmittingReg ? "Registering..." : "Register Overhead Type"}
                            </Button>
                        </div>
                    </motion.form>
                </motion.div>
            )}
            </AnimatePresence>
        </div>
    );
};
