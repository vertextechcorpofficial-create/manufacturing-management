"use client";

import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Loader2, Save, X } from "lucide-react";

interface UnsavedChangesModalProps {
    isOpen: boolean;
    label: string;
    saving: boolean;
    onCancel: () => void;
    onDiscard: () => void;
    onSaveAndContinue: () => void;
}

export const UnsavedChangesModal: React.FC<UnsavedChangesModalProps> = ({
    isOpen,
    label,
    saving,
    onCancel,
    onDiscard,
    onSaveAndContinue,
}) => {
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !e.defaultPrevented && !saving) {
                e.preventDefault();
                onCancel();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isOpen, saving, onCancel]);
    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 10 }}
                        transition={{ duration: 0.18 }}
                        role="dialog"
                        aria-modal="true"
                        className="w-full max-w-md rounded-xl border bg-card shadow-2xl overflow-hidden"
                    >
                        <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="h-4 w-4" />
                                </div>
                                <div>
                                    <h2 className="text-sm font-bold">Unsaved Changes</h2>
                                    <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={onCancel}
                                className="rounded-lg p-1 text-muted-foreground hover:bg-muted transition cursor-pointer"
                                aria-label="Close dialog"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="px-5 py-4 text-xs text-muted-foreground">
                            You have unsaved edits on this QA template. Save your changes before leaving, or discard them.
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/20 px-5 py-3.5">
                            <button
                                type="button"
                                disabled={saving}
                                onClick={onCancel}
                                className="rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={onDiscard}
                                className="rounded-lg border border-destructive/30 bg-background px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10 transition cursor-pointer"
                            >
                                Discard Changes
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={onSaveAndContinue}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                            >
                                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                                Save &amp; Continue
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
