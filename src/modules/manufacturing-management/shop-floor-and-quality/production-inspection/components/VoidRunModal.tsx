"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

interface VoidRunModalProps {
    isOpen: boolean;
    recordNo: string;
    willRevertJobOrder: boolean;
    busy: boolean;
    onCancel: () => void;
    onConfirm: (reason: string) => Promise<void>;
}

export const VoidRunModal: React.FC<VoidRunModalProps> = ({
    isOpen,
    recordNo,
    willRevertJobOrder,
    busy,
    onCancel,
    onConfirm,
}) => {
    const [reason, setReason] = useState("");
    const [invalid, setInvalid] = useState(false);

    const handleSubmit = async () => {
        const trimmed = reason.trim();
        if (!trimmed) {
            setInvalid(true);
            toast.error("Enter a reason before voiding this inspection record.");
            return;
        }
        await onConfirm(trimmed);
        setReason("");
        setInvalid(false);
    };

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
                    aria-labelledby="void-run-title"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 10 }}
                        transition={{ duration: 0.18 }}
                        className="w-full max-w-lg rounded-xl border bg-card p-5 shadow-xl space-y-4"
                    >
                        <div className="flex items-start gap-3">
                            <div className="rounded-lg bg-destructive/10 p-2 text-destructive">
                                <ShieldAlert className="h-5 w-5" />
                            </div>
                            <div className="space-y-1">
                                <h2 id="void-run-title" className="text-base font-bold text-foreground">
                                    Void inspection record {recordNo}?
                                </h2>
                                <p className="text-xs text-muted-foreground leading-relaxed">
                                    The record is kept in Inspection History marked as <strong>Voided</strong> for
                                    audit traceability (never deleted).
                                    {willRevertJobOrder
                                        ? " If this makes Final Check incomplete, the Job Order will return to For QA and Reconciliation."
                                        : ""}
                                </p>
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <label htmlFor="void-reason-input" className="block text-xs font-semibold text-foreground">
                                Reason for voiding <span className="text-destructive">*</span>
                            </label>
                            <textarea
                                id="void-reason-input"
                                rows={3}
                                disabled={busy}
                                value={reason}
                                onChange={(e) => {
                                    setReason(e.target.value);
                                    if (invalid && e.target.value.trim()) setInvalid(false);
                                }}
                                placeholder="Explain why this inspection record is being voided..."
                                className={`w-full rounded-lg border bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                    invalid ? "border-destructive ring-1 ring-destructive" : ""
                                }`}
                            />
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                    setReason("");
                                    setInvalid(false);
                                    onCancel();
                                }}
                                className="inline-flex items-center rounded-lg border bg-background px-3.5 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={handleSubmit}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-destructive px-4 py-2 text-xs font-semibold text-destructive-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                            >
                                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                Confirm Void
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
