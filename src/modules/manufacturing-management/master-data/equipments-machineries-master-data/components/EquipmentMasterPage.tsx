"use client";

import React, { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SearchableSelect } from "./SearchableSelect";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Cog, Eye, Pencil, Plus, RefreshCw, RotateCcw, Search } from "lucide-react";
import { useEquipmentContext } from "../providers/EquipmentProvider";
import {
    CRITICALITY_BADGE_CLASSES,
    EQUIPMENT_CRITICALITIES,
    EQUIPMENT_STATUSES,
    STATUS_PRODUCTION_USE,
} from "../types/equipment.constants";
import type { EquipmentRecord } from "../types/equipment.schema";
import { EquipmentDashboard } from "./EquipmentDashboard";
import { EquipmentFormDialog } from "./EquipmentFormDialog";
import { EquipmentProfileDialog } from "./EquipmentProfileDialog";
import { EquipmentReportsTab } from "./EquipmentReportsTab";

export function EquipmentMasterPage() {
    const {
        records,
        lookups,
        filters,
        setFilters,
        resetFilters,
        isLoading,
        error,
        refresh,
    } = useEquipmentContext();

    const [formOpen, setFormOpen] = useState(false);
    const [editingRecord, setEditingRecord] = useState<EquipmentRecord | null>(null);
    const [profileId, setProfileId] = useState<number | null>(null);
    const [profileOpen, setProfileOpen] = useState(false);

    const classMap = useMemo(
        () => new Map((lookups?.classes || []).map((c) => [c.id, c.name])),
        [lookups]
    );
    const branchMap = useMemo(
        () => new Map((lookups?.branches || []).map((b) => [b.id, b.branch_name])),
        [lookups]
    );
    const deptMap = useMemo(
        () => new Map((lookups?.departments || []).map((d) => [d.department_id, d.department_name])),
        [lookups]
    );
    const wcMap = useMemo(
        () => new Map((lookups?.workCenters || []).map((w) => [w.work_center_id, w.work_center_name])),
        [lookups]
    );

    const openCreate = () => {
        setEditingRecord(null);
        setFormOpen(true);
    };

    const openEdit = (rec: EquipmentRecord) => {
        setEditingRecord(rec);
        setFormOpen(true);
    };

    const openProfile = (id: number) => {
        setProfileId(id);
        setProfileOpen(true);
    };

    return (
        <div className="space-y-4">
            <div className="rounded-xl border border-indigo-100 bg-gradient-to-r from-indigo-50/70 via-sky-50/40 to-background p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
                        <Cog className="h-5 w-5" />
                    </div>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                            Equipment &amp; Machineries Master Data
                        </h1>
                        <p className="text-sm text-slate-600">
                            Controlled registry for production machinery, utilities, material handling, lab, packaging, and supporting assets.
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={isLoading}>
                        <RefreshCw className={`h-4 w-4 mr-1 ${isLoading ? "animate-spin" : ""}`} />
                        Refresh
                    </Button>
                    <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={openCreate}>
                        <Plus className="h-4 w-4 mr-1" />
                        New Equipment
                    </Button>
                </div>
            </div>

            {error && (
                <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}

            <Tabs defaultValue="register" className="w-full">
                <TabsList>
                    <TabsTrigger value="register">Equipment Register ({records.length})</TabsTrigger>
                    <TabsTrigger value="dashboard">Dashboard & KPIs</TabsTrigger>
                    <TabsTrigger value="reports">Reports</TabsTrigger>
                </TabsList>

                <TabsContent value="register" className="space-y-4 pt-3">
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base">Search & Filter</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
                                <div className="relative min-w-0 sm:col-span-2 lg:col-span-4">
                                    <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
                                    <Input
                                        className="pl-9 w-full"
                                        placeholder="Search code, name, tag, brand, model, serial..."
                                        value={filters.search}
                                        onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
                                    />
                                </div>
                                <div className="min-w-0 lg:col-span-3">
                                    <SearchableSelect
                                        value={filters.class_id || "__all__"}
                                        onValueChange={(v) => setFilters((p) => ({ ...p, class_id: v === "__all__" ? "" : v }))}
                                        placeholder="All Classes"
                                        searchPlaceholder="Search class..."
                                        options={[
                                            { value: "__all__", label: "All Classes" },
                                            ...(lookups?.classes || []).map((c) => ({
                                                value: String(c.id),
                                                label: c.name,
                                                keywords: c.code,
                                            })),
                                        ]}
                                    />
                                </div>
                                <div className="min-w-0 lg:col-span-2">
                                    <SearchableSelect
                                        value={filters.status || "__all__"}
                                        onValueChange={(v) => setFilters((p) => ({ ...p, status: v === "__all__" ? "" : v }))}
                                        placeholder="All Statuses"
                                        searchPlaceholder="Search status..."
                                        options={[
                                            { value: "__all__", label: "All Statuses" },
                                            ...EQUIPMENT_STATUSES.map((s) => ({ value: s, label: s })),
                                        ]}
                                    />
                                </div>
                                <div className="min-w-0 lg:col-span-2">
                                    <SearchableSelect
                                        value={filters.criticality || "__all__"}
                                        onValueChange={(v) => setFilters((p) => ({ ...p, criticality: v === "__all__" ? "" : v }))}
                                        placeholder="Criticality"
                                        searchPlaceholder="Search criticality..."
                                        options={[
                                            { value: "__all__", label: "All Criticality" },
                                            ...EQUIPMENT_CRITICALITIES.map((c) => ({ value: c, label: c })),
                                        ]}
                                    />
                                </div>
                                <div className="min-w-0 lg:col-span-1 flex justify-end">
                                    <Button variant="outline" size="sm" className="w-full" onClick={resetFilters} title="Reset filters">
                                        <RotateCcw className="h-4 w-4" />
                                    </Button>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="p-0">
                            <div className="overflow-x-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Code</TableHead>
                                            <TableHead>Equipment Name</TableHead>
                                            <TableHead>Class</TableHead>
                                            <TableHead>Location / Work Center</TableHead>
                                            <TableHead>Criticality</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead>Prod. Use</TableHead>
                                            <TableHead className="text-right">Actions</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {isLoading ? (
                                            <TableRow>
                                                <TableCell colSpan={8} className="text-center py-10 text-muted-foreground">
                                                    Loading equipment register...
                                                </TableCell>
                                            </TableRow>
                                        ) : records.length === 0 ? (
                                            <TableRow>
                                                <TableCell colSpan={8} className="text-center py-10 text-muted-foreground">
                                                    No equipment records found. Click &ldquo;New Equipment&rdquo; to create one.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            records.map((rec) => {
                                                const meta = STATUS_PRODUCTION_USE[rec.status];
                                                return (
                                                    <TableRow key={rec.id}>
                                                        <TableCell className="font-mono text-xs font-medium">
                                                            {rec.equipment_code}
                                                        </TableCell>
                                                        <TableCell>
                                                            <div className="font-medium">{rec.equipment_name}</div>
                                                            <div className="text-xs text-muted-foreground">
                                                                {[rec.brand, rec.model, rec.serial_number].filter(Boolean).join(" • ") || "—"}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="text-sm">
                                                            {classMap.get(rec.class_id) || `Class #${rec.class_id}`}
                                                        </TableCell>
                                                        <TableCell className="text-xs">
                                                            <div>{rec.branch_id ? branchMap.get(rec.branch_id) || `Branch #${rec.branch_id}` : "Unassigned"}</div>
                                                            <div className="text-muted-foreground">
                                                                {[
                                                                    rec.department_id ? deptMap.get(rec.department_id) : null,
                                                                    rec.work_center_id ? wcMap.get(rec.work_center_id) : null,
                                                                ]
                                                                    .filter(Boolean)
                                                                    .join(" / ") || "—"}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell>
                                                            <Badge variant="outline" className={CRITICALITY_BADGE_CLASSES[rec.criticality]}>
                                                                {rec.criticality}
                                                            </Badge>
                                                        </TableCell>
                                                        <TableCell>
                                                            <Badge variant="outline" className={meta?.colorClass || ""}>{rec.status}</Badge>
                                                        </TableCell>
                                                        <TableCell className="text-xs">
                                                            <span className={meta?.allowed ? "text-emerald-600 font-medium" : "text-muted-foreground"}>
                                                                {meta?.label || "—"}
                                                            </span>
                                                        </TableCell>
                                                        <TableCell className="text-right">
                                                            <div className="flex justify-end gap-1">
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    onClick={() => openProfile(rec.id)}
                                                                    title="View Profile"
                                                                >
                                                                    <Eye className="h-4 w-4" />
                                                                </Button>
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    onClick={() => openEdit(rec)}
                                                                    disabled={rec.status === "Disposed"}
                                                                    title="Edit Record"
                                                                >
                                                                    <Pencil className="h-4 w-4" />
                                                                </Button>
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })
                                        )}
                                    </TableBody>
                                </Table>
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="dashboard" className="pt-3">
                    <EquipmentDashboard />
                </TabsContent>

                <TabsContent value="reports" className="pt-3">
                    <EquipmentReportsTab />
                </TabsContent>
            </Tabs>

            <EquipmentFormDialog
                open={formOpen}
                onOpenChange={setFormOpen}
                editingRecord={editingRecord}
            />

            <EquipmentProfileDialog
                equipmentId={profileId}
                open={profileOpen}
                onOpenChange={setProfileOpen}
            />
        </div>
    );
}
