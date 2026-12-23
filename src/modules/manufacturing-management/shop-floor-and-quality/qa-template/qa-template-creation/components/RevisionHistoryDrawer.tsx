"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
    ArrowLeft,
    ArrowLeftRight,
    Download,
    Eye,
    FileSpreadsheet,
    GitCompareArrows,
    History,
    Loader2,
    Printer,
    RotateCcw,
    X,
} from "lucide-react";
import { toast } from "sonner";
import { formatInZone } from "@/lib/datetime";
import { evaluateCompliance } from "../../shared/compliance";
import { computeRevisionStatuses } from "../../shared/template-helpers";
import {
    ProductOption,
    ProductTypeOption,
    QAInspectionTypeOption,
    QARevisionRecord,
    QAStandardOption,
    QATemplateFormState,
    UnitOption,
} from "../../shared/types";
import { ComboboxOption, SearchableCombobox } from "../../shared/ui/searchable-combobox";
import { buildControlledFormHtml, buildTemplateExcelBuffer, PRINT_FORM_CSS } from "../utils/form-export";
import { compareRevisionSnapshots, snapshotToFormState } from "../utils/revision-diff";
import { buildRevisionDiffExcelBuffer, buildRevisionDiffPrintHtml } from "../utils/revision-diff-export";

function escTitle(value: string): string {
    return value.replace(/[&<>"']/g, (ch) => {
        if (ch === "&") return "&amp;";
        if (ch === "<") return "&lt;";
        if (ch === ">") return "&gt;";
        if (ch === '"') return "&quot;";
        return "&#39;";
    });
}

function buildSnapshotFileBaseName(form: QATemplateFormState, fallbackDocNo: string | null, revCode: string): string {
    const raw = form.document_no?.trim() || fallbackDocNo?.trim() || form.template_name.trim() || "qa-template";
    const safe = raw.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "qa-template";
    const rev = (revCode || form.revision || "1").replace(/[^a-zA-Z0-9]+/g, "");
    return `${safe}_Rev${rev}`;
}

function triggerFileDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface RevisionHistoryDrawerProps {
    isOpen: boolean;
    isActive: boolean;
    documentNo: string | null;
    revisions: QARevisionRecord[];
    timeZone: string | null;
    inspectionTypes: QAInspectionTypeOption[];
    standardsCatalog: QAStandardOption[];
    productTypes: ProductTypeOption[];
    products: ProductOption[];
    units: UnitOption[];
    previewLotSize: number;
    canRestoreRevision?: boolean;
    onRestoreRevision: (rev: QARevisionRecord) => void;
    onClose: () => void;
}

type DrawerMode = "list" | "view" | "compare";

