"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
    AlertCircle,
    Archive,
    CalendarClock,
    ChevronLeft,
    ChevronRight,
    ClipboardList,
    Copy,
    Eye,
    FileSpreadsheet,
    Loader2,
    Pencil,
    Plus,
    RotateCcw,
    Search,
    ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { formatInZone } from "@/lib/datetime";
import { evaluateCompliance } from "../shared/compliance";
import {
    getCoverageBarClass,
    getCoverageTextClass,
    isFutureEffectiveDate,
} from "../shared/template-helpers";
import {
    ProductTypeOption,
    QAInspectionTypeOption,
    QAStandardOption,
    QATemplateAggregate,
    TemplateCoverageFilter,
    TemplateSortOption,
    TemplateStatusFilter,
} from "../shared/types";
import { ComboboxOption, SearchableCombobox } from "../shared/ui/searchable-combobox";
import { ArchiveTemplateDialog } from "./components/ArchiveTemplateDialog";
import { duplicateQATemplate, fetchQATemplateList, toggleQATemplateActive } from "./services/qa-template-list-api";
import { buildQATemplateRegisterExcel } from "./utils/register-export";

const PAGE_SIZE = 10;
const CREATION_ROUTE = "/mm/shop-floor-and-quality/qa-template/qa-template-creation";

const STATUS_OPTIONS: ComboboxOption[] = [
    { value: "active", label: "Active Templates" },
    { value: "archived", label: "Archived Templates" },
    { value: "all", label: "All Statuses" },
];

const COVERAGE_OPTIONS: ComboboxOption[] = [
    { value: "all", label: "All Coverage" },
    { value: "compliant", label: "100% Compliant" },
    { value: "attention", label: "Needs Attention (< 100%)" },
];

const SORT_OPTIONS: ComboboxOption[] = [
    { value: "updated", label: "Last Updated" },
    { value: "doc_no", label: "Document No." },
    { value: "coverage", label: "Lowest Coverage" },
];

const DEFAULT_KPI_CARDS = [
    { code: "", label: "All templates" },
    { code: "iqc", label: "Receiving · Incoming" },
    { code: "ini", label: "Production · Initial" },
    { code: "ipqc", label: "Production · In-process" },
    { code: "fqc", label: "Production · Final" },
];

function computeTemplateCoverage(
    tpl: QATemplateAggregate,
    standardNameMap: Record<string, string>
): number {
    const params = tpl.sections.flatMap((s) =>
        s.parameters.map((p) => ({
            id: String(p.parameter_id),
            specification: p.specification,
            measurement_method: p.measurement_method,
            defect_class: p.defect_class,
            special_characteristic: p.special_characteristic,
            control_tag: p.control_tag,
            reaction_plan: p.reaction_plan,
        }))
    );

    const report = evaluateCompliance(
        {
            template_name: tpl.template_name,
            effective_date: tpl.effective_date,
            retention_period: tpl.retention_period,
            control_plan_ref: tpl.control_plan_ref,
            standards: tpl.standards.length > 0 ? tpl.standards : ["9001"],
            record_fields: tpl.record_fields,
            parameters: params,
        },
        standardNameMap
    );
    return report.percent;
}

