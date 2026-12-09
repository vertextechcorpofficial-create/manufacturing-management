"use client";

import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Layers, PlusCircle, RefreshCw, X } from "lucide-react";

interface StarterChecklistModalProps {
    isOpen: boolean;
    inspectionTypeLabel: string;
    existingSectionCount: number;
    existingCheckCount: number;
    onCancel: () => void;
    onAppend: () => void;
    onReplace: () => void;
}

export const StarterChecklistModal: React.FC<StarterChecklistModalProps> = ({
    isOpen,
    inspectionTypeLabel,
    existingSectionCount,
    existingCheckCount,
    onCancel,
    onAppend,
    onReplace,
}) => {
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !e.defaultPrevented) {
                e.preventDefault();
                onCancel();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isOpen, onCancel]);

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onCancel}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 10 }}
                        transition={{ duration: 0.18 }}
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        className="w-full max-w-md rounded-xl border bg-card shadow-2xl overflow-hidden"
                    >
                        <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
                                    <Layers className="h-4 w-4" />
                                </div>
                                <div>
                                    <h2 className="text-sm font-bold">Load Starter Checklist?</h2>
                                    <p className="text-xs text-muted-foreground mt-0.5">{inspectionTypeLabel}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={onCancel}
                                className="rounded-lg p-1 text-muted-foreground hover:bg-muted transition cursor-pointer"
                                aria-label="Close dialog"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="px-5 py-4 text-xs text-muted-foreground space-y-2">
                            <p>
                                This template already has{" "}
                                <strong className="text-foreground">
                                    {existingSectionCount} section{existingSectionCount === 1 ? "" : "s"}
                                </strong>{" "}
                                ({existingCheckCount} characteristic{existingCheckCount === 1 ? "" : "s"}).
                            </p>
                            <p>
                                Choose whether to <strong className="text-foreground">append</strong> the starter sections below your
                                existing checks or <strong className="text-foreground">replace</strong> all current sections. You can
                                undo either action.
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/20 px-5 py-3.5">
                            <button
                                type="button"
                                onClick={onCancel}
                                className="rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={onAppend}
                                className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted transition cursor-pointer"
                            >
                                <PlusCircle className="h-3.5 w-3.5" />
                                Append to Current
                            </button>
                            <button
                                type="button"
                                onClick={onReplace}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                            >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Replace Existing
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
