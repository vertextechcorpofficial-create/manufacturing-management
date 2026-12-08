"use client";

import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useQuarantineReports } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/hooks/useQuarantineReports";
import {
  formatCurrencyPHP,
  formatEnumLabel,
  formatQty,
  formatStatusLabel,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.helpers";

export function QuarantineReportsView({ enabled }: { enabled: boolean }) {
  const { reports, isLoading, error } = useQuarantineReports(enabled);

  if (isLoading) {
    return (
      <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
        Loading quarantine analytics and reports...
      </div>
    );
  }

  if (error || !reports) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700">
        {error || "Unable to load reports."}
      </div>
    );
  }

  const fin = reports.financial_summary;

  return (
    <div className="space-y-4">
      {/* Financial Impact Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: "Open Exposure", caption: "Active quarantine value", val: fin.total_exposure_value },
          { label: "Rework Cost", caption: "Total rework spend", val: fin.total_rework_cost },
          { label: "Write-Off Value", caption: "Scrapped / disposed", val: fin.total_write_off_value },
          { label: "Supplier Recovery", caption: "Debit notes & claims", val: fin.total_supplier_recovery },
          { label: "Net Quality Cost", caption: "Rework + Write-Off − Recovery", val: fin.net_quality_cost },
        ].map((item) => (
          <Card key={item.label} className="py-0 gap-0 shadow-xs">
            <CardContent className="p-4">
              <div className="text-sm font-medium text-muted-foreground">{item.label}</div>
              <div className="mt-1.5 font-mono text-xl font-bold tracking-tight text-foreground">
                {formatCurrencyPHP(item.val)}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">{item.caption}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Aging Breakdown */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Quarantine Aging Analysis</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow className="text-sm">
                  <TableHead>Bucket</TableHead>
                  <TableHead className="text-right">Cases</TableHead>
                  <TableHead className="text-right">Hold Qty</TableHead>
                  <TableHead className="text-right">Exposure</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-sm">
                {reports.aging_buckets.map((row) => (
                  <TableRow key={row.bucket}>
                    <TableCell className="font-medium">{row.bucket}</TableCell>
                    <TableCell className="text-right">{row.case_count}</TableCell>
                    <TableCell className="text-right font-mono">{formatQty(row.qty)}</TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCurrencyPHP(row.exposure_value)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Defect Pareto */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Defect &amp; Nonconformance Pareto</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow className="text-sm">
                  <TableHead>Defect Code</TableHead>
                  <TableHead className="text-right">Cases</TableHead>
                  <TableHead className="text-right">Affected Qty</TableHead>
                  <TableHead className="text-right">Exposure</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-sm">
                {reports.defect_pareto.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground">
                      No defect data available.
                    </TableCell>
                  </TableRow>
                ) : (
                  reports.defect_pareto.slice(0, 8).map((row) => (
                    <TableRow key={row.defect_code}>
                      <TableCell className="font-medium">{row.defect_code}</TableCell>
                      <TableCell className="text-right">{row.case_count}</TableCell>
                      <TableCell className="text-right font-mono">{row.qty.toLocaleString()}</TableCell>
                      <TableCell className="text-right font-mono">
                        ₱{row.exposure_value.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Disposition Summary */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Disposition Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow className="text-sm">
                  <TableHead>Disposition</TableHead>
                  <TableHead className="text-right">Lines</TableHead>
                  <TableHead className="text-right">Planned Qty</TableHead>
                  <TableHead className="text-right">Executed Qty</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-sm">
                {reports.disposition_summary.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground">
                      No dispositions recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  reports.disposition_summary.map((row) => (
                    <TableRow key={row.disposition_type}>
                      <TableCell className="font-medium">
                        {formatEnumLabel(row.disposition_type)}
                      </TableCell>
                      <TableCell className="text-right">{row.line_count}</TableCell>
                      <TableCell className="text-right font-mono">
                        {formatQty(row.planned_qty)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {formatQty(row.executed_qty)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Overdue Decisions */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Overdue Inspection, Approval &amp; Execution</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow className="text-sm">
                  <TableHead>Case No.</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Overdue</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-sm">
                {reports.overdue_items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground">
                      No overdue quarantine cases.
                    </TableCell>
                  </TableRow>
                ) : (
                  reports.overdue_items.slice(0, 8).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono font-medium">{row.case_no}</TableCell>
                      <TableCell>{row.owner_name}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">
                          {formatStatusLabel(row.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-semibold text-red-600">
                        {row.overdue_days}d
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
