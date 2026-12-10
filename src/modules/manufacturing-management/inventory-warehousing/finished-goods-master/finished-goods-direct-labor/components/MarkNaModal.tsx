"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Ban, Loader2, X } from "lucide-react";

interface MarkNaModalProps {
    isOpen: boolean;
    sectionLabel: string;
    initialReason?: string | null;
    saving?: boolean;
    onClose: () => void;
    onConfirm: (reason: string) => Promise<void>;
}

const MarkNaForm: React.FC<{
    sectionLabel: string;
    initialReason?: string | null;
    saving: boolean;
    onClose: () => void;
    onConfirm: (reason: string) => Promise<void>;
}> = ({ sectionLabel, initialReason, saving, onClose, onConfirm }) => {
    const [reason, setReason] = useState(initialReason || "");
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = reason.trim();
        if (!trimmed) {
            setError(`Please enter a brief reason why ${sectionLabel} is not applicable.`);
            return;
        }
        setError(null);
        await onConfirm(trimmed);
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-3">
            <p className="text-xs text-muted-foreground">
                Confirm that this specification genuinely does not require {sectionLabel.toLowerCase()}. Your note will be shown on the Summary &amp; Approval checklist.
            </p>

            <div className="space-y-1.5">
                <label className="text-xs font-semibold">Reason *</label>
                <textarea
                    rows={3}
                    value={reason}
                    onChange={(e) => {
                        setReason(e.target.value);
                        if (error) setError(null);
                    }}
                    placeholder="e.g. Subcontracted / tolling item with no in-house production labor"
                    className="w-full rounded-lg border bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                {error && <p className="text-xs text-destructive">{error}</p>}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t">
                <button
                    type="button"
                    disabled={saving}
                    onClick={onClose}
                    className="rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-muted cursor-pointer"
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}
                    Confirm N/A
                </button>
            </div>
        </form>
    );
};

export const MarkNaModal: React.FC<MarkNaModalProps> = ({
    isOpen,
    sectionLabel,
    initialReason,
    saving = false,
    onClose,
    onConfirm
}) => {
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
                        initial={{ opacity: 0, scale: 0.96, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 8 }}
                        className="w-full max-w-md rounded-xl border bg-card p-5 shadow-xl space-y-4"
                    >
                        <div className="flex items-start justify-between gap-3 border-b pb-3">
                            <div className="flex items-center gap-2">
                                <Ban className="h-4 w-4 text-muted-foreground" />
                                <h3 className="text-sm font-bold">Mark {sectionLabel} as Not Applicable (N/A)</h3>
                            </div>
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-md p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                                aria-label="Close modal"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <MarkNaForm
                            sectionLabel={sectionLabel}
                            initialReason={initialReason}
                            saving={saving}
                            onClose={onClose}
                            onConfirm={onConfirm}
                        />
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
