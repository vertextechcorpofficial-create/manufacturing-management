"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export interface ReasonModalConfig {
    title: string;
    description: string;
    notice?: string;
    confirmLabel: string;
    destructive?: boolean;
    requireReason: boolean;
    reasonLabel?: string;
    reasonPlaceholder?: string;
    showReplacementOption?: boolean;
}

interface ReasonModalProps {
    open: boolean;
    config: ReasonModalConfig | null;
    submitting: boolean;
    onClose: () => void;
    onConfirm: (payload: { reason: string; createReplacementDraft: boolean }) => Promise<void>;
}

/**
 * Reusable action confirmation modal. Input is never auto-filled.
 */
export function ReasonModal({
    open,
    config,
    submitting,
    onClose,
    onConfirm,
}: ReasonModalProps) {
    const [reason, setReason] = useState("");
    const [createReplacementDraft, setCreateReplacementDraft] = useState(false);

    const handleOpenChange = (nextOpen: boolean) => {
        if (!nextOpen && !submitting) {
            setReason("");
            setCreateReplacementDraft(false);
            onClose();
        }
    };

    const canSubmit =
        !submitting && (!config?.requireReason || reason.trim().length >= 3);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSubmit) return;
        await onConfirm({ reason: reason.trim(), createReplacementDraft });
        setReason("");
        setCreateReplacementDraft(false);
    };

    return (
        <Dialog open={open && config !== null} onOpenChange={handleOpenChange}>
            <DialogContent className="sm:max-w-lg">
                {config ? (
                    <form onSubmit={handleSubmit}>
                        <DialogHeader>
                            <DialogTitle>{config.title}</DialogTitle>
                            <DialogDescription>{config.description}</DialogDescription>
                        </DialogHeader>

                        <div className="my-4 space-y-4">
                            {config.notice ? (
                                <div className="rounded-lg border border-blue-200 bg-blue-50/80 px-3.5 py-2.5 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
                                    {config.notice}
                                </div>
                            ) : null}

                            {config.requireReason ? (
                                <div className="space-y-1.5">
                                    <Label htmlFor="rmlc-action-reason">
                                        {config.reasonLabel || "Reason"} <span className="text-destructive">*</span>
                                    </Label>
                                    <Textarea
                                        id="rmlc-action-reason"
                                        value={reason}
                                        onChange={(e) => setReason(e.target.value)}
                                        placeholder={config.reasonPlaceholder || "Enter a clear explanation (minimum 3 characters)"}
                                        rows={3}
                                        maxLength={500}
                                        disabled={submitting}
                                        required
                                    />
                                    <p className="text-[11px] text-muted-foreground">
                                        Recorded permanently in the audit history ({reason.trim().length}/500).
                                    </p>
                                </div>
                            ) : null}

                            {config.showReplacementOption ? (
                                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs">
                                    <Checkbox
                                        checked={createReplacementDraft}
                                        onCheckedChange={(checked) => setCreateReplacementDraft(checked === true)}
                                        disabled={submitting}
                                        className="mt-0.5"
                                    />
                                    <span>
                                        <strong className="block text-foreground">
                                            Open a linked replacement Draft after reversal
                                        </strong>
                                        <span className="text-muted-foreground">
                                            Re-selects the same items with fresh eligible medians and links back to this reversed sheet.
                                        </span>
                                    </span>
                                </label>
                            ) : null}
                        </div>

                        <DialogFooter className="gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => handleOpenChange(false)}
                                disabled={submitting}
                            >
                                Close
                            </Button>
                            <Button
                                type="submit"
                                variant={config.destructive ? "destructive" : "default"}
                                disabled={!canSubmit}
                            >
                                {submitting ? (
                                    <>
                                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                        Processing...
                                    </>
                                ) : (
                                    config.confirmLabel
                                )}
                            </Button>
                        </DialogFooter>
                    </form>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
