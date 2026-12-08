"use client";

import React from "react";
import { Eye, Printer, AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatCurrencyPHP,
  formatEnumLabel,
  formatQty,
  formatStatusLabel,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.helpers";
import type {
  DefectSeverity,
  QuarantineRegisterItem,
  QuarantineStatus,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

interface QuarantineRegisterTableProps {
  items: QuarantineRegisterItem[];
  total: number;
  page: number;
  limit: number;
  isLoading: boolean;
  onPageChange: (page: number) => void;
  onSelectCase: (id: number) => void;
  onPrintLabel: (id: number) => void;
}

function severityBadgeClass(severity: DefectSeverity): string {
  switch (severity) {
    case "CRITICAL":
      return "bg-red-100 text-red-800 border-red-200 dark:bg-red-950 dark:text-red-300";
    case "MAJOR":
      return "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-300";
    case "MINOR":
    default:
      return "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300";
  }
}

function statusBadgeClass(status: QuarantineStatus): string {
  if (status === "CLOSED") return "bg-emerald-100 text-emerald-800 border-emerald-200";
  if (status === "CANCELLED") return "bg-muted text-muted-foreground";
  if (status === "DRAFT") return "bg-slate-100 text-slate-700 border-slate-200";
  if (status === "FOR_DISPOSITION_APPROVAL") return "bg-purple-100 text-purple-800 border-purple-200";
  if (status.startsWith("APPROVED_")) return "bg-blue-100 text-blue-800 border-blue-200";
  if (status === "PARTIALLY_DISPOSED") return "bg-cyan-100 text-cyan-800 border-cyan-200";
  return "bg-amber-100 text-amber-800 border-amber-200";
}

export function QuarantineRegisterTable({
  items,
  total,
  page,
  limit,
  isLoading,
  onPageChange,
  onSelectCase,
  onPrintLabel,
}: QuarantineRegisterTableProps) {
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="rounded-lg border bg-card">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="text-sm">
              <TableHead>Case No.</TableHead>
              <TableHead>Item &amp; Lot / Serial</TableHead>
              <TableHead>Source &amp; Type</TableHead>
              <TableHead>Defect &amp; Severity</TableHead>
              <TableHead className="text-right">Hold / Affected</TableHead>
              <TableHead className="text-right">Exposure</TableHead>
              <TableHead>Location &amp; Owner</TableHead>
              <TableHead>Aging</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={10} className="h-32 text-center text-sm text-muted-foreground">
                  Loading quarantine register...
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="h-32 text-center text-sm text-muted-foreground">
                  No quarantine cases match the current filters.
                </TableCell>
              </TableRow>
            ) : (
              items.map((item) => (
                <TableRow
                  key={item.id}
                  className="cursor-pointer text-sm hover:bg-muted/40"
                  onClick={() => onSelectCase(item.id)}
                >
                  <TableCell className="font-mono font-semibold text-foreground">
                    <div>{item.case_no}</div>
                    <div className="text-xs font-normal text-muted-foreground">
                      {item.branch_name}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium text-foreground">
                      {item.primary_product_name || "—"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {item.primary_product_code ? `${item.primary_product_code} · ` : ""}
                      Lot: {item.primary_lot_no || "N/A"}
                      {item.stock_items_count > 1 ? ` (+${item.stock_items_count - 1})` : ""}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{formatEnumLabel(item.source_type)}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatEnumLabel(item.item_type)}
                      {item.source_reference ? ` · ${item.source_reference}` : ""}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{item.defect_code}</div>
                    <Badge
                      variant="outline"
                      className={`mt-1 text-xs ${severityBadgeClass(item.severity)}`}
                    >
                      {item.severity}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    <div className="font-semibold">
                      {formatQty(item.total_remaining_hold_qty)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      of {formatQty(item.total_affected_qty)}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {formatCurrencyPHP(item.total_exposure_value)}
                  </TableCell>
                  <TableCell>
                    <div>{item.quarantine_location || "Unassigned"}</div>
                    <div className="text-xs text-muted-foreground">{item.owner_name}</div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <span>{item.aging_days}d</span>
                      {item.is_overdue && (
                        <span title={`Overdue (target ${item.target_decision_date})`}>
                          <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Due {item.target_decision_date?.slice(0, 10)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={`text-xs whitespace-nowrap ${statusBadgeClass(item.status)}`}
                    >
                      {formatStatusLabel(item.status)}
                    </Badge>
                  </TableCell>
                  <TableCell
                    className="text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title="View Case"
                        onClick={() => onSelectCase(item.id)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title="Print Quarantine Label"
                        onClick={() => onPrintLabel(item.id)}
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
        <span>
          Showing {items.length} of {total} cases
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Previous
          </Button>
          <span>
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-sm"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
