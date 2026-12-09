"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertCircle,
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    Check,
    ChevronDown,
    ChevronRight,
    Copy,
    Layers,
    Plus,
    Search,
    ShieldAlert,
    ShieldCheck,
    Trash2,
} from "lucide-react";
import { ClauseEvaluation, ComplianceReport } from "../../shared/compliance";
import {
    buildIsoLookupTable,
    calculateSamplingPlan,
    DEFECT_CLASSES,
    formatCount,
    getClassAqlValue,
    isFixedSamplingMode,
    ISO_AQL_VALUES,
} from "../../shared/iso2859";
import {
    CheckKind,
    DefectClass,
    ProductOption,
    ProductTypeOption,
    QAActiveScopeSummary,
    QAInspectionTypeOption,
    QAParameterDraft,
    QARecordFields,
    QAStandardOption,
    QATemplateFormState,
    SamplingLevel,
    SpecialCharacteristic,
    StandardCode,
    UnitOption,
} from "../../shared/types";
import { ComboboxOption, SearchableCombobox } from "../../shared/ui/searchable-combobox";
import { REACTION_PLAN_PRESETS } from "../utils/starter-checklists";

const CREATION_ROUTE = "/mm/shop-floor-and-quality/qa-template/qa-template-creation";

interface BuilderTabProps {
    form: QATemplateFormState;
    readOnly: boolean;
    inspectionTypes: QAInspectionTypeOption[];
    standardsCatalog: QAStandardOption[];
    productTypes: ProductTypeOption[];
    products: ProductOption[];
    units: UnitOption[];
    conflictingTemplates: QAActiveScopeSummary[];
    compliance: ComplianceReport;
    previewLotSize: number;
    onPreviewLotSizeChange: (lot: number) => void;
    invalidKeys: Set<string>;
    highlightedKeys: Set<string>;
    onToggleStandard: (code: StandardCode) => void;
    onSelectInspectionType: (typeOpt: QAInspectionTypeOption) => void;
    onLoadStarterChecklist: () => void;
    onUpdateHeader: <K extends keyof QATemplateFormState>(field: K, value: QATemplateFormState[K]) => void;
    onToggleRecordField: (field: keyof QARecordFields, checked: boolean) => void;
    onAddSection: () => void;
    onRenameSection: (sectionClientId: string, title: string) => void;
    onMoveSection: (sectionIndex: number, direction: -1 | 1) => void;
    onRemoveSection: (sectionClientId: string) => void;
    onAddParameter: (sectionClientId: string) => void;
    onDuplicateParameter: (sectionClientId: string, paramIndex: number) => void;
    onUpdateParameter: <K extends keyof QAParameterDraft>(
        sectionClientId: string,
        paramClientId: string,
        field: K,
        value: QAParameterDraft[K]
    ) => void;
    onMoveParameter: (sectionClientId: string, paramIndex: number, direction: -1 | 1) => void;
    onRemoveParameter: (sectionClientId: string, paramClientId: string) => void;
    onUpdateSampling: (patch: Partial<QATemplateFormState["sampling"]>) => void;
    onFixClause: (clause: ClauseEvaluation) => void;
}

const RECORD_FIELD_ITEMS: Array<{
    key: keyof QARecordFields;
    label: string;
    standardNote?: string;
    onlyWhenStandard?: StandardCode;
}> = [
    { key: "rec_lot", label: "Lot / batch number" },
    { key: "rec_qty", label: "Lot quantity" },
    { key: "rec_source_ref", label: "Source reference (PO & supplier, or job order & line)" },
    { key: "rec_gauge", label: "Gauge ID and calibration due, per line" },
    { key: "rec_inspector", label: "Inspector name, signature, date" },
    { key: "rec_approver", label: "Release approval signature" },
    { key: "rec_disposition", label: "Disposition: accept, reject, hold, rework" },
    { key: "rec_ncr", label: "NCR reference" },
    { key: "rec_car", label: "Corrective action (CAR) reference" },
    {
        key: "rec_special_char",
        label: "Special characteristic column (SC / CC)",
        standardNote: "IATF 16949:2016",
        onlyWhenStandard: "16949",
    },
];

const SAMPLING_LEVEL_OPTIONS: ComboboxOption[] = [
    { value: "I", label: "Level I (reduced discrimination)" },
    { value: "II", label: "Level II (normal, default)" },
    { value: "III", label: "Level III (greater discrimination)" },
];

const CLASS_OPTIONS: ComboboxOption[] = [
    { value: "Critical", label: "Critical" },
    { value: "Major", label: "Major" },
    { value: "Minor", label: "Minor" },
];

const KIND_OPTIONS: ComboboxOption[] = [
    { value: "Measured", label: "Measured" },
    { value: "Attribute", label: "Attribute" },
];

const SC_OPTIONS: ComboboxOption[] = [
    { value: "", label: "None" },
    { value: "SC", label: "SC" },
    { value: "CC", label: "CC" },
];

const TAG_OPTIONS: ComboboxOption[] = [
    { value: "", label: "None" },
    { value: "CCP", label: "CCP" },
    { value: "OPRP", label: "OPRP" },
];

