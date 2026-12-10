"use client";

import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { BatchProfitabilityData } from "../types";
import { formatCurrency, formatNumber, formatPercent } from "../utils/formatting";

interface BatchProfitabilityTabProps {
    profitability: BatchProfitabilityData;
    uomName: string;
}

export function BatchProfitabilityTab({
    profitability,
    uomName,
}: BatchProfitabilityTabProps) {
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Card className="gap-1.5 py-4">
                    <CardHeader className="px-4 pb-0">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Accepted / Rejected Output
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pt-1">
                        <div className="text-xl font-bold tracking-tight">
                            {formatNumber(profitability.acceptedOutputUnits)} {uomName}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                            Rejected (tracked separately): {formatNumber(profitability.rejectedUnits)}
                        </div>
                    </CardContent>
                </Card>

                <Card className="gap-1.5 py-4">
                    <CardHeader className="px-4 pb-0">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Allocated vs. Unallocated COGS
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pt-1">
                        <div className="text-xl font-bold tracking-tight">
                            {formatCurrency(profitability.allocatedCogs)}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                            Unallocated: {formatCurrency(profitability.unallocatedCogs)} ({formatNumber(profitability.unallocatedUnits)} {uomName})
                        </div>
                    </CardContent>
                </Card>

                <Card className="gap-1.5 py-4">
                    <CardHeader className="px-4 pb-0">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Allocated Net Sales Revenue
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pt-1">
                        <div className="text-xl font-bold tracking-tight">
                            {formatCurrency(profitability.allocatedNetSalesRevenue)}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                            {formatNumber(profitability.allocatedUnits)} allocated {uomName}
                        </div>
                    </CardContent>
                </Card>

                <Card className="gap-1.5 py-4">
                    <CardHeader className="px-4 pb-0">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Gross Margin
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pt-1">
                        <div className="text-xl font-bold tracking-tight">
                            {formatCurrency(profitability.grossMargin)}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                            Margin: {formatPercent(profitability.grossMarginPct)}
                        </div>
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">
                        Sales Order Demand Allocations
                    </CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                    {profitability.allocations.length === 0 ? (
                        <p className="py-6 text-center text-sm text-muted-foreground">
                            No active sales-order allocations linked to this job order.
                        </p>
                    ) : (
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b text-left text-xs text-muted-foreground">
                                    <th className="py-2 pr-3">Sales Order</th>
                                    <th className="py-2 pr-3 text-right">Allocated Units</th>
                                    <th className="py-2 pr-3 text-right">Net Unit Price</th>
                                    <th className="py-2 pr-3 text-right">Allocated Revenue</th>
                                    <th className="py-2 pr-3 text-right">Allocated COGS</th>
                                    <th className="py-2 text-right">Gross Margin</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {profitability.allocations.map((row) => (
                                    <tr key={row.salesOrderDetailId}>
                                        <td className="py-2.5 pr-3 font-medium">
                                            {row.salesOrderNo}
                                        </td>
                                        <td className="py-2.5 pr-3 text-right font-mono">
                                            {formatNumber(row.allocatedUnits)}
                                        </td>
                                        <td className="py-2.5 pr-3 text-right font-mono">
                                            {formatCurrency(row.unitSellingPrice)}
                                        </td>
                                        <td className="py-2.5 pr-3 text-right font-mono">
                                            {formatCurrency(row.allocatedNetRevenue)}
                                        </td>
                                        <td className="py-2.5 pr-3 text-right font-mono">
                                            {formatCurrency(row.allocatedCogs)}
                                        </td>
                                        <td className="py-2.5 text-right font-mono font-semibold">
                                            {formatCurrency(row.grossMargin)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
