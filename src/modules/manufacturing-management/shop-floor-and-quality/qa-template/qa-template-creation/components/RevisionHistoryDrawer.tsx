"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { History, X } from "lucide-react";
import { formatInZone } from "@/lib/datetime";
import { QARevisionRecord } from "../../shared/types";

interface RevisionHistoryDrawerProps {
    isOpen: boolean;
    documentNo: string | null;
    revisions: QARevisionRecord[];
    timeZone: string | null;
    onClose: () => void;
}

export const RevisionHistoryDrawer: React.FC<RevisionHistoryDrawerProps> = ({
    isOpen,
    documentNo,
    revisions,
    timeZone,
    onClose,
}) => {
    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onClose}
                    className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
                >
                    <motion.aside
                        initial={{ x: "100%" }}
                        animate={{ x: 0 }}
                        exit={{ x: "100%" }}
                        transition={{ type: "spring", damping: 28, stiffness: 300 }}
                        onClick={(e) => e.stopPropagation()}
                        className="flex h-full w-full max-w-md flex-col border-l bg-card shadow-2xl"
                    >
                        <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
                            <div className="flex items-center gap-2">
                                <History className="h-4 w-4 text-primary" />
                                <div>
                                    <h2 className="text-sm font-bold">Revision History</h2>
                                    <p className="text-xs text-muted-foreground">
                                        {documentNo || "Unassigned document"} · Immutable snapshot log
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted transition cursor-pointer"
                                aria-label="Close revision history"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-5">
                            {revisions.length === 0 ? (
                                <div className="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
                                    No revisions saved yet. Revision 1 is created on first save.
                                </div>
                            ) : (
                                <ol className="space-y-3">
                                    {revisions.map((rev, idx) => (
                                        <motion.li
                                            key={rev.revision_id}
                                            initial={{ opacity: 0, y: -6 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ delay: idx * 0.03 }}
                                            className="rounded-lg border bg-background p-3.5 text-xs space-y-1.5"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="rounded-md bg-primary/10 border border-primary/30 px-2 py-0.5 font-bold text-primary tabular-nums">
                                                        Rev {rev.revision_code}
                                                    </span>
                                                    {idx === 0 && (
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
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1 border-t">
                                                <span>
                                                    By:{" "}
                                                    {rev.saved_by_name ||
                                                        (rev.saved_by ? `User #${rev.saved_by}` : "-")}
                                                </span>
                                                <span className="tabular-nums">
                                                    {formatInZone(rev.saved_at, timeZone)}
                                                </span>
                                            </div>
                                        </motion.li>
                                    ))}
                                </ol>
                            )}
                        </div>
                    </motion.aside>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