export const BuilderTab: React.FC<BuilderTabProps> = ({
    form,
    readOnly,
    inspectionTypes,
    standardsCatalog,
    productTypes,
    products,
    units,
    conflictingTemplates,
    compliance,
    previewLotSize,
    onPreviewLotSizeChange,
    invalidKeys,
    highlightedKeys,
    onToggleStandard,
    onSelectInspectionType,
    onLoadStarterChecklist,
    onUpdateHeader,
    onToggleRecordField,
    onAddSection,
    onRenameSection,
    onMoveSection,
    onRemoveSection,
    onAddParameter,
    onDuplicateParameter,
    onUpdateParameter,
    onMoveParameter,
    onRemoveParameter,
    onUpdateSampling,
    onFixClause,
}) => {
    const [fixedPiecesInput, setFixedPiecesInput] = useState<string | null>(null);
    const [lotPreviewInput, setLotPreviewInput] = useState<string | null>(null);
    const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
    const [checkSearch, setCheckSearch] = useState("");
    const [criticalOnly, setCriticalOnly] = useState(false);

    const checkSummary = useMemo(() => {
        let totalChecks = 0;
        let criticalCount = 0;
        let ccpCount = 0;
        for (const sec of form.sections) {
            for (const p of sec.parameters) {
                totalChecks++;
                if (p.defect_class === "Critical") criticalCount++;
                if (p.control_tag === "CCP" || p.control_tag === "OPRP") ccpCount++;
            }
        }
        return {
            totalSections: form.sections.length,
            totalChecks,
            criticalCount,
            ccpCount,
        };
    }, [form.sections]);

    const isCheckFilterActive = Boolean(checkSearch.trim() || criticalOnly);

    const paramNeedsAttention = (paramClientId: string): boolean => {
        const prefix = `param:${paramClientId}:`;
        if (highlightedKeys.has(`param-row:${paramClientId}`)) return true;
        for (const k of invalidKeys) {
            if (k.startsWith(prefix)) return true;
        }
        for (const k of highlightedKeys) {
            if (k.startsWith(prefix)) return true;
        }
        return false;
    };

    const paramMatchesFilter = (sectionTitle: string, param: QAParameterDraft): boolean => {
        if (!isCheckFilterActive) return true;
        if (paramNeedsAttention(param.client_id)) return true;
        if (criticalOnly && param.defect_class !== "Critical" && param.control_tag !== "CCP" && param.control_tag !== "OPRP") {
            return false;
        }
        const q = checkSearch.trim().toLowerCase();
        if (!q) return true;
        const haystack = [
            sectionTitle,
            param.test_name,
            param.specification,
            param.measurement_method,
            param.defect_class,
            param.check_kind,
            param.special_characteristic,
            param.control_tag,
            param.reaction_plan,
        ]
            .join(" ")
            .toLowerCase();
        return haystack.includes(q);
    };

    const toggleSectionCollapse = (sectionClientId: string) => {
        setCollapsedSections((prev) => {
            const next = new Set(prev);
            if (next.has(sectionClientId)) next.delete(sectionClientId);
            else next.add(sectionClientId);
            return next;
        });
    };

    const sectionNeedsAttention = (section: QATemplateFormState["sections"][number]): boolean => {
        if (invalidKeys.has(`sec:${section.client_id}`) || highlightedKeys.has(`sec:${section.client_id}`)) {
            return true;
        }
        for (const p of section.parameters) {
            const prefix = `param:${p.client_id}:`;
            const rowKey = `param-row:${p.client_id}`;
            if (highlightedKeys.has(rowKey)) return true;
            for (const k of invalidKeys) {
                if (k.startsWith(prefix)) return true;
            }
            for (const k of highlightedKeys) {
                if (k.startsWith(prefix)) return true;
            }
        }
        return false;
    };

    const allCollapsed =
        form.sections.length > 0 && form.sections.every((s) => collapsedSections.has(s.client_id));

    const handleToggleAllSections = () => {
        if (allCollapsed) {
            setCollapsedSections(new Set());
        } else {
            setCollapsedSections(new Set(form.sections.map((s) => s.client_id)));
        }
    };

    const has16949 = form.standards.includes("16949");
    const showScColumn = form.record_fields.rec_special_char && has16949;
    const isFixed = isFixedSamplingMode(form.sampling.sampling_mode, form.inspection_type);

    const receivingTypes = useMemo(
        () => inspectionTypes.filter((t) => t.category_code === "receiving"),
        [inspectionTypes]
    );
    const productionTypes = useMemo(
        () => inspectionTypes.filter((t) => t.category_code !== "receiving"),
        [inspectionTypes]
    );

    const productTypeOptions = useMemo<ComboboxOption[]>(
        () =>
            productTypes.map((pt) => ({
                value: String(pt.id),
                label: pt.name,
            })),
        [productTypes]
    );

    const selectedProductTypeName = useMemo(
        () => productTypes.find((pt) => pt.id === form.product_type_id)?.name || "",
        [productTypes, form.product_type_id]
    );

    const productOptions = useMemo<ComboboxOption[]>(() => {
        const filtered = form.product_type_id
            ? products.filter((p) => p.product_type === form.product_type_id)
            : products;

        return [
            {
                value: "",
                label: selectedProductTypeName
                    ? `All ${selectedProductTypeName.toLowerCase()} products`
                    : "All products of selected type",
                description: "Scope covers every product of this product type",
            },
            ...filtered.map((p) => ({
                value: String(p.product_id),
                label: p.description || "-",
                description: p.product_code ? `SKU: ${p.product_code}` : undefined,
                searchText: `${p.description || ""} ${p.product_code || ""}`,
            })),
        ];
    }, [products, form.product_type_id, selectedProductTypeName]);

    const unitOptions = useMemo<ComboboxOption[]>(
        () => [
            { value: "", label: "No unit" },
            ...units.map((u) => ({
                value: String(u.unit_id),
                label: u.unit_shortcut,
                description: u.unit_name !== u.unit_shortcut ? u.unit_name : undefined,
                searchText: `${u.unit_shortcut} ${u.unit_name}`,
            })),
        ],
        [units]
    );

    const lookupRows = useMemo(
        () => (isFixed ? [] : buildIsoLookupTable(form.sampling, previewLotSize, form.inspection_type)),
        [isFixed, form.sampling, previewLotSize, form.inspection_type]
    );

    const fieldClass = (key: string, base = "") => {
        const isInv = invalidKeys.has(key);
        const isHl = highlightedKeys.has(key);
        return `${base} ${
            isHl
                ? "border-destructive ring-2 ring-destructive bg-destructive/5"
                : isInv
                  ? "border-destructive ring-1 ring-destructive"
                  : ""
        }`;
    };

    const aqlOptionsFor = (cls: DefectClass): ComboboxOption[] => [
        ...(cls === "Critical" ? [{ value: "100", label: "100 % inspection" }] : []),
        ...ISO_AQL_VALUES.map((v) => ({ value: v, label: `${v} %` })),
    ];

    const sectionStartOffsets = useMemo(() => {
        const offsets: number[] = [];
        let count = 0;
        for (const sec of form.sections) {
            offsets.push(count);
            count += sec.parameters.length;
        }
        return offsets;
    }, [form.sections]);

    return (
        <motion.div
            key="tab-build"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            className="space-y-4"
        >
            <datalist id="qa-reaction-presets">
                {REACTION_PLAN_PRESETS.map((preset) => (
                    <option key={preset} value={preset} />
                ))}
            </datalist>

            {/* 1. Compliance Standards Checklist */}
            <section className="rounded-xl border bg-card p-5 shadow-2xs space-y-3">
                <div>
                    <h2 className="text-sm font-bold">1. Quality Standards Checklist</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        Select which compliance standards apply to this template. Selecting IATF 16949 keeps ISO 9001 enabled and unlocks Control Plan and SC/CC fields.
                    </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {standardsCatalog.map((std) => {
                        const checked = form.standards.includes(std.standard_code);
                        return (
                            <label
                                key={std.standard_code}
                                className={`flex items-start gap-2.5 rounded-lg border p-3 transition ${
                                    readOnly ? "opacity-75 cursor-not-allowed" : "cursor-pointer"
                                } ${checked ? "border-primary bg-primary/5" : "bg-muted/20 hover:bg-muted/40"}`}
                            >
                                <input
                                    type="checkbox"
                                    disabled={readOnly}
                                    checked={checked}
                                    onChange={() => onToggleStandard(std.standard_code)}
                                    className="mt-0.5 h-4 w-4 rounded border text-primary cursor-pointer"
                                />
                                <div className="min-w-0">
                                    <div className="text-xs font-bold text-foreground">{std.standard_name}</div>
                                    <div className="text-[11px] text-muted-foreground">{std.description || "-"}</div>
                                </div>
                            </label>
                        );
                    })}
                </div>
            </section>

            {/* 2. Inspection Category & Type */}
            <section className="rounded-xl border bg-card p-5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-bold">2. Inspection Category &amp; Type</h2>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Receiving templates are used on Purchase Order receipts (IQC). Production templates are used on Job Orders (Initial, In-Process, Final).
                        </p>
                    </div>
                    {!readOnly && (
                        <button
                            type="button"
                            onClick={onLoadStarterChecklist}
                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                        >
                   
                            Load Starter Checklist
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-4 gap-3">
                    {/* Receiving Group */}
                    <div
                        className={`rounded-xl border p-3.5 space-y-2.5 ${
                            form.inspection_category === "receiving"
                                ? "border-primary bg-background"
                                : "bg-muted/25"
                        }`}
                    >
                        <div>
                            <div className="text-xs font-bold">Receiving Inspection</div>
                            <p className="text-[11px] text-muted-foreground">
                                Purchased goods received against a Purchase Order.
                            </p>
                        </div>
                        <div className="space-y-1.5">
                            {receivingTypes.map((t) => {
                                const selected = form.inspection_type === t.type_code;
                                return (
                                    <button
                                        key={t.type_code}
                                        type="button"
                                        disabled={readOnly}
                                        aria-pressed={selected}
                                        onClick={() => onSelectInspectionType(t)}
                                        className={`w-full rounded-lg border px-3 py-2 text-left text-xs font-medium transition cursor-pointer disabled:opacity-85 disabled:cursor-not-allowed ${
                                            selected
                                                ? "border-primary bg-primary text-primary-foreground font-semibold"
                                                : "bg-background hover:bg-muted/50"
                                        }`}
                                    >
                                        {t.type_name}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Production Group */}
                    <div
                        className={`lg:col-span-3 rounded-xl border p-3.5 space-y-2.5 ${
                            form.inspection_category !== "receiving"
                                ? "border-primary bg-background"
                                : "bg-muted/25"
                        }`}
                    >
                        <div>
                            <div className="text-xs font-bold">Production Inspection</div>
                            <p className="text-[11px] text-muted-foreground">
                                In-house manufacturing by Job Order: initial (first-off), in-process checks, and final lot release.
                            </p>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {productionTypes.map((t) => {
                                const selected = form.inspection_type === t.type_code;
                                return (
                                    <button
                                        key={t.type_code}
                                        type="button"
                                        disabled={readOnly}
                                        aria-pressed={selected}
                                        onClick={() => onSelectInspectionType(t)}
                                        className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition cursor-pointer disabled:opacity-85 disabled:cursor-not-allowed ${
                                            selected
                                                ? "border-primary bg-primary text-primary-foreground font-semibold"
                                                : "bg-background hover:bg-muted/50"
                                        }`}
                                    >
                                        {t.type_name}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </section>

            {/* 3. Document Control & Product Scope */}
            <section className="rounded-xl border bg-card p-5 shadow-2xs space-y-3.5">
                <div>
                    <h2 className="text-sm font-bold">3. Document Control &amp; Product Scope</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        Fields marked <span className="text-destructive font-bold">*</span> are required. Document number is assigned automatically on first save, and revision number increments (1, 2, 3...) on each saved change.
                    </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div className="sm:col-span-2 space-y-1">
                        <label htmlFor="qa-field-template_name" className="text-xs font-semibold text-muted-foreground">
                            Template Title <span className="text-destructive">*</span>
                        </label>
                        <input
                            id="qa-field-template_name"
                            type="text"
                            disabled={readOnly}
                            value={form.template_name}
                            onChange={(e) => onUpdateHeader("template_name", e.target.value)}
                            placeholder="e.g. Incoming Raw Material Inspection — Packaging Film"
                            className={fieldClass(
                                "header:template_name",
                                "w-full h-9 rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-85 disabled:bg-muted/35"
                            )}
                        />
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                            Document Number
                            <span className="rounded border px-1 py-0 text-[10px] font-medium">Auto</span>
                        </label>
                        <input
                            type="text"
                            readOnly
                            tabIndex={-1}
                            value={form.document_no || "Assigned on first save"}
                            className="w-full h-9 rounded-lg border border-dashed bg-muted/40 px-3 text-xs text-muted-foreground tabular-nums"
                        />
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                            Revision
                            <span className="rounded border px-1 py-0 text-[10px] font-medium">Auto</span>
                        </label>
                        <input
                            type="text"
                            readOnly
                            tabIndex={-1}
                            value={`Rev ${form.revision || "1"}`}
                            className="w-full h-9 rounded-lg border border-dashed bg-muted/40 px-3 text-xs text-muted-foreground tabular-nums"
                        />
                    </div>

                    <div className="space-y-1">
                        <label htmlFor="qa-field-effective_date" className="text-xs font-semibold text-muted-foreground">
                            Effective Date <span className="text-destructive">*</span>
                        </label>
                        <input
                            id="qa-field-effective_date"
                            type="date"
                            disabled={readOnly}
                            value={form.effective_date}
                            onChange={(e) => onUpdateHeader("effective_date", e.target.value)}
                            className={fieldClass(
                                "header:effective_date",
                                "w-full h-9 rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-85 disabled:bg-muted/35"
                            )}
                        />
                    </div>

                    <div className="space-y-1">
                        <label htmlFor="qa-field-product_type_id" className="text-xs font-semibold text-muted-foreground">
                            Product Type <span className="text-destructive">*</span>
                        </label>
                        <SearchableCombobox
                            id="qa-field-product_type_id"
                            value={form.product_type_id ? String(form.product_type_id) : ""}
                            options={productTypeOptions}
                            placeholder="Choose a product type..."
                            searchPlaceholder="Search product type..."
                            disabled={readOnly}
                            invalid={invalidKeys.has("header:product_type_id")}
                            highlighted={highlightedKeys.has("header:product_type_id")}
                            contentClassName="w-64"
                            onChange={(val) => {
                                const nextId = val ? Number(val) : null;
                                onUpdateHeader("product_type_id", nextId);
                                if (form.product_id && nextId) {
                                    const currentProd = products.find((p) => p.product_id === form.product_id);
                                    if (currentProd && currentProd.product_type !== nextId) {
                                        onUpdateHeader("product_id", null);
                                    }
                                }
                            }}
                        />
                    </div>

                    <div className="space-y-1">
                        <label htmlFor="qa-field-product_id" className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                            Product
                            <span className="rounded border px-1 py-0 text-[10px] font-medium">Optional</span>
                        </label>
                        <SearchableCombobox
                            id="qa-field-product_id"
                            value={form.product_id ? String(form.product_id) : ""}
                            options={productOptions}
                            placeholder={
                                selectedProductTypeName
                                    ? `All ${selectedProductTypeName.toLowerCase()} products`
                                    : "Optional: choose specific product"
                            }
                            searchPlaceholder="Search product name or SKU..."
                            disabled={readOnly}
                            contentClassName="w-80"
                            onChange={(val) => {
                                const nextProdId = val ? Number(val) : null;
                                onUpdateHeader("product_id", nextProdId);
                                if (nextProdId) {
                                    const chosen = products.find((p) => p.product_id === nextProdId);
                                    if (chosen?.product_type && chosen.product_type !== form.product_type_id) {
                                        onUpdateHeader("product_type_id", chosen.product_type);
                                    }
                                }
                            }}
                        />
                    </div>

                    <div className="space-y-1">
                        <label htmlFor="qa-field-drawing_ref" className="text-xs font-semibold text-muted-foreground">
                            Drawing &amp; Revision
                        </label>
                        <input
                            id="qa-field-drawing_ref"
                            type="text"
                            disabled={readOnly}
                            value={form.drawing_ref}
                            onChange={(e) => onUpdateHeader("drawing_ref", e.target.value)}
                            placeholder="e.g. DWG-4410-220 Rev C"
                            className="w-full h-9 rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-85 disabled:bg-muted/35"
                        />
                    </div>

                    <div className="space-y-1">
                        <label htmlFor="qa-field-retention_period" className="text-xs font-semibold text-muted-foreground">
                            Record Retention Period
                        </label>
                        <input
                            id="qa-field-retention_period"
                            type="text"
                            disabled={readOnly}
                            value={form.retention_period}
                            onChange={(e) => onUpdateHeader("retention_period", e.target.value)}
                            placeholder="e.g. 5 years after lot release"
                            className={fieldClass(
                                "header:retention_period",
                                "w-full h-9 rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-85 disabled:bg-muted/35"
                            )}
                        />
                    </div>

                    {has16949 && (
                        <div className="space-y-1">
                            <label htmlFor="qa-field-control_plan_ref" className="text-xs font-semibold text-muted-foreground">
                                Control Plan Reference
                            </label>
                            <input
                                id="qa-field-control_plan_ref"
                                type="text"
                                disabled={readOnly}
                                value={form.control_plan_ref}
                                onChange={(e) => onUpdateHeader("control_plan_ref", e.target.value)}
                                placeholder="e.g. CP-2026-014 Rev B"
                                className={fieldClass(
                                    "header:control_plan_ref",
                                    "w-full h-9 rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-85 disabled:bg-muted/35"
                                )}
                            />
                        </div>
                    )}

                    <div className="sm:col-span-2 space-y-1">
                        <label htmlFor="qa-field-description" className="text-xs font-semibold text-muted-foreground">
                            Description / Scope Notes
                        </label>
                        <input
                            id="qa-field-description"
                            type="text"
                            disabled={readOnly}
                            value={form.description}
                            onChange={(e) => onUpdateHeader("description", e.target.value)}
                            placeholder="Summarize what this checklist verifies..."
                            className="w-full h-9 rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-85 disabled:bg-muted/35"
                        />
                    </div>

                    {form.template_id !== null && !readOnly && (
                        <div className="sm:col-span-2 lg:col-span-4 space-y-1">
                            <label htmlFor="qa-field-change_summary" className="text-xs font-semibold text-muted-foreground">
                                Revision Change Summary <span className="text-destructive">*</span>
                            </label>
                            <input
                                id="qa-field-change_summary"
                                type="text"
                                value={form.change_summary}
                                onChange={(e) => onUpdateHeader("change_summary", e.target.value)}
                                placeholder="Explain what changed in this revision (e.g. Tightened moisture tolerance and added metal detector CCP check)"
                                className={fieldClass(
                                    "header:change_summary",
                                    "w-full h-9 rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                                )}
                            />
                        </div>
                    )}
                </div>

                {conflictingTemplates.length > 0 && (
                    <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        <div className="space-y-1 min-w-0">
                            <p className="font-semibold">
                                Duplicate scope notice: {conflictingTemplates.length} other active template
                                {conflictingTemplates.length === 1 ? "" : "s"} already cover
                                {conflictingTemplates.length === 1 ? "s" : ""} this exact Inspection Type and Product Scope.
                            </p>
                            <p className="text-[11px] opacity-90">
                                You can still save this template (operators will choose among matching templates), or review existing active template
                                {conflictingTemplates.length === 1 ? "" : "s"}:{" "}
                                {conflictingTemplates.map((t, idx) => (
                                    <React.Fragment key={t.template_id}>
                                        {idx > 0 && ", "}
                                        <Link
                                            href={`${CREATION_ROUTE}?templateId=${t.template_id}`}
                                            target="_blank"
                                            className="font-semibold underline hover:opacity-80"
                                        >
                                            {t.document_no || `Template #${t.template_id}`} ({t.template_name || "Untitled"}, Rev {t.revision})
                                        </Link>
                                    </React.Fragment>
                                ))}
                                .
                            </p>
                        </div>
                    </div>
                )}
            </section>

            {/* 4. Record Fields */}
            <section className="rounded-xl border bg-card p-5 shadow-2xs space-y-3">
                <div>
                    <h2 className="text-sm font-bold">4. Record Fields</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        Blocks captured during inspection and printed on the controlled form.
                    </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {RECORD_FIELD_ITEMS.filter(
                        (item) => !item.onlyWhenStandard || form.standards.includes(item.onlyWhenStandard)
                    ).map((item) => {
                        const hl = highlightedKeys.has(`rec:${item.key}`);
                        return (
                            <label
                                key={item.key}
                                id={`qa-rec-${item.key}`}
                                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition ${
                                    readOnly ? "opacity-75 cursor-not-allowed" : "cursor-pointer hover:bg-muted/30"
                                } ${hl ? "border-destructive ring-2 ring-destructive bg-destructive/5" : "bg-background"}`}
                            >
                                <input
                                    type="checkbox"
                                    disabled={readOnly}
                                    checked={form.record_fields[item.key]}
                                    onChange={(e) => onToggleRecordField(item.key, e.target.checked)}
                                    className="h-4 w-4 rounded border text-primary cursor-pointer shrink-0"
                                />
                                <span className="leading-snug">
                                    {item.label}
                                    {item.standardNote && (
                                        <span className="ml-1.5 text-[10px] text-muted-foreground">({item.standardNote})</span>
                                    )}
                                </span>
                            </label>
                        );
                    })}
                </div>
            </section>

            {/* 5. Inspection Characteristics (Grouped by Sections) */}
            <section className="rounded-xl border bg-card p-5 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-bold flex items-center gap-1.5">
                            <Layers className="h-4 w-4 text-primary" />
                            5. Inspection Characteristics
                        </h2>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Defect class determines each line&apos;s sampling plan. Characteristic and specification are required (<span className="text-destructive font-bold">*</span>).
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {form.sections.length > 1 && (
                            <button
                                type="button"
                                onClick={handleToggleAllSections}
                                className="inline-flex items-center gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                            >
                                {allCollapsed ? (
                                    <>
                                        <ChevronDown className="h-3.5 w-3.5" /> Expand All
                                    </>
                                ) : (
                                    <>
                                        <ChevronRight className="h-3.5 w-3.5" /> Collapse All
                                    </>
                                )}
                            </button>
                        )}
                        {!readOnly && (
                            <button
                                type="button"
                                onClick={() => {
                                    if (isCheckFilterActive) {
                                        setCheckSearch("");
                                        setCriticalOnly(false);
                                    }
                                    onAddSection();
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted transition cursor-pointer"
                            >
                                <Plus className="h-3.5 w-3.5" /> Add Section
                            </button>
                        )}
                    </div>
                </div>

                {/* Characteristics Summary Strip & Quick Filter */}
                {checkSummary.totalChecks > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                            <span className="rounded-md border bg-background px-2 py-0.5 font-semibold text-foreground">
                                {checkSummary.totalSections} section{checkSummary.totalSections === 1 ? "" : "s"}
                            </span>
                            <span className="rounded-md border bg-background px-2 py-0.5 font-semibold text-foreground">
                                {checkSummary.totalChecks} check{checkSummary.totalChecks === 1 ? "" : "s"}
                            </span>
                            {checkSummary.criticalCount > 0 && (
                                <span className="rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 font-semibold text-red-700 dark:text-red-300">
                                    {checkSummary.criticalCount} Critical
                                </span>
                            )}
                            {checkSummary.ccpCount > 0 && (
                                <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                                    {checkSummary.ccpCount} CCP / OPRP
                                </span>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="relative w-52">
                                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                                <input
                                    type="search"
                                    value={checkSearch}
                                    onChange={(e) => setCheckSearch(e.target.value)}
                                    placeholder="Filter characteristics..."
                                    className="w-full h-7 rounded-md border bg-background pl-8 pr-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                            </div>
                            <button
                                type="button"
                                aria-pressed={criticalOnly}
                                onClick={() => setCriticalOnly((prev) => !prev)}
                                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold transition cursor-pointer ${
                                    criticalOnly
                                        ? "border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300"
                                        : "bg-background text-muted-foreground hover:text-foreground hover:bg-muted"
                                }`}
                            >
                                <ShieldAlert className="h-3 w-3" />
                                Critical / CCP only
                            </button>
                            {isCheckFilterActive && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCheckSearch("");
                                        setCriticalOnly(false);
                                    }}
                                    className="h-7 rounded-md border bg-background px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {form.sections.length === 0 ? (
                    <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="rounded-xl border border-dashed bg-muted/15 py-10 px-4 text-center space-y-2"
                    >
                        <AlertCircle className="h-7 w-7 text-muted-foreground opacity-40 mx-auto" />
                        <p className="text-xs font-medium text-foreground">No inspection sections added yet.</p>
                        <p className="text-xs text-muted-foreground">
                            Click &ldquo;Add Section&rdquo; above or use &ldquo;Load Starter Checklist&rdquo; to populate standard checks for this inspection type.
                        </p>
                    </motion.div>
                ) : (() => {
                    const visibleSectionEntries = form.sections
                        .map((section, sIdx) => ({
                            section,
                            sIdx,
                            matchedParams: section.parameters
                                .map((param, pIdx) => ({ param, pIdx }))
                                .filter(({ param }) => paramMatchesFilter(section.section_title, param)),
                        }))
                        .filter(
                            ({ section, matchedParams }) =>
                                !isCheckFilterActive || matchedParams.length > 0 || sectionNeedsAttention(section)
                        );

                    if (isCheckFilterActive && visibleSectionEntries.length === 0) {
                        return (
                            <motion.div
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="rounded-xl border border-dashed bg-muted/15 py-8 px-4 text-center space-y-2"
                            >
                                <p className="text-xs font-medium text-foreground">
                                    No characteristics match your current filter.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCheckSearch("");
                                        setCriticalOnly(false);
                                    }}
                                    className="rounded-md border bg-background px-3 py-1 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                >
                                    Clear check filter
                                </button>
                            </motion.div>
                        );
                    }

                    return (
                    <div className="space-y-3.5">
                        <AnimatePresence initial={false}>
                            {visibleSectionEntries.map(({ section, sIdx, matchedParams }) => {
                                const forceOpen = sectionNeedsAttention(section) || isCheckFilterActive;
                                const isCollapsed = !forceOpen && collapsedSections.has(section.client_id);
                                const sectionStartLine = sectionStartOffsets[sIdx] ?? 0;

                                return (
                                <motion.div
                                    key={section.client_id}
                                    initial={{ opacity: 0, y: -8 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -8 }}
                                    transition={{ duration: 0.16 }}
                                    className="rounded-xl border bg-muted/20 overflow-hidden"
                                >
                                    {/* Section Header */}
                                    <div
                                        className={`flex flex-wrap items-center justify-between gap-2 bg-muted/40 px-3.5 py-2.5 ${
                                            isCollapsed ? "" : "border-b"
                                        }`}
                                    >
                                        <div className="flex flex-1 min-w-[200px] items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => toggleSectionCollapse(section.client_id)}
                                                title={isCollapsed ? "Expand section" : "Collapse section"}
                                                aria-expanded={!isCollapsed}
                                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                                            >
                                                {isCollapsed ? (
                                                    <ChevronRight className="h-3.5 w-3.5" />
                                                ) : (
                                                    <ChevronDown className="h-3.5 w-3.5" />
                                                )}
                                            </button>
                                            <input
                                                id={`qa-sec-${section.client_id}`}
                                                type="text"
                                                disabled={readOnly}
                                                value={section.section_title}
                                                onChange={(e) => onRenameSection(section.client_id, e.target.value)}
                                                placeholder="Section title (e.g. Dimensional, Visual, Packaging)"
                                                className={fieldClass(
                                                    `sec:${section.client_id}`,
                                                    "flex-1 min-w-[160px] h-8 rounded-md border bg-background px-2.5 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-85 disabled:bg-muted/35"
                                                )}
                                            />
                                            <span
                                                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                                    section.parameters.length === 0
                                                        ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                                        : "bg-background text-muted-foreground"
                                                }`}
                                            >
                                                {section.parameters.length === 0
                                                    ? "Empty"
                                                    : isCheckFilterActive && matchedParams.length !== section.parameters.length
                                                      ? `${matchedParams.length} of ${section.parameters.length} shown`
                                                      : `${section.parameters.length} check${section.parameters.length === 1 ? "" : "s"}`}
                                            </span>
                                        </div>
                                        {!readOnly && (
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    disabled={sIdx === 0}
                                                    onClick={() => onMoveSection(sIdx, -1)}
                                                    title="Move section up"
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                                                >
                                                    <ArrowUp className="h-3.5 w-3.5" />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={sIdx === form.sections.length - 1}
                                                    onClick={() => onMoveSection(sIdx, 1)}
                                                    title="Move section down"
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                                                >
                                                    <ArrowDown className="h-3.5 w-3.5" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onRemoveSection(section.client_id)}
                                                    title="Remove section"
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border bg-background text-muted-foreground hover:text-destructive hover:border-destructive/40 cursor-pointer"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    {/* Parameter Rows */}
                                    <AnimatePresence initial={false}>
                                    {!isCollapsed && (
                                    <motion.div
                                        key="section-body"
                                        initial={{ height: 0, opacity: 0 }}
                                        animate={{ height: "auto", opacity: 1 }}
                                        exit={{ height: 0, opacity: 0 }}
                                        transition={{ duration: 0.18, ease: "easeInOut" }}
                                        className="overflow-hidden"
                                    >
                                    <div className="divide-y">
                                        <AnimatePresence initial={false}>
                                            {matchedParams.map(({ param, pIdx }) => {
                                                const lineNumber = sectionStartLine + pIdx + 1;
                                                const rowHighlighted = highlightedKeys.has(`param-row:${param.client_id}`);

                                                return (
                                                    <motion.div
                                                        key={param.client_id}
                                                        initial={{ opacity: 0, y: -6 }}
                                                        animate={{ opacity: 1, y: 0 }}
                                                        exit={{ opacity: 0, y: -6 }}
                                                        transition={{ duration: 0.14 }}
                                                        id={`qa-param-row-${param.client_id}`}
                                                        className={`p-3 space-y-2.5 bg-card/70 ${
                                                            rowHighlighted ? "ring-2 ring-inset ring-destructive bg-destructive/5" : ""
                                                        }`}
                                                    >
                                                        {/* Row 1: Primary fields */}
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-2.5 items-end">
                                                            <div className="xl:col-span-3 space-y-1">
                                                                <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-muted px-1 text-[10px] font-bold tabular-nums">
                                                                        {lineNumber}
                                                                    </span>
                                                                    Characteristic <span className="text-destructive">*</span>
                                                                </label>
                                                                <input
                                                                    id={`qa-param-${param.client_id}-test_name`}
                                                                    type="text"
                                                                    disabled={readOnly}
                                                                    value={param.test_name}
                                                                    onChange={(e) =>
                                                                        onUpdateParameter(section.client_id, param.client_id, "test_name", e.target.value)
                                                                    }
                                                                    placeholder="e.g. Moisture content, Seal integrity"
                                                                    className={fieldClass(
                                                                        `param:${param.client_id}:test_name`,
                                                                        "w-full h-9 rounded-lg border bg-background px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-85 disabled:bg-muted/35"
                                                                    )}
                                                                />
                                                            </div>

                                                            <div className="xl:col-span-3 space-y-1">
                                                                <label className="text-[11px] font-semibold text-muted-foreground">
                                                                    Specification / Tolerance <span className="text-destructive">*</span>
                                                                </label>
                                                                <input
                                                                    id={`qa-param-${param.client_id}-specification`}
                                                                    type="text"
                                                                    disabled={readOnly}
                                                                    value={param.specification}
                                                                    onChange={(e) =>
                                                                        onUpdateParameter(section.client_id, param.client_id, "specification", e.target.value)
                                                                    }
                                                                    placeholder="e.g. 12.0 +/- 0.5 % or None permitted"
                                                                    className={fieldClass(
                                                                        `param:${param.client_id}:specification`,
                                                                        "w-full h-9 rounded-lg border bg-background px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-85 disabled:bg-muted/35"
                                                                    )}
                                                                />
                                                            </div>

                                                            <div className="sm:col-span-2 xl:col-span-2 space-y-1">
                                                                <label className="text-[11px] font-semibold text-muted-foreground">
                                                                    Method / Gauge
                                                                </label>
                                                                <input
                                                                    id={`qa-param-${param.client_id}-measurement_method`}
                                                                    type="text"
                                                                    disabled={readOnly}
                                                                    value={param.measurement_method}
                                                                    onChange={(e) =>
                                                                        onUpdateParameter(section.client_id, param.client_id, "measurement_method", e.target.value)
                                                                    }
                                                                    placeholder="e.g. Caliper, Visual"
                                                                    className={fieldClass(
                                                                        `param:${param.client_id}:measurement_method`,
                                                                        "w-full h-9 rounded-lg border bg-background px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-85 disabled:bg-muted/35"
                                                                    )}
                                                                />
                                                            </div>

                                                            <div className="xl:col-span-2 space-y-1">
                                                                <label className="text-[11px] font-semibold text-muted-foreground">
                                                                    Class
                                                                </label>
                                                                <SearchableCombobox
                                                                    value={param.defect_class}
                                                                    options={CLASS_OPTIONS}
                                                                    disabled={readOnly}
                                                                    contentClassName="w-36"
                                                                    onChange={(val) =>
                                                                        onUpdateParameter(section.client_id, param.client_id, "defect_class", val as DefectClass)
                                                                    }
                                                                />
                                                            </div>

                                                            <div className="xl:col-span-2 space-y-1">
                                                                <label className="text-[11px] font-semibold text-muted-foreground">
                                                                    Type
                                                                </label>
                                                                <SearchableCombobox
                                                                    value={param.check_kind}
                                                                    options={KIND_OPTIONS}
                                                                    disabled={readOnly}
                                                                    contentClassName="w-36"
                                                                    onChange={(val) =>
                                                                        onUpdateParameter(section.client_id, param.client_id, "check_kind", val as CheckKind)
                                                                    }
                                                                />
                                                            </div>
                                                        </div>

                                                        {/* Row 2: Optional numeric limits/UOM, SC/CC, CCP/OPRP, Reaction Plan & actions */}
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-12 gap-2.5 items-end">
                                                            {param.check_kind === "Measured" && (
                                                                <>
                                                                    <div className="xl:col-span-3 space-y-1">
                                                                        <label className="text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                                                                            Min / Max (optional)
                                                                        </label>
                                                                        <div className="flex items-center gap-1">
                                                                            <input
                                                                                type="number"
                                                                                step="any"
                                                                                disabled={readOnly}
                                                                                value={param.min_value}
                                                                                onFocus={(e) => e.target.select()}
                                                                                onClick={(e) => e.currentTarget.select()}
                                                                                onChange={(e) =>
                                                                                    onUpdateParameter(section.client_id, param.client_id, "min_value", e.target.value)
                                                                                }
                                                                                placeholder="Min"
                                                                                className="w-full min-w-[60px] h-8 rounded-md border bg-background px-2 text-xs text-center tabular-nums disabled:opacity-85 disabled:bg-muted/35"
                                                                            />
                                                                            <span className="text-muted-foreground text-xs">-</span>
                                                                            <input
                                                                                type="number"
                                                                                step="any"
                                                                                disabled={readOnly}
                                                                                value={param.max_value}
                                                                                onFocus={(e) => e.target.select()}
                                                                                onClick={(e) => e.currentTarget.select()}
                                                                                onChange={(e) =>
                                                                                    onUpdateParameter(section.client_id, param.client_id, "max_value", e.target.value)
                                                                                }
                                                                                placeholder="Max"
                                                                                className="w-full min-w-[60px] h-8 rounded-md border bg-background px-2 text-xs text-center tabular-nums disabled:opacity-85 disabled:bg-muted/35"
                                                                            />
                                                                        </div>
                                                                    </div>
                                                                    <div className="xl:col-span-2 space-y-1">
                                                                        <label className="text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                                                                            Unit (UOM)
                                                                        </label>
                                                                        <SearchableCombobox
                                                                            value={param.uom_id ? String(param.uom_id) : ""}
                                                                            options={unitOptions}
                                                                            placeholder="No unit"
                                                                            searchPlaceholder="Search unit..."
                                                                            disabled={readOnly}
                                                                            className="h-8"
                                                                            contentClassName="w-48"
                                                                            onChange={(val) =>
                                                                                onUpdateParameter(
                                                                                    section.client_id,
                                                                                    param.client_id,
                                                                                    "uom_id",
                                                                                    val ? Number(val) : null
                                                                                )
                                                                            }
                                                                        />
                                                                    </div>
                                                                </>
                                                            )}

                                                            {showScColumn && (
                                                                <div className="xl:col-span-1 space-y-1">
                                                                    <label className="text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                                                                        SC / CC
                                                                    </label>
                                                                    <SearchableCombobox
                                                                        id={`qa-param-${param.client_id}-special_characteristic`}
                                                                        value={param.special_characteristic}
                                                                        options={SC_OPTIONS}
                                                                        disabled={readOnly}
                                                                        highlighted={highlightedKeys.has(
                                                                            `param:${param.client_id}:special_characteristic`
                                                                        )}
                                                                        className="h-8"
                                                                        contentClassName="w-28"
                                                                        onChange={(val) =>
                                                                            onUpdateParameter(
                                                                                section.client_id,
                                                                                param.client_id,
                                                                                "special_characteristic",
                                                                                val as SpecialCharacteristic
                                                                            )
                                                                        }
                                                                    />
                                                                </div>
                                                            )}

                                                            <div className="xl:col-span-1 space-y-1">
                                                                <label className="text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                                                                    Control Tag
                                                                </label>
                                                                <SearchableCombobox
                                                                    value={param.control_tag}
                                                                    options={TAG_OPTIONS}
                                                                    disabled={readOnly}
                                                                    className="h-8"
                                                                    contentClassName="w-28"
                                                                    onChange={(val) =>
                                                                        onUpdateParameter(
                                                                            section.client_id,
                                                                            param.client_id,
                                                                            "control_tag",
                                                                            val as "CCP" | "OPRP" | ""
                                                                        )
                                                                    }
                                                                />
                                                            </div>

                                                            <div
                                                                className={`${
                                                                    param.check_kind === "Measured"
                                                                        ? showScColumn
                                                                            ? "sm:col-span-2 lg:col-span-4 xl:col-span-3"
                                                                            : "sm:col-span-2 lg:col-span-4 xl:col-span-4"
                                                                        : showScColumn
                                                                          ? "sm:col-span-2 lg:col-span-2 xl:col-span-8"
                                                                          : "sm:col-span-2 lg:col-span-3 xl:col-span-9"
                                                                } space-y-1`}
                                                            >
                                                                <label className="text-[11px] font-medium text-muted-foreground">
                                                                    If Out of Spec (Reaction Plan)
                                                                </label>
                                                                <input
                                                                    id={`qa-param-${param.client_id}-reaction_plan`}
                                                                    type="text"
                                                                    list="qa-reaction-presets"
                                                                    disabled={readOnly}
                                                                    value={param.reaction_plan}
                                                                    onChange={(e) =>
                                                                        onUpdateParameter(section.client_id, param.client_id, "reaction_plan", e.target.value)
                                                                    }
                                                                    placeholder="What the inspector must do if out of spec..."
                                                                    className={fieldClass(
                                                                        `param:${param.client_id}:reaction_plan`,
                                                                        "w-full h-8 rounded-md border bg-background px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-85 disabled:bg-muted/35"
                                                                    )}
                                                                />
                                                            </div>

                                                            {!readOnly && (
                                                                <div className="sm:col-span-2 lg:col-span-4 xl:col-span-2 flex items-center justify-end gap-1">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onDuplicateParameter(section.client_id, pIdx)}
                                                                        title="Duplicate characteristic"
                                                                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted cursor-pointer"
                                                                    >
                                                                        <Copy className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={pIdx === 0 || isCheckFilterActive}
                                                                        onClick={() => onMoveParameter(section.client_id, pIdx, -1)}
                                                                        title={isCheckFilterActive ? "Clear characteristic filter to reorder lines" : "Move line up"}
                                                                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                                                                    >
                                                                        <ArrowUp className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={pIdx === section.parameters.length - 1 || isCheckFilterActive}
                                                                        onClick={() => onMoveParameter(section.client_id, pIdx, 1)}
                                                                        title={isCheckFilterActive ? "Clear characteristic filter to reorder lines" : "Move line down"}
                                                                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                                                                    >
                                                                        <ArrowDown className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onRemoveParameter(section.client_id, param.client_id)}
                                                                        title="Remove characteristic"
                                                                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background text-muted-foreground hover:text-destructive hover:border-destructive/40 cursor-pointer"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </motion.div>
                                                );
                                            })}
                                        </AnimatePresence>
                                    </div>

                                    {!readOnly && (
                                        <div className="border-t bg-muted/20 px-3.5 py-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (isCheckFilterActive) {
                                                        setCheckSearch("");
                                                        setCriticalOnly(false);
                                                    }
                                                    onAddParameter(section.client_id);
                                                }}
                                                className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                            >
                                                <Plus className="h-3.5 w-3.5" /> Add Characteristic
                                            </button>
                                        </div>
                                    )}
                                    </motion.div>
                                    )}
                                    </AnimatePresence>
                                </motion.div>
                                );
                            })}
                        </AnimatePresence>
                    </div>
                    );
                })()}
            </section>

            {/* 6. Sampling Plan */}
            <section className="rounded-xl border bg-card p-5 shadow-2xs space-y-4">
                <div>
                    <h2 className="text-sm font-bold">6. Sampling Plan</h2>
                    {isFixed ? (
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Initial and in-process checks inspect a fixed number of pieces with zero defects allowed. Any defect stops the line until corrected and re-checked.
                        </p>
                    ) : (
                        <p className="text-xs text-muted-foreground mt-0.5">
                            ISO 2859-1 single sampling, normal inspection (Tables 1 &amp; 2-A). Set inspection level and AQLs once per template; the form prints a lookup table for any lot size.
                        </p>
                    )}
                </div>

                {isFixed ? (
                    <div className="max-w-xs space-y-1.5">
                        <label htmlFor="qa-sampling-fixed" className="text-xs font-semibold text-muted-foreground">
                            Pieces per check <span className="text-destructive">*</span>
                        </label>
                        <input
                            id="qa-sampling-fixed"
                            type="number"
                            min={1}
                            inputMode="numeric"
                            disabled={readOnly}
                            value={fixedPiecesInput !== null ? fixedPiecesInput : String(form.sampling.fixed_sample_size)}
                            onFocus={(e) => {
                                setFixedPiecesInput(
                                    form.sampling.fixed_sample_size === 0 ? "" : String(form.sampling.fixed_sample_size)
                                );
                                e.target.select();
                            }}
                            onClick={(e) => e.currentTarget.select()}
                            onChange={(e) => {
                                setFixedPiecesInput(e.target.value);
                                const parsed = Math.floor(Number(e.target.value));
                                if (e.target.value !== "" && Number.isFinite(parsed) && parsed >= 1) {
                                    onUpdateSampling({ fixed_sample_size: parsed });
                                }
                            }}
                            onBlur={() => {
                                const parsed = Math.floor(Number(fixedPiecesInput ?? form.sampling.fixed_sample_size));
                                const safeVal = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
                                onUpdateSampling({ fixed_sample_size: safeVal });
                                setFixedPiecesInput(null);
                            }}
                            className="w-full h-9 rounded-lg border bg-background px-3 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-85 disabled:bg-muted/35"
                        />
                        <p className="text-[11px] text-muted-foreground">
                            Common choices: 3 to 5 pieces for initial inspection, 5 pieces per hourly or per-shift check.
                        </p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-muted-foreground">Inspection Level</label>
                                <SearchableCombobox
                                    value={form.sampling.sampling_level}
                                    options={SAMPLING_LEVEL_OPTIONS}
                                    disabled={readOnly}
                                    contentClassName="w-60"
                                    onChange={(val) => onUpdateSampling({ sampling_level: val as SamplingLevel })}
                                />
                            </div>
                            {DEFECT_CLASSES.map((cls) => (
                                <div key={cls} className="space-y-1">
                                    <label className="text-xs font-semibold text-muted-foreground">{cls} AQL</label>
                                    <SearchableCombobox
                                        value={getClassAqlValue(form.sampling, cls)}
                                        options={aqlOptionsFor(cls)}
                                        disabled={readOnly}
                                        contentClassName="w-48"
                                        onChange={(val) => {
                                            if (cls === "Critical") onUpdateSampling({ aql_critical: val });
                                            else if (cls === "Major") onUpdateSampling({ aql_major: val });
                                            else onUpdateSampling({ aql_minor: val });
                                        }}
                                    />
                                </div>
                            ))}
                        </div>

                        {/* Interactive Lot Size Calculator */}
                        <div className="rounded-xl border bg-muted/20 p-4 space-y-3">
                            <div className="text-xs font-bold">Try a Lot Size</div>
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start">
                                <div className="space-y-1">
                                    <label htmlFor="qa-sampling-lot" className="text-[11px] font-semibold text-muted-foreground">
                                        Lot Size (units)
                                    </label>
                                    <input
                                        id="qa-sampling-lot"
                                        type="number"
                                        min={2}
                                        inputMode="numeric"
                                        value={lotPreviewInput !== null ? lotPreviewInput : String(previewLotSize)}
                                        onFocus={(e) => {
                                            setLotPreviewInput(previewLotSize === 0 ? "" : String(previewLotSize));
                                            e.target.select();
                                        }}
                                        onClick={(e) => e.currentTarget.select()}
                                        onChange={(e) => {
                                            setLotPreviewInput(e.target.value);
                                            const parsed = Math.floor(Number(e.target.value));
                                            if (e.target.value !== "" && Number.isFinite(parsed) && parsed >= 2) {
                                                onPreviewLotSizeChange(parsed);
                                            }
                                        }}
                                        onBlur={() => {
                                            const parsed = Math.floor(Number(lotPreviewInput ?? previewLotSize));
                                            onPreviewLotSizeChange(Number.isFinite(parsed) && parsed >= 2 ? parsed : 2);
                                            setLotPreviewInput(null);
                                        }}
                                        className="w-full h-9 rounded-lg border bg-background px-3 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30"
                                    />
                                </div>

                                <div className="md:col-span-3 overflow-x-auto rounded-lg border bg-background">
                                    <table className="w-full text-xs border-collapse">
                                        <thead>
                                            <tr className="border-b bg-muted/30 text-muted-foreground font-semibold">
                                                <th className="px-3 py-2 text-left">Class</th>
                                                <th className="px-3 py-2 text-right">AQL</th>
                                                <th className="px-3 py-2 text-right">Code</th>
                                                <th className="px-3 py-2 text-right">Sample (n)</th>
                                                <th className="px-3 py-2 text-right">Accept (Ac)</th>
                                                <th className="px-3 py-2 text-right">Reject (Re)</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y tabular-nums">
                                            {DEFECT_CLASSES.map((cls) => {
                                                const p = calculateSamplingPlan(
                                                    form.sampling,
                                                    cls,
                                                    previewLotSize,
                                                    form.inspection_type
                                                );
                                                return (
                                                    <tr key={cls}>
                                                        <td className="px-3 py-2 font-semibold">{cls}</td>
                                                        <td className="px-3 py-2 text-right">{p.aqlLabel}</td>
                                                        <td className="px-3 py-2 text-right">{p.codeLetter}</td>
                                                        <td className="px-3 py-2 text-right font-semibold">
                                                            {formatCount(p.sampleSize)}
                                                            {p.isFullLot ? " (100%)" : ""}
                                                        </td>
                                                        <td className="px-3 py-2 text-right">{p.ac}</td>
                                                        <td className="px-3 py-2 text-right">{p.re}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>

                        {/* Full Printed Lookup Table */}
                        <div className="space-y-1.5">
                            <h3 className="text-xs font-bold">Lookup Table Printed on the Form</h3>
                            <div className="overflow-x-auto rounded-lg border">
                                <table className="w-full text-xs border-collapse tabular-nums">
                                    <thead>
                                        <tr className="border-b bg-muted/30 text-muted-foreground font-semibold">
                                            <th className="px-3 py-2 text-left" rowSpan={2}>
                                                Lot Size
                                            </th>
                                            <th className="px-3 py-2 text-center" rowSpan={2}>
                                                Code
                                            </th>
                                            {DEFECT_CLASSES.map((cls) => {
                                                const aql = getClassAqlValue(form.sampling, cls);
                                                return (
                                                    <th key={cls} colSpan={2} className="border-l px-3 py-1.5 text-center">
                                                        {cls} · {aql === "100" ? "100 %" : `AQL ${aql} %`}
                                                    </th>
                                                );
                                            })}
                                        </tr>
                                        <tr className="border-b bg-muted/20 text-[11px] text-muted-foreground font-semibold">
                                            {DEFECT_CLASSES.map((cls) => (
                                                <React.Fragment key={cls}>
                                                    <th className="border-l px-3 py-1.5 text-right">n</th>
                                                    <th className="px-3 py-1.5 text-right">Ac / Re</th>
                                                </React.Fragment>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {lookupRows.map((row) => (
                                            <tr
                                                key={row.index}
                                                className={row.isHighlighted ? "bg-primary/10 font-bold" : "hover:bg-muted/20"}
                                            >
                                                <td className="px-3 py-1.5 text-left whitespace-nowrap">{row.lotRangeLabel}</td>
                                                <td className="px-3 py-1.5 text-center">{row.codeLetter}</td>
                                                {DEFECT_CLASSES.map((cls) => {
                                                    const p = row.plans[cls];
                                                    return (
                                                        <React.Fragment key={cls}>
                                                            <td className="border-l px-3 py-1.5 text-right">
                                                                {p.isFullLot ? "All" : formatCount(p.sampleSize)}
                                                            </td>
                                                            <td className="px-3 py-1.5 text-right">
                                                                {p.ac} / {p.re}
                                                            </td>
                                                        </React.Fragment>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}
            </section>

            {/* 7. Compliance Coverage Scorecard */}
            <section id="qa-section-compliance" className="rounded-xl border bg-card p-5 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <div>
                        <h2 className="text-sm font-bold flex items-center gap-1.5">
                            <ShieldCheck className="h-4 w-4 text-primary" />
                            7. Compliance Coverage
                        </h2>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Checks that this template captures the records each selected standard expects.
                        </p>
                    </div>
                    <div className="flex items-baseline gap-2.5">
                        <span
                            className={`text-4xl font-extrabold tabular-nums leading-none ${
                                compliance.percent >= 100
                                    ? "text-emerald-700 dark:text-emerald-300"
                                    : compliance.percent >= 80
                                      ? "text-amber-600 dark:text-amber-400"
                                      : "text-red-600 dark:text-red-400"
                            }`}
                        >
                            {compliance.percent}%
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                            {compliance.met} of {compliance.total} clause checks met
                        </span>
                    </div>
                </div>

                {/* Per-standard progress bars */}
                <div className="space-y-2 max-w-xl">
                    {compliance.byStandard.map((std) => (
                        <div key={std.standard_code} className="grid grid-cols-[130px_1fr_42px] items-center gap-3 text-xs">
                            <span className="font-medium truncate">{std.standard_name}</span>
                            <div className="h-2 overflow-hidden rounded-full border bg-muted">
                                <div
                                    className={`h-full transition-all duration-300 ${
                                        std.percent >= 100
                                            ? "bg-emerald-600 dark:bg-emerald-400"
                                            : std.percent >= 80
                                              ? "bg-amber-500"
                                              : "bg-red-600 dark:bg-red-500"
                                    }`}
                                    style={{ width: `${std.percent}%` }}
                                />
                            </div>
                            <span className="text-right font-semibold tabular-nums">
                                {std.met}/{std.total}
                            </span>
                        </div>
                    ))}
                </div>

                {/* Clause breakdown */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
                    {compliance.byStandard.map((std) => (
                        <div key={std.standard_code} className="space-y-2">
                            <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                                {std.standard_name}
                            </h3>
                            <ul className="divide-y border-t">
                                {std.clauses.map((clause) => (
                                    <li key={clause.key} className="flex items-start gap-2 py-2 text-xs">
                                        <span
                                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                                                clause.met
                                                    ? "border-foreground bg-foreground text-background"
                                                    : "border-destructive text-destructive"
                                            }`}
                                        >
                                            {clause.met ? <Check className="h-3 w-3" /> : ""}
                                        </span>
                                        <div className={`flex-1 leading-snug ${clause.met ? "text-muted-foreground" : "text-foreground"}`}>
                                            <span className="font-bold mr-1 tabular-nums">{clause.clause}</span>
                                            {clause.text}
                                        </div>
                                        {!clause.met && !readOnly && (
                                            <button
                                                type="button"
                                                onClick={() => onFixClause(clause)}
                                                className="shrink-0 rounded border border-destructive/50 px-2 py-0.5 text-[11px] font-semibold text-destructive hover:bg-destructive/10 transition cursor-pointer"
                                            >
                                                Go to
                                            </button>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>
            </section>
        </motion.div>
    );
};
