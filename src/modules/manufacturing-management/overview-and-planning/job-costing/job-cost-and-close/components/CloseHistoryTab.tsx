"use client";

import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { CloseHistoryEntry } from "../types";
import { formatDateTime } from "../utils/formatting";

interface CloseHistoryTabProps {
    entries: CloseHistoryEntry[];
    timeZone?: string;
}

export function CloseHistoryTab({ entries, timeZone }: CloseHistoryTabProps) {
    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">
                    Status Transition &amp; Close Audit Trail
                </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
                {entries.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                        No status history entries recorded for this job order yet.
                    </p>
                ) : (
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b text-left text-xs text-muted-foreground">
                                <th className="py-2 pr-3">Transition</th>
                                <th className="py-2 pr-3">Action</th>
                                <th className="py-2 pr-3">Acting User</th>
                                <th className="py-2 pr-3">Timestamp</th>
                                <th className="py-2">Remarks</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {entries.map((entry) => (
                                <tr key={entry.historyId}>
                                    <td className="py-2.5 pr-3">
                                        <span className="text-muted-foreground">
                                            {entry.oldStatus || "—"}
                                        </span>
                                        <span className="mx-1.5 text-muted-foreground">→</span>
                                        <Badge
                                            variant={
                                                entry.newStatus === "Closed"
                                                    ? "default"
                                                    : "secondary"
                                            }
                                        >
                                            {entry.newStatus}
                                        </Badge>
                                    </td>
                                    <td className="py-2.5 pr-3 font-mono text-xs">
                                        {entry.workflowAction || "—"}
                                    </td>
                                    <td className="py-2.5 pr-3">{entry.changedByName}</td>
                                    <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                                        {formatDateTime(entry.changedAt, timeZone)}
                                    </td>
                                    <td className="py-2.5 text-xs text-muted-foreground">
                                        {entry.remarks || "—"}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </CardContent>
        </Card>
    );
}
