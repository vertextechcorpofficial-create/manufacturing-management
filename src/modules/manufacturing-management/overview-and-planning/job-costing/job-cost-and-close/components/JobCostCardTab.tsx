"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { JobCostCardData } from "../types";
import { formatCurrency, formatNumber, formatPercent } from "../utils/formatting";

interface JobCostCardTabProps {
    costCard: JobCostCardData;
    uomName: string;
}

export function JobCostCardTab({
    costCard,
    uomName,
}: JobCostCardTabProps) {
    return (
        <div className="space-y-4">
            {!costCard.isCostComplete && (
                <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-1">
                        <div className="font-semibold">
                            Incomplete Costing — Affected Totals Withheld
                        </div>
                        <ul className="list-disc pl-4 text-xs">
                            {costCard.missingInputs.map((msg, idx) => (
                                <li key={idx}>{msg}</li>
                            ))}
                        </ul>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Card className="gap-1.5 py-4">
                    <CardHeader className="px-4 pb-0">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Produced / QA Released
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pt-1">
                        <div className="text-xl font-bold tracking-tight">
                            {formatNumber(costCard.producedUnits)} / {formatNumber(costCard.releasedUnits)}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                            Target: {formatNumber(costCard.targetQuantity)} {uomName}
                        </div>
                    </CardContent>
                </Card>

                <Card className="gap-1.5 py-4">
                    <CardHeader className="px-4 pb-0">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Actual Cost / Good Unit
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pt-1">
                        <div className="text-xl font-bold tracking-tight">
                            {formatCurrency(costCard.actualCostPerGoodUnit)}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                            {!costCard.isCostComplete
                                ? "Withheld (missing cost inputs)"
                                : costCard.releasedUnits === 0
                                  ? "Awaiting QA release"
                                  : `Per QA-released ${uomName}`}
                        </div>
                    </CardContent>
                </Card>

                <Card className="gap-1.5 py-4">
                    <CardHeader className="px-4 pb-0">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Unused Materials (WIP)
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pt-1">
                        <div className="text-xl font-bold tracking-tight">
                            {formatNumber(costCard.openWipQuantity)}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                            {costCard.openWipQuantity > 0
                                ? "Return or consume before closing"
                                : "Reconciled (zero WIP)"}
                        </div>
                    </CardContent>
                </Card>

                <Card className="gap-1.5 py-4">
                    <CardHeader className="px-4 pb-0">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Total Cost Variance
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pt-1">
                        <div className="text-xl font-bold tracking-tight">
                            {formatCurrency(costCard.totalVariance)}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                            {costCard.totalStandardCost === 0 && costCard.releasedUnits === 0
                                ? "Awaiting QA release for standard cost"
                                : costCard.totalVariancePct !== null
                                  ? `${formatPercent(costCard.totalVariancePct)} · ${
                                        (costCard.totalVariance ?? 0) > 0
                                            ? "Over standard"
                                            : "Under standard"
                                    }`
                                  : "—"}
                        </div>
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">
                        Standard vs. Actual Cost Breakdown
                    </CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b text-left text-xs text-muted-foreground">
                                <th className="py-2 pr-3">Cost Element</th>
                                <th className="py-2 pr-3 text-right">Standard Cost</th>
                                <th className="py-2 pr-3 text-right">Actual Cost</th>
                                <th className="py-2 pr-3 text-right">Variance</th>
                                <th className="py-2 text-right">Variance %</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {costCard.elements.map((el) => (
                                <tr key={el.element}>
                                    <td className="py-2.5 pr-3">
                                        <div className="font-medium">{el.element}</div>
                                        <div className="text-xs text-muted-foreground">
                                            {el.actualBasis}
                                        </div>
                                        {!el.isComplete && (
                                            <Badge variant="outline" className="mt-1 border-amber-400 text-amber-700 text-[10px]">
                                                Incomplete
                                            </Badge>
                                        )}
                                    </td>
                                    <td className="py-2.5 pr-3 text-right font-mono">
                                        {formatCurrency(el.standardCost)}
                                    </td>
                                    <td className="py-2.5 pr-3 text-right font-mono">
                                        {formatCurrency(el.actualCost)}
                                    </td>
                                    <td className="py-2.5 pr-3 text-right font-mono">
                                        {formatCurrency(el.variance)}
                                    </td>
                                    <td className="py-2.5 text-right font-mono">
                                        {formatPercent(el.variancePct)}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                        <tfoot>
                            <tr className="border-t-2 font-semibold">
                                <td className="py-2.5 pr-3">Total Job Cost</td>
                                <td className="py-2.5 pr-3 text-right font-mono">
                                    {formatCurrency(costCard.totalStandardCost)}
                                </td>
                                <td className="py-2.5 pr-3 text-right font-mono">
                                    {formatCurrency(costCard.totalActualCost)}
                                </td>
                                <td className="py-2.5 pr-3 text-right font-mono">
                                    {formatCurrency(costCard.totalVariance)}
                                </td>
                                <td className="py-2.5 text-right font-mono">
                                    {formatPercent(costCard.totalVariancePct)}
                                </td>
                            </tr>
                        </tfoot>
                    </table>
                </CardContent>
            </Card>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Card>
                    <CardHeader className="pb-2">
                        <CardTitle className="text-sm font-semibold">
                            Spoilage Review ({costCard.spoilage.normalLossAllowancePct}% Normal-Loss Allowance)
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-1.5 text-sm">
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Rejected Units</span>
                            <span className="font-mono font-medium">
                                {formatNumber(costCard.spoilage.rejectedUnits)} {uomName}
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Normal-Loss Allowance</span>
                            <span className="font-mono">
                                {formatNumber(costCard.spoilage.normalLossAllowanceUnits)} {uomName}
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Abnormal Spoilage</span>
                            <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                                {formatNumber(costCard.spoilage.abnormalSpoilageUnits)} {uomName}
                            </span>
                        </div>
                        <p className="pt-1 text-xs text-muted-foreground">
                            {costCard.spoilage.note}
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="pb-2">
                        <CardTitle className="text-sm font-semibold">
                            Downtime &amp; Idle Capacity Review
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-1.5 text-sm">
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Posted Breakdown Minutes</span>
                            <span className="font-mono font-medium">
                                {formatNumber(costCard.downtime.postedBreakdownMinutes)} min ({costCard.downtime.incidentsCount} incident(s))
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Station Hourly Rate</span>
                            <span className="font-mono">
                                {formatCurrency(costCard.downtime.stationHourlyRate)}
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Estimated Idle Capacity Expense</span>
                            <span className="font-mono font-semibold">
                                {formatCurrency(costCard.downtime.estimatedIdleCapacityExpense)}
                            </span>
                        </div>
                        <p className="pt-1 text-xs text-muted-foreground">
                            {costCard.downtime.note}
                        </p>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
