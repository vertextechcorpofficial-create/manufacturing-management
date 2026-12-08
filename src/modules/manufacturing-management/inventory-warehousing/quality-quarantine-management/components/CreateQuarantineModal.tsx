"use client";

import React, { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  SearchableSelect,
  type SearchableOption,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/SearchableSelect";
import { useQuarantineContext } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/providers/QuarantineProvider";
import { quarantineApi } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine-api";
import type {
  DefectSeverity,
  QuarantineItemType,
  QuarantineSourceType,
  StockCondition,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

interface StockLineDraft {
  product_id: string;
  lot_no: string;
  serial_no: string;
  barcode: string;
  qty_identified: string;
  qty_affected: string;
  unit_cost: string;
  source_location: string;
  manufacture_date: string;
  expiry_date: string;
  stock_condition: StockCondition;
}

const EMPTY_LINE: StockLineDraft = {
  product_id: "",
  lot_no: "",
  serial_no: "",
  barcode: "",
  qty_identified: "1",
  qty_affected: "1",
  unit_cost: "0",
  source_location: "",
  manufacture_date: "",
  expiry_date: "",
  stock_condition: "SUSPECT",
};

const SOURCE_OPTIONS: SearchableOption[] = [
  { value: "PURCHASE_RECEIVING_QA", label: "Purchase Receiving QA" },
  { value: "PRODUCTION_JOB_ORDER_QA", label: "Production / Job Order QA" },
  { value: "WAREHOUSE_INSPECTION", label: "Warehouse Inspection" },
  { value: "CUSTOMER_RETURN_COMPLAINT", label: "Customer Return / Complaint" },
  { value: "RECALL_QUALITY_ALERT", label: "Recall / Quality Alert" },
  { value: "MANUAL_QUALITY_HOLD", label: "Manual Quality Hold" },
];

const ITEM_TYPE_OPTIONS: SearchableOption[] = [
  { value: "RAW_MATERIALS", label: "Raw Materials" },
  { value: "PACKAGING_MATERIALS", label: "Packaging Materials" },
  { value: "FINISHED_GOODS", label: "Finished Goods" },
  { value: "SEMI_FINISHED_GOODS", label: "Semi-Finished Goods" },
];

const SEVERITY_OPTIONS: SearchableOption[] = [
  { value: "CRITICAL", label: "Critical" },
  { value: "MAJOR", label: "Major" },
  { value: "MINOR", label: "Minor" },
];

const CONDITION_OPTIONS: SearchableOption[] = [
  { value: "SUSPECT", label: "Suspect" },
  { value: "DAMAGED", label: "Damaged" },
  { value: "CONTAMINATED", label: "Contaminated" },
  { value: "EXPIRED", label: "Expired" },
  { value: "WRONG_SPECIFICATION", label: "Wrong Specification" },
  { value: "LABELING_DEFECT", label: "Labeling Defect" },
  { value: "PACKAGING_DEFECT", label: "Packaging Defect" },
  { value: "OTHER", label: "Other" },
];

export function CreateQuarantineModal() {
  const { isCreateOpen, setIsCreateOpen, lookups, triggerRefresh, setSelectedCaseId } =
    useQuarantineContext();

  const [sourceType, setSourceType] = useState<QuarantineSourceType>("WAREHOUSE_INSPECTION");
  const [sourceReference, setSourceReference] = useState("");
  const [itemType, setItemType] = useState<QuarantineItemType>("RAW_MATERIALS");
  const [branchId, setBranchId] = useState("");
  const [quarantineLocation, setQuarantineLocation] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [defectCode, setDefectCode] = useState("");
  const [severity, setSeverity] = useState<DefectSeverity>("MAJOR");
  const [ownerId, setOwnerId] = useState("");
  const [targetDate, setTargetDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [description, setDescription] = useState("");
  const [postImmediately, setPostImmediately] = useState(true);

  const [poNo, setPoNo] = useState("");
  const [coaRef, setCoaRef] = useState("");
  const [artworkVersion, setArtworkVersion] = useState("");
  const [jobOrderNo, setJobOrderNo] = useState("");
  const [lineOrMachine, setLineOrMachine] = useState("");

  const [lines, setLines] = useState<StockLineDraft[]>([{ ...EMPTY_LINE }]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const branchOptions = useMemo<SearchableOption[]>(
    () => lookups.branches.map((b) => ({ value: String(b.id), label: b.name })),
    [lookups.branches]
  );

  const userOptions = useMemo<SearchableOption[]>(
    () =>
      lookups.users.map((u) => ({
        value: String(u.id),
        label: u.name,
        keywords: u.email,
      })),
    [lookups.users]
  );

  const supplierOptions = useMemo<SearchableOption[]>(
    () => lookups.suppliers.map((s) => ({ value: String(s.id), label: s.name })),
    [lookups.suppliers]
  );

  const productOptions = useMemo<SearchableOption[]>(
    () =>
      lookups.products.map((p) => ({
        value: String(p.product_id),
        label: p.product_code ? `${p.product_code} - ${p.product_name}` : p.product_name,
        keywords: p.barcode ?? "",
      })),
    [lookups.products]
  );

  const defectOptions = useMemo<SearchableOption[]>(
    () =>
      lookups.defect_reasons.map((r) => ({
        value: r.code,
        label: r.name !== r.code ? `${r.code} - ${r.name}` : r.code,
      })),
    [lookups.defect_reasons]
  );

  const updateLine = (idx: number, patch: Partial<StockLineDraft>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const handleProductSelect = (idx: number, productIdStr: string) => {
    const prod = lookups.products.find((p) => String(p.product_id) === productIdStr);
    updateLine(idx, {
      product_id: productIdStr,
      barcode: prod?.barcode ?? "",
      unit_cost: prod ? String(prod.cost_per_unit ?? 0) : "0",
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const created = await quarantineApi.createCase({
        source_type: sourceType,
        source_reference: sourceReference || null,
        item_type: itemType,
        branch_id: Number(branchId || lookups.branches[0]?.id || 1),
        quarantine_location: quarantineLocation.trim() || null,
        supplier_id: supplierId ? Number(supplierId) : null,
        defect_code: defectCode.trim(),
        severity,
        description: description.trim() || null,
        owner_id: Number(ownerId || lookups.users[0]?.id || 1),
        target_decision_date: targetDate,
        post_hold_immediately: postImmediately,
        item_type_metadata: {
          po_no: poNo || null,
          coa_reference: coaRef || null,
          artwork_version: artworkVersion || null,
          job_order_no: jobOrderNo || null,
          line: lineOrMachine || null,
        },
        stock_items: lines.map((l) => ({
          product_id: Number(l.product_id),
          lot_no: l.lot_no.trim() || null,
          serial_no: l.serial_no.trim() || null,
          barcode: l.barcode.trim() || null,
          qty_identified: Number(l.qty_identified),
          qty_affected: Number(l.qty_affected),
          unit_cost: Number(l.unit_cost || 0),
          source_location: l.source_location.trim() || null,
          quarantine_location: quarantineLocation.trim() || null,
          manufacture_date: l.manufacture_date || null,
          expiry_date: l.expiry_date || null,
          stock_condition: l.stock_condition,
        })),
      });

      triggerRefresh();
      setIsCreateOpen(false);
      setSelectedCaseId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create quarantine case.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
      <DialogContent className="sm:max-w-4xl w-[95vw] max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b shrink-0">
          <DialogTitle className="text-lg">Create Quality Quarantine Case</DialogTitle>
          <DialogDescription className="text-sm">
            Isolate defective, damaged, expired, or suspect stock from available inventory.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col min-h-0">
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-sm">
            {error && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Quarantine Source *</Label>
                <SearchableSelect
                  value={sourceType}
                  onValueChange={(v) => setSourceType(v as QuarantineSourceType)}
                  options={SOURCE_OPTIONS}
                  placeholder="Select source"
                  searchPlaceholder="Search source..."
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Item Type *</Label>
                <SearchableSelect
                  value={itemType}
                  onValueChange={(v) => setItemType(v as QuarantineItemType)}
                  options={ITEM_TYPE_OPTIONS}
                  placeholder="Select item type"
                  searchPlaceholder="Search item type..."
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Source Reference</Label>
                <Input
                  value={sourceReference}
                  onChange={(e) => setSourceReference(e.target.value)}
                  placeholder="PO / JO / Return No."
                  className="h-10 w-full text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Branch / Warehouse *</Label>
                <SearchableSelect
                  value={branchId}
                  onValueChange={setBranchId}
                  options={branchOptions}
                  placeholder="Select branch"
                  searchPlaceholder="Search branch..."
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Quarantine Location *</Label>
                <Input
                  value={quarantineLocation}
                  onChange={(e) => setQuarantineLocation(e.target.value)}
                  placeholder="e.g. Q-ZONE-A1"
                  className="h-10 w-full text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Responsible QA Owner *</Label>
                <SearchableSelect
                  value={ownerId}
                  onValueChange={setOwnerId}
                  options={userOptions}
                  placeholder="Select QA owner"
                  searchPlaceholder="Search user..."
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Defect Code / Reason *</Label>
                {defectOptions.length > 0 ? (
                  <SearchableSelect
                    value={defectCode}
                    onValueChange={setDefectCode}
                    options={defectOptions}
                    placeholder="Select defect reason"
                    searchPlaceholder="Search defect..."
                  />
                ) : (
                  <Input
                    required
                    value={defectCode}
                    onChange={(e) => setDefectCode(e.target.value)}
                    placeholder="e.g. CONTAMINATION"
                    className="h-10 w-full text-sm"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Severity *</Label>
                <SearchableSelect
                  value={severity}
                  onValueChange={(v) => setSeverity(v as DefectSeverity)}
                  options={SEVERITY_OPTIONS}
                  placeholder="Select severity"
                  searchPlaceholder="Search severity..."
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Target Decision Date *</Label>
                <Input
                  type="date"
                  required
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="h-10 w-full text-sm"
                />
              </div>
            </div>

            {/* Item-Type-Specific Fields */}
            <div className="rounded-lg border bg-muted/30 p-4">
              <div className="mb-3 text-sm font-semibold text-foreground">
                Item-Type Specific Details ({itemType.replace(/_/g, " ")})
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {itemType === "RAW_MATERIALS" && (
                  <>
                    <div className="space-y-1.5">
                      <Label className="text-sm">Supplier</Label>
                      <SearchableSelect
                        value={supplierId}
                        onValueChange={setSupplierId}
                        options={supplierOptions}
                        placeholder="Optional supplier"
                        searchPlaceholder="Search supplier..."
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">PO / Receipt No.</Label>
                      <Input
                        value={poNo}
                        onChange={(e) => setPoNo(e.target.value)}
                        className="h-10 w-full text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">COA / Test Certificate Ref</Label>
                      <Input
                        value={coaRef}
                        onChange={(e) => setCoaRef(e.target.value)}
                        className="h-10 w-full text-sm"
                      />
                    </div>
                  </>
                )}

                {itemType === "PACKAGING_MATERIALS" && (
                  <>
                    <div className="space-y-1.5">
                      <Label className="text-sm">Artwork / Print Version</Label>
                      <Input
                        value={artworkVersion}
                        onChange={(e) => setArtworkVersion(e.target.value)}
                        placeholder="e.g. REV-2026-v3"
                        className="h-10 w-full text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">Supplier</Label>
                      <SearchableSelect
                        value={supplierId}
                        onValueChange={setSupplierId}
                        options={supplierOptions}
                        placeholder="Optional supplier"
                        searchPlaceholder="Search supplier..."
                      />
                    </div>
                  </>
                )}

                {(itemType === "FINISHED_GOODS" || itemType === "SEMI_FINISHED_GOODS") && (
                  <>
                    <div className="space-y-1.5">
                      <Label className="text-sm">Job Order No.</Label>
                      <Input
                        value={jobOrderNo}
                        onChange={(e) => setJobOrderNo(e.target.value)}
                        placeholder="e.g. JO-2026-0088"
                        className="h-10 w-full text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">Production Line / Machine</Label>
                      <Input
                        value={lineOrMachine}
                        onChange={(e) => setLineOrMachine(e.target.value)}
                        placeholder="e.g. Line 2 / Filler B"
                        className="h-10 w-full text-sm"
                      />
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Affected Stock Items */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">Affected Stock Items *</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-sm"
                  onClick={() => setLines((prev) => [...prev, { ...EMPTY_LINE }])}
                >
                  <Plus className="mr-1.5 h-4 w-4" /> Add Stock Line
                </Button>
              </div>

              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-3.5 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <div className="sm:col-span-2 space-y-1.5">
                    <Label className="text-sm">Product *</Label>
                    <SearchableSelect
                      value={line.product_id}
                      onValueChange={(v) => handleProductSelect(idx, v)}
                      options={productOptions}
                      placeholder="Select product"
                      searchPlaceholder="Search product name, code, barcode..."
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Lot / Batch No.</Label>
                    <Input
                      value={line.lot_no}
                      onChange={(e) => updateLine(idx, { lot_no: e.target.value })}
                      placeholder="LOT-001"
                      className="h-10 w-full text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Serial No.</Label>
                    <Input
                      value={line.serial_no}
                      onChange={(e) => updateLine(idx, { serial_no: e.target.value })}
                      placeholder="Optional"
                      className="h-10 w-full text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Identified Qty *</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={line.qty_identified}
                      onChange={(e) => updateLine(idx, { qty_identified: e.target.value })}
                      className="h-10 w-full text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Affected Qty *</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={line.qty_affected}
                      onChange={(e) => updateLine(idx, { qty_affected: e.target.value })}
                      className="h-10 w-full text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Unit Cost</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.unit_cost}
                      onChange={(e) => updateLine(idx, { unit_cost: e.target.value })}
                      className="h-10 w-full text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Stock Condition</Label>
                    <SearchableSelect
                      value={line.stock_condition}
                      onValueChange={(v) =>
                        updateLine(idx, { stock_condition: v as StockCondition })
                      }
                      options={CONDITION_OPTIONS}
                      placeholder="Select condition"
                      searchPlaceholder="Search condition..."
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Source Bin</Label>
                    <Input
                      value={line.source_location}
                      onChange={(e) => updateLine(idx, { source_location: e.target.value })}
                      placeholder="BIN-A1"
                      className="h-10 w-full text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Expiry Date</Label>
                    <Input
                      type="date"
                      value={line.expiry_date}
                      onChange={(e) => updateLine(idx, { expiry_date: e.target.value })}
                      className="h-10 w-full text-sm"
                    />
                  </div>

                  {lines.length > 1 && (
                    <div className="sm:col-span-2 flex items-end justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-10 text-red-600"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="mr-1.5 h-4 w-4" /> Remove Line
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium">Findings &amp; Description</Label>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the defect, nonconformance, or evidence..."
                className="text-sm"
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border bg-amber-50/60 p-4 dark:bg-amber-950/20">
              <div>
                <div className="text-sm font-medium text-foreground">
                  Post Quarantine Hold Immediately
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  Blocks affected stock from available, allocatable, and pickable inventory right away.
                </div>
              </div>
              <Switch checked={postImmediately} onCheckedChange={setPostImmediately} />
            </div>
          </div>

          <DialogFooter className="px-6 py-4 border-t bg-muted/20 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCreateOpen(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting
                ? "Saving..."
                : postImmediately
                  ? "Create & Post Hold"
                  : "Save as Draft"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