export default function QATemplateListModule() {
    const router = useRouter();

    const [templates, setTemplates] = useState<QATemplateAggregate[]>([]);
    const [inspectionTypes, setInspectionTypes] = useState<QAInspectionTypeOption[]>([]);
    const [standards, setStandards] = useState<QAStandardOption[]>([]);
    const [productTypes, setProductTypes] = useState<ProductTypeOption[]>([]);
    const [timeZone, setTimeZone] = useState<string | null>(null);

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [typeFilter, setTypeFilter] = useState<string>("");
    const [statusFilter, setStatusFilter] = useState<TemplateStatusFilter>("active");
    const [productTypeFilter, setProductTypeFilter] = useState<string>("");
    const [standardFilter, setStandardFilter] = useState<string>("");
    const [coverageFilter, setCoverageFilter] = useState<TemplateCoverageFilter>("all");
    const [sortBy, setSortBy] = useState<TemplateSortOption>("updated");
    const [searchQuery, setSearchQuery] = useState("");
    const [currentPage, setCurrentPage] = useState(1);

    const [duplicatingId, setDuplicatingId] = useState<number | null>(null);
    const [exportingRegister, setExportingRegister] = useState(false);
    const [dialogTarget, setDialogTarget] = useState<QATemplateAggregate | null>(null);
    const [dialogMode, setDialogMode] = useState<"archive" | "restore">("archive");
    const [togglingStatus, setTogglingStatus] = useState(false);

    const loadData = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const data = await fetchQATemplateList();
            setTemplates(Array.isArray(data.templates) ? data.templates : []);
            setInspectionTypes(Array.isArray(data.inspection_types) ? data.inspection_types : []);
            setStandards(Array.isArray(data.standards) ? data.standards : []);
            setProductTypes(Array.isArray(data.product_types) ? data.product_types : []);
            setTimeZone(data.timeZone || null);
        } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to load QA templates.";
            setLoadError(message);
            toast.error(message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const standardNameMap = useMemo(() => {
        const map: Record<string, string> = {};
        for (const s of standards) {
            map[s.standard_code] = s.standard_name;
        }
        return map;
    }, [standards]);

    const typeLabelMap = useMemo(() => {
        const map: Record<string, QAInspectionTypeOption> = {};
        for (const t of inspectionTypes) {
            map[t.type_code] = t;
        }
        return map;
    }, [inspectionTypes]);

    const kpiCards = useMemo(() => {
        if (inspectionTypes.length === 0) return DEFAULT_KPI_CARDS;
        return [
            { code: "", label: "All templates" },
            ...inspectionTypes.map((t) => ({
                code: t.type_code,
                label: `${t.category_label} · ${t.short_label}`,
            })),
        ];
    }, [inspectionTypes]);

    const statusScopedTemplates = useMemo(() => {
        return templates.filter((t) => {
            if (statusFilter === "active") return t.is_active;
            if (statusFilter === "archived") return !t.is_active;
            return true;
        });
    }, [templates, statusFilter]);

    const unscopedActiveCount = useMemo(
        () => templates.filter((t) => t.is_active && t.product_type_id === null).length,
        [templates]
    );

    const productTypeOptions = useMemo<ComboboxOption[]>(() => {
        return [
            { value: "", label: "All Product Types" },
            { value: "__unscoped__", label: "Unscoped (No Product Type)" },
            ...productTypes.map((pt) => ({
                value: String(pt.id),
                label: pt.name,
            })),
        ];
    }, [productTypes]);

    const standardOptions = useMemo<ComboboxOption[]>(() => {
        return [
            { value: "", label: "All Standards" },
            ...standards.map((s) => ({
                value: s.standard_code,
                label: s.standard_name,
                description: s.description || undefined,
            })),
        ];
    }, [standards]);

    const enrichedRows = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();

        const filtered = statusScopedTemplates
            .map((tpl) => ({
                tpl,
                coverage: computeTemplateCoverage(tpl, standardNameMap),
            }))
            .filter(({ tpl, coverage }) => {
                if (typeFilter && tpl.inspection_type !== typeFilter) return false;
                if (productTypeFilter === "__unscoped__") {
                    if (tpl.product_type_id !== null) return false;
                } else if (productTypeFilter) {
                    if (String(tpl.product_type_id ?? "") !== productTypeFilter) return false;
                }
                if (standardFilter) {
                    const effectiveStds = tpl.standards.length > 0 ? tpl.standards : ["9001"];
                    if (!effectiveStds.includes(standardFilter)) return false;
                }
                if (coverageFilter === "compliant" && coverage < 100) return false;
                if (coverageFilter === "attention" && coverage >= 100) return false;
                if (!q) return true;
                const haystack = [
                    tpl.document_no || "",
                    tpl.template_name || "",
                    tpl.description || "",
                    tpl.product_name || "",
                    tpl.product_type_name || "",
                    tpl.drawing_ref || "",
                    ...tpl.sections.flatMap((s) => s.parameters.map((p) => p.test_name)),
                ]
                    .join(" ")
                    .toLowerCase();
                return haystack.includes(q);
            });

        filtered.sort((a, b) => {
            if (sortBy === "doc_no") {
                return String(a.tpl.document_no || "").localeCompare(String(b.tpl.document_no || ""), undefined, {
                    numeric: true,
                });
            }
            if (sortBy === "coverage") {
                return a.coverage - b.coverage;
            }
            const aTime = Date.parse(a.tpl.updated_at || a.tpl.created_at || "") || 0;
            const bTime = Date.parse(b.tpl.updated_at || b.tpl.created_at || "") || 0;
            return bTime - aTime;
        });

        return filtered;
    }, [
        statusScopedTemplates,
        standardNameMap,
        typeFilter,
        productTypeFilter,
        standardFilter,
        coverageFilter,
        searchQuery,
        sortBy,
    ]);

    const totalPages = Math.max(1, Math.ceil(enrichedRows.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedRows = useMemo(() => {
        const start = (safePage - 1) * PAGE_SIZE;
        return enrichedRows.slice(start, start + PAGE_SIZE);
    }, [enrichedRows, safePage]);

    const hasActiveFilters = Boolean(
        typeFilter ||
            productTypeFilter ||
            standardFilter ||
            coverageFilter !== "all" ||
            searchQuery.trim() ||
            statusFilter !== "active"
    );

    const clearFilters = () => {
        setTypeFilter("");
        setStatusFilter("active");
        setProductTypeFilter("");
        setStandardFilter("");
        setCoverageFilter("all");
        setSearchQuery("");
        setSortBy("updated");
        setCurrentPage(1);
    };

    const handleExportRegister = async () => {
        if (enrichedRows.length === 0) {
            toast.error("No templates to export under the current filters.");
            return;
        }
        setExportingRegister(true);
        try {
            const filterParts: string[] = [
                STATUS_OPTIONS.find((o) => o.value === statusFilter)?.label || statusFilter,
            ];
            if (typeFilter) {
                filterParts.push(typeLabelMap[typeFilter]?.short_label || typeFilter.toUpperCase());
            }
            if (productTypeFilter) {
                filterParts.push(
                    productTypeOptions.find((o) => o.value === productTypeFilter)?.label || productTypeFilter
                );
            }
            if (standardFilter) {
                filterParts.push(standardNameMap[standardFilter] || standardFilter);
            }
            if (coverageFilter !== "all") {
                filterParts.push(COVERAGE_OPTIONS.find((o) => o.value === coverageFilter)?.label || coverageFilter);
            }
            if (searchQuery.trim()) {
                filterParts.push(`Search "${searchQuery.trim()}"`);
            }

            const buffer = await buildQATemplateRegisterExcel({
                rows: enrichedRows,
                typeLabelMap,
                standardNameMap,
                timeZone,
                filterSummary: filterParts.join(" · "),
            });
            const blob = new Blob([buffer], {
                type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            });
            const dateTag = new Date().toISOString().slice(0, 10);
            const filename = `QA_Template_Register_${dateTag}.xlsx`;
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export QA template register.");
        } finally {
            setExportingRegister(false);
        }
    };

    const handleDuplicate = async (tpl: QATemplateAggregate) => {
        setDuplicatingId(tpl.template_id);
        try {
            const duplicated = await duplicateQATemplate(tpl.template_id);
            setTemplates((prev) => [duplicated, ...prev]);
            const switchedFromArchived = statusFilter === "archived";
            if (switchedFromArchived) {
                setStatusFilter("active");
                setCurrentPage(1);
            }
            toast.success(
                `Duplicated as ${duplicated.document_no || "new template"} Rev ${duplicated.revision}.${
                    switchedFromArchived ? " Switched to Active Templates." : ""
                }`,
                {
                    action: {
                        label: "Open",
                        onClick: () => router.push(`${CREATION_ROUTE}?templateId=${duplicated.template_id}&mode=edit`),
                    },
                }
            );
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to duplicate template.");
        } finally {
            setDuplicatingId(null);
        }
    };

    const openArchiveDialog = (tpl: QATemplateAggregate, mode: "archive" | "restore") => {
        setDialogTarget(tpl);
        setDialogMode(mode);
    };

    const handleConfirmToggleStatus = async () => {
        if (!dialogTarget) return;
        const nextActive = dialogMode === "restore";
        setTogglingStatus(true);
        try {
            const res = await toggleQATemplateActive(dialogTarget.template_id, nextActive);
            setTemplates((prev) =>
                prev.map((t) =>
                    t.template_id === dialogTarget.template_id
                        ? { ...t, is_active: res.is_active, updated_at: res.updated_at }
                        : t
                )
            );
            toast.success(
                nextActive
                    ? `Restored ${dialogTarget.document_no || dialogTarget.template_name}.`
                    : `Archived ${dialogTarget.document_no || dialogTarget.template_name}.`
            );
            setDialogTarget(null);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to update template status.");
        } finally {
            setTogglingStatus(false);
        }
    };

    return (
        <div className="space-y-4">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                <div className="space-y-0.5">
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <ClipboardList className="h-5 w-5 text-primary" />
                        QA Template List
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Controlled inspection template register across Receiving (IQC) and Production (Initial, In-Process, Final),
                        with revision tracking and ISO 9001 / IATF 16949 / ISO 22000 compliance coverage.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        disabled={loading || exportingRegister || enrichedRows.length === 0}
                        onClick={handleExportRegister}
                        className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                    >
                        {exportingRegister ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                        )}
                        {exportingRegister ? "Exporting..." : "Export Register (.xlsx)"}
                    </button>
                    <Link
                        href={CREATION_ROUTE}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition"
                    >
                        <Plus className="h-4 w-4" />
                        New Template
                    </Link>
                </div>
            </div>

            {loadError && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{loadError}</span>
                    </div>
                    <button
                        type="button"
                        onClick={loadData}
                        className="inline-flex items-center gap-1 rounded-md border border-destructive/40 px-2.5 py-1 font-semibold hover:bg-destructive/15 cursor-pointer"
                    >
                        <RotateCcw className="h-3.5 w-3.5" /> Retry
                    </button>
                </div>
            )}

            {/* KPI Filter Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {kpiCards.map((card, idx) => {
                    const count = statusScopedTemplates.filter((t) => !card.code || t.inspection_type === card.code).length;
                    const active = typeFilter === card.code;
                    return (
                        <motion.button
                            key={card.code || "all"}
                            type="button"
                            initial={{ opacity: 0, y: -6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: idx * 0.03 }}
                            aria-pressed={active}
                            onClick={() => {
                                setTypeFilter(card.code);
                                setCurrentPage(1);
                            }}
                            className={`rounded-xl border bg-card p-3.5 text-left transition cursor-pointer ${
                                active
                                    ? "border-primary ring-1 ring-primary bg-primary/5"
                                    : "hover:bg-muted/40"
                            }`}
                        >
                            <div className="text-2xl font-extrabold tabular-nums leading-none">
                                {loading ? "-" : count}
                            </div>
                            <div className="mt-1.5 text-xs text-muted-foreground font-medium truncate">
                                {card.label}
                            </div>
                        </motion.button>
                    );
                })}
            </div>

            {/* Legacy Unscoped Cleanup Banner */}
            {!loading &&
                statusFilter !== "archived" &&
                unscopedActiveCount > 0 &&
                productTypeFilter !== "__unscoped__" && (
                    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                        <div className="flex items-center gap-2 min-w-0">
                            <ShieldAlert className="h-4 w-4 shrink-0" />
                            <span>
                                <strong>
                                    {unscopedActiveCount} active template{unscopedActiveCount === 1 ? "" : "s"}
                                </strong>{" "}
                                {unscopedActiveCount === 1 ? "has" : "have"} no Product Type assigned and will not auto-match
                                Purchase Order or Job Order inspections until updated.
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                setProductTypeFilter("__unscoped__");
                                setCurrentPage(1);
                            }}
                            className="shrink-0 rounded-lg border border-amber-500/40 bg-background px-3 py-1 text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer"
                        >
                            Filter Unscoped ({unscopedActiveCount})
                        </button>
                    </div>
                )}

            {/* Filter Bar + Register Table */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <div className="p-3.5 border-b flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
                        <div className="relative flex-1 min-w-[220px] max-w-sm">
                            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="search"
                                value={searchQuery}
                                onChange={(e) => {
                                    setSearchQuery(e.target.value);
                                    setCurrentPage(1);
                                }}
                                placeholder="Search document no., title, product, or check..."
                                className="w-full h-9 rounded-lg border bg-background pl-9 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                            />
                        </div>

                        <div className="w-44">
                            <SearchableCombobox
                                value={statusFilter}
                                options={STATUS_OPTIONS}
                                placeholder="Status"
                                searchPlaceholder="Filter status..."
                                contentClassName="w-48"
                                onChange={(val) => {
                                    setStatusFilter((val as TemplateStatusFilter) || "active");
                                    setCurrentPage(1);
                                }}
                            />
                        </div>

                        <div className="w-48">
                            <SearchableCombobox
                                value={productTypeFilter}
                                options={productTypeOptions}
                                placeholder="All Product Types"
                                searchPlaceholder="Search product type..."
                                contentClassName="w-60"
                                onChange={(val) => {
                                    setProductTypeFilter(val);
                                    setCurrentPage(1);
                                }}
                            />
                        </div>

                        <div className="w-44">
                            <SearchableCombobox
                                value={standardFilter}
                                options={standardOptions}
                                placeholder="All Standards"
                                searchPlaceholder="Filter standard..."
                                contentClassName="w-56"
                                onChange={(val) => {
                                    setStandardFilter(val);
                                    setCurrentPage(1);
                                }}
                            />
                        </div>

                        <div className="w-48">
                            <SearchableCombobox
                                value={coverageFilter}
                                options={COVERAGE_OPTIONS}
                                placeholder="All Coverage"
                                searchPlaceholder="Filter coverage..."
                                contentClassName="w-52"
                                onChange={(val) => {
                                    setCoverageFilter((val as TemplateCoverageFilter) || "all");
                                    setCurrentPage(1);
                                }}
                            />
                        </div>

                        <div className="w-40">
                            <SearchableCombobox
                                value={sortBy}
                                options={SORT_OPTIONS}
                                placeholder="Sort by"
                                searchPlaceholder="Sort order..."
                                contentClassName="w-48"
                                onChange={(val) => setSortBy((val as TemplateSortOption) || "updated")}
                            />
                        </div>

                        {hasActiveFilters && enrichedRows.length > 0 && (
                            <button
                                type="button"
                                onClick={clearFilters}
                                className="h-9 rounded-lg border px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition cursor-pointer"
                            >
                                Clear filters
                            </button>
                        )}
                    </div>

                    <div className="text-xs text-muted-foreground tabular-nums">
                        {enrichedRows.length} template{enrichedRows.length === 1 ? "" : "s"}
                    </div>
                </div>

                {/* Table Container (min-height instead of max-height to preserve Framer Motion height) */}
                <div className="min-h-[420px]">
                    {loading ? (
                        <div className="p-4 space-y-2.5">
                            {Array.from({ length: 7 }).map((_, i) => (
                                <div key={i} className="h-12 rounded-lg bg-muted/50 animate-pulse" />
                            ))}
                        </div>
                    ) : paginatedRows.length === 0 ? (
                        <motion.div
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="flex min-h-[380px] flex-col items-center justify-center p-10 text-center space-y-2.5"
                        >
                            <ClipboardList className="h-9 w-9 text-muted-foreground opacity-40" />
                            <h2 className="text-sm font-semibold">
                                {templates.length === 0 ? "No QA templates yet" : "No templates match your filters"}
                            </h2>
                            <p className="text-xs text-muted-foreground max-w-md">
                                {templates.length === 0
                                    ? "Create your first controlled inspection template to start building standardized Receiving and Production checklists."
                                    : "Try adjusting your search query, status, inspection type, product type, quality standard, or coverage filter."}
                            </p>
                            {templates.length === 0 ? (
                                <Link
                                    href={CREATION_ROUTE}
                                    className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
                                >
                                    <Plus className="h-3.5 w-3.5" /> Create a template
                                </Link>
                            ) : (
                                <button
                                    type="button"
                                    onClick={clearFilters}
                                    className="mt-1 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                >
                                    Clear filters
                                </button>
                            )}
                        </motion.div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="border-b bg-muted/30 text-muted-foreground font-semibold">
                                        <th className="px-4 py-3 whitespace-nowrap">Document No.</th>
                                        <th className="px-4 py-3 min-w-[260px]">Title &amp; Scope</th>
                                        <th className="px-4 py-3 whitespace-nowrap">Rev</th>
                                        <th className="px-4 py-3 whitespace-nowrap">Coverage</th>
                                        <th className="px-4 py-3 whitespace-nowrap">Status</th>
                                        <th className="px-4 py-3 whitespace-nowrap">Updated</th>
                                        <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {paginatedRows.map(({ tpl, coverage }, idx) => {
                                        const typeMeta = typeLabelMap[tpl.inspection_type];
                                        const isReceiving = tpl.inspection_category === "receiving";
                                        const isUnscoped = tpl.product_type_id === null;
                                        const isScheduled = tpl.is_active && isFutureEffectiveDate(tpl.effective_date, timeZone);
                                        const updatedDisplay = formatInZone(tpl.updated_at || tpl.created_at, timeZone);
                                        const isDuping = duplicatingId === tpl.template_id;

                                        return (
                                            <motion.tr
                                                key={tpl.template_id}
                                                initial={{ opacity: 0, y: -6 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{ delay: Math.min(idx * 0.025, 0.2) }}
                                                onClick={() => router.push(`${CREATION_ROUTE}?templateId=${tpl.template_id}`)}
                                                className="hover:bg-muted/30 transition cursor-pointer"
                                            >
                                                <td className="px-4 py-3 font-bold tabular-nums whitespace-nowrap">
                                                    {tpl.document_no || "-"}
                                                </td>
                                                <td className="px-4 py-3">
                                                    <div className="font-semibold text-foreground leading-snug flex flex-wrap items-center gap-1.5">
                                                        <span>{tpl.template_name || "Untitled template"}</span>
                                                        {isUnscoped && (
                                                            <span
                                                                title="Legacy template without a Product Type assigned; will not auto-match Purchase Order or Job Order scopes until updated."
                                                                className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300"
                                                            >
                                                                <ShieldAlert className="h-3 w-3" />
                                                                Unscoped
                                                            </span>
                                                        )}
                                                        {isScheduled && (
                                                            <span
                                                                title={`Scheduled to take effect on ${tpl.effective_date}; will not auto-match live inspections until that date.`}
                                                                className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300 tabular-nums"
                                                            >
                                                                <CalendarClock className="h-3 w-3" />
                                                                Scheduled {tpl.effective_date}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                                        <span
                                                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold border ${
                                                                isReceiving
                                                                    ? "bg-foreground text-background border-foreground"
                                                                    : "bg-background text-foreground border-border"
                                                            }`}
                                                        >
                                                            {typeMeta?.category_label || (isReceiving ? "Receiving" : "Production")}
                                                        </span>
                                                        <span>{typeMeta?.short_label || tpl.inspection_type.toUpperCase()}</span>
                                                        <span>·</span>
                                                        <span>{tpl.product_type_name || "No product type"}</span>
                                                        {tpl.product_name ? (
                                                            <>
                                                                <span>·</span>
                                                                <span className="text-foreground/80 font-medium">{tpl.product_name}</span>
                                                            </>
                                                        ) : tpl.product_type_name ? (
                                                            <>
                                                                <span>·</span>
                                                                <span>All products of this type</span>
                                                            </>
                                                        ) : null}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 font-semibold tabular-nums whitespace-nowrap">
                                                    Rev {tpl.revision || "1"}
                                                </td>
                                                <td className="px-4 py-3 whitespace-nowrap">
                                                    <div
                                                        className={`flex items-center gap-2 tabular-nums font-semibold ${getCoverageTextClass(
                                                            coverage
                                                        )}`}
                                                    >
                                                        <div className="h-1.5 w-14 overflow-hidden rounded-full border bg-muted">
                                                            <div
                                                                className={`h-full transition-all ${getCoverageBarClass(coverage)}`}
                                                                style={{ width: `${coverage}%` }}
                                                            />
                                                        </div>
                                                        <span>{coverage}%</span>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 whitespace-nowrap">
                                                    <span
                                                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                                            tpl.is_active
                                                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                : "border-border bg-muted text-muted-foreground"
                                                        }`}
                                                    >
                                                        {tpl.is_active ? "Active" : "Archived"}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 text-muted-foreground tabular-nums whitespace-nowrap">
                                                    {updatedDisplay}
                                                </td>
                                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                                    <div
                                                        className="inline-flex items-center justify-end gap-1.5"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        {tpl.is_active ? (
                                                            <>
                                                                <Link
                                                                    href={`${CREATION_ROUTE}?templateId=${tpl.template_id}&mode=edit`}
                                                                    className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted transition"
                                                                >
                                                                    <Pencil className="h-3 w-3" /> Edit
                                                                </Link>
                                                                <button
                                                                    type="button"
                                                                    disabled={isDuping}
                                                                    onClick={() => handleDuplicate(tpl)}
                                                                    className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted transition cursor-pointer disabled:opacity-50"
                                                                >
                                                                    {isDuping ? (
                                                                        <Loader2 className="h-3 w-3 animate-spin" />
                                                                    ) : (
                                                                        <Copy className="h-3 w-3" />
                                                                    )}
                                                                    Duplicate
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openArchiveDialog(tpl, "archive")}
                                                                    className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-background px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/10 transition cursor-pointer"
                                                                >
                                                                    <Archive className="h-3 w-3" /> Archive
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Link
                                                                    href={`${CREATION_ROUTE}?templateId=${tpl.template_id}`}
                                                                    className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted transition"
                                                                >
                                                                    <Eye className="h-3 w-3" /> View
                                                                </Link>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openArchiveDialog(tpl, "restore")}
                                                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
                                                                >
                                                                    <RotateCcw className="h-3 w-3" /> Restore
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={isDuping}
                                                                    onClick={() => handleDuplicate(tpl)}
                                                                    className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted transition cursor-pointer disabled:opacity-50"
                                                                >
                                                                    {isDuping ? (
                                                                        <Loader2 className="h-3 w-3 animate-spin" />
                                                                    ) : (
                                                                        <Copy className="h-3 w-3" />
                                                                    )}
                                                                    Duplicate
                                                                </button>
                                                            </>
                                                        )}
                                                    </div>
                                                </td>
                                            </motion.tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                    <div className="flex items-center justify-between px-4 py-3 border-t text-xs">
                        <span className="text-muted-foreground tabular-nums">
                            Page {safePage} of {totalPages}
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={safePage <= 1}
                                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 font-medium disabled:opacity-40 cursor-pointer"
                            >
                                <ChevronLeft className="h-3.5 w-3.5" /> Prev
                            </button>
                            <button
                                type="button"
                                disabled={safePage >= totalPages}
                                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 font-medium disabled:opacity-40 cursor-pointer"
                            >
                                Next <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    </div>
                )}
            </div>

            <ArchiveTemplateDialog
                target={dialogTarget}
                mode={dialogMode}
                busy={togglingStatus}
                onCancel={() => !togglingStatus && setDialogTarget(null)}
                onConfirm={handleConfirmToggleStatus}
            />
        </div>
    );
}
