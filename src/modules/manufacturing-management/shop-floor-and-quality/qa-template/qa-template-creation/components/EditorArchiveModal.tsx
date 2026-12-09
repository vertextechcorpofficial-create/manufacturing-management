"use client";

import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Archive, Loader2, X } from "lucide-react";

interface EditorArchiveModalProps {
    isOpen: boolean;
    documentNo: string | null;
    templateName: string;
    revision: string;
    busy: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}

export const EditorArchiveModal: React.FC<EditorArchiveModalProps> = ({
    isOpen,
    documentNo,
    templateName,
    revision,
    busy,
    onCancel,
    onConfirm,
}) => {
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !e.defaultPrevented && !busy) {
                e.preventDefault();
                onCancel();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isOpen, busy, onCancel]);

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => !busy && onCancel()}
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
                        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive">
                                    <Archive className="h-4 w-4" />
                                </div>
                                <div>
                                    <h2 className="text-sm font-bold">Archive QA Template?</h2>
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                        {documentNo || "Controlled template"} · Rev {revision}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={onCancel}
                                className="rounded-lg p-1 text-muted-foreground hover:bg-muted transition cursor-pointer"
                                aria-label="Close dialog"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="px-5 py-4 text-xs text-muted-foreground space-y-2">
                            <p className="text-foreground font-semibold">{templateName || "Untitled template"}</p>
                            <p>
                                Archiving marks this template inactive so it will no longer be selectable for new Receiving or
                                Production inspections. Historical revisions stay preserved, and you can restore it anytime.
                            </p>
                        </div>

                        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t bg-muted/20">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={onCancel}
                                className="rounded-lg border bg-background px-3.5 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={onConfirm}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-destructive px-4 py-1.5 text-xs font-semibold text-destructive-foreground shadow-2xs hover:opacity-90 transition cursor-pointer disabled:opacity-50"
                            >
                                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
                                Archive Template
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
