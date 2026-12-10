"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle } from "lucide-react";

interface UnsavedInspectionModalProps {
    isOpen: boolean;
    jobOrderNo: string;
    onCancel: () => void;
    onLeaveAndDiscard: () => void;
    onKeepDraftAndLeave: () => void;
}

export const UnsavedInspectionModal: React.FC<UnsavedInspectionModalProps> = ({
    isOpen,
    jobOrderNo,
    onCancel,
    onLeaveAndDiscard,
    onKeepDraftAndLeave,
}) => {
    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="unsaved-insp-title"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 10 }}
                        transition={{ duration: 0.18 }}
                        className="w-full max-w-lg rounded-xl border bg-card p-5 shadow-xl space-y-4"
                    >
                        <div className="flex items-start gap-3">
                            <div className="rounded-lg bg-amber-500/10 p-2 text-amber-600 dark:text-amber-400">
                                <AlertTriangle className="h-5 w-5" />
                            </div>
                            <div className="space-y-1">
                                <h2 id="unsaved-insp-title" className="text-base font-bold text-foreground">
                                    Leave this inspection?
                                </h2>
                                <p className="text-xs text-muted-foreground leading-relaxed">
                                    You have entered inspection results for{" "}
                                    <strong className="text-foreground">{jobOrderNo}</strong> that have not been
                                    submitted yet. You can keep your local draft to resume later, or discard it.
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t">
                            <button
                                type="button"
                                onClick={onCancel}
                                className="inline-flex items-center rounded-lg border bg-background px-3.5 py-2 text-xs font-medium hover:bg-muted transition cursor-pointer"
                            >
                                Stay Here
                            </button>
                            <button
                                type="button"
                                onClick={onLeaveAndDiscard}
                                className="inline-flex items-center rounded-lg border border-destructive/40 bg-destructive/5 px-3.5 py-2 text-xs font-semibold text-destructive hover:bg-destructive/10 transition cursor-pointer"
                            >
                                Discard Draft
                            </button>
                            <button
                                type="button"
                                onClick={onKeepDraftAndLeave}
                                className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                            >
                                Keep Draft &amp; Leave
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
