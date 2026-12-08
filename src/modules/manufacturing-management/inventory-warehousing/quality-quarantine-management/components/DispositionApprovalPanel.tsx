"use client";

import React, { useState } from "react";
import { Plus, Trash2, CheckCircle2, XCircle, FlaskConical } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  SearchableSelect,
  type SearchableOption,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/SearchableSelect";
import {
  formatCurrencyPHP,
  formatEnumLabel,
  formatQty,
  reconcileDispositionQuantities,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.helpers";
import type {
  ApprovalDecisionInput,
  SubmitDispositionInput,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.schema";
import type {
  DispositionType,
  QuarantineCaseDetail,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

interface DispositionApprovalPanelProps {
  detail: QuarantineCaseDetail;
  isSubmitting: boolean;
  onSubmitDisposition: (payload: SubmitDispositionInput) => Promise<unknown>;
  onDecideApproval: (payload: ApprovalDecisionInput) => Promise<unknown>;
}

interface DraftLine {
  disposition_type: DispositionType;
  quantity: string;
  destination_location: string;
  rework_cost: string;
  write_off_value: string;
  supplier_recovery: string;
  remarks: string;
}

export function DispositionApprovalPanel({
  detail,
  isSubmitting,
  onSubmitDisposition,
  onDecideApproval,
}: DispositionApprovalPanelProps) {
  const [lines, setLines] = useState<DraftLine[]>([
    {
      disposition_type: "RELEASE",
      quantity: String(detail.total_affected_qty || 0),
      destination_location: "",
      rework_cost: "0",
      write_off_value: "0",
      supplier_recovery: "0",
      remarks: "",
    },
  ]);
  const [approvalComment, setApprovalComment] = useState("");

  const recon = reconcileDispositionQuantities(
    detail.stock_items,
    lines.map((l) => ({ quantity: Number(l.quantity || 0) }))
  );

  const canSubmit =
    detail.status === "QUARANTINED" ||
    detail.status === "UNDER_INSPECTION" ||
    detail.status === "AWAITING_RESULTS";

  const canApprove = detail.status === "FOR_DISPOSITION_APPROVAL";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmitDisposition({
      dispositions: lines.map((l) => ({
        stock_item_id: detail.stock_items[0]?.id ?? null,
        disposition_type: l.disposition_type,
        quantity: Number(l.quantity),
        destination_location: l.destination_location || null,
        rework_cost: Number(l.rework_cost || 0),
        write_off_value: Number(l.write_off_value || 0),
        supplier_recovery: Number(l.supplier_recovery || 0),
        remarks: l.remarks || null,
      })),
    });
  };

  return (
    <div className="space-y-4 text-sm">
      {canSubmit && (
        <form onSubmit={handleSubmit} className="space-y-3 rounded-md border p-3">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-foreground">
              Recommend Disposition (Single or Split)
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  {
                    disposition_type: "SCRAP_DISPOSE",
                    quantity: "0",
                    destination_location: "",
                    rework_cost: "0",
                    write_off_value: "0",
                    supplier_recovery: "0",
                    remarks: "",
                  },
                ])
              }
            >
              <Plus className="mr-1 h-3 w-3" /> Split Line
            </Button>
          </div>

          <div
            className={`rounded-md px-3 py-2 text-[11px] font-medium ${
              recon.isBalanced
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                : "bg-amber-50 text-amber-800 border border-amber-200"
            }`}
          >
            Assigned: <strong>{recon.totalAssigned}</strong> / Affected:{" "}
            <strong>{recon.totalAffected}</strong>{" "}
            {recon.isBalanced ? "(Balanced)" : `(Delta: ${recon.delta})`}
          </div>

          {lines.map((line, idx) => (
            <div key={idx} className="grid grid-cols-1 gap-2 rounded-md border p-2.5 sm:grid-cols-6">
              <div className="sm:col-span-2 space-y-1">
                <Label className="text-xs font-medium">Disposition *</Label>
                <SearchableSelect
                  value={line.disposition_type}
                  onValueChange={(v) =>
                    setLines((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, disposition_type: v as DispositionType } : x
                      )
                    )
                  }
                  options={[
                    { value: "RELEASE", label: "Release to Available" },
                    { value: "CONTINUE_HOLD", label: "Continue Quarantine" },
                    { value: "REWORK", label: "Rework" },
                    { value: "RETURN_TO_SUPPLIER", label: "Return to Supplier (RTV)" },
                    { value: "DOWNGRADE_ALTERNATE_USE", label: "Downgrade / Alternate Use" },
                    { value: "SCRAP_DISPOSE", label: "Scrap / Dispose" },
                  ] satisfies SearchableOption[]}
                  placeholder="Select disposition"
                  searchPlaceholder="Search disposition..."
                  className="h-9"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">Qty *</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={line.quantity}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x))
                    )
                  }
                  className="h-9 w-full text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">Rework Cost</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={line.rework_cost}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, rework_cost: e.target.value } : x))
                    )
                  }
                  className="h-9 w-full text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">Write-Off</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={line.write_off_value}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, write_off_value: e.target.value } : x
                      )
                    )
                  }
                  className="h-9 w-full text-sm"
                />
              </div>
              <div className="flex items-end justify-end">
                {lines.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-red-600"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          ))}

          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={isSubmitting || !recon.isBalanced}>
              {isSubmitting ? "Submitting..." : "Submit for Approval"}
            </Button>
          </div>
        </form>
      )}

      {canApprove && (
        <div className="space-y-3 rounded-md border border-purple-200 bg-purple-50/40 p-3 dark:bg-purple-950/20">
          <div className="font-semibold text-foreground">QA Disposition Approval Gate</div>
          <Input
            value={approvalComment}
            onChange={(e) => setApprovalComment(e.target.value)}
            placeholder="Approval or rejection remarks..."
            className="h-9 w-full text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={isSubmitting}
              onClick={() =>
                onDecideApproval({
                  decision: "APPROVE",
                  authority_level: "QA_APPROVER",
                  comments: approvalComment || undefined,
                })
              }
            >
              <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Approve Disposition
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={isSubmitting}
              onClick={() =>
                onDecideApproval({
                  decision: "REQUEST_TESTING",
                  authority_level: "QA_APPROVER",
                  comments: approvalComment || undefined,
                })
              }
            >
              <FlaskConical className="mr-1.5 h-3.5 w-3.5" /> Request More Testing
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={isSubmitting}
              onClick={() =>
                onDecideApproval({
                  decision: "REJECT",
                  authority_level: "QA_APPROVER",
                  comments: approvalComment || undefined,
                })
              }
            >
              <XCircle className="mr-1.5 h-3.5 w-3.5" /> Reject
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="font-semibold text-foreground">
          Current Dispositions ({detail.dispositions.length})
        </div>
        {detail.dispositions.length === 0 ? (
          <div className="rounded-md border border-dashed p-4 text-center text-muted-foreground">
            No dispositions submitted yet.
          </div>
        ) : (
          detail.dispositions.map((d) => (
            <div key={d.id} className="flex items-center justify-between rounded-md border p-3">
              <div>
                <div className="font-semibold">{formatEnumLabel(d.disposition_type)}</div>
                <div className="text-xs text-muted-foreground">
                  Qty: {formatQty(d.quantity)} (Executed: {formatQty(d.executed_quantity)}) · Rework: {formatCurrencyPHP(d.rework_cost)} ·
                  Write-Off: {formatCurrencyPHP(d.write_off_value)}
                </div>
              </div>
              <Badge variant="outline" className="text-[10px]">
                {formatEnumLabel(d.execution_status)}
              </Badge>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
