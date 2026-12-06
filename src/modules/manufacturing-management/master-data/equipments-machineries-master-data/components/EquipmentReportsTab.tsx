"use client";

import React, { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "./SearchableSelect";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Download } from "lucide-react";
import { useEquipmentContext } from "../providers/EquipmentProvider";

type ReportKey =
    | "master_list"
    | "critical_assets"
    | "maintenance_calibration"
    | "warranty_insurance"
    | "financial_costing";

function isDueSoon(dateStr: string | null | undefined, days = 60): boolean {
    if (!dateStr) return false;
    const t = new Date(dateStr).getTime();
    if (Number.isNaN(t)) return false;
    return (t - Date.now()) / (1000 * 60 * 60 * 24) <= days;
}

export function EquipmentReportsTab() {
    const { records, lookups } = useEquipmentContext();
    const [reportKey, setReportKey] = useState<ReportKey>("master_list");

    const classMap = useMemo(
        () => new Map((lookups?.classes || []).map((c) => [c.id, c.name])),
        [lookups]
    );
    const deptMap = useMemo(
        () => new Map((lookups?.departments || []).map((d) => [d.department_id, d.department_name])),
        [lookups]
    );

    const filteredRows = useMemo(() => {
        switch (reportKey) {
            case "critical_assets":
                return records.filter((r) => r.criticality === "Critical" || r.criticality === "High");
            case "maintenance_calibration":
                return records.filter(
                    (r) =>
                        isDueSoon(r.next_maintenance_due, 60) ||
                        isDueSoon(r.next_calibration_due, 60) ||
                        r.status === "Under Maintenance" ||
                        r.status === "Breakdown" ||
                        r.status === "Calibration Hold"
                );
            case "warranty_insurance":
                return records.filter(
                    (r) =>
                        Boolean(r.warranty_end_date) ||
                        Boolean(r.insurance_expiry_date)
                );
            case "financial_costing":
                return records.filter(
                    (r) => r.acquisition_cost !== null || r.machine_hour_rate !== null
                );
            default:
                return records;
        }
    }, [records, reportKey]);

    const handleExportCsv = () => {
        const headers = [
            "Equipment Code",
            "Equipment Name",
            "Class",
            "Department",
            "Criticality",
            "Status",
            "Production Ready",
            "Next Maint Due",
            "Next Calib Due",
            "Warranty End",
            "Insurance Expiry",
            "Acquisition Cost",
            "Machine Hour Rate",
        ];
        const rows = filteredRows.map((r) => [
            r.equipment_code,
            r.equipment_name,
            classMap.get(r.class_id) || r.class_id,
            r.department_id ? deptMap.get(r.department_id) || r.department_id : "",
            r.criticality,
            r.status,
            r.is_available_for_production ? "Yes" : "No",
            r.next_maintenance_due || "",
            r.next_calibration_due || "",
            r.warranty_end_date || "",
            r.insurance_expiry_date || "",
            r.acquisition_cost ?? "",
            r.machine_hour_rate ?? "",
        ]);
        const csv = [headers, ...rows]
            .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
            .join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `equipment-report-${reportKey}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <CardTitle className="text-base">Equipment Reports & KPIs</CardTitle>
                <div className="flex items-center gap-2">
                    <SearchableSelect
                        value={reportKey}
                        onValueChange={(v) => setReportKey(v as ReportKey)}
                        className="w-[260px]"
                        searchPlaceholder="Search reports..."
                        options={[
                            { value: "master_list", label: "Equipment Master List" },
                            { value: "critical_assets", label: "Critical & High-Risk Assets Register" },
                            { value: "maintenance_calibration", label: "Maintenance & Calibration Due / Hold" },
                            { value: "warranty_insurance", label: "Warranty & Insurance Expiry" },
                            { value: "financial_costing", label: "Acquisition & Machine-Hour Costing" },
                        ]}
                    />
                    <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={filteredRows.length === 0}>
                        <Download className="h-4 w-4 mr-1" />
                        Export CSV
                    </Button>
                </div>
            </CardHeader>
            <CardContent>
                <div className="rounded-md border overflow-x-auto">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Code</TableHead>
                                <TableHead>Equipment Name</TableHead>
                                <TableHead>Class</TableHead>
                                <TableHead>Department</TableHead>
                                <TableHead>Criticality</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Maint. / Calib. Due</TableHead>
                                <TableHead className="text-right">Acq. Cost / Hr Rate</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {filteredRows.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={8} className="text-center text-muted-foreground py-8">
                                        No matching equipment records for this report.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                filteredRows.map((r) => (
                                    <TableRow key={r.id}>
                                        <TableCell className="font-mono text-xs">{r.equipment_code}</TableCell>
                                        <TableCell className="font-medium">{r.equipment_name}</TableCell>
                                        <TableCell>{classMap.get(r.class_id) || `#${r.class_id}`}</TableCell>
                                        <TableCell>
                                            {r.department_id ? deptMap.get(r.department_id) || `#${r.department_id}` : "—"}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant={r.criticality === "Critical" ? "destructive" : "outline"}>
                                                {r.criticality}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="secondary">{r.status}</Badge>
                                        </TableCell>
                                        <TableCell className="text-xs">
                                            <div>PM: {r.next_maintenance_due || "—"}</div>
                                            <div>Cal: {r.next_calibration_due || "—"}</div>
                                        </TableCell>
                                        <TableCell className="text-right text-xs">
                                            <div>
                                                {r.acquisition_cost != null
                                                    ? Number(r.acquisition_cost).toLocaleString(undefined, { minimumFractionDigits: 2 })
                                                    : "—"}
                                            </div>
                                            <div className="text-muted-foreground">
                                                {r.machine_hour_rate != null ? `${r.machine_hour_rate}/hr` : ""}
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>
        </Card>
    );
}
