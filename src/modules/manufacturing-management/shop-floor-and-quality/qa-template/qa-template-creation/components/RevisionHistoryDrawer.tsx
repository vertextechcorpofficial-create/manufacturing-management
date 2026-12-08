"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Eye, GitCompareArrows, History, RotateCcw, X } from "lucide-react";
import { formatInZone } from "@/lib/datetime";
import {
    ProductOption,
    ProductTypeOption,
    QAInspectionTypeOption,
    QARevisionRecord,
    QAStandardOption,
    UnitOption,
} from "../../shared/types";
import { ComboboxOption, SearchableCombobox } from "../../shared/ui/searchable-combobox";
import { buildControlledFormHtml, PRINT_FORM_CSS } from "../utils/form-export";
import { compareRevisionSnapshots, snapshotToFormState } from "../utils/revision-diff";

interface RevisionHistoryDrawerProps {
    isOpen: boolean;
    documentNo: string | null;
    revisions: QARevisionRecord[];
    timeZone: string | null;
    inspectionTypes: QAInspectionTypeOption[];
    standardsCatalog: QAStandardOption[];
    productTypes: ProductTypeOption[];
    products: ProductOption[];
    units: UnitOption[];
    previewLotSize: number;
    onRestoreRevision: (rev: QARevisionRecord) => void;
    onClose: () => void;
}

type DrawerMode = "list" | "view" | "compare";

export const RevisionHistoryDrawer: React.FC<RevisionHistoryDrawerProps> = ({
    isOpen,
    documentNo,
    revisions,
    timeZone,
    inspectionTypes,
    standardsCatalog,
    productTypes,
    products,
    units,
    previewLotSize,
    onRestoreRevision,
    onClose,
}) => {
    const [mode, setMode] = useState<DrawerMode>("list");
    const [viewingRevId, setViewingRevId] = useState<number | null>(null);
    const [baseRevId, setBaseRevId] = useState<string>("");
    const [targetRevId, setTargetRevId] = useState<string>("");

    const handleClose = () => {
        setMode("list");
        setViewingRevId(null);
        onClose();
    };

    const currentRev = revisions[0] || null;

    const viewingRev = useMemo(
        () => revisions.find((r) => r.revision_id === viewingRevId) || null,
        [revisions, viewingRevId]
    );

    const revisionOptions = useMemo<ComboboxOption[]>(
        () =>
            revisions.map((r, idx) => ({
                value: String(r.revision_id),
                label: `Rev ${r.revision_code}${idx === 0 ? " (Current)" : ""}`,
                description: r.change_summary?.trim() || "No revision change summary",
            })),
        [revisions]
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

    const snapshotPreviewHtml = useMemo(() => {
        if (mode !== "view" || !viewingRev) return null;
        const snapForm = snapshotToFormState(viewingRev);
        if (!snapForm) return null;
        const inspType = inspectionTypes.find((t) => t.type_code === snapForm.inspection_type);
        const ptName =
            productTypes.find((pt) => pt.id === snapForm.product_type_id)?.name ||
            viewingRev.snapshot_json?.product_type_name ||
            "";
        const prodDesc =
            products.find((p) => p.product_id === snapForm.product_id)?.description ||
            viewingRev.snapshot_json?.product_name ||
            "";
        return buildControlledFormHtml(snapForm, {
            inspectionType: inspType,
            standardsCatalog,
            units,
            productTypeName: ptName,
            productName: prodDesc,
            previewLotSize,
        });
    }, [mode, viewingRev, inspectionTypes, productTypes, products, standardsCatalog, units, previewLotSize]);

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
                                                    const isCurrent = idx === 0;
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
                                                                <div className="flex items-center gap-2">
                                                                    <span className="rounded-md bg-primary/10 border border-primary/30 px-2 py-0.5 font-bold text-primary tabular-nums">
                                                                        Rev {rev.revision_code}
                                                                    </span>
                                                                    {isCurrent && (
                                                                        <span className="rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                                                            Current
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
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
                                                                {rev.change_summary?.trim() || "No revision change summary"}
                                                            </p>
                                                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1.5 border-t">
                                                                <span>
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
                                                                    {!isCurrent && (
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
                                                {revisions.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => openCompareWith(viewingRev)}
                                                        className="inline-flex items-center gap-1 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                                    >
                                                        <GitCompareArrows className="h-3.5 w-3.5" /> Compare
                                                    </button>
                                                )}
                                                {currentRev && viewingRev.revision_id !== currentRev.revision_id && (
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

                                        {snapshotPreviewHtml ? (
                                            <div className="rounded-xl border bg-white text-neutral-900 p-5 overflow-x-auto shadow-xs">
                                                <div dangerouslySetInnerHTML={{ __html: snapshotPreviewHtml }} />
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
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border bg-muted/25 p-3.5">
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
