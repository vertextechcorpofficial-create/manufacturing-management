"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    AlertCircle,
    ArrowRight,
    Info,
    Loader2,
    Plus,
    Save,
    Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
    addSupplierQuote,
    saveItemQuotes,
    softDeleteSupplierQuote,
} from "../services/api";
import type {
    ComboboxOption,
    CurrencyOption,
    DraftQuoteRow,
    ItemLandedCostRow,
    KpiMetrics,
    NewQuoteDraft,
    SaveQuoteLineInput,
    SupplierOption,
} from "../types";
import { formatPhp, formatSignedPercent } from "../utils/format";
import {
    computePhpEquivalent,
    meanOf,
    medianOf,
    parseDecimalStrict,
    percentChange,
} from "../utils/median";
import { SearchableCombobox } from "./SearchableCombobox";

interface InlineQuoteEditorProps {
    item: ItemLandedCostRow;
    suppliers: SupplierOption[];
    currencies: CurrencyOption[];
    actorRoleLabel: string;
    onCancel: () => void;
    onDirtyChange: (productId: number, isDirty: boolean) => void;
    onSaved: (item: ItemLandedCostRow, kpis: KpiMetrics, timeZone: string) => void;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC_INPUT_RE = /^\d*(?:\.\d*)?$/;
const MAX_MONEY_DECIMAL = "99999999999999.9999"; // DECIMAL(18,4)
const MAX_FX_RATE_DECIMAL = "999999999999.999999"; // DECIMAL(18,6)

function isValidDateOnly(value: string): boolean {
    if (!DATE_RE.test(value)) return false;
    const [y, m, d] = value.split("-").map(Number);
    const check = new Date(Date.UTC(y, m - 1, d));
    return (
        !Number.isNaN(check.getTime()) &&
        check.getUTCFullYear() === y &&
        check.getUTCMonth() === m - 1 &&
        check.getUTCDate() === d
    );
}

interface RowFieldErrors {
    currency?: string;
    amount?: string;
    fxRate?: string;
    phpEquivalent?: string;
    effectiveDate?: string;
    remarks?: string;
}

function getRowFieldErrors(row: DraftQuoteRow): RowFieldErrors {
    const errors: RowFieldErrors = {};
    const upperCur = (row.currencyCode || "").trim().toUpperCase();
    const isPhp = upperCur === "PHP";

    if (!/^[A-Z]{3}$/.test(upperCur)) {
        errors.currency = "Select a currency.";
    }

    const amt = parseDecimalStrict(row.inputAmount);
    if (!amt || amt.compare(0) <= 0) {
        errors.amount = "Amount must be greater than 0.";
    } else {
        const roundedAmt = parseDecimalStrict(amt.toFixed(4))!;
        if (roundedAmt.compare(0) <= 0) {
            errors.amount = "Amount must be at least 0.0001.";
        } else if (roundedAmt.compare(MAX_MONEY_DECIMAL) > 0) {
            errors.amount = `Amount exceeds max (${MAX_MONEY_DECIMAL}).`;
        }
    }

    if (!isPhp) {
        const fx = parseDecimalStrict(row.fxRate);
        if (!fx || fx.compare(0) <= 0) {
            errors.fxRate = "FX rate must be greater than 0.";
        } else {
            const roundedFx = parseDecimalStrict(fx.toFixed(6))!;
            if (roundedFx.compare(0) <= 0) {
                errors.fxRate = "FX rate must be at least 0.000001.";
            } else if (roundedFx.compare(MAX_FX_RATE_DECIMAL) > 0) {
                errors.fxRate = `FX rate exceeds max (${MAX_FX_RATE_DECIMAL}).`;
            }
        }
    }

    if (!errors.amount && !errors.fxRate && !errors.currency) {
        const phpEq = computePhpEquivalent(row.inputAmount, isPhp ? "1" : row.fxRate);
        const phpDec = phpEq ? parseDecimalStrict(phpEq) : null;
        if (!phpDec || phpDec.compare(0) <= 0) {
            errors.phpEquivalent = "PHP equivalent must be greater than 0.";
        } else if (phpDec.compare(MAX_MONEY_DECIMAL) > 0) {
            errors.phpEquivalent = `PHP equivalent exceeds max (${MAX_MONEY_DECIMAL}).`;
        }
    }

    if (!isValidDateOnly(row.effectiveDate)) {
        errors.effectiveDate = "Valid effective date is required.";
    }

    if (row.remarks.length > 500) {
        errors.remarks = "Remarks max 500 chars.";
    }

    return errors;
}

function getFirstRowError(errors: RowFieldErrors | undefined): string | null {
    if (!errors) return null;
    return (
        errors.currency ||
        errors.amount ||
        errors.fxRate ||
        errors.phpEquivalent ||
        errors.effectiveDate ||
        errors.remarks ||
        null
    );
}

function toDraftRows(item: ItemLandedCostRow): DraftQuoteRow[] {
    return item.quotes.map((q) => ({
        localKey: `existing-${q.id}`,
        id: q.id,
        supplierId: q.supplierId,
        supplierName: q.supplierName,
        supplierShortcut: q.supplierShortcut,
        isForeign: q.isForeign,
        isLinkedInMaster: q.isLinkedInMaster,
        currencyCode: q.currencyCode,
        inputAmount: q.inputAmount,
        fxRate: q.fxRate,
        effectiveDate: q.effectiveDate,
        status: q.status,
        remarks: q.remarks || "",
        updatedAtUtc: q.updatedAtUtc,
    }));
}

function createEmptyNewQuote(): NewQuoteDraft {
    return {
        supplierId: "",
        currencyCode: "",
        inputAmount: "",
        fxRate: "",
        effectiveDate: "",
        remarks: "",
    };
}

function serializeDraftForCompare(rows: readonly DraftQuoteRow[]): string {
    return JSON.stringify(
        rows
            .map((r) => ({
                supplierId: r.supplierId,
                currencyCode: r.currencyCode.trim().toUpperCase(),
                inputAmount: parseDecimalStrict(r.inputAmount)?.toFixed(4) ?? r.inputAmount.trim(),
                fxRate:
                    r.currencyCode.trim().toUpperCase() === "PHP"
                        ? "1.000000"
                        : parseDecimalStrict(r.fxRate)?.toFixed(6) ?? r.fxRate.trim(),
                effectiveDate: r.effectiveDate.trim(),
                status: r.status,
                remarks: r.remarks.trim(),
            }))
            .sort((a, b) => a.supplierId - b.supplierId)
    );
}

export function InlineQuoteEditor({
    item,
    suppliers,
    currencies,
    actorRoleLabel,
    onCancel,
    onDirtyChange,
    onSaved,
}: InlineQuoteEditorProps) {
    const [draftRows, setDraftRows] = useState<DraftQuoteRow[]>(() => toDraftRows(item));
    const [newDraft, setNewDraft] = useState<NewQuoteDraft>(createEmptyNewQuote);
    const [isSaving, setIsSaving] = useState(false);
    const [isAdding, setIsAdding] = useState(false);
    const [deleteTargetRow, setDeleteTargetRow] = useState<DraftQuoteRow | null>(null);
    const [deleteReason, setDeleteReason] = useState("");
    const [isDeleting, setIsDeleting] = useState(false);

    // Tracks a newly added or soft-deleted quote ID so we sync draftRows without wiping unsaved edits on other rows.
    const pendingMergeAddedIdRef = useRef<number | null>(null);
    const pendingSyncDeletedIdRef = useRef<number | null>(null);
    const prevProductIdRef = useRef<number>(item.productId);
    const justFocusedInputRef = useRef<HTMLInputElement | null>(null);

    const baselineSnapshot = useMemo(
        () => serializeDraftForCompare(toDraftRows(item)),
        [item]
    );

    useEffect(() => {
        const incomingRows = toDraftRows(item);
        const mergeAddedId = pendingMergeAddedIdRef.current;
        const syncDeletedId = pendingSyncDeletedIdRef.current;
        if (
            (mergeAddedId || syncDeletedId) &&
            prevProductIdRef.current === item.productId
        ) {
            pendingMergeAddedIdRef.current = null;
            pendingSyncDeletedIdRef.current = null;
            setDraftRows((prev) => {
                const prevById = new Map(prev.map((r) => [r.id, r]));
                return incomingRows.map((incoming) => {
                    if (mergeAddedId && incoming.id === mergeAddedId) return incoming;
                    return prevById.get(incoming.id) ?? incoming;
                });
            });
            return;
        }
        const isSameProduct = prevProductIdRef.current === item.productId;
        prevProductIdRef.current = item.productId;
        pendingMergeAddedIdRef.current = null;
        pendingSyncDeletedIdRef.current = null;
        setDraftRows(incomingRows);
        if (!isSameProduct) {
            setNewDraft(createEmptyNewQuote());
        }
    }, [item]);

    const currentSnapshot = useMemo(
        () => serializeDraftForCompare(draftRows),
        [draftRows]
    );
    const hasUnsavedChanges = currentSnapshot !== baselineSnapshot;
    const hasPartialNewDraft =
        newDraft.supplierId.trim().length > 0 ||
        newDraft.currencyCode.trim().length > 0 ||
        newDraft.inputAmount.trim().length > 0 ||
        newDraft.fxRate.trim().length > 0 ||
        newDraft.effectiveDate.trim().length > 0 ||
        newDraft.remarks.trim().length > 0;

    useEffect(() => {
        onDirtyChange(item.productId, hasUnsavedChanges || hasPartialNewDraft);
    }, [hasUnsavedChanges, hasPartialNewDraft, item.productId, onDirtyChange]);

    useEffect(() => {
        return () => {
            onDirtyChange(item.productId, false);
        };
    }, [item.productId, onDirtyChange]);

    const currencyMap = useMemo(() => {
        const map = new Map<string, CurrencyOption>();
        for (const c of currencies) {
            map.set(c.currencyCode.toUpperCase(), c);
        }
        return map;
    }, [currencies]);

    const currencyOptions = useMemo<ComboboxOption[]>(() => {
        return currencies.map((c) => ({
            value: c.currencyCode.toUpperCase(),
            label: c.currencyCode.toUpperCase(),
            hint: c.currencyName,
            badge:
                c.currencyCode.toUpperCase() === "PHP"
                    ? "Base"
                    : c.exchangeRate
                      ? `₱${c.exchangeRate}`
                      : undefined,
        }));
    }, [currencies]);

    const rowCurrencyOptions = useMemo<ComboboxOption[]>(() => {
        const knownCodes = new Set(currencyOptions.map((c) => c.value));
        const extra: ComboboxOption[] = [];
        for (const row of draftRows) {
            const code = (row.currencyCode || "").trim().toUpperCase();
            if (!code || knownCodes.has(code)) continue;
            knownCodes.add(code);
            extra.push({
                value: code,
                label: code,
                hint: "Inactive currency",
                badge: "Saved",
            });
        }
        return extra.length > 0 ? [...currencyOptions, ...extra] : currencyOptions;
    }, [currencyOptions, draftRows]);

    const availableSupplierOptions = useMemo<ComboboxOption[]>(() => {
        const usedIds = new Set(draftRows.map((r) => r.supplierId));
        return suppliers
            .filter((s) => !usedIds.has(s.id))
            .map((s) => ({
                value: String(s.id),
                label: s.name,
                hint: s.shortcut || undefined,
                badge: s.isForeign ? "Foreign" : "Local",
                keywords: s.shortcut || undefined,
            }));
    }, [draftRows, suppliers]);

    const rowValidationMap = useMemo(() => {
        const map = new Map<string, RowFieldErrors>();
        for (const row of draftRows) {
            const errs = getRowFieldErrors(row);
            if (getFirstRowError(errs)) {
                map.set(row.localKey, errs);
            }
        }
        return map;
    }, [draftRows]);

    const hasValidationErrors = rowValidationMap.size > 0;

    // Live median & average preview across Active draft rows
    const liveStats = useMemo(() => {
        const activePhp: string[] = [];
        for (const row of draftRows) {
            if (row.status !== "Active") continue;
            const php = computePhpEquivalent(
                row.inputAmount,
                row.currencyCode.toUpperCase() === "PHP" ? "1" : row.fxRate
            );
            if (php) activePhp.push(php);
        }
        const median = medianOf(activePhp);
        const mean = meanOf(activePhp);
        const deltaPct =
            median && item.supplierMedianPhp
                ? percentChange(median, item.supplierMedianPhp)
                : null;
        const meanGapPct =
            median && mean && activePhp.length >= 3
                ? percentChange(mean, median)
                : null;
        const isOutlierProtected =
            meanGapPct !== null && Math.abs(Number(meanGapPct)) >= 15;
        return {
            activeCount: activePhp.length,
            median,
            mean,
            deltaPct,
            isOutlierProtected,
        };
    }, [draftRows, item.supplierMedianPhp]);

    const updateRow = (localKey: string, patch: Partial<DraftQuoteRow>) => {
        setDraftRows((prev) =>
            prev.map((r) => (r.localKey === localKey ? { ...r, ...patch } : r))
        );
    };

    const handleRowNumericFocus = (
        e: React.FocusEvent<HTMLInputElement>,
        localKey: string,
        field: "inputAmount" | "fxRate",
        currentValue: string
    ) => {
        const dec = parseDecimalStrict(currentValue);
        if (dec && dec.compare(0) === 0) {
            updateRow(localKey, { [field]: "" });
            justFocusedInputRef.current = null;
        } else {
            e.currentTarget.select();
            justFocusedInputRef.current = e.currentTarget;
        }
    };

    const handleRowNumericClick = (
        e: React.MouseEvent<HTMLInputElement>,
        localKey: string,
        field: "inputAmount" | "fxRate",
        currentValue: string
    ) => {
        const dec = parseDecimalStrict(currentValue);
        if (dec && dec.compare(0) === 0) {
            updateRow(localKey, { [field]: "" });
        } else if (justFocusedInputRef.current === e.currentTarget) {
            e.currentTarget.select();
        }
    };

    const handleNewNumericFocus = (
        e: React.FocusEvent<HTMLInputElement>,
        field: "inputAmount" | "fxRate",
        currentValue: string
    ) => {
        const dec = parseDecimalStrict(currentValue);
        if (dec && dec.compare(0) === 0) {
            setNewDraft((prev) => ({ ...prev, [field]: "" }));
            justFocusedInputRef.current = null;
        } else {
            e.currentTarget.select();
            justFocusedInputRef.current = e.currentTarget;
        }
    };

    const handleNewNumericClick = (
        e: React.MouseEvent<HTMLInputElement>,
        field: "inputAmount" | "fxRate",
        currentValue: string
    ) => {
        const dec = parseDecimalStrict(currentValue);
        if (dec && dec.compare(0) === 0) {
            setNewDraft((prev) => ({ ...prev, [field]: "" }));
        } else if (justFocusedInputRef.current === e.currentTarget) {
            e.currentTarget.select();
        }
    };

    const handleNumericMouseUp = (e: React.MouseEvent<HTMLInputElement>) => {
        if (justFocusedInputRef.current === e.currentTarget) {
            e.preventDefault();
            justFocusedInputRef.current = null;
        }
    };

    const handleRowCurrencyChange = (row: DraftQuoteRow, nextCode: string) => {
        const upper = nextCode.toUpperCase();
        if (upper === "PHP") {
            updateRow(row.localKey, { currencyCode: "PHP", fxRate: "1.000000" });
            return;
        }
        const fxOption = currencyMap.get(upper);
        updateRow(row.localKey, {
            currencyCode: upper,
            fxRate: fxOption?.exchangeRate || "",
        });
    };

    const handleNewCurrencyChange = (nextCode: string) => {
        const upper = nextCode.toUpperCase();
        if (upper === "PHP") {
            setNewDraft((prev) => ({ ...prev, currencyCode: "PHP", fxRate: "1.000000" }));
            return;
        }
        const fxOption = currencyMap.get(upper);
        setNewDraft((prev) => ({
            ...prev,
            currencyCode: upper,
            fxRate: fxOption?.exchangeRate || "",
        }));
    };

    const newDraftPhpEquivalent = useMemo(() => {
        if (!newDraft.currencyCode) return null;
        return computePhpEquivalent(
            newDraft.inputAmount,
            newDraft.currencyCode.toUpperCase() === "PHP" ? "1" : newDraft.fxRate
        );
    }, [newDraft.currencyCode, newDraft.fxRate, newDraft.inputAmount]);

    const handleAddQuote = async () => {
        const supplierIdNum = Number(newDraft.supplierId);
        const supplier = suppliers.find((s) => s.id === supplierIdNum);
        if (!supplier) {
            toast.error("Please select a supplier to add a quote.");
            return;
        }
        if (draftRows.some((r) => r.supplierId === supplier.id)) {
            toast.error(`${supplier.name} already has a quote for this item.`);
            return;
        }
        if (
            !newDraft.currencyCode ||
            !/^[A-Z]{3}$/.test(newDraft.currencyCode.trim().toUpperCase())
        ) {
            toast.error("Please select a currency for the new quote.");
            return;
        }
        const amt = parseDecimalStrict(newDraft.inputAmount);
        if (!amt || amt.compare(0) <= 0) {
            toast.error("Input amount must be greater than 0.");
            return;
        }
        const roundedAmt = parseDecimalStrict(amt.toFixed(4))!;
        if (roundedAmt.compare(0) <= 0) {
            toast.error("Input amount must be at least 0.0001.");
            return;
        }
        if (roundedAmt.compare(MAX_MONEY_DECIMAL) > 0) {
            toast.error(`Input amount exceeds the maximum allowed value (${MAX_MONEY_DECIMAL}).`);
            return;
        }
        const isPhp = newDraft.currencyCode.toUpperCase() === "PHP";
        const fxRateStr = isPhp ? "1.000000" : newDraft.fxRate.trim();
        const fxDec = parseDecimalStrict(fxRateStr);
        if (!fxDec || fxDec.compare(0) <= 0) {
            toast.error(`Please enter a valid exchange rate for ${newDraft.currencyCode}.`);
            return;
        }
        const roundedFx = parseDecimalStrict(fxDec.toFixed(6))!;
        if (roundedFx.compare(0) <= 0) {
            toast.error(`Exchange rate for ${newDraft.currencyCode} must be at least 0.000001.`);
            return;
        }
        if (roundedFx.compare(MAX_FX_RATE_DECIMAL) > 0) {
            toast.error(`Exchange rate exceeds the maximum allowed value (${MAX_FX_RATE_DECIMAL}).`);
            return;
        }
        const phpEq = computePhpEquivalent(roundedAmt.toFixed(4), roundedFx.toFixed(6));
        const phpDec = phpEq ? parseDecimalStrict(phpEq) : null;
        if (!phpDec || phpDec.compare(0) <= 0) {
            toast.error("Computed PHP equivalent must be greater than 0.");
            return;
        }
        if (phpDec.compare(MAX_MONEY_DECIMAL) > 0) {
            toast.error(
                `Computed PHP equivalent exceeds the maximum allowed value (${MAX_MONEY_DECIMAL}).`
            );
            return;
        }
        if (!isValidDateOnly(newDraft.effectiveDate)) {
            toast.error("Please select a valid effective date for the new quote.");
            return;
        }

        setIsAdding(true);
        try {
            const result = await addSupplierQuote(item.productId, {
                supplierId: supplier.id,
                currencyCode: newDraft.currencyCode.toUpperCase(),
                inputAmount: roundedAmt.toFixed(4),
                fxRate: roundedFx.toFixed(6),
                effectiveDate: newDraft.effectiveDate,
                remarks: newDraft.remarks.trim() ? newDraft.remarks.trim() : null,
            });
            pendingMergeAddedIdRef.current = result.addedQuoteId;
            setNewDraft(createEmptyNewQuote());
            onSaved(result.item, result.kpis, result.timeZone);
            toast.success(
                `Added ${supplier.name}. Median updated to ${formatPhp(result.item.supplierMedianPhp, 4)}.`
            );
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Failed to add supplier quote.";
            toast.error(message);
        } finally {
            setIsAdding(false);
        }
    };

    const handleSave = async () => {
        if (draftRows.length === 0) {
            toast.error("No existing supplier quotes to update.");
            return;
        }
        if (hasValidationErrors) {
            const firstErr = getFirstRowError(Array.from(rowValidationMap.values())[0]);
            toast.error(firstErr || "Please fix invalid quote rows before saving.");
            return;
        }

        const payload: SaveQuoteLineInput[] = draftRows.map((row) => {
            const upperCur = row.currencyCode.toUpperCase();
            const amountDec = parseDecimalStrict(row.inputAmount)!;
            const rateDec =
                upperCur === "PHP" ? parseDecimalStrict("1")! : parseDecimalStrict(row.fxRate)!;
            return {
                id: row.id,
                supplierId: row.supplierId,
                currencyCode: upperCur,
                inputAmount: amountDec.toFixed(4),
                fxRate: rateDec.toFixed(6),
                effectiveDate: row.effectiveDate,
                status: row.status,
                remarks: row.remarks.trim() ? row.remarks.trim() : null,
                expectedUpdatedAtUtc: row.updatedAtUtc,
            };
        });

        setIsSaving(true);
        try {
            const result = await saveItemQuotes(item.productId, payload);
            onSaved(result.item, result.kpis, result.timeZone);
            const draftNote = hasPartialNewDraft
                ? " Unsubmitted new-quote entry was kept."
                : "";
            if (result.changedCount === 0) {
                toast.info(`No changes detected. Median table verified.${draftNote}`);
            } else {
                toast.success(
                    `Saved ${result.changedCount} supplier quote change(s) for ${item.productName}.${draftNote}`
                );
            }
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Failed to save supplier quotes.";
            toast.error(message);
        } finally {
            setIsSaving(false);
        }
    };

    const handleReset = () => {
        onCancel();
    };

    const isForeignFxOverridden = (currencyCode: string, fxRate: string): boolean => {
        const upper = currencyCode.toUpperCase();
        if (!upper || upper === "PHP") return false;
        const ref = currencyMap.get(upper)?.exchangeRate;
        if (!ref) return false;
        const curDec = parseDecimalStrict(fxRate);
        const refDec = parseDecimalStrict(ref);
        if (!curDec || !refDec) return false;
        return curDec.compare(refDec) !== 0;
    };

    const handleOpenSoftDelete = (row: DraftQuoteRow) => {
        setDeleteTargetRow(row);
        setDeleteReason("");
    };

    const handleConfirmSoftDelete = async () => {
        if (!deleteTargetRow) return;
        const reason = deleteReason.trim();
        if (reason.length < 3) {
            toast.error("Please enter a delete reason (at least 3 characters).");
            return;
        }

        setIsDeleting(true);
        try {
            const result = await softDeleteSupplierQuote(
                item.productId,
                deleteTargetRow.id,
                reason
            );
            pendingSyncDeletedIdRef.current = deleteTargetRow.id;
            const deletedSupplier = deleteTargetRow.supplierName;
            setDeleteTargetRow(null);
            setDeleteReason("");
            onSaved(result.item, result.kpis, result.timeZone);
            toast.success(
                `Removed ${deletedSupplier}. Median updated to ${result.item.supplierMedianPhp ? formatPhp(result.item.supplierMedianPhp, 4) : "No Median"}.`
            );
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Failed to remove supplier quote.";
            toast.error(message);
        } finally {
            setIsDeleting(false);
        }
    };

    const savedTargetQuote = useMemo(() => {
        if (!deleteTargetRow) return null;
        return item.quotes.find((q) => q.id === deleteTargetRow.id) ?? null;
    }, [deleteTargetRow, item.quotes]);

    const deletePreviewMedian = useMemo(() => {
        if (!deleteTargetRow) return null;
        const remainingActive = item.quotes
            .filter((q) => q.id !== deleteTargetRow.id && q.status === "Active")
            .map((q) => q.phpEquivalent);
        return medianOf(remainingActive);
    }, [deleteTargetRow, item.quotes]);

    const canSave =
        hasUnsavedChanges && !hasValidationErrors && !isSaving && !isAdding && !isDeleting;

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            {/* Scrollable Quotes Workspace */}
            <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/60 px-6 py-4 dark:bg-slate-900/25">
                {/* Live Median Preview Header */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card px-4 py-3 shadow-xs">
                    <div className="flex flex-wrap items-center gap-5">
                        <div className="flex items-center gap-3">
                            <div className="flex flex-col">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    Saved Median
                                </span>
                                <span className="font-mono text-base font-bold tabular-nums text-foreground">
                                    {formatPhp(item.supplierMedianPhp, 4)}
                                </span>
                            </div>
                            <ArrowRight className="h-4 w-4 text-muted-foreground" />
                            <div className="flex flex-col">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                    Live Median Preview
                                </span>
                                <div className="flex items-center gap-2">
                                    <span className="font-mono text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                                        {formatPhp(liveStats.median, 4)}
                                    </span>
                                    {liveStats.deltaPct && liveStats.deltaPct !== "0.00" ? (
                                        <Badge
                                            variant="outline"
                                            className={cn(
                                                "px-1.5 py-0 text-[10px] font-semibold tabular-nums",
                                                Number(liveStats.deltaPct) > 0
                                                    ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                                    : "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                            )}
                                        >
                                            {formatSignedPercent(liveStats.deltaPct)}
                                        </Badge>
                                    ) : null}
                                </div>
                            </div>
                        </div>

                        <div className="hidden h-8 w-px bg-border sm:block" />

                        <div className="flex flex-col text-xs">
                            <span className="text-muted-foreground">
                                Active count:{" "}
                                <strong className="font-semibold text-foreground tabular-nums">
                                    {liveStats.activeCount}
                                </strong>
                            </span>
                            <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                                <span>
                                    Average (ref):{" "}
                                    <strong className="font-mono font-medium text-foreground tabular-nums">
                                        {formatPhp(liveStats.mean, 4)}
                                    </strong>
                                </span>
                                {liveStats.isOutlierProtected ? (
                                    <Badge
                                        variant="outline"
                                        className="border-emerald-200 bg-emerald-50 px-1.5 py-0 text-[10px] font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                    >
                                        Outlier protected
                                    </Badge>
                                ) : (
                                    <span className="text-[11px]">(median resists outlier quotes)</span>
                                )}
                            </span>
                        </div>

                        {hasUnsavedChanges ? (
                            <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300">
                                Unsaved edits
                            </Badge>
                        ) : null}
                    </div>
                </div>

                {/* Editable Supplier Quotes Table */}
                <div className="mt-3 overflow-x-auto rounded-xl border bg-card shadow-xs">
                <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
                    <thead>
                        <tr className="border-b bg-muted/40 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            <th className="px-3.5 py-2.5">Supplier</th>
                            <th className="px-2.5 py-2.5 w-[105px]">Currency</th>
                            <th className="px-2.5 py-2.5 w-[136px]">Input Amount</th>
                            <th className="px-2.5 py-2.5 w-[144px]">FX Rate</th>
                            <th className="px-2.5 py-2.5 w-[125px] text-right">PHP Equivalent</th>
                            <th className="px-2.5 py-2.5 w-[145px]">Effective Date</th>
                            <th className="px-2.5 py-2.5 w-[108px]">Status</th>
                            <th className="px-3 py-2.5 min-w-[200px]">Remarks</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {draftRows.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={8}
                                    className="px-4 py-6 text-center text-xs italic text-muted-foreground"
                                >
                                    No supplier quotes linked yet. Add your first supplier quote below.
                                </td>
                            </tr>
                        ) : (
                            draftRows.map((row) => {
                                const isPhp = row.currencyCode.toUpperCase() === "PHP";
                                const phpEq = computePhpEquivalent(
                                    row.inputAmount,
                                    isPhp ? "1" : row.fxRate
                                );
                                const rowErrs = rowValidationMap.get(row.localKey);
                                const rowErr = getFirstRowError(rowErrs);
                                const isInactive = row.status === "Inactive";
                                const customFx = isForeignFxOverridden(row.currencyCode, row.fxRate);

                                return (
                                    <tr
                                        key={row.localKey}
                                        className={cn(
                                            "transition-colors hover:bg-muted/20",
                                            isInactive && "bg-muted/20 opacity-65"
                                        )}
                                    >
                                        <td className="px-3.5 py-2.5 align-top">
                                            <div className="flex flex-col gap-0.5">
                                                <span className="font-semibold text-foreground">
                                                    {row.supplierName}
                                                </span>
                                                <span className="text-[11px] text-muted-foreground">
                                                    {[
                                                        row.supplierShortcut,
                                                        row.isForeign ? "Foreign" : "Local",
                                                    ]
                                                        .filter(Boolean)
                                                        .join(" · ")}
                                                </span>
                                                {rowErr ? (
                                                    <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-destructive">
                                                        <AlertCircle className="h-3 w-3 shrink-0" />
                                                        {rowErr}
                                                    </span>
                                                ) : null}
                                            </div>
                                        </td>

                                        <td className="px-2.5 py-2.5 align-top">
                                            <SearchableCombobox
                                                value={row.currencyCode}
                                                onValueChange={(val) =>
                                                    handleRowCurrencyChange(row, val)
                                                }
                                                options={rowCurrencyOptions}
                                                placeholder="Code"
                                                searchPlaceholder="Currency..."
                                                compact
                                                className={cn(
                                                    "w-[92px] font-medium",
                                                    rowErrs?.currency &&
                                                        "border-destructive focus-visible:ring-destructive/30"
                                                )}
                                                popoverClassName="min-w-[210px]"
                                                ariaLabel={`Currency for ${row.supplierName}`}
                                            />
                                        </td>

                                        <td className="px-2.5 py-2.5 align-top">
                                            <Input
                                                type="text"
                                                inputMode="decimal"
                                                value={row.inputAmount}
                                                aria-invalid={Boolean(rowErrs?.amount)}
                                                onFocus={(e) =>
                                                    handleRowNumericFocus(
                                                        e,
                                                        row.localKey,
                                                        "inputAmount",
                                                        row.inputAmount
                                                    )
                                                }
                                                onClick={(e) =>
                                                    handleRowNumericClick(
                                                        e,
                                                        row.localKey,
                                                        "inputAmount",
                                                        row.inputAmount
                                                    )
                                                }
                                                onMouseUp={handleNumericMouseUp}
                                                onChange={(e) => {
                                                    const next = e.target.value;
                                                    if (NUMERIC_INPUT_RE.test(next)) {
                                                        updateRow(row.localKey, { inputAmount: next });
                                                    }
                                                }}
                                                onBlur={() => {
                                                    const dec = parseDecimalStrict(row.inputAmount);
                                                    if (dec && dec.compare(0) > 0) {
                                                        const rounded = dec.toFixed(4);
                                                        if (parseDecimalStrict(rounded)!.compare(0) > 0) {
                                                            updateRow(row.localKey, {
                                                                inputAmount: rounded,
                                                            });
                                                        }
                                                    }
                                                }}
                                                placeholder="0.0000"
                                                aria-label={`Input amount for ${row.supplierName}`}
                                                className={cn(
                                                    "h-8 min-w-[116px] px-2 text-right font-mono text-xs tabular-nums",
                                                    rowErrs?.amount &&
                                                        "border-destructive focus-visible:ring-destructive/30"
                                                )}
                                            />
                                        </td>

                                        <td className="px-2.5 py-2.5 align-top">
                                            <div className="flex flex-col gap-0.5">
                                                <Input
                                                    type="text"
                                                    inputMode="decimal"
                                                    value={isPhp ? "1.000000" : row.fxRate}
                                                    disabled={isPhp}
                                                    aria-invalid={Boolean(rowErrs?.fxRate)}
                                                    onFocus={(e) => {
                                                        if (!isPhp) {
                                                            handleRowNumericFocus(
                                                                e,
                                                                row.localKey,
                                                                "fxRate",
                                                                row.fxRate
                                                            );
                                                        }
                                                    }}
                                                    onClick={(e) => {
                                                        if (!isPhp) {
                                                            handleRowNumericClick(
                                                                e,
                                                                row.localKey,
                                                                "fxRate",
                                                                row.fxRate
                                                            );
                                                        }
                                                    }}
                                                    onMouseUp={handleNumericMouseUp}
                                                    onChange={(e) => {
                                                        const next = e.target.value;
                                                        if (NUMERIC_INPUT_RE.test(next)) {
                                                            updateRow(row.localKey, { fxRate: next });
                                                        }
                                                    }}
                                                    onBlur={() => {
                                                        if (isPhp) return;
                                                        const dec = parseDecimalStrict(row.fxRate);
                                                        if (dec && dec.compare(0) > 0) {
                                                            const rounded = dec.toFixed(6);
                                                            if (
                                                                parseDecimalStrict(rounded)!.compare(0) > 0
                                                            ) {
                                                                updateRow(row.localKey, {
                                                                    fxRate: rounded,
                                                                });
                                                            }
                                                        }
                                                    }}
                                                    placeholder="FX rate"
                                                    aria-label={`FX rate for ${row.supplierName}`}
                                                    className={cn(
                                                        "h-8 min-w-[124px] px-2 text-right font-mono text-xs tabular-nums",
                                                        isPhp && "bg-muted/60 text-muted-foreground",
                                                        rowErrs?.fxRate &&
                                                            "border-destructive focus-visible:ring-destructive/30"
                                                    )}
                                                />
                                                {customFx ? (
                                                    <span className="text-right text-[10px] font-medium text-amber-700 dark:text-amber-400">
                                                        Custom FX
                                                    </span>
                                                ) : null}
                                            </div>
                                        </td>

                                        <td className="px-2.5 py-2.5 text-right align-top pt-4">
                                            <span
                                                className={cn(
                                                    "font-mono font-semibold tabular-nums",
                                                    rowErrs?.phpEquivalent
                                                        ? "text-destructive"
                                                        : "text-foreground"
                                                )}
                                            >
                                                {formatPhp(phpEq, 4)}
                                            </span>
                                        </td>

                                        <td className="px-2.5 py-2.5 align-top">
                                            <Input
                                                type="date"
                                                value={row.effectiveDate}
                                                aria-invalid={Boolean(rowErrs?.effectiveDate)}
                                                onChange={(e) =>
                                                    updateRow(row.localKey, {
                                                        effectiveDate: e.target.value,
                                                    })
                                                }
                                                aria-label={`Effective date for ${row.supplierName}`}
                                                className={cn(
                                                    "h-8 text-xs tabular-nums",
                                                    rowErrs?.effectiveDate &&
                                                        "border-destructive focus-visible:ring-destructive/30"
                                                )}
                                            />
                                        </td>

                                        <td className="px-2.5 py-2.5 align-top">
                                            <label className="flex h-8 cursor-pointer select-none items-center gap-2">
                                                <Switch
                                                    size="sm"
                                                    checked={row.status === "Active"}
                                                    onCheckedChange={(checked) =>
                                                        updateRow(row.localKey, {
                                                            status: checked ? "Active" : "Inactive",
                                                        })
                                                    }
                                                    aria-label={`Toggle active status for ${row.supplierName}`}
                                                    className="data-[state=checked]:bg-emerald-600"
                                                />
                                                <span
                                                    className={cn(
                                                        "text-[11px] font-medium",
                                                        row.status === "Active"
                                                            ? "text-emerald-700 dark:text-emerald-400"
                                                            : "text-muted-foreground"
                                                    )}
                                                >
                                                    {row.status}
                                                </span>
                                            </label>
                                        </td>

                                        <td className="px-3 py-2.5 align-top">
                                            <div className="flex items-center gap-1.5">
                                                <Input
                                                    type="text"
                                                    value={row.remarks}
                                                    maxLength={500}
                                                    onChange={(e) =>
                                                        updateRow(row.localKey, {
                                                            remarks: e.target.value,
                                                        })
                                                    }
                                                    placeholder="Optional remarks..."
                                                    aria-label={`Remarks for ${row.supplierName}`}
                                                    className="h-8 flex-1 text-xs"
                                                />
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    disabled={isSaving || isAdding || isDeleting}
                                                    onClick={() => handleOpenSoftDelete(row)}
                                                    aria-label={`Remove quote for ${row.supplierName}`}
                                                    title="Remove quote"
                                                    className="h-8 w-8 shrink-0 text-muted-foreground hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </Button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}

                        {/* Add New Supplier Quote Row (persists immediately via add-supplier-quote) */}
                        <tr className="bg-muted/25">
                            <td className="px-3.5 py-2.5 align-middle">
                                <SearchableCombobox
                                    value={newDraft.supplierId}
                                    onValueChange={(val) =>
                                        setNewDraft((prev) => ({ ...prev, supplierId: val }))
                                    }
                                    options={availableSupplierOptions}
                                    placeholder="+ Link supplier to add quote..."
                                    searchPlaceholder="Search active suppliers..."
                                    emptyText="All active suppliers are already listed."
                                    compact
                                    disabled={isAdding}
                                    className="w-full min-w-[200px]"
                                    popoverClassName="min-w-[280px]"
                                    ariaLabel="Select supplier to add quote"
                                />
                            </td>
                            <td className="px-2.5 py-2.5 align-middle">
                                <SearchableCombobox
                                    value={newDraft.currencyCode}
                                    onValueChange={handleNewCurrencyChange}
                                    options={currencyOptions}
                                    placeholder="Code"
                                    searchPlaceholder="Currency..."
                                    compact
                                    disabled={isAdding}
                                    className="w-[92px]"
                                    popoverClassName="min-w-[210px]"
                                    ariaLabel="Currency for new quote"
                                />
                            </td>
                            <td className="px-2.5 py-2.5 align-middle">
                                <Input
                                    type="text"
                                    inputMode="decimal"
                                    value={newDraft.inputAmount}
                                    disabled={isAdding}
                                    onFocus={(e) =>
                                        handleNewNumericFocus(
                                            e,
                                            "inputAmount",
                                            newDraft.inputAmount
                                        )
                                    }
                                    onClick={(e) =>
                                        handleNewNumericClick(
                                            e,
                                            "inputAmount",
                                            newDraft.inputAmount
                                        )
                                    }
                                    onMouseUp={handleNumericMouseUp}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                            e.preventDefault();
                                            void handleAddQuote();
                                        }
                                    }}
                                    onChange={(e) => {
                                        const next = e.target.value;
                                        if (NUMERIC_INPUT_RE.test(next)) {
                                            setNewDraft((prev) => ({ ...prev, inputAmount: next }));
                                        }
                                    }}
                                    placeholder="Amount"
                                    aria-label="Input amount for new quote"
                                    className="h-8 min-w-[116px] px-2 text-right font-mono text-xs tabular-nums"
                                />
                            </td>
                            <td className="px-2.5 py-2.5 align-middle">
                                <Input
                                    type="text"
                                    inputMode="decimal"
                                    value={
                                        newDraft.currencyCode.toUpperCase() === "PHP"
                                            ? "1.000000"
                                            : newDraft.fxRate
                                    }
                                    disabled={
                                        isAdding ||
                                        !newDraft.currencyCode ||
                                        newDraft.currencyCode.toUpperCase() === "PHP"
                                    }
                                    onFocus={(e) => {
                                        if (
                                            newDraft.currencyCode &&
                                            newDraft.currencyCode.toUpperCase() !== "PHP"
                                        ) {
                                            handleNewNumericFocus(e, "fxRate", newDraft.fxRate);
                                        }
                                    }}
                                    onClick={(e) => {
                                        if (
                                            newDraft.currencyCode &&
                                            newDraft.currencyCode.toUpperCase() !== "PHP"
                                        ) {
                                            handleNewNumericClick(e, "fxRate", newDraft.fxRate);
                                        }
                                    }}
                                    onMouseUp={handleNumericMouseUp}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                            e.preventDefault();
                                            void handleAddQuote();
                                        }
                                    }}
                                    onChange={(e) => {
                                        const next = e.target.value;
                                        if (NUMERIC_INPUT_RE.test(next)) {
                                            setNewDraft((prev) => ({ ...prev, fxRate: next }));
                                        }
                                    }}
                                    placeholder="FX rate"
                                    aria-label="FX rate for new quote"
                                    className={cn(
                                        "h-8 min-w-[124px] px-2 text-right font-mono text-xs tabular-nums",
                                        (!newDraft.currencyCode ||
                                            newDraft.currencyCode.toUpperCase() === "PHP") &&
                                            "bg-muted/60 text-muted-foreground"
                                    )}
                                />
                            </td>
                            <td className="px-2.5 py-2.5 text-right align-middle">
                                <span className="font-mono text-xs font-medium tabular-nums text-muted-foreground">
                                    {formatPhp(newDraftPhpEquivalent, 4)}
                                </span>
                            </td>
                            <td className="px-2.5 py-2.5 align-middle">
                                <Input
                                    type="date"
                                    value={newDraft.effectiveDate}
                                    disabled={isAdding}
                                    onChange={(e) =>
                                        setNewDraft((prev) => ({
                                            ...prev,
                                            effectiveDate: e.target.value,
                                        }))
                                    }
                                    aria-label="Effective date for new quote"
                                    className="h-8 text-xs tabular-nums"
                                />
                            </td>
                            <td className="px-2.5 py-2.5 align-middle" colSpan={2}>
                                <div className="flex items-center gap-2">
                                    <Input
                                        type="text"
                                        value={newDraft.remarks}
                                        maxLength={500}
                                        disabled={isAdding}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                                e.preventDefault();
                                                void handleAddQuote();
                                            }
                                        }}
                                        onChange={(e) =>
                                            setNewDraft((prev) => ({
                                                ...prev,
                                                remarks: e.target.value,
                                            }))
                                        }
                                        placeholder="Optional remarks..."
                                        aria-label="Remarks for new quote"
                                        className="h-8 flex-1 text-xs"
                                    />
                                    {hasPartialNewDraft ? (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={isAdding}
                                            onClick={() => setNewDraft(createEmptyNewQuote())}
                                            className="h-8 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
                                        >
                                            Clear
                                        </Button>
                                    ) : null}
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={isAdding || isSaving}
                                        onClick={() => void handleAddQuote()}
                                        className="h-8 shrink-0 bg-indigo-600 px-3 text-xs text-white hover:bg-indigo-700"
                                    >
                                        {isAdding ? (
                                            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                            <Plus className="mr-1 h-3.5 w-3.5" />
                                        )}
                                        Add Quote
                                    </Button>
                                </div>
                            </td>
                        </tr>
                    </tbody>
                </table>
                </div>
            </div>

            {/* Sticky Modal Footer */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-card px-6 py-3">
                <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Info className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                        <strong className="font-semibold text-foreground">+ Add Quote</strong> saves
                        immediately.{" "}
                        <strong className="font-semibold text-foreground">Save Supplier Amounts</strong>{" "}
                        updates existing rows. Role:{" "}
                        <strong className="font-semibold text-foreground">{actorRoleLabel}</strong>.
                    </span>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleReset}
                        disabled={isSaving || isAdding || isDeleting}
                        className="h-9 px-3.5 text-xs"
                    >
                        {hasUnsavedChanges || hasPartialNewDraft ? "Cancel" : "Close"}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSave()}
                        disabled={!canSave}
                        className={cn(
                            "h-9 px-4 text-xs transition-colors",
                            canSave
                                ? "bg-emerald-600 text-white shadow-xs hover:bg-emerald-700"
                                : "bg-muted text-muted-foreground hover:bg-muted disabled:opacity-100"
                        )}
                    >
                        {isSaving ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Save className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Save Supplier Amounts
                    </Button>
                </div>
            </div>

            {/* Permanent Remove Quote Confirmation Dialog */}
            <Dialog
                open={deleteTargetRow !== null}
                onOpenChange={(open) => {
                    if (!open && !isDeleting) {
                        setDeleteTargetRow(null);
                        setDeleteReason("");
                    }
                }}
            >
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-base font-semibold">
                            Remove supplier quote?
                        </DialogTitle>
                        <DialogDescription className="text-xs">
                            This permanently removes the quote from active costing and cannot be undone. The record and your reason remain in item history.
                        </DialogDescription>
                    </DialogHeader>

                    {deleteTargetRow ? (
                        <div className="space-y-3 py-1">
                            <div className="rounded-lg border bg-muted/30 px-3 py-2.5 text-xs">
                                <p className="font-semibold text-foreground">
                                    {deleteTargetRow.supplierName}
                                </p>
                                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                                    Current PHP Eq.:{" "}
                                    {formatPhp(savedTargetQuote?.phpEquivalent ?? null, 4)}
                                </p>
                                <div className="mt-2 flex items-center gap-1.5 border-t pt-2 text-[11px]">
                                    <span className="text-muted-foreground">Median:</span>
                                    <span className="font-mono tabular-nums text-foreground">
                                        {formatPhp(item.supplierMedianPhp, 4)}
                                    </span>
                                    <ArrowRight className="h-3 w-3 text-muted-foreground" />
                                    <span className="font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                                        {deletePreviewMedian
                                            ? formatPhp(deletePreviewMedian, 4)
                                            : "No Median"}
                                    </span>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="soft-delete-reason"
                                    className="text-xs font-medium text-foreground"
                                >
                                    Reason for deletion <span className="text-destructive">*</span>
                                </label>
                                <Textarea
                                    id="soft-delete-reason"
                                    value={deleteReason}
                                    onChange={(e) => setDeleteReason(e.target.value)}
                                    maxLength={500}
                                    rows={3}
                                    placeholder="e.g., Duplicate entry or superseded supplier agreement..."
                                    disabled={isDeleting}
                                    className="text-xs"
                                />
                                <p className="text-right text-[10px] text-muted-foreground tabular-nums">
                                    {deleteReason.trim().length} / 500 (min 3 chars)
                                </p>
                            </div>
                        </div>
                    ) : null}

                    <DialogFooter className="gap-2 sm:gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isDeleting}
                            onClick={() => {
                                setDeleteTargetRow(null);
                                setDeleteReason("");
                            }}
                            className="h-9 px-3.5 text-xs"
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={isDeleting || deleteReason.trim().length < 3}
                            onClick={() => void handleConfirmSoftDelete()}
                            className="h-9 px-4 text-xs"
                        >
                            {isDeleting ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Remove Quote
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
