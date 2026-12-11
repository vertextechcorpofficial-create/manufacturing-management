"use client";

import React, { useMemo, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SortablePaginatedTable, type TableColumnDef } from "../../shared/components/SortablePaginatedTable";
import {
    dash,
    formatQty,
    formatZoneDateOnly,
    formatZoneDateTime,
    isEvidenceVideo,
} from "../../shared/labels";
import type { JobOrderDetail, SubmittedShiftRecord } from "../../shared/types";

export function SubmittedShiftHistoryTab({
    detail,
    shifts,
    timeZone,
    isRefreshing,
}: {
    detail: JobOrderDetail;
    shifts: SubmittedShiftRecord[];
    timeZone: string | null;
    isRefreshing: boolean;
}) {
    const [previewShift, setPreviewShift] = useState<SubmittedShiftRecord | null>(null);
    const unit = detail.uom_shortcut || "";

    const columns = useMemo<TableColumnDef<SubmittedShiftRecord>[]>(
        () => [
            {
                id: "ref",
                header: "Shift Reference",
                width: "14%",
                sortable: true,
                sortValue: (s) => s.sessionKey,
                searchValue: (s) => `${s.sessionKey} ${s.recordedBy || ""} ${s.shiftName} ${s.remarks || ""}`,
                render: (s) => (
                    <div>
                        <p className="font-mono text-xs font-bold text-foreground">{dash(s.sessionKey.slice(0, 12))}</p>
                        <p className="text-xs text-muted-foreground">By: {dash(s.recordedBy)}</p>
                    </div>
                ),
            },
            {
                id: "shift",
                header: "Date & Shift",
                width: "14%",
                sortable: true,
                sortValue: (s) => `${s.productionDate || ""} ${s.shiftName}`,
                render: (s) => (
                    <div className="whitespace-nowrap text-xs">
                        <p className="font-semibold text-foreground">{formatZoneDateOnly(s.productionDate, timeZone)}</p>
                        <p className="text-muted-foreground">{dash(s.shiftName)}</p>
                    </div>
                ),
            },
            {
                id: "loggedAt",
                header: "Recorded At",
                width: "15%",
                sortable: true,
                sortValue: (s) => s.loggedAt || "",
                render: (s) => (
                    <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                        {formatZoneDateTime(s.loggedAt, timeZone)}
                    </span>
                ),
            },
            {
                id: "good",
                header: "Good Output",
                width: "11%",
                sortable: true,
                align: "right",
                sortValue: (s) => s.goodQuantity,
                render: (s) => (
                    <span className="whitespace-nowrap font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatQty(s.goodQuantity)} {unit}
                    </span>
                ),
            },
            {
                id: "rejected",
                header: "Rejected",
                width: "10%",
                sortable: true,
                align: "right",
                sortValue: (s) => s.rejectedQuantity,
                render: (s) => (
                    <span className="whitespace-nowrap font-mono text-xs tabular-nums text-destructive">
                        {formatQty(s.rejectedQuantity)} {unit}
                    </span>
                ),
            },
            {
                id: "evidence",
                header: "Evidence",
                width: "10%",
                sortable: true,
                align: "center",
                sortValue: (s) => s.evidenceCount,
                render: (s) =>
                    s.evidenceCount > 0 ? (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setPreviewShift(s)}
                            className="min-h-9 gap-1.5 px-2.5 text-xs font-semibold"
                        >
                            <ImageIcon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            {s.evidenceCount} file{s.evidenceCount > 1 ? "s" : ""}
                        </Button>
                    ) : (
                        <span className="text-xs text-muted-foreground">-</span>
                    ),
            },
            {
                id: "qaStatus",
                header: "Quality Status",
                width: "11%",
                sortable: true,
                sortValue: (s) => s.qaStatus,
                render: (s) => (
                    <Badge
                        variant="outline"
                        className={
                            s.qaStatus.toLowerCase().includes("pass") || s.qaStatus.toLowerCase().includes("release")
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                : s.qaStatus.toLowerCase().includes("hold")
                                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                                    : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        }
                    >
                        {dash(s.qaStatus)}
                    </Badge>
                ),
            },
            {
                id: "remarks",
                header: "Notes",
                width: "15%",
                sortable: true,
                sortValue: (s) => s.remarks || "",
                render: (s) => (
                    <p className="truncate text-xs text-muted-foreground" title={s.remarks || undefined}>
                        {dash(s.remarks)}
                    </p>
                ),
            },
        ],
        [timeZone, unit]
    );

    return (
        <div className="space-y-4 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h3 className="text-base font-bold text-foreground">Submitted Shift Runs</h3>
                    <p className="text-xs text-muted-foreground">
                        Complete list of shift output records submitted for Order{" "}
                        <strong className="text-foreground">{dash(detail.job_order_no || detail.jo_id)}</strong>.
                    </p>
                </div>
            </div>

            <SortablePaginatedTable
                data={shifts}
                columns={columns}
                getRowKey={(s) => String(s.ledgerId || s.sessionKey)}
                searchPlaceholder="Search shift reference, recorder, shift name, or notes..."
                defaultPageSize={10}
                isRefreshing={isRefreshing}
                minHeightClass="min-h-[340px]"
                tableMinWidthClass="min-w-[960px]"
                emptyTitle="No submitted shifts yet"
                emptyDescription="Submitted shift runs will appear here once recorded."
            />

            {/* Evidence Preview Dialog */}
            <Dialog open={Boolean(previewShift)} onOpenChange={(open) => !open && setPreviewShift(null)}>
                <DialogContent className="w-[95vw] sm:max-w-5xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
                    <DialogHeader className="border-b border-border/70 bg-muted/20 px-6 py-4">
                        <DialogTitle className="text-base font-bold sm:text-lg">
                            Shift Evidence — {dash(previewShift?.sessionKey.slice(0, 12))}
                        </DialogTitle>
                        <DialogDescription className="text-xs sm:text-sm">
                            {dash(previewShift?.shiftName)} · {formatZoneDateOnly(previewShift?.productionDate, timeZone)}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex-1 overflow-y-auto p-5 sm:p-6">
                        {(() => {
                            const files = previewShift?.evidenceFiles || [];
                            const isSingle = files.length === 1;
                            return (
                                <div className={isSingle ? "grid grid-cols-1 gap-4" : "grid grid-cols-1 gap-4 md:grid-cols-2"}>
                                    {files.map((file, idx) => {
                                        const isVid = isEvidenceVideo(file.mimeType, file.fileName);
                                        return (
                                            <div key={`${file.fileId}-${idx}`} className="overflow-hidden rounded-xl border border-border bg-muted/20">
                                                {isVid ? (
                                                    <video
                                                        src={file.url}
                                                        controls
                                                        playsInline
                                                        preload="metadata"
                                                        className={isSingle ? "max-h-[70vh] w-full bg-black" : "max-h-[420px] w-full bg-black"}
                                                    />
                                                ) : (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={file.url}
                                                        alt={file.fileName || `Shift photo ${idx + 1}`}
                                                        className={
                                                            isSingle
                                                                ? "max-h-[70vh] w-full bg-muted/30 object-contain"
                                                                : "max-h-[420px] w-full bg-muted/30 object-contain"
                                                        }
                                                    />
                                                )}
                                                <p className="truncate border-t border-border/60 bg-card px-4 py-2.5 text-xs font-medium text-muted-foreground">
                                                    {dash(file.fileName || `Attachment ${idx + 1}`)}
                                                </p>
                                            </div>
                                        );
                                    })}
                                </div>
                            );
                        })()}
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
