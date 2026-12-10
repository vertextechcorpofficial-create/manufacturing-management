"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, PauseCircle, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { EvidenceCaptureInput } from "./EvidenceCaptureInput";

export type OrderLifecycleActionType =
    | "place-on-hold"
    | "resume-production"
    | "complete-production"
    | "terminate-production";

interface OrderLifecycleActionModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    action: OrderLifecycleActionType | null;
    jobOrderNo: string;
    loading: boolean;
    onConfirm: (input: { remarks?: string; resolutionRemarks?: string; evidenceFile?: File | null }) => Promise<boolean>;
}

const ACTION_COPY: Record<
    OrderLifecycleActionType,
    {
        title: string;
        description: string;
        confirmLabel: string;
        fieldLabel: string;
        placeholder: string;
        requiresReason: boolean;
        requiresEvidence: boolean;
        tone: "default" | "warning" | "danger" | "success";
    }
> = {
    "place-on-hold": {
        title: "Place Production Order on Hold",
        description: "Running operator timers will be paused until the hold is resolved.",
        confirmLabel: "Place on Hold",
        fieldLabel: "Reason for Hold",
        placeholder: "Explain why production is being paused...",
        requiresReason: true,
        requiresEvidence: false,
        tone: "warning",
    },
    "resume-production": {
        title: "Resume Production",
        description: "Record how the issue was resolved so production can continue on the floor.",
        confirmLabel: "Resume Production",
        fieldLabel: "Resolution Notes",
        placeholder: "Describe what was fixed or cleared...",
        requiresReason: true,
        requiresEvidence: false,
        tone: "success",
    },
    "complete-production": {
        title: "Proceed to Final QA Inspection",
        description: "Moves this order to For QA and Reconciliation. Confirm all production steps are complete and all operator timers are stopped.",
        confirmLabel: "Proceed to Final QA Inspection",
        fieldLabel: "Handover Notes (Optional)",
        placeholder: "Add any final handover notes for quality inspection...",
        requiresReason: false,
        requiresEvidence: false,
        tone: "success",
    },
    "terminate-production": {
        title: "Terminate Production Permanently",
        description: "Stops this order permanently. Attach photo or video evidence and explain why production is being terminated.",
        confirmLabel: "Terminate Order",
        fieldLabel: "Reason for Termination",
        placeholder: "Explain why this order must be terminated...",
        requiresReason: true,
        requiresEvidence: true,
        tone: "danger",
    },
};

export function OrderLifecycleActionModal({
    open,
    onOpenChange,
    action,
    jobOrderNo,
    loading,
    onConfirm,
}: OrderLifecycleActionModalProps) {
    const [notes, setNotes] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [notesError, setNotesError] = useState(false);
    const [filesError, setFilesError] = useState(false);

    if (!action) return null;
    const copy = ACTION_COPY[action];

    const handleSubmit = async () => {
        const trimmed = notes.trim();
        const missingReason = copy.requiresReason && trimmed.length === 0;
        const missingEvidence = copy.requiresEvidence && files.length === 0;

        setNotesError(missingReason);
        setFilesError(missingEvidence);

        if (missingReason) {
            toast.error(`Please enter ${copy.fieldLabel.toLowerCase()} before continuing.`);
            return;
        }
        if (missingEvidence) {
            toast.error("Please attach at least one photo or video before terminating this order.");
            return;
        }

        const ok = await onConfirm({
            remarks: action === "resume-production" ? undefined : trimmed || undefined,
            resolutionRemarks: action === "resume-production" ? trimmed : undefined,
            evidenceFile: files[0] ?? null,
        });
        if (ok) {
            setNotes("");
            setFiles([]);
            setNotesError(false);
            setFilesError(false);
            onOpenChange(false);
        }
    };

    const Icon =
        copy.tone === "danger"
            ? XCircle
            : copy.tone === "warning"
                ? PauseCircle
                : copy.tone === "success"
                    ? CheckCircle2
                    : AlertTriangle;

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next && !loading) {
                    setNotes("");
                    setFiles([]);
                    setNotesError(false);
                    setFilesError(false);
                    onOpenChange(false);
                }
            }}
        >
            <DialogContent className="w-[95vw] sm:max-w-2xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
                <DialogHeader className="border-b border-border/70 bg-muted/20 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base font-bold sm:text-lg">
                        <Icon
                            className={cn(
                                "h-5 w-5 shrink-0",
                                copy.tone === "danger" && "text-destructive",
                                copy.tone === "warning" && "text-amber-600 dark:text-amber-400",
                                copy.tone === "success" && "text-emerald-600 dark:text-emerald-400"
                            )}
                            aria-hidden="true"
                        />
                        <span>{copy.title}</span>
                    </DialogTitle>
                    <DialogDescription className="text-xs sm:text-sm">
                        Order <strong className="text-foreground">{jobOrderNo}</strong> — {copy.description}
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                    <div className="space-y-1.5">
                        <Label htmlFor="lifecycle-notes" className="text-sm font-semibold">
                            {copy.fieldLabel} {copy.requiresReason ? <span className="text-destructive">*</span> : null}
                        </Label>
                        <Textarea
                            id="lifecycle-notes"
                            rows={4}
                            value={notes}
                            disabled={loading}
                            placeholder={copy.placeholder}
                            onChange={(e) => {
                                setNotes(e.target.value);
                                if (notesError && e.target.value.trim()) setNotesError(false);
                            }}
                            aria-invalid={notesError}
                            className={cn(
                                "text-sm",
                                notesError && "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive"
                            )}
                        />
                        {notesError ? (
                            <p className="text-xs font-medium text-destructive">This field is required.</p>
                        ) : null}
                    </div>

                    {(action === "place-on-hold" || action === "terminate-production") ? (
                        <EvidenceCaptureInput
                            files={files}
                            onChange={(next) => {
                                setFiles(next);
                                if (filesError && next.length > 0) setFilesError(false);
                            }}
                            multiple={false}
                            maxFiles={1}
                            required={copy.requiresEvidence}
                            hasError={filesError}
                            disabled={loading}
                            label={copy.requiresEvidence ? "Supporting Photo or Video" : "Supporting Photo or Video (Optional)"}
                        />
                    ) : null}
                </div>

                <DialogFooter className="border-t border-border/70 bg-muted/20 px-5 py-3.5 gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        disabled={loading}
                        onClick={() => onOpenChange(false)}
                        className="px-4 text-xs font-semibold"
                    >
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        disabled={loading}
                        onClick={() => void handleSubmit()}
                        className={cn(
                            "px-4 text-xs font-semibold",
                            copy.tone === "danger" && "bg-destructive text-destructive-foreground hover:bg-destructive/90",
                            copy.tone === "warning" && "bg-amber-600 text-white hover:bg-amber-500",
                            copy.tone === "success" && "bg-emerald-600 text-white hover:bg-emerald-500"
                        )}
                    >
                        {loading ? "Saving..." : copy.confirmLabel}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
