"use client";

import React, { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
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
import { formatDateTimeDisplay } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.helpers";
import type { RecordInspectionInput } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.schema";
import type {
  InspectionPassFail,
  QuarantineCaseDetail,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

interface InspectionTestingPanelProps {
  detail: QuarantineCaseDetail;
  isSubmitting: boolean;
  onRecordInspection: (payload: RecordInspectionInput) => Promise<unknown>;
}

export function InspectionTestingPanel({
  detail,
  isSubmitting,
  onRecordInspection,
}: InspectionTestingPanelProps) {
  const { lookups } = useQuarantineContext();
  const userOptions = useMemo<SearchableOption[]>(
    () => lookups.users.map((u) => ({ value: String(u.id), label: u.name, keywords: u.email })),
    [lookups.users]
  );
  const resultOptions: SearchableOption[] = [
    { value: "PASS", label: "PASS" },
    { value: "FAIL", label: "FAIL" },
    { value: "PENDING", label: "PENDING" },
    { value: "INCONCLUSIVE", label: "INCONCLUSIVE" },
  ];
  const [samplingMethod, setSamplingMethod] = useState("");
  const [sampleSize, setSampleSize] = useState("");
  const [testMethod, setTestMethod] = useState("");
  const [specification, setSpecification] = useState("");
  const [tolerance, setTolerance] = useState("");
  const [inspectorId, setInspectorId] = useState(String(detail.owner_id || ""));
  const [measuredValue, setMeasuredValue] = useState("");
  const [passFail, setPassFail] = useState<InspectionPassFail>("FAIL");
  const [labReference, setLabReference] = useState("");
  const [observation, setObservation] = useState("");
  const [causeCategory, setCauseCategory] = useState("");
  const [detailedRootCause, setDetailedRootCause] = useState("");
  const [capaReference, setCapaReference] = useState("");
  const [awaitingExternal, setAwaitingExternal] = useState(false);

  const isLocked =
    detail.status === "DRAFT" || detail.status === "CLOSED" || detail.status === "CANCELLED";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onRecordInspection({
      sampling_method: samplingMethod || null,
      sample_size: sampleSize ? Number(sampleSize) : null,
      test_method: testMethod || null,
      specification: specification || null,
      tolerance: tolerance || null,
      inspector_id: Number(inspectorId || detail.owner_id || 1),
      measured_value: measuredValue || null,
      pass_fail: passFail,
      lab_reference: labReference || null,
      observation: observation || null,
      cause_category: causeCategory || null,
      detailed_root_cause: detailedRootCause || null,
      capa_reference: capaReference || null,
      awaiting_external_results: awaitingExternal,
    });
    setMeasuredValue("");
    setObservation("");
  };

  return (
    <div className="space-y-4 text-sm">
      {!isLocked && (
        <form onSubmit={handleSubmit} className="space-y-3 rounded-md border p-3">
          <div className="font-semibold text-foreground">Record QA Inspection &amp; Root Cause</div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Sampling Method</Label>
              <Input
                value={samplingMethod}
                onChange={(e) => setSamplingMethod(e.target.value)}
                placeholder="e.g. AQL 2.5"
                className="h-9 w-full text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Sample Size</Label>
              <Input
                type="number"
                step="0.01"
                value={sampleSize}
                onChange={(e) => setSampleSize(e.target.value)}
                className="h-9 w-full text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Inspector *</Label>
              <SearchableSelect
                value={inspectorId}
                onValueChange={setInspectorId}
                options={userOptions}
                placeholder="Select inspector"
                searchPlaceholder="Search inspector..."
                className="h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Test Method</Label>
              <Input
                value={testMethod}
                onChange={(e) => setTestMethod(e.target.value)}
                placeholder="e.g. Visual / Micro / Lab"
                className="h-9 w-full text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Specification</Label>
              <Input
                value={specification}
                onChange={(e) => setSpecification(e.target.value)}
                className="h-9 w-full text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Tolerance</Label>
              <Input
                value={tolerance}
                onChange={(e) => setTolerance(e.target.value)}
                className="h-9 w-full text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Measured Value</Label>
              <Input
                value={measuredValue}
                onChange={(e) => setMeasuredValue(e.target.value)}
                className="h-9 w-full text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Result</Label>
              <SearchableSelect
                value={passFail}
                onValueChange={(v) => setPassFail(v as InspectionPassFail)}
                options={resultOptions}
                placeholder="Select result"
                searchPlaceholder="Search result..."
                className="h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Lab Reference</Label>
              <Input
                value={labReference}
                onChange={(e) => setLabReference(e.target.value)}
                className="h-9 w-full text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Root Cause Category</Label>
              <Input
                value={causeCategory}
                onChange={(e) => setCauseCategory(e.target.value)}
                placeholder="e.g. Supplier / Machine / Storage"
                className="h-9 w-full text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">CAPA Reference</Label>
              <Input
                value={capaReference}
                onChange={(e) => setCapaReference(e.target.value)}
                placeholder="CAPA-2026-..."
                className="h-9 w-full text-sm"
              />
            </div>
            <div className="flex items-end gap-2 pb-1">
              <Switch checked={awaitingExternal} onCheckedChange={setAwaitingExternal} />
              <Label className="text-xs font-medium">Awaiting External Results</Label>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Observation / Findings</Label>
              <Textarea
                rows={2}
                value={observation}
                onChange={(e) => setObservation(e.target.value)}
                className="text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Detailed Root Cause</Label>
              <Textarea
                rows={2}
                value={detailedRootCause}
                onChange={(e) => setDetailedRootCause(e.target.value)}
                className="text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={isSubmitting}>
              {isSubmitting ? "Saving..." : "Record Inspection"}
            </Button>
          </div>
        </form>
      )}

      <div className="space-y-2">
        <div className="font-semibold text-foreground">
          Inspection History ({detail.inspections.length})
        </div>
        {detail.inspections.length === 0 ? (
          <div className="rounded-md border border-dashed p-4 text-center text-muted-foreground">
            No QA inspection records yet.
          </div>
        ) : (
          detail.inspections.map((ins) => (
            <div key={ins.id} className="rounded-md border p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="font-semibold">
                  {ins.test_method || "QA Inspection"} · {ins.inspector_name}
                </div>
                <Badge variant="outline" className="text-[10px]">
                  {ins.pass_fail}
                </Badge>
              </div>
              <div className="text-[11px] text-muted-foreground">
                Date: {formatDateTimeDisplay(ins.test_date, lookups.time_zone)} · Measured: {ins.measured_value || "—"} · Spec:{" "}
                {ins.specification || "—"}
              </div>
              {ins.observation && <div>{ins.observation}</div>}
              {(ins.cause_category || ins.capa_reference) && (
                <div className="text-[11px] text-muted-foreground">
                  Root Cause: {ins.cause_category || "—"} {ins.capa_reference ? `· CAPA: ${ins.capa_reference}` : ""}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