export const RevisionHistoryDrawer: React.FC<RevisionHistoryDrawerProps> = ({
    isOpen,
    isActive,
    documentNo,
    revisions,
    timeZone,
    inspectionTypes,
    standardsCatalog,
    productTypes,
    products,
    units,
    previewLotSize,
    canRestoreRevision = true,
    onRestoreRevision,
    onClose,
}) => {
    const [mode, setMode] = useState<DrawerMode>("list");
    const [viewingRevId, setViewingRevId] = useState<number | null>(null);
    const [baseRevId, setBaseRevId] = useState<string>("");
    const [targetRevId, setTargetRevId] = useState<string>("");
    const [exportingExcel, setExportingExcel] = useState(false);
    const [exportingDiffExcel, setExportingDiffExcel] = useState(false);

    const handleClose = useCallback(() => {
        setMode("list");
        setViewingRevId(null);
        onClose();
    }, [onClose]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !e.defaultPrevented) {
                e.preventDefault();
                handleClose();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isOpen, handleClose]);

    const currentRev = revisions[0] || null;

    const revisionLifecycle = useMemo(
        () => computeRevisionStatuses(revisions, isActive, timeZone),
        [revisions, isActive, timeZone]
    );

    const viewingRev = useMemo(
        () => revisions.find((r) => r.revision_id === viewingRevId) || null,
        [revisions, viewingRevId]
    );

    const revisionOptions = useMemo<ComboboxOption[]>(
        () =>
            revisions.map((r) => {
                const status = revisionLifecycle.byRevisionId.get(r.revision_id);
                const statusTag =
                    status === "active"
                        ? " (Active)"
                        : status === "scheduled"
                          ? ` (Scheduled · ${r.effective_date || "future"})`
                          : status === "obsolete"
                            ? " (Obsolete)"
                            : " (Archived)";
                return {
                    value: String(r.revision_id),
                    label: `Rev ${r.revision_code}${statusTag}`,
                    description: r.change_summary?.trim() || "No reason for change recorded",
                };
            }),
        [revisions, revisionLifecycle]
    );

    const openSnapshotView = (rev: QARevisionRecord) => {
        setViewingRevId(rev.revision_id);
        setMode("view");
    };

    const openCompareWith = (olderRev: QARevisionRecord) => {
        const newest = revisions[0];
        if (!newest) return;
        setBaseRevId(String(olderRev.revision_id));
        setTargetRevId(
            String(
                olderRev.revision_id === newest.revision_id && revisions[1]
                    ? revisions[1].revision_id
                    : newest.revision_id
            )
        );
        setMode("compare");
    };

    const viewingSnapshotContext = useMemo(() => {
        if (mode !== "view" || !viewingRev) return null;
        const baseSnapForm = snapshotToFormState(viewingRev);
        if (!baseSnapForm) return null;
        const snapForm: QATemplateFormState = {
            ...baseSnapForm,
            document_no: baseSnapForm.document_no || documentNo || null,
            revision: viewingRev.revision_code || baseSnapForm.revision || "1",
        };
        const inspectionType = inspectionTypes.find((t) => t.type_code === snapForm.inspection_type);
        const productTypeName =
            productTypes.find((pt) => pt.id === snapForm.product_type_id)?.name ||
            viewingRev.snapshot_json?.product_type_name ||
            "";
        const productName =
            products.find((p) => p.product_id === snapForm.product_id)?.description ||
            viewingRev.snapshot_json?.product_name ||
            "";
        const standardNameMap: Record<string, string> = {};
        for (const s of standardsCatalog) {
            standardNameMap[s.standard_code] = s.standard_name;
        }
        const compliance = evaluateCompliance(
            {
                template_name: snapForm.template_name,
                effective_date: snapForm.effective_date || null,
                retention_period: snapForm.retention_period || null,
                control_plan_ref: snapForm.control_plan_ref || null,
                standards: snapForm.standards,
                record_fields: snapForm.record_fields,
                parameters: snapForm.sections.flatMap((s) =>
                    s.parameters.map((p) => ({
                        id: p.client_id,
                        specification: p.specification,
                        measurement_method: p.measurement_method,
                        defect_class: p.defect_class,
                        special_characteristic: p.special_characteristic,
                        control_tag: p.control_tag,
                        reaction_plan: p.reaction_plan,
                    }))
                ),
            },
            standardNameMap
        );
        const html = buildControlledFormHtml(snapForm, {
            inspectionType,
            standardsCatalog,
            units,
            productTypeName,
            productName,
            previewLotSize,
        });
        return {
            snapForm,
            inspectionType,
            productTypeName,
            productName,
            compliance,
            html,
        };
    }, [mode, viewingRev, documentNo, inspectionTypes, productTypes, products, standardsCatalog, units, previewLotSize]);

    const handlePrintSnapshot = () => {
        if (!viewingRev || !viewingSnapshotContext) return;
        const { snapForm, html } = viewingSnapshotContext;
        const title = escTitle(`${snapForm.document_no || snapForm.template_name || "QA Template"} Rev ${viewingRev.revision_code}`);
        const printWin = window.open("", "_blank", "width=1024,height=768");
        if (!printWin) {
            toast.error("Pop-up blocked. Allow pop-ups to print the historical revision.");
            return;
        }
        printWin.document.open();
        printWin.document.write(
            `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{margin:20px;background:#fff}${PRINT_FORM_CSS}@media print{body{margin:0}}</style></head><body>${html}</body></html>`
        );
        printWin.document.close();
        printWin.focus();
        setTimeout(() => printWin.print(), 250);
    };

    const handleExportSnapshotWord = () => {
        if (!viewingRev || !viewingSnapshotContext) return;
        const { snapForm, html } = viewingSnapshotContext;
        const filename = `${buildSnapshotFileBaseName(snapForm, documentNo, viewingRev.revision_code)}.doc`;
        const title = escTitle(`${snapForm.document_no || snapForm.template_name || "QA Template"} Rev ${viewingRev.revision_code}`);
        const wordHtml = [
            "<!DOCTYPE html>",
            '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">',
            `<head><meta charset="utf-8"><title>${title}</title>`,
            `<style>@page{size:A4;margin:12mm}body{margin:0;background:#fff}${PRINT_FORM_CSS}</style></head>`,
            `<body>${html}</body></html>`,
        ].join("");

        try {
            const blob = new Blob(["\uFEFF", wordHtml], { type: "application/msword;charset=utf-8" });
            triggerFileDownload(blob, filename);
            toast.success(`Exported ${filename}`);
        } catch {
            toast.error("Failed to export Word document.");
        }
    };

    const handleExportSnapshotExcel = async () => {
        if (!viewingRev || !viewingSnapshotContext) return;
        const { snapForm, inspectionType, productTypeName, productName, compliance } = viewingSnapshotContext;
        const filename = `${buildSnapshotFileBaseName(snapForm, documentNo, viewingRev.revision_code)}.xlsx`;
        setExportingExcel(true);
        try {
            const buffer = await buildTemplateExcelBuffer(snapForm, {
                inspectionType,
                standardsCatalog,
                units,
                compliance,
                productTypeName,
                productName,
                previewLotSize,
            });
            const blob = new Blob([buffer], {
                type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            });
            triggerFileDownload(blob, filename);
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Excel workbook.");
        } finally {
            setExportingExcel(false);
        }
    };

    const comparePair = useMemo(() => {
        if (mode !== "compare") return null;
        const base = revisions.find((r) => String(r.revision_id) === baseRevId) || null;
        const target = revisions.find((r) => String(r.revision_id) === targetRevId) || null;
        if (!base || !target) return null;
        const diff = compareRevisionSnapshots(base, target, {
            inspectionTypes,
            standardsCatalog,
            productTypes,
            products,
            units,
        });
        return { base, target, diff };
    }, [mode, revisions, baseRevId, targetRevId, inspectionTypes, standardsCatalog, productTypes, products, units]);

    const handlePrintDiff = () => {
        if (!comparePair) return;
        const html = buildRevisionDiffPrintHtml({
            documentNo,
            base: comparePair.base,
            target: comparePair.target,
            diff: comparePair.diff,
            timeZone,
        });
        const printWin = window.open("", "_blank", "width=1024,height=768");
        if (!printWin) {
            toast.error("Pop-up blocked. Allow pop-ups to print the revision comparison.");
            return;
        }
        printWin.document.open();
        printWin.document.write(html);
        printWin.document.close();
        printWin.focus();
        setTimeout(() => printWin.print(), 250);
    };

    const handleExportDiffExcel = async () => {
        if (!comparePair) return;
        const rawDoc = documentNo || comparePair.target.document_no || comparePair.base.document_no || "qa-template";
        const safeDoc = rawDoc.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "qa-template";
        const filename = `${safeDoc}_Diff_Rev${comparePair.base.revision_code}_to_Rev${comparePair.target.revision_code}.xlsx`;
        setExportingDiffExcel(true);
        try {
            const buffer = await buildRevisionDiffExcelBuffer({
                documentNo,
                base: comparePair.base,
                target: comparePair.target,
                diff: comparePair.diff,
                timeZone,
            });
            const blob = new Blob([buffer], {
                type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            });
            triggerFileDownload(blob, filename);
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export revision diff.");
        } finally {
            setExportingDiffExcel(false);
        }
    };

    const isWide = mode === "view" || mode === "compare";

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={handleClose}
                    className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
                >
                    <motion.aside
                        initial={{ x: "100%" }}
                        animate={{ x: 0 }}
                        exit={{ x: "100%" }}
                        transition={{ type: "spring", damping: 28, stiffness: 300 }}
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label="Revision History"
                        className={`flex h-full w-full flex-col border-l bg-card shadow-2xl transition-[max-width] duration-200 ${
                            isWide ? "max-w-4xl" : "max-w-md"
                        }`}
                    >
                        <style>{PRINT_FORM_CSS}</style>

                        {/* Drawer Header */}
                        <div className="flex items-center justify-between gap-3 border-b px-5 py-4 shrink-0">
                            <div className="flex items-center gap-2.5 min-w-0">
                                {mode !== "list" ? (
                                    <button
                                        type="button"
                                        onClick={() => setMode("list")}
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border bg-background hover:bg-muted transition cursor-pointer shrink-0"
                                        aria-label="Back to revision list"
                                    >
                                        <ArrowLeft className="h-4 w-4" />
                                    </button>
                                ) : (
                                    <History className="h-4 w-4 text-primary shrink-0" />
                                )}
                                <div className="min-w-0">
                                    <h2 className="text-sm font-bold truncate">
                                        {mode === "list"
                                            ? "Revision History"
                                            : mode === "view"
                                              ? `Snapshot Preview — Rev ${viewingRev?.revision_code || "-"}`
                                              : "Compare Revisions"}
                                    </h2>
                                    <p className="text-xs text-muted-foreground truncate">
                                        {documentNo || "Unassigned document"} · Immutable snapshot log
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handleClose}
                                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted transition cursor-pointer"
                                aria-label="Close revision history"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {/* Drawer Body */}
                        <div className="flex-1 overflow-y-auto p-5">
                            <AnimatePresence mode="wait">
                                {mode === "list" && (
                                    <motion.div
                                        key="rev-list"
                                        initial={{ opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: -6 }}
                                        transition={{ duration: 0.14 }}
                                    >
                                        {revisions.length === 0 ? (
                                            <div className="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
                                                No revisions saved yet. Revision 1 is created on first save.
                                            </div>
                                        ) : (
                                            <ol className="space-y-3">
                                                {revisions.map((rev, idx) => {
                                                    const isLatest = idx === 0;
                                                    const revStatus = revisionLifecycle.byRevisionId.get(rev.revision_id) || "obsolete";
                                                    const hasSnapshot = Boolean(rev.snapshot_json);
                                                    return (
                                                        <motion.li
                                                            key={rev.revision_id}
                                                            initial={{ opacity: 0, y: -6 }}
                                                            animate={{ opacity: 1, y: 0 }}
                                                            transition={{ delay: idx * 0.03 }}
                                                            className="rounded-lg border bg-background p-3.5 text-xs space-y-2"
                                                        >
                                                            <div className="flex items-center justify-between gap-2">
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    <span className="rounded-md bg-primary/10 border border-primary/30 px-2 py-0.5 font-bold text-primary tabular-nums">
                                                                        Rev {rev.revision_code}
                                                                    </span>
                                                                    {revStatus === "active" && (
                                                                        <span className="rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                                                            Active
                                                                        </span>
                                                                    )}
                                                                    {revStatus === "scheduled" && (
                                                                        <span className="rounded-full bg-blue-500/10 border border-blue-500/30 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 tabular-nums">
                                                                            Scheduled{rev.effective_date ? ` · from ${rev.effective_date}` : ""}
                                                                        </span>
                                                                    )}
                                                                    {revStatus === "obsolete" && (
                                                                        <span className="rounded-full bg-muted border border-border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                                                            Obsolete
                                                                        </span>
                                                                    )}
                                                                    {revStatus === "archived" && (
                                                                        <span className="rounded-full bg-muted border border-border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                                                            Archived
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <span className="text-[11px] font-semibold tabular-nums text-muted-foreground shrink-0">
                                                                    Coverage {rev.compliance_score}%
                                                                </span>
                                                            </div>
                                                            <p
                                                                className={
                                                                    rev.change_summary?.trim()
                                                                        ? "text-foreground font-medium"
                                                                        : "text-muted-foreground italic"
                                                                }
                                                            >
                                                                {rev.change_summary?.trim() || "No reason for change recorded"}
                                                            </p>
                                                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1.5 border-t">
                                                                <span>
                                                                    Effective:{" "}
                                                                    <span className="font-medium text-foreground tabular-nums">
                                                                        {rev.effective_date || "-"}
                                                                    </span>
                                                                    {" · "}
                                                                    By:{" "}
                                                                    {rev.saved_by_name ||
                                                                        (rev.saved_by ? `User #${rev.saved_by}` : "-")}
                                                                </span>
                                                                <span className="tabular-nums">
                                                                    {formatInZone(rev.saved_at, timeZone)}
                                                                </span>
                                                            </div>

                                                            {hasSnapshot && (
                                                                <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => openSnapshotView(rev)}
                                                                        className="inline-flex items-center gap-1 rounded-md border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-muted transition cursor-pointer"
                                                                    >
                                                                        <Eye className="h-3 w-3" /> View
                                                                    </button>
                                                                    {revisions.length > 1 && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => openCompareWith(rev)}
                                                                            className="inline-flex items-center gap-1 rounded-md border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-muted transition cursor-pointer"
                                                                        >
                                                                            <GitCompareArrows className="h-3 w-3" /> Compare
                                                                        </button>
                                                                    )}
                                                                    {canRestoreRevision && !isLatest && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                onRestoreRevision(rev);
                                                                                handleClose();
                                                                            }}
                                                                            className="ml-auto inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/5 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10 transition cursor-pointer"
                                                                        >
                                                                            <RotateCcw className="h-3 w-3" /> Restore to Editor
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </motion.li>
                                                    );
                                                })}
                                            </ol>
                                        )}
                                    </motion.div>
                                )}

                                {mode === "view" && viewingRev && (
                                    <motion.div
                                        key="rev-view"
                                        initial={{ opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: -6 }}
                                        transition={{ duration: 0.14 }}
                                        className="space-y-4"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 p-3.5 text-xs">
                                            <div className="space-y-0.5">
                                                <div className="font-bold text-foreground">
                                                    Rev {viewingRev.revision_code} ·{" "}
                                                    <span className="font-normal text-muted-foreground">
                                                        {viewingRev.change_summary?.trim() || "No revision change summary"}
                                                    </span>
                                                </div>
                                                <div className="text-[11px] text-muted-foreground">
                                                    Saved by {viewingRev.saved_by_name || (viewingRev.saved_by ? `User #${viewingRev.saved_by}` : "-")} on{" "}
                                                    {formatInZone(viewingRev.saved_at, timeZone)}
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                {viewingSnapshotContext && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={handlePrintSnapshot}
                                                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                                        >
                                                            <Printer className="h-3.5 w-3.5" /> Print / Save PDF
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={handleExportSnapshotWord}
                                                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                                        >
                                                            <Download className="h-3.5 w-3.5" /> Export Word
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={exportingExcel}
                                                            onClick={handleExportSnapshotExcel}
                                                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                                                        >
                                                            {exportingExcel ? (
                                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                            ) : (
                                                                <FileSpreadsheet className="h-3.5 w-3.5" />
                                                            )}
                                                            {exportingExcel ? "Exporting..." : "Export Excel (.xlsx)"}
                                                        </button>
                                                    </>
                                                )}
                                                {revisions.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => openCompareWith(viewingRev)}
                                                        className="inline-flex items-center gap-1 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                                    >
                                                        <GitCompareArrows className="h-3.5 w-3.5" /> Compare
                                                    </button>
                                                )}
                                                {canRestoreRevision &&
                                                    currentRev &&
                                                    viewingRev.revision_id !== currentRev.revision_id && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                onRestoreRevision(viewingRev);
                                                                handleClose();
                                                            }}
                                                            className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition cursor-pointer"
                                                        >
                                                            <RotateCcw className="h-3.5 w-3.5" /> Restore to Editor
                                                        </button>
                                                    )}
                                            </div>
                                        </div>

                                        {viewingSnapshotContext ? (
                                            <div className="rounded-xl border bg-white text-neutral-900 p-5 overflow-x-auto shadow-xs">
                                                <div dangerouslySetInnerHTML={{ __html: viewingSnapshotContext.html }} />
                                            </div>
                                        ) : (
                                            <div className="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
                                                No snapshot data available for this revision.
                                            </div>
                                        )}
                                    </motion.div>
                                )}

                                {mode === "compare" && (
                                    <motion.div
                                        key="rev-compare"
                                        initial={{ opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: -6 }}
                                        transition={{ duration: 0.14 }}
                                        className="space-y-4"
                                    >
                                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-end gap-3 rounded-xl border bg-muted/25 p-3.5">
                                            <div className="space-y-1">
                                                <label className="text-[11px] font-semibold text-muted-foreground">
                                                    Base Revision (Before)
                                                </label>
                                                <SearchableCombobox
                                                    value={baseRevId}
                                                    options={revisionOptions}
                                                    placeholder="Select base revision..."
                                                    searchPlaceholder="Search revision..."
                                                    contentClassName="w-72"
                                                    onChange={setBaseRevId}
                                                />
                                            </div>
                                            <button
                                                type="button"
                                                disabled={!baseRevId && !targetRevId}
                                                onClick={() => {
                                                    const prevBase = baseRevId;
                                                    setBaseRevId(targetRevId);
                                                    setTargetRevId(prevBase);
                                                }}
                                                title="Swap Base and Target revisions"
                                                aria-label="Swap revisions"
                                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border bg-background text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-40 transition cursor-pointer justify-self-center"
                                            >
                                                <ArrowLeftRight className="h-3.5 w-3.5" />
                                            </button>
                                            <div className="space-y-1">
                                                <label className="text-[11px] font-semibold text-muted-foreground">
                                                    Compare Against (After)
                                                </label>
                                                <SearchableCombobox
                                                    value={targetRevId}
                                                    options={revisionOptions}
                                                    placeholder="Select target revision..."
                                                    searchPlaceholder="Search revision..."
                                                    contentClassName="w-72"
                                                    onChange={setTargetRevId}
                                                />
                                            </div>
                                        </div>

                                        {!comparePair ? (
                                            <div className="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
                                                Select two revisions above to compare their snapshots.
                                            </div>
                                        ) : comparePair.diff.totalChanges === 0 ? (
                                            <div className="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
                                                No differences detected between Rev {comparePair.base.revision_code} and Rev{" "}
                                                {comparePair.target.revision_code}.
                                            </div>
                                        ) : (
                                            <div className="space-y-4 text-xs">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="rounded-full border bg-muted px-2.5 py-0.5 font-semibold tabular-nums">
                                                            {comparePair.diff.totalChanges} total change
                                                            {comparePair.diff.totalChanges === 1 ? "" : "s"}
                                                        </span>
                                                        <span className="text-muted-foreground">
                                                            Comparing Rev {comparePair.base.revision_code} -&gt; Rev{" "}
                                                            {comparePair.target.revision_code}
                                                        </span>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={handlePrintDiff}
                                                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                                        >
                                                            <Printer className="h-3.5 w-3.5" /> Print Diff
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={exportingDiffExcel}
                                                            onClick={handleExportDiffExcel}
                                                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                                                        >
                                                            {exportingDiffExcel ? (
                                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                            ) : (
                                                                <FileSpreadsheet className="h-3.5 w-3.5" />
                                                            )}
                                                            {exportingDiffExcel ? "Exporting..." : "Export Diff (.xlsx)"}
                                                        </button>
                                                    </div>
                                                </div>

                                                {comparePair.diff.headerChanges.length > 0 && (
                                                    <DiffFieldTable
                                                        title="Document Control & Product Scope"
                                                        rows={comparePair.diff.headerChanges}
                                                    />
                                                )}

                                                {(comparePair.diff.standardsAdded.length > 0 ||
                                                    comparePair.diff.standardsRemoved.length > 0) && (
                                                    <div className="rounded-xl border bg-background p-3.5 space-y-2">
                                                        <h3 className="text-xs font-bold">Quality Standards</h3>
                                                        <div className="flex flex-wrap gap-2">
                                                            {comparePair.diff.standardsAdded.map((s) => (
                                                                <span
                                                                    key={`add-${s}`}
                                                                    className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300"
                                                                >
                                                                    + Added: {s}
                                                                </span>
                                                            ))}
                                                            {comparePair.diff.standardsRemoved.map((s) => (
                                                                <span
                                                                    key={`rem-${s}`}
                                                                    className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 font-semibold text-destructive"
                                                                >
                                                                    - Removed: {s}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}

                                                {comparePair.diff.samplingChanges.length > 0 && (
                                                    <DiffFieldTable
                                                        title="Sampling Plan"
                                                        rows={comparePair.diff.samplingChanges}
                                                    />
                                                )}

                                                {comparePair.diff.recordFieldChanges.length > 0 && (
                                                    <DiffFieldTable
                                                        title="Record Fields"
                                                        rows={comparePair.diff.recordFieldChanges}
                                                    />
                                                )}

                                                {comparePair.diff.parameterDiffs.length > 0 && (
                                                    <div className="rounded-xl border bg-background overflow-hidden">
                                                        <div className="border-b bg-muted/30 px-3.5 py-2 font-bold">
                                                            Inspection Characteristics ({comparePair.diff.parameterDiffs.length})
                                                        </div>
                                                        <div className="divide-y">
                                                            {comparePair.diff.parameterDiffs.map((item, idx) => (
                                                                <div key={`${item.status}-${idx}`} className="p-3.5 space-y-2">
                                                                    <div className="flex flex-wrap items-center gap-2">
                                                                        <span
                                                                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase border ${
                                                                                item.status === "added"
                                                                                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                                    : item.status === "removed"
                                                                                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                                                                                      : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                                                            }`}
                                                                        >
                                                                            {item.status}
                                                                        </span>
                                                                        <span className="font-bold text-foreground">
                                                                            {item.testName}
                                                                        </span>
                                                                        <span className="text-muted-foreground">
                                                                            ({item.sectionTitle})
                                                                        </span>
                                                                    </div>
                                                                    {item.summary && (
                                                                        <p className="text-muted-foreground">{item.summary}</p>
                                                                    )}
                                                                    {item.details.length > 0 && (
                                                                        <div className="space-y-1 pl-2 border-l-2 border-muted">
                                                                            {item.details.map((d) => (
                                                                                <div
                                                                                    key={d.label}
                                                                                    className="flex flex-wrap items-baseline gap-1.5"
                                                                                >
                                                                                    <span className="font-semibold text-muted-foreground">
                                                                                        {d.label}:
                                                                                    </span>
                                                                                    <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-destructive line-through">
                                                                                        {d.before}
                                                                                    </span>
                                                                                    <span className="text-muted-foreground">-&gt;</span>
                                                                                    <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                                                                                        {d.after}
                                                                                    </span>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </motion.aside>
                </motion.div>
            )}
        </AnimatePresence>
    );
};

const DiffFieldTable: React.FC<{ title: string; rows: Array<{ label: string; before: string; after: string }> }> = ({
    title,
    rows,
}) => (
    <div className="rounded-xl border bg-background overflow-hidden">
        <div className="border-b bg-muted/30 px-3.5 py-2 font-bold">{title}</div>
        <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
                <thead>
                    <tr className="border-b bg-muted/15 text-muted-foreground font-semibold">
                        <th className="px-3.5 py-2 text-left w-[26%]">Field</th>
                        <th className="px-3.5 py-2 text-left w-[37%]">Before</th>
                        <th className="px-3.5 py-2 text-left w-[37%]">After</th>
                    </tr>
                </thead>
                <tbody className="divide-y">
                    {rows.map((row) => (
                        <tr key={row.label}>
                            <td className="px-3.5 py-2 font-semibold text-foreground">{row.label}</td>
                            <td className="px-3.5 py-2 bg-destructive/5 text-destructive">{row.before}</td>
                            <td className="px-3.5 py-2 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300 font-medium">
                                {row.after}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    </div>
);
