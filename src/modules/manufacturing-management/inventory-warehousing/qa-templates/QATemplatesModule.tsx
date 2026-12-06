"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { motion } from "framer-motion";
import {
    Shield,
    AlertCircle,
    RotateCcw,
    Plus,
    Search,
    Pencil,
    ChevronLeft,
    ChevronRight,
    ChevronsUpDown,
    Check
} from "lucide-react";
import { toast } from "sonner";
import { QATemplate, Unit } from "./types";
import { QATemplateModal } from "./components/QATemplateModal";
import { Popover, PopoverTrigger, PopoverContent } from "./components/ui/local-popover";
import {
    Command,
    CommandInput,
    CommandList,
    CommandEmpty,
    CommandItem
} from "./components/ui/local-command";
import {
    fetchQATemplates,
    fetchUnits,
    createQATemplate,
    updateQATemplate
} from "./services/qa-templates-api";

const PAGE_SIZE = 10;

const STATUS_OPTIONS = [
    { value: "all", label: "All Statuses" },
    { value: "active", label: "Active" },
    { value: "inactive", label: "Inactive" }
] as const;

type StatusFilter = (typeof STATUS_OPTIONS)[number]["value"];

export default function QATemplatesModule() {
    const [qaTemplates, setQaTemplates] = useState<QATemplate[]>([]);
    const [units, setUnits] = useState<Unit[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [statusOpen, setStatusOpen] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingTemplate, setEditingTemplate] = useState<QATemplate | null>(null);

    const loadData = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const [tpls, unitList] = await Promise.all([
                fetchQATemplates(),
                fetchUnits()
            ]);
            setQaTemplates(Array.isArray(tpls) ? tpls : []);
            setUnits(Array.isArray(unitList) ? unitList : []);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load QA templates.";
            setLoadError(msg);
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const filteredTemplates = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return qaTemplates.filter((t) => {
            const isAct = t.is_active !== false;
            if (statusFilter === "active" && !isAct) return false;
            if (statusFilter === "inactive" && isAct) return false;
            if (!q) return true;
            const paramMatch = (t.parameters || []).some(p =>
                (p.test_name || "").toLowerCase().includes(q)
            );
            return (
                (t.template_name || "").toLowerCase().includes(q) ||
                (t.description || "").toLowerCase().includes(q) ||
                paramMatch
            );
        });
    }, [qaTemplates, searchQuery, statusFilter]);

    const totalPages = Math.max(1, Math.ceil(filteredTemplates.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedTemplates = useMemo(() => {
        const start = (safePage - 1) * PAGE_SIZE;
        return filteredTemplates.slice(start, start + PAGE_SIZE);
    }, [filteredTemplates, safePage]);

    const handleAddQATemplate = async (template: Omit<QATemplate, "template_id">): Promise<QATemplate | undefined> => {
        try {
            const created = await createQATemplate(template);
            setQaTemplates(prev => [created, ...prev]);
            toast.success(`QA template "${created.template_name}" created.`);
            return created;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to create QA template.");
            return undefined;
        }
    };

    const handleSaveQATemplate = async (templateId: number, template: Partial<QATemplate>): Promise<QATemplate | undefined> => {
        try {
            const updated = await updateQATemplate(templateId, template);
            setQaTemplates(prev => prev.map(t => (t.template_id === templateId ? updated : t)));
            toast.success(`QA template "${updated.template_name}" updated.`);
            return updated;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to save QA template.");
            return undefined;
        }
    };

    const openCreateModal = () => {
        setEditingTemplate(null);
        setIsModalOpen(true);
    };

    const openEditModal = (tpl: QATemplate) => {
        setEditingTemplate(tpl);
        setIsModalOpen(true);
    };

    const selectedStatusLabel = STATUS_OPTIONS.find(o => o.value === statusFilter)?.label || "All Statuses";

    return (
        <div className="space-y-4">
            {/* Page Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                <div className="space-y-0.5">
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <Shield className="h-5 w-5 text-primary" />
                        QA Inspection Templates
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Manage reusable quality inspection checklists and test parameters linked to manufacturing route steps.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                >
                    <Plus className="h-4 w-4" />
                    New QA Template
                </button>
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

            {/* Full-Width Filter & Data Table Card */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <div className="p-3.5 border-b flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
                        <div className="relative flex-1 min-w-[220px] max-w-sm">
                            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => {
                                    setSearchQuery(e.target.value);
                                    setCurrentPage(1);
                                }}
                                placeholder="Search template name, description, or parameter..."
                                className="w-full h-9 rounded-lg border bg-background pl-9 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                            />
                        </div>

                        <Popover open={statusOpen} onOpenChange={setStatusOpen}>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    className="inline-flex items-center justify-between gap-2 h-9 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-muted/50 min-w-[140px] cursor-pointer"
                                >
                                    <span>{selectedStatusLabel}</span>
                                    <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent className="w-44 p-0" align="start">
                                <Command>
                                    <CommandInput placeholder="Filter status..." />
                                    <CommandList>
                                        <CommandEmpty>No status found.</CommandEmpty>
                                        {STATUS_OPTIONS.map((opt) => (
                                            <CommandItem
                                                key={opt.value}
                                                value={opt.label}
                                                onSelect={() => {
                                                    setStatusFilter(opt.value);
                                                    setCurrentPage(1);
                                                    setStatusOpen(false);
                                                }}
                                                className="flex items-center justify-between text-xs cursor-pointer"
                                            >
                                                <span>{opt.label}</span>
                                                {statusFilter === opt.value && <Check className="h-3.5 w-3.5 text-primary" />}
                                            </CommandItem>
                                        ))}
                                    </CommandList>
                                </Command>
                            </PopoverContent>
                        </Popover>
                    </div>

                    <div className="text-xs text-muted-foreground tabular-nums">
                        {filteredTemplates.length} template{filteredTemplates.length === 1 ? "" : "s"}
                    </div>
                </div>

                {loading ? (
                    <div className="p-4 space-y-2.5">
                        {Array.from({ length: 6 }).map((_, i) => (
                            <div key={i} className="h-12 rounded-lg bg-muted/50 animate-pulse" />
                        ))}
                    </div>
                ) : paginatedTemplates.length === 0 ? (
                    <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-12 text-center space-y-2"
                    >
                        <Shield className="h-8 w-8 mx-auto text-muted-foreground opacity-40" />
                        <h2 className="text-sm font-semibold">No QA templates found</h2>
                        <p className="text-xs text-muted-foreground">
                            Try adjusting your search or create a new quality inspection template.
                        </p>
                    </motion.div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="border-b bg-muted/30 text-muted-foreground font-semibold">
                                    <th className="px-4 py-3 w-[26%]">Template Name</th>
                                    <th className="px-4 py-3 w-[34%]">Description</th>
                                    <th className="px-4 py-3 w-[18%]">Checklist Parameters</th>
                                    <th className="px-4 py-3 w-[12%]">Status</th>
                                    <th className="px-4 py-3 w-[10%] text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {paginatedTemplates.map((tpl, idx) => {
                                    const params = tpl.parameters || [];
                                    const criticalCount = params.filter(p => p.is_critical).length;
                                    const isAct = tpl.is_active !== false;
                                    return (
                                        <motion.tr
                                            key={tpl.template_id}
                                            initial={{ opacity: 0, y: -5 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ delay: Math.min(idx * 0.025, 0.2) }}
                                            onClick={() => openEditModal(tpl)}
                                            className="hover:bg-muted/30 transition cursor-pointer"
                                        >
                                            <td className="px-4 py-3 font-semibold text-foreground">
                                                {tpl.template_name}
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                <div className="line-clamp-1">{tpl.description || "-"}</div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="rounded-md border bg-background px-2 py-0.5 font-medium tabular-nums">
                                                        {params.length} check{params.length === 1 ? "" : "s"}
                                                    </span>
                                                    {criticalCount > 0 && (
                                                        <span className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                                                            {criticalCount} critical
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                                    isAct
                                                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                        : "border-border bg-muted text-muted-foreground"
                                                }`}>
                                                    {isAct ? "Active" : "Inactive"}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        openEditModal(tpl);
                                                    }}
                                                    className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-xs font-semibold hover:bg-muted transition cursor-pointer"
                                                >
                                                    <Pencil className="h-3 w-3" /> Edit
                                                </button>
                                            </td>
                                        </motion.tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}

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
                                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 font-medium disabled:opacity-40 cursor-pointer"
                            >
                                <ChevronLeft className="h-3.5 w-3.5" /> Prev
                            </button>
                            <button
                                type="button"
                                disabled={safePage >= totalPages}
                                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 font-medium disabled:opacity-40 cursor-pointer"
                            >
                                Next <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    </div>
                )}
            </div>

            <QATemplateModal
                isOpen={isModalOpen}
                template={editingTemplate}
                units={units}
                onClose={() => setIsModalOpen(false)}
                onCreate={handleAddQATemplate}
                onUpdate={handleSaveQATemplate}
            />
        </div>
    );
}
