"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { FOR_CLOSING_STATUS, MIN_REVERSAL_REASON_LENGTH } from "../../shared/constants";

interface StrictReversalModalProps {
    isOpen: boolean;
    closeNo: string;
    jobOrderNo: string;
    busy: boolean;
    onCancel: () => void;
    onConfirm: (confirmJobOrderNo: string, reason: string) => Promise<void>;
}

export const StrictReversalModal: React.FC<StrictReversalModalProps> = ({
    isOpen,
    closeNo,
    jobOrderNo,
    busy,
    onCancel,
    onConfirm,
}) => {
    const [typedJo, setTypedJo] = useState("");
    const [reason, setReason] = useState("");
    const [invalid, setInvalid] = useState<Set<string>>(new Set());

    const joMatches = typedJo.trim().toUpperCase() === jobOrderNo.trim().toUpperCase();
    const reasonValid = reason.trim().length >= MIN_REVERSAL_REASON_LENGTH;

    const handleSubmit = async () => {
        const bad = new Set<string>();
        if (!joMatches) bad.add("confirm");
        if (!reasonValid) bad.add("reason");
        if (bad.size > 0) {
            setInvalid(bad);
            toast.error(
                !joMatches
                    ? `Type the exact Job Order number (${jobOrderNo}) to confirm reversal.`
                    : `Enter a detailed reversal reason (at least ${MIN_REVERSAL_REASON_LENGTH} characters).`
            );
            return;
        }
        await onConfirm(typedJo.trim(), reason.trim());
        setTypedJo("");
        setReason("");
        setInvalid(new Set());
    };

    const handleClose = () => {
        if (busy) return;
        setTypedJo("");
        setReason("");
        setInvalid(new Set());
        onCancel();
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="strict-reversal-title"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 10 }}
                        transition={{ duration: 0.18 }}
                        className="w-full max-w-lg rounded-xl border border-destructive/40 bg-card p-5 shadow-xl space-y-4"
                    >
                        <div className="flex items-start gap-3">
                            <div className="rounded-lg bg-destructive/15 p-2 text-destructive shrink-0">
                                <ShieldAlert className="h-5 w-5" />
                            </div>
                            <div className="space-y-1">
                                <h2 id="strict-reversal-title" className="text-base font-bold text-destructive">
                                    Reverse Posted Production Finalization ({closeNo})?
                                </h2>
                                <p className="text-xs text-muted-foreground leading-relaxed">
                                    This is a high-impact accounting and inventory action. No records are deleted —
                                    all reversals are permanently logged in the audit trail.
                                </p>
                            </div>
                        </div>

                        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-1.5">
                            <div className="flex items-center gap-1.5 font-bold">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                Warning — Reversing this Close-Out will:
                            </div>
                            <ul className="list-disc pl-5 space-y-1">
                                <li>Post an offsetting <strong>Reversal Journal Entry</strong> mirroring the original entry.</li>
                                <li>Deactivate the posted Finished Goods lot allocations (`is_active = 0`) so they are excluded from live FG stock.</li>
                                <li>Reopen Job Order <strong>{jobOrderNo}</strong> back to <strong>{FOR_CLOSING_STATUS}</strong> so it can be corrected and closed again.</li>
                            </ul>
                        </div>

                        <div className="space-y-3">
                            <div className="space-y-1">
                                <label htmlFor="confirm-jo-input" className="block text-xs font-semibold text-foreground">
                                    Type <span className="font-mono text-destructive">{jobOrderNo}</span> to confirm{" "}
                                    <span className="text-destructive">*</span>
                                </label>
                                <input
                                    id="confirm-jo-input"
                                    type="text"
                                    disabled={busy}
                                    value={typedJo}
                                    onChange={(e) => {
                                        setTypedJo(e.target.value);
                                        setInvalid((p) => {
                                            const n = new Set(p);
                                            n.delete("confirm");
                                            return n;
                                        });
                                    }}
                                    placeholder={jobOrderNo}
                                    className={`h-9 w-full rounded-lg border bg-background px-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-destructive/30 ${
                                        invalid.has("confirm") ? "border-destructive ring-1 ring-destructive" : ""
                                    }`}
                                />
                            </div>

                            <div className="space-y-1">
                                <label htmlFor="reversal-reason-input" className="block text-xs font-semibold text-foreground">
                                    Detailed Reversal Reason (min {MIN_REVERSAL_REASON_LENGTH} characters){" "}
                                    <span className="text-destructive">*</span>
                                </label>
                                <textarea
                                    id="reversal-reason-input"
                                    rows={3}
                                    disabled={busy}
                                    value={reason}
                                    onChange={(e) => {
                                        setReason(e.target.value);
                                        setInvalid((p) => {
                                            const n = new Set(p);
                                            n.delete("reason");
                                            return n;
                                        });
                                    }}
                                    placeholder="Explain why this closed Job Order must be reversed and reopened..."
                                    className={`w-full rounded-lg border bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-destructive/30 ${
                                        invalid.has("reason") ? "border-destructive ring-1 ring-destructive" : ""
                                    }`}
                                />
                                <span className="block text-[10px] text-muted-foreground">
                                    {reason.trim().length} / {MIN_REVERSAL_REASON_LENGTH} characters minimum
                                </span>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={handleClose}
                                className="inline-flex items-center rounded-lg border bg-background px-3.5 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={busy || !joMatches || !reasonValid}
                                onClick={handleSubmit}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-destructive px-4 py-2 text-xs font-semibold text-destructive-foreground shadow-2xs hover:opacity-90 disabled:opacity-45 transition cursor-pointer"
                            >
                                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                Confirm Strict Reversal
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
