"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertCircle,
    AlertTriangle,
    Archive,
    ArrowLeft,
    ArrowUp,
    CalendarClock,
    Copy,
    Eye,
    FilePlus2,
    History,
    Loader2,
    Lock,
    Pencil,
    RotateCcw,
    Save,
    Undo2,
    Wrench,
    X,
} from "lucide-react";
import { toast } from "sonner";
import { ClauseEvaluation, evaluateCompliance } from "../shared/compliance";
import {
    computeTemplateLifecycle,
    getCoverageBadgeClass,
    getMinEffectiveDate,
    isFutureEffectiveDate,
} from "../shared/template-helpers";
import {
    ProductOption,
    ProductTypeOption,
    QAActiveScopeSummary,
    QAInspectionTypeOption,
    QAParameterDraft,
    QARecordFields,
    QARevisionRecord,
    QASectionDraft,
    QAStandardOption,
    QATemplateAggregate,
    QATemplateFormState,
    QATemplateSavePayload,
    StandardCode,
    UnitOption,
} from "../shared/types";
import { BuilderTab } from "./components/BuilderTab";
import { EditorArchiveModal } from "./components/EditorArchiveModal";
import { PreviewFormTab } from "./components/PreviewFormTab";
import { RevisionHistoryDrawer } from "./components/RevisionHistoryDrawer";
import { StarterChecklistModal } from "./components/StarterChecklistModal";
import { UnsavedChangesModal } from "./components/UnsavedChangesModal";
import {
    archiveQATemplateFromEditor,
    createQATemplate,
    fetchCreationBootstrap,
    restoreQATemplateFromEditor,
    RevisionConflictError,
    updateQATemplate,
} from "./services/qa-template-creation-api";
import {
    buildStarterChecklist,
    createCcpParameter,
    createClientId,
} from "./utils/starter-checklists";
import { snapshotToFormState } from "./utils/revision-diff";

const LIST_ROUTE = "/mm/shop-floor-and-quality/qa-template/qa-template-list";
const CREATION_ROUTE = "/mm/shop-floor-and-quality/qa-template/qa-template-creation";

function buildBlankForm(defaultTypes: QAInspectionTypeOption[]): QATemplateFormState {
    const defaultType = defaultTypes.find((t) => t.type_code === "fqc") || defaultTypes[0];
    return {
        template_id: null,
        document_no: null,
        revision: "1",
        current_revision_id: null,
        is_active: true,
        inspection_category: defaultType?.category_code || "production",
        inspection_type: defaultType?.type_code || "fqc",
        template_name: "",
        description: "",
        effective_date: "",
        product_type_id: null,
        product_id: null,
        drawing_ref: "",
        control_plan_ref: "",
        retention_period: "",
        standards: ["9001"],
        sampling: {
            sampling_mode: defaultType?.default_sampling_mode || "iso_2859_1",
            sampling_level: "II",
            fixed_sample_size: 5,
            aql_critical: "100",
            aql_major: "1.0",
            aql_minor: "2.5",
        },
        record_fields: {
            rec_lot: true,
            rec_qty: true,
            rec_source_ref: false,
            rec_gauge: false,
            rec_inspector: true,
            rec_approver: false,
            rec_disposition: true,
            rec_ncr: false,
            rec_car: false,
            rec_special_char: true,
        },
        sections: [],
        change_summary: "",
    };
}

function formStateFromAggregate(agg: QATemplateAggregate): QATemplateFormState {
    const filteredStandards = agg.standards.filter((s) => s !== "16949");
    return {
        template_id: agg.template_id,
        document_no: agg.document_no,
        revision: agg.revision || "1",
        current_revision_id: agg.current_revision_id,
        is_active: agg.is_active,
        inspection_category: agg.inspection_category,
        inspection_type: agg.inspection_type,
        template_name: agg.template_name || "",
        description: agg.description || "",
        effective_date: agg.effective_date || "",
        product_type_id: agg.product_type_id,
        product_id: agg.product_id,
        drawing_ref: agg.drawing_ref || "",
        control_plan_ref: agg.control_plan_ref || "",
        retention_period: agg.retention_period || "",
        standards: filteredStandards.length > 0 ? filteredStandards : ["9001"],
        sampling: { ...agg.sampling },
        record_fields: { ...agg.record_fields },
        sections: agg.sections.map((s) => ({
            client_id: createClientId(),
            section_id: s.section_id > 0 ? s.section_id : undefined,
            section_title: s.section_title,
            parameters: s.parameters.map((p) => ({
                client_id: createClientId(),
                parameter_id: p.parameter_id,
                test_name: p.test_name,
                specification: p.specification,
                measurement_method: p.measurement_method,
                defect_class: p.defect_class,
                check_kind: p.check_kind,
                special_characteristic: p.special_characteristic,
                control_tag: p.control_tag,
                reaction_plan: p.reaction_plan,
                min_value: p.min_value !== null && p.min_value !== undefined ? String(p.min_value) : "",
                max_value: p.max_value !== null && p.max_value !== undefined ? String(p.max_value) : "",
                uom_id: p.uom_id,
            })),
        })),
        change_summary: "",
    };
}

function formStateFromDuplicateSource(source: QATemplateAggregate): QATemplateFormState {
    const base = formStateFromAggregate(source);
    return {
        ...base,
        template_id: null,
        document_no: null,
        revision: "1",
        current_revision_id: null,
        is_active: true,
        template_name: `${base.template_name || "Untitled template"} (copy)`,
        effective_date: "",
        sections: base.sections.map((s) => ({
            client_id: createClientId(),
            section_id: undefined,
            section_title: s.section_title,
            parameters: s.parameters.map((p) => ({
                ...p,
                client_id: createClientId(),
                parameter_id: undefined,
            })),
        })),
        change_summary: "",
    };
}

interface QATemplateCreationModuleProps {
    initialTemplateId: number | null;
    initialEditMode?: boolean;
    initialDuplicateFromId?: number | null;
}

export default function QATemplateCreationModule({
    initialTemplateId,
    initialEditMode = false,
    initialDuplicateFromId = null,
}: QATemplateCreationModuleProps) {
    const router = useRouter();

    const [activeTemplateId, setActiveTemplateId] = useState<number | null>(initialTemplateId);
    const [duplicateFromId, setDuplicateFromId] = useState<number | null>(
        initialTemplateId === null ? initialDuplicateFromId : null
    );
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [inspectionTypes, setInspectionTypes] = useState<QAInspectionTypeOption[]>([]);
    const [standardsCatalog, setStandardsCatalog] = useState<QAStandardOption[]>([]);
    const [productTypes, setProductTypes] = useState<ProductTypeOption[]>([]);
    const [products, setProducts] = useState<ProductOption[]>([]);
    const [units, setUnits] = useState<UnitOption[]>([]);
    const [activeScopes, setActiveScopes] = useState<QAActiveScopeSummary[]>([]);
    const [revisions, setRevisions] = useState<QARevisionRecord[]>([]);
    const [timeZone, setTimeZone] = useState<string | null>(null);

    const [form, setForm] = useState<QATemplateFormState>(() => buildBlankForm([]));
    const [savedMeta, setSavedMeta] = useState<{
        product_type_id: number | null;
        effective_date: string | null;
    } | null>(null);
    const [isEditing, setIsEditing] = useState<boolean>(initialTemplateId === null);
    const [dirty, setDirty] = useState(false);
    const [undoStack, setUndoStack] = useState<QATemplateFormState[]>([]);
    const [saving, setSaving] = useState(false);
    const [restoring, setRestoring] = useState(false);
    const [archiving, setArchiving] = useState(false);
    const [archiveModalOpen, setArchiveModalOpen] = useState(false);

    const topAnchorRef = useRef<HTMLDivElement | null>(null);
    const formRef = useRef<QATemplateFormState>(form);
    const savedFormRef = useRef<QATemplateFormState | null>(null);
    const skipNextBootstrapRef = useRef<number | null>(null);
    const loadSeqRef = useRef<number>(0);
    const prevInitialIdRef = useRef<number | null>(initialTemplateId);
    const prevDuplicateFromRef = useRef<number | null>(initialDuplicateFromId);
    const autoEditTargetRef = useRef<{ templateId: number | null; mode: boolean }>({
        templateId: initialTemplateId,
        mode: Boolean(initialEditMode && initialTemplateId !== null),
    });

    const [activeTab, setActiveTab] = useState<"build" | "preview">("build");
    const [previewLotSize, setPreviewLotSize] = useState(500);
    const [invalidKeys, setInvalidKeys] = useState<Set<string>>(new Set());
    const [highlightedKeys, setHighlightedKeys] = useState<Set<string>>(new Set());
    const [conflictMessage, setConflictMessage] = useState<string | null>(null);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [starterModalOpen, setStarterModalOpen] = useState(false);
    const [showBackToTop, setShowBackToTop] = useState(false);

    const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

    const loadBootstrap = useCallback(
        async (tplId: number | null, autoEdit = false, dupFromId: number | null = null) => {
            const seq = ++loadSeqRef.current;
            setLoading(true);
            setLoadError(null);
            setConflictMessage(null);
            try {
                const data = await fetchCreationBootstrap(tplId, tplId === null ? dupFromId : null);
                if (seq !== loadSeqRef.current) return;
                setInspectionTypes(data.inspection_types || []);
                setStandardsCatalog(data.standards || []);
                setProductTypes(data.product_types || []);
                setProducts(data.products || []);
                setUnits(data.units || []);
                setActiveScopes(data.active_scopes || []);
                setTimeZone(data.timeZone || null);

                if (data.template) {
                    const loadedForm = formStateFromAggregate(data.template);
                    savedFormRef.current = structuredClone(loadedForm);
                    setSavedMeta({
                        product_type_id: loadedForm.product_type_id,
                        effective_date: loadedForm.effective_date || null,
                    });
                    formRef.current = loadedForm;
                    setForm(loadedForm);
                    setRevisions(data.template.revisions || []);
                    setIsEditing(Boolean(autoEdit && loadedForm.is_active));
                    setDirty(false);
                } else if (data.duplicate_source) {
                    const draft = formStateFromDuplicateSource(data.duplicate_source);
                    savedFormRef.current = null;
                    setSavedMeta(null);
                    formRef.current = draft;
                    setForm(draft);
                    setRevisions([]);
                    setIsEditing(true);
                    setDirty(true);
                    toast.info(
                        `Duplicated ${data.duplicate_source.document_no || "template"} into a new draft. Choose a non-conflicting scope and effective date before saving.`
                    );
                } else {
                    const blank = buildBlankForm(data.inspection_types || []);
                    savedFormRef.current = null;
                    setSavedMeta(null);
                    formRef.current = blank;
                    setForm(blank);
                    setRevisions([]);
                    setIsEditing(true);
                    setDirty(false);
                }
                setUndoStack([]);
                setInvalidKeys(new Set());
                setHighlightedKeys(new Set());
            } catch (err) {
                if (seq !== loadSeqRef.current) return;
                const msg = err instanceof Error ? err.message : "Failed to load QA template editor.";
                setLoadError(msg);
                toast.error(msg);
            } finally {
                if (seq === loadSeqRef.current) {
                    setLoading(false);
                }
            }
        },
        []
    );

    useEffect(() => {
        if (prevInitialIdRef.current !== initialTemplateId || prevDuplicateFromRef.current !== initialDuplicateFromId) {
            prevInitialIdRef.current = initialTemplateId;
            prevDuplicateFromRef.current = initialDuplicateFromId;
            autoEditTargetRef.current = {
                templateId: initialTemplateId,
                mode: Boolean(initialEditMode && initialTemplateId !== null),
            };
            setActiveTemplateId(initialTemplateId);
            setDuplicateFromId(initialTemplateId === null ? initialDuplicateFromId : null);
        }
    }, [initialTemplateId, initialEditMode, initialDuplicateFromId]);

    useEffect(() => {
        if (skipNextBootstrapRef.current !== null && skipNextBootstrapRef.current === activeTemplateId) {
            skipNextBootstrapRef.current = null;
            return;
        }
        const shouldAutoEdit =
            autoEditTargetRef.current.mode &&
            activeTemplateId !== null &&
            autoEditTargetRef.current.templateId === activeTemplateId;
        loadBootstrap(activeTemplateId, shouldAutoEdit, duplicateFromId);
    }, [activeTemplateId, duplicateFromId, loadBootstrap]);

    useEffect(() => {
        const handler = (e: BeforeUnloadEvent) => {
            if (dirty) {
                e.preventDefault();
                e.returnValue = "";
            }
        };
        window.addEventListener("beforeunload", handler);
        return () => window.removeEventListener("beforeunload", handler);
    }, [dirty]);

    useEffect(() => {
        if (loading) return;
        const scrollParent = topAnchorRef.current?.closest("main") as HTMLElement | null;
        const handleScroll = () => {
            const top = scrollParent ? scrollParent.scrollTop : window.scrollY;
            setShowBackToTop(top > 280);
        };
        handleScroll();
        if (scrollParent) {
            scrollParent.addEventListener("scroll", handleScroll, { passive: true });
            return () => scrollParent.removeEventListener("scroll", handleScroll);
        }
        window.addEventListener("scroll", handleScroll, { passive: true });
        return () => window.removeEventListener("scroll", handleScroll);
    }, [loading]);

    const scrollToTop = useCallback(() => {
        const scrollParent = topAnchorRef.current?.closest("main") as HTMLElement | null;
        if (scrollParent) {
            scrollParent.scrollTo({ top: 0, behavior: "smooth" });
        } else {
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    }, []);

    const standardNameMap = useMemo(() => {
        const map: Record<string, string> = {};
        for (const s of standardsCatalog) {
            map[s.standard_code] = s.standard_name;
        }
        return map;
    }, [standardsCatalog]);

    const compliance = useMemo(() => {
        const flatParams = form.sections.flatMap((s) =>
            s.parameters.map((p) => ({
                id: p.client_id,
                specification: p.specification,
                measurement_method: p.measurement_method,
                defect_class: p.defect_class,
                special_characteristic: p.special_characteristic,
                control_tag: p.control_tag,
                reaction_plan: p.reaction_plan,
            }))
        );
        return evaluateCompliance(
            {
                template_name: form.template_name,
                effective_date: form.effective_date || null,
                retention_period: form.retention_period || null,
                control_plan_ref: form.control_plan_ref || null,
                standards: form.standards,
                record_fields: form.record_fields,
                parameters: flatParams,
            },
            standardNameMap
        );
    }, [form, standardNameMap]);

    const pushUndo = useCallback((current: QATemplateFormState) => {
        setUndoStack((prev) => [...prev.slice(-39), structuredClone(current)]);
    }, []);

    const mutateForm = useCallback(
        (updater: (prev: QATemplateFormState) => QATemplateFormState, recordUndo = false) => {
            if (recordUndo) {
                pushUndo(formRef.current);
            }
            setForm((prev) => {
                const next = updater(prev);
                formRef.current = next;
                return next;
            });
            setDirty(true);
        },
        [pushUndo]
    );

    const handleUndo = useCallback(() => {
        if (undoStack.length === 0) return;
        const last = undoStack[undoStack.length - 1];
        const nextStack = undoStack.slice(0, -1);
        formRef.current = last;
        setForm(last);
        setUndoStack(nextStack);
        const matchesSaved =
            savedFormRef.current !== null &&
            JSON.stringify(last) === JSON.stringify(savedFormRef.current);
        setDirty(!matchesSaved);
        toast.info("Undid last change.");
    }, [undoStack]);

    const clearFieldFlag = (key: string) => {
        setInvalidKeys((prev) => {
            if (!prev.has(key)) return prev;
            const next = new Set(prev);
            next.delete(key);
            return next;
        });
        setHighlightedKeys((prev) => {
            if (!prev.has(key)) return prev;
            const next = new Set(prev);
            next.delete(key);
            return next;
        });
    };

    const handleToggleStandard = (code: StandardCode) => {
        if (!isEditing) return;
        const currentlySelected = form.standards.includes(code);
        if (currentlySelected) {
            if (form.standards.length <= 1) {
                toast.error("Keep at least one compliance standard selected.");
                return;
            }
            mutateForm((prev) => ({ ...prev, standards: prev.standards.filter((s) => s !== code) }), true);
        } else {
            mutateForm((prev) => {
                const next = [...prev.standards, code];
                const order = standardsCatalog.map((s) => s.standard_code);
                next.sort((a, b) => order.indexOf(a) - order.indexOf(b));
                return { ...prev, standards: next };
            }, true);
        }
    };

    const handleSelectInspectionType = (typeOpt: QAInspectionTypeOption) => {
        if (!isEditing || form.template_id !== null || typeOpt.type_code === form.inspection_type) return;
        mutateForm(
            (prev) => ({
                ...prev,
                inspection_category: typeOpt.category_code,
                inspection_type: typeOpt.type_code,
                sampling: {
                    ...prev.sampling,
                    sampling_mode: typeOpt.default_sampling_mode,
                },
            }),
            true
        );
    };

    const applyStarterChecklist = (mode: "replace" | "append") => {
        if (!isEditing) return;
        const starter = buildStarterChecklist(form.inspection_type);
        mutateForm(
            (prev) => ({
                ...prev,
                sections: mode === "append" ? [...prev.sections, ...starter] : starter,
            }),
            true
        );
        setStarterModalOpen(false);
        toast.success(
            mode === "append"
                ? "Starter checklist appended. You can undo or edit any line."
                : "Starter checklist loaded. You can undo or edit any line."
        );
    };

    const handleLoadStarterChecklist = () => {
        if (!isEditing) return;
        if (form.sections.length > 0) {
            setStarterModalOpen(true);
            return;
        }
        applyStarterChecklist("replace");
    };

    const handleUpdateHeader = <K extends keyof QATemplateFormState>(field: K, value: QATemplateFormState[K]) => {
        if (!isEditing) return;
        clearFieldFlag(`header:${String(field)}`);
        mutateForm((prev) => ({ ...prev, [field]: value }));
    };

    const handleToggleRecordField = (field: keyof QARecordFields, checked: boolean) => {
        if (!isEditing) return;
        clearFieldFlag(`rec:${field}`);
        mutateForm(
            (prev) => ({
                ...prev,
                record_fields: { ...prev.record_fields, [field]: checked },
            }),
            true
        );
    };

    const handleAddSection = () => {
        if (!isEditing) return;
        const newSection: QASectionDraft = {
            client_id: createClientId(),
            section_title: "",
            parameters: [
                {
                    client_id: createClientId(),
                    test_name: "",
                    specification: "",
                    measurement_method: "",
                    defect_class: "Major",
                    check_kind: "Measured",
                    special_characteristic: "",
                    control_tag: "",
                    reaction_plan: "",
                    min_value: "",
                    max_value: "",
                    uom_id: null,
                },
            ],
        };
        mutateForm((prev) => ({ ...prev, sections: [...prev.sections, newSection] }), true);
    };

    const handleRenameSection = (sectionClientId: string, title: string) => {
        if (!isEditing) return;
        clearFieldFlag(`sec:${sectionClientId}`);
        mutateForm((prev) => ({
            ...prev,
            sections: prev.sections.map((s) => (s.client_id === sectionClientId ? { ...s, section_title: title } : s)),
        }));
    };

    const handleMoveSection = (index: number, direction: -1 | 1) => {
        if (!isEditing) return;
        const target = index + direction;
        if (target < 0 || target >= form.sections.length) return;
        mutateForm((prev) => {
            const next = [...prev.sections];
            [next[index], next[target]] = [next[target], next[index]];
            return { ...prev, sections: next };
        }, true);
    };

    const handleRemoveSection = (sectionClientId: string) => {
        if (!isEditing) return;
        clearFieldFlag(`sec:${sectionClientId}`);
        mutateForm(
            (prev) => ({
                ...prev,
                sections: prev.sections.filter((s) => s.client_id !== sectionClientId),
            }),
            true
        );
        toast.info("Section removed (click Undo to restore).");
    };

    const handleAddParameter = (sectionClientId: string) => {
        if (!isEditing) return;
        clearFieldFlag(`sec:${sectionClientId}`);
        const newParam: QAParameterDraft = {
            client_id: createClientId(),
            test_name: "",
            specification: "",
            measurement_method: "",
            defect_class: "Major",
            check_kind: "Measured",
            special_characteristic: "",
            control_tag: "",
            reaction_plan: "",
            min_value: "",
            max_value: "",
            uom_id: null,
        };
        mutateForm(
            (prev) => ({
                ...prev,
                sections: prev.sections.map((s) =>
                    s.client_id === sectionClientId ? { ...s, parameters: [...s.parameters, newParam] } : s
                ),
            }),
            true
        );
    };

    const handleDuplicateParameter = (sectionClientId: string, paramIndex: number) => {
        if (!isEditing) return;
        mutateForm(
            (prev) => ({
                ...prev,
                sections: prev.sections.map((s) => {
                    if (s.client_id !== sectionClientId) return s;
                    const source = s.parameters[paramIndex];
                    if (!source) return s;
                    const clone: QAParameterDraft = {
                        ...source,
                        client_id: createClientId(),
                        parameter_id: undefined,
                    };
                    const nextParams = [...s.parameters];
                    nextParams.splice(paramIndex + 1, 0, clone);
                    return { ...s, parameters: nextParams };
                }),
            }),
            true
        );
        toast.info("Characteristic duplicated.");
    };

    const handleUpdateParameter = <K extends keyof QAParameterDraft>(
        sectionClientId: string,
        paramClientId: string,
        field: K,
        value: QAParameterDraft[K]
    ) => {
        if (!isEditing) return;
        clearFieldFlag(`param:${paramClientId}:${String(field)}`);
        mutateForm((prev) => ({
            ...prev,
            sections: prev.sections.map((s) =>
                s.client_id === sectionClientId
                    ? {
                          ...s,
                          parameters: s.parameters.map((p) => {
                              if (p.client_id !== paramClientId) return p;
                              const next = { ...p, [field]: value };
                              if (field === "check_kind" && value === "Attribute") {
                                  next.min_value = "";
                                  next.max_value = "";
                                  next.uom_id = null;
                              }
                              return next;
                          }),
                      }
                    : s
            ),
        }));
    };

    const handleMoveParameter = (sectionClientId: string, paramIndex: number, direction: -1 | 1) => {
        if (!isEditing) return;
        mutateForm((prev) => ({
            ...prev,
            sections: prev.sections.map((s) => {
                if (s.client_id !== sectionClientId) return s;
                const target = paramIndex + direction;
                if (target < 0 || target >= s.parameters.length) return s;
                const next = [...s.parameters];
                [next[paramIndex], next[target]] = [next[target], next[paramIndex]];
                return { ...s, parameters: next };
            }),
        }), true);
    };

    const handleRemoveParameter = (sectionClientId: string, paramClientId: string) => {
        if (!isEditing) return;
        mutateForm(
            (prev) => ({
                ...prev,
                sections: prev.sections.map((s) =>
                    s.client_id === sectionClientId
                        ? { ...s, parameters: s.parameters.filter((p) => p.client_id !== paramClientId) }
                        : s
                ),
            }),
            true
        );
        toast.info("Characteristic removed (click Undo to restore).");
    };

    const handleUpdateSampling = (patch: Partial<QATemplateFormState["sampling"]>) => {
        if (!isEditing) return;
        mutateForm((prev) => ({
            ...prev,
            sampling: { ...prev.sampling, ...patch },
        }));
    };

    const scrollToElement = (elementId: string) => {
        requestAnimationFrame(() => {
            const el = document.getElementById(elementId);
            if (el) {
                el.scrollIntoView({ behavior: "smooth", block: "center" });
                el.focus({ preventScroll: true });
            }
        });
    };

    const handleFixClause = (clause: ClauseEvaluation) => {
        setActiveTab("build");
        const action = clause.fixAction;
        if (!action) return;

        if (action.kind === "add_ccp") {
            const newCcp = createCcpParameter();
            mutateForm((prev) => {
                if (prev.sections.length === 0) {
                    return {
                        ...prev,
                        sections: [
                            {
                                client_id: createClientId(),
                                section_title: "Food Safety Controls",
                                parameters: [newCcp],
                            },
                        ],
                    };
                }
                const nextSecs = prev.sections.map((s, idx) =>
                    idx === 0 ? { ...s, parameters: [newCcp, ...s.parameters] } : s
                );
                return { ...prev, sections: nextSecs };
            }, true);
            setHighlightedKeys(new Set([`param-row:${newCcp.client_id}`]));
            scrollToElement(`qa-param-row-${newCcp.client_id}`);
            toast.info(`${clause.clause}: Added a CCP control point line. Customize it for your process.`);
            return;
        }

        if (action.kind === "header") {
            const key = `header:${action.field}`;
            setHighlightedKeys(new Set([key]));
            scrollToElement(`qa-field-${action.field}`);
            toast.info(`${clause.clause}: Complete the highlighted field.`);
            return;
        }

        if (action.kind === "record_fields" && action.fields.length > 0) {
            setHighlightedKeys(new Set(action.fields.map((f) => `rec:${f}`)));
            scrollToElement(`qa-rec-${action.fields[0]}`);
            toast.info(`${clause.clause}: Enable the highlighted record field${action.fields.length > 1 ? "s" : ""}.`);
            return;
        }

        if (action.kind === "param_field") {
            if (action.paramIds.length === 0) {
                toast.info(`${clause.clause}: Add at least one inspection characteristic first.`);
                return;
            }
            setHighlightedKeys(new Set(action.paramIds.map((pid) => `param:${pid}:${action.field}`)));
            scrollToElement(`qa-param-${action.paramIds[0]}-${action.field}`);
            toast.info(`${clause.clause}: Complete the highlighted characteristic field${action.paramIds.length > 1 ? "s" : ""}.`);
        }
    };

    const validateBeforeSave = (): { valid: boolean; firstElementId: string | null } => {
        const missing = new Set<string>();
        let firstElementId: string | null = null;
        const mark = (key: string, elementId: string) => {
            missing.add(key);
            if (!firstElementId) firstElementId = elementId;
        };

        if (!form.template_name.trim()) mark("header:template_name", "qa-field-template_name");
        if (!form.effective_date.trim()) mark("header:effective_date", "qa-field-effective_date");
        if (!form.product_type_id) mark("header:product_type_id", "qa-field-product_type_id");
        if (form.template_id !== null && !form.change_summary.trim()) {
            mark("header:change_summary", "qa-field-change_summary");
        }

        let totalParams = 0;
        let firstEmptySection: { sec: QASectionDraft; index: number } | null = null;
        for (let sIdx = 0; sIdx < form.sections.length; sIdx++) {
            const sec = form.sections[sIdx];
            if (!sec.section_title.trim()) {
                mark(`sec:${sec.client_id}`, `qa-sec-${sec.client_id}`);
            }
            if (sec.parameters.length === 0 && !firstEmptySection) {
                firstEmptySection = { sec, index: sIdx };
            }
            for (const p of sec.parameters) {
                totalParams++;
                if (!p.test_name.trim()) {
                    mark(`param:${p.client_id}:test_name`, `qa-param-${p.client_id}-test_name`);
                }
                if (!p.specification.trim()) {
                    mark(`param:${p.client_id}:specification`, `qa-param-${p.client_id}-specification`);
                }
                if (p.min_value.trim() !== "" && p.max_value.trim() !== "") {
                    const mn = Number(p.min_value);
                    const mx = Number(p.max_value);
                    if (Number.isFinite(mn) && Number.isFinite(mx) && mn > mx) {
                        toast.error(`Min value cannot exceed Max value for "${p.test_name || "characteristic"}".`);
                        return { valid: false, firstElementId: `qa-param-${p.client_id}-test_name` };
                    }
                }
            }
        }

        setInvalidKeys(missing);

        if (missing.size > 0) {
            setActiveTab("build");
            if (firstElementId) scrollToElement(firstElementId);
            toast.error(`Fill in all required fields marked * (${missing.size} missing).`);
            return { valid: false, firstElementId };
        }

        const effectiveFloor = getMinEffectiveDate(
            form.template_id !== null ? savedMeta?.effective_date ?? null : null,
            timeZone
        );
        if (form.effective_date.trim() < effectiveFloor) {
            setInvalidKeys(new Set(["header:effective_date"]));
            setActiveTab("build");
            scrollToElement("qa-field-effective_date");
            toast.error(
                form.template_id !== null && savedMeta?.effective_date && savedMeta.effective_date === effectiveFloor
                    ? `Effective date cannot be earlier than the previous revision's effective date (${effectiveFloor}).`
                    : `Effective date must be today (${effectiveFloor}) or later.`
            );
            return { valid: false, firstElementId: "qa-field-effective_date" };
        }

        if (conflictingTemplates.length > 0) {
            setInvalidKeys(new Set(["header:product_type_id"]));
            setActiveTab("build");
            scrollToElement("qa-field-product_type_id");
            const firstConflict = conflictingTemplates[0];
            toast.error(
                `An active template already covers this exact scope (${firstConflict.document_no || `Template #${firstConflict.template_id}`}). Choose a different scope or archive the existing template first.`
            );
            return { valid: false, firstElementId: "qa-field-product_type_id" };
        }

        if (firstEmptySection) {
            const secKey = `sec:${firstEmptySection.sec.client_id}`;
            const secElementId = `qa-sec-${firstEmptySection.sec.client_id}`;
            setInvalidKeys(new Set([secKey]));
            setActiveTab("build");
            scrollToElement(secElementId);
            toast.error(
                `Section "${firstEmptySection.sec.section_title.trim() || `#${firstEmptySection.index + 1}`}" has no characteristics. Add at least one characteristic or remove the empty section.`
            );
            return { valid: false, firstElementId: secElementId };
        }

        if (totalParams === 0) {
            setActiveTab("build");
            toast.error("Add at least one inspection section and characteristic before saving.");
            return { valid: false, firstElementId: null };
        }

        return { valid: true, firstElementId: null };
    };

    const buildSavePayload = (): QATemplateSavePayload => ({
        expectedRevision: form.template_id !== null ? form.revision : undefined,
        expectedRevisionId: form.template_id !== null ? form.current_revision_id : undefined,
        inspection_category: form.inspection_category,
        inspection_type: form.inspection_type,
        template_name: form.template_name.trim(),
        description: form.description.trim() || null,
        effective_date: form.effective_date.trim(),
        product_type_id: form.product_type_id as number,
        product_id: form.product_id,
        drawing_ref: form.drawing_ref.trim() || null,
        control_plan_ref: null,
        retention_period: form.retention_period.trim() || null,
        standards: form.standards.filter((s) => s !== "16949"),
        sampling: form.sampling,
        record_fields: form.record_fields,
        change_summary: form.change_summary.trim() || null,
        compliance_score: compliance.percent,
        sections: form.sections.map((s, sIdx) => ({
            section_id: s.section_id,
            section_title: s.section_title.trim(),
            sequence_order: sIdx + 1,
            parameters: s.parameters.map((p, pIdx) => ({
                parameter_id: p.parameter_id,
                test_name: p.test_name.trim(),
                specification: p.specification.trim(),
                measurement_method: p.measurement_method.trim() || null,
                defect_class: p.defect_class,
                check_kind: p.check_kind,
                special_characteristic: p.special_characteristic || null,
                control_tag: p.control_tag || null,
                reaction_plan: p.reaction_plan.trim() || null,
                min_value: p.min_value.trim() !== "" ? Number(p.min_value) : null,
                max_value: p.max_value.trim() !== "" ? Number(p.max_value) : null,
                uom_id: p.uom_id,
                sequence_order: pIdx + 1,
            })),
        })),
    });

    const handleSave = useCallback(async (): Promise<boolean> => {
        if (!isEditing) return true;

        if (form.template_id !== null && !dirty) {
            autoEditTargetRef.current = { templateId: form.template_id, mode: false };
            setIsEditing(false);
            setInvalidKeys(new Set());
            setHighlightedKeys(new Set());
            router.replace(`${CREATION_ROUTE}?templateId=${form.template_id}`);
            toast.info(`No changes detected — stayed on Rev ${form.revision}.`);
            return true;
        }

        const { valid } = validateBeforeSave();
        if (!valid) return false;

        setSaving(true);
        setConflictMessage(null);
        try {
            const payload = buildSavePayload();
            const result =
                form.template_id === null
                    ? await createQATemplate(payload)
                    : await updateQATemplate(form.template_id, payload);

            const savedState = formStateFromAggregate(result.template);
            savedFormRef.current = structuredClone(savedState);
            setSavedMeta({
                product_type_id: savedState.product_type_id,
                effective_date: savedState.effective_date || null,
            });
            formRef.current = savedState;
            autoEditTargetRef.current = { templateId: result.template.template_id, mode: false };
            setForm(savedState);
            setRevisions(result.template.revisions || []);
            setActiveScopes((prev) => {
                const entry: QAActiveScopeSummary = {
                    template_id: result.template.template_id,
                    document_no: result.template.document_no,
                    template_name: result.template.template_name,
                    revision: result.template.revision,
                    inspection_type: result.template.inspection_type,
                    product_type_id: result.template.product_type_id,
                    product_id: result.template.product_id,
                    effective_date: result.template.effective_date,
                };
                const filtered = prev.filter((s) => s.template_id !== entry.template_id);
                return result.template.is_active ? [...filtered, entry] : filtered;
            });
            setDirty(false);
            setUndoStack([]);
            setIsEditing(false);

            if (form.template_id === null) {
                prevInitialIdRef.current = result.template.template_id;
                skipNextBootstrapRef.current = result.template.template_id;
                setActiveTemplateId(result.template.template_id);
                router.replace(`${CREATION_ROUTE}?templateId=${result.template.template_id}`);
                toast.success(`Saved as ${result.template.document_no} Rev ${result.template.revision}.`);
            } else {
                router.replace(`${CREATION_ROUTE}?templateId=${result.template.template_id}`);
                if (result.unchanged) {
                    toast.info(`No changes detected — stayed on Rev ${result.template.revision}.`);
                } else {
                    toast.success(`Saved as ${result.template.document_no} Rev ${result.template.revision}.`);
                }
            }
            return true;
        } catch (err) {
            if (err instanceof RevisionConflictError) {
                setConflictMessage(err.message);
                toast.error(err.message);
                return false;
            }
            toast.error(err instanceof Error ? err.message : "Failed to save QA template.");
            return false;
        } finally {
            setSaving(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [form, isEditing, dirty, compliance.percent, router]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && isEditing) {
                e.preventDefault();
                handleSave();
            }
            if (
                (e.ctrlKey || e.metaKey) &&
                e.key.toLowerCase() === "z" &&
                isEditing &&
                !/INPUT|TEXTAREA|SELECT/.test((document.activeElement?.tagName || "").toUpperCase())
            ) {
                e.preventDefault();
                handleUndo();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isEditing, handleSave, handleUndo]);

    const guardNavigation = (action: () => void) => {
        if (dirty) {
            setPendingAction(() => action);
        } else {
            action();
        }
    };

    const handleCancelEditing = () => {
        if (form.template_id === null) return;
        const tplId = form.template_id;
        guardNavigation(() => {
            autoEditTargetRef.current = { templateId: tplId, mode: false };
            if (savedFormRef.current) {
                const restored = structuredClone(savedFormRef.current);
                formRef.current = restored;
                setForm(restored);
            }
            setIsEditing(false);
            setDirty(false);
            setUndoStack([]);
            setInvalidKeys(new Set());
            setHighlightedKeys(new Set());
            setConflictMessage(null);
            router.replace(`${CREATION_ROUTE}?templateId=${tplId}`);
        });
    };

    const handleRestoreTemplate = async () => {
        if (form.template_id === null || restoring) return;
        setRestoring(true);
        try {
            await restoreQATemplateFromEditor(form.template_id);
            setForm((prev) => {
                const updated = { ...prev, is_active: true };
                savedFormRef.current = structuredClone(updated);
                formRef.current = updated;
                return updated;
            });
            setActiveScopes((prev) => {
                if (form.template_id === null) return prev;
                const entry: QAActiveScopeSummary = {
                    template_id: form.template_id,
                    document_no: form.document_no,
                    template_name: form.template_name,
                    revision: form.revision,
                    inspection_type: form.inspection_type,
                    product_type_id: form.product_type_id,
                    product_id: form.product_id,
                    effective_date: form.effective_date || null,
                };
                return [...prev.filter((s) => s.template_id !== entry.template_id), entry];
            });
            toast.success(`Restored ${form.document_no || "template"} to Active. You can now edit it.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to restore QA template.");
        } finally {
            setRestoring(false);
        }
    };

    const handleArchiveTemplate = async () => {
        if (form.template_id === null || archiving) return;
        const targetId = form.template_id;
        setArchiving(true);
        try {
            await archiveQATemplateFromEditor(targetId);
            setForm((prev) => {
                const updated = { ...prev, is_active: false };
                savedFormRef.current = structuredClone(updated);
                formRef.current = updated;
                return updated;
            });
            setActiveScopes((prev) => prev.filter((s) => s.template_id !== targetId));
            setArchiveModalOpen(false);
            setIsEditing(false);
            toast.success(`Archived ${form.document_no || "template"}.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to archive QA template.");
        } finally {
            setArchiving(false);
        }
    };

    const handleDuplicateTemplate = () => {
        if (form.template_id === null) return;
        const sourceDocNo = form.document_no;
        const draft: QATemplateFormState = {
            ...structuredClone(form),
            template_id: null,
            document_no: null,
            revision: "1",
            current_revision_id: null,
            is_active: true,
            template_name: `${form.template_name.trim() || "Untitled template"} (copy)`,
            effective_date: "",
            sections: form.sections.map((s) => ({
                client_id: createClientId(),
                section_id: undefined,
                section_title: s.section_title,
                parameters: s.parameters.map((p) => ({
                    ...p,
                    client_id: createClientId(),
                    parameter_id: undefined,
                })),
            })),
            change_summary: "",
        };
        prevInitialIdRef.current = null;
        prevDuplicateFromRef.current = null;
        savedFormRef.current = null;
        setSavedMeta(null);
        skipNextBootstrapRef.current = null;
        autoEditTargetRef.current = { templateId: null, mode: false };
        setDuplicateFromId(null);
        setActiveTemplateId(null);
        formRef.current = draft;
        setForm(draft);
        setRevisions([]);
        setIsEditing(true);
        setDirty(true);
        setUndoStack([]);
        setActiveTab("build");
        setInvalidKeys(new Set());
        setHighlightedKeys(new Set());
        setConflictMessage(null);
        router.replace(CREATION_ROUTE);
        toast.info(
            `Duplicated ${sourceDocNo || "template"} into a new draft. Choose a non-conflicting scope and effective date before saving.`
        );
    };

    const handleStartNewTemplate = () => {
        guardNavigation(() => {
            const blank = buildBlankForm(inspectionTypes);
            prevInitialIdRef.current = null;
            prevDuplicateFromRef.current = null;
            autoEditTargetRef.current = { templateId: null, mode: false };
            savedFormRef.current = null;
            setSavedMeta(null);
            skipNextBootstrapRef.current = null;
            setDuplicateFromId(null);
            formRef.current = blank;
            setActiveTemplateId(null);
            setForm(blank);
            setRevisions([]);
            setDirty(false);
            setUndoStack([]);
            setIsEditing(true);
            setActiveTab("build");
            setInvalidKeys(new Set());
            setHighlightedKeys(new Set());
            setConflictMessage(null);
            router.push(CREATION_ROUTE);
        });
    };

    const activeInspectionType = useMemo(
        () => inspectionTypes.find((t) => t.type_code === form.inspection_type),
        [inspectionTypes, form.inspection_type]
    );
    const selectedProductTypeName = useMemo(
        () => productTypes.find((pt) => pt.id === form.product_type_id)?.name || "",
        [productTypes, form.product_type_id]
    );
    const selectedProductName = useMemo(() => {
        if (!form.product_id) return "";
        const found = products.find((p) => p.product_id === form.product_id);
        return found ? found.description || "-" : "-";
    }, [products, form.product_id]);

    const conflictingTemplates = useMemo(() => {
        if (form.product_type_id === null) return [];
        return activeScopes.filter(
            (s) =>
                s.template_id !== form.template_id &&
                s.inspection_type === form.inspection_type &&
                s.product_type_id === form.product_type_id &&
                s.product_id === form.product_id
        );
    }, [activeScopes, form.template_id, form.inspection_type, form.product_type_id, form.product_id]);

    const totalExistingChecks = useMemo(
        () => form.sections.reduce((acc, s) => acc + s.parameters.length, 0),
        [form.sections]
    );

    const isInspectionTypeLocked = form.template_id !== null;
    const isScopeLocked = form.template_id !== null && (savedMeta?.product_type_id ?? null) !== null;
    const previousEffectiveDate = form.template_id !== null ? savedMeta?.effective_date ?? null : null;
    const minEffectiveDate = useMemo(
        () => getMinEffectiveDate(previousEffectiveDate, timeZone),
        [previousEffectiveDate, timeZone]
    );

    const templateLifecycle = useMemo(
        () =>
            computeTemplateLifecycle(
                {
                    is_active: form.is_active,
                    revision: form.revision,
                    current_revision_id: form.current_revision_id,
                    effective_date: form.effective_date || null,
                    revisions,
                },
                timeZone
            ),
        [form.is_active, form.revision, form.current_revision_id, form.effective_date, revisions, timeZone]
    );

    const handleRestoreRevision = (rev: QARevisionRecord) => {
        if (!form.is_active) {
            toast.error("Restore this archived template first before loading a past revision into the editor.");
            return;
        }
        const restored = snapshotToFormState(rev, {
            template_id: form.template_id,
            document_no: form.document_no,
            revision: form.revision,
            current_revision_id: form.current_revision_id,
            is_active: form.is_active,
        });
        if (!restored) {
            toast.error("This revision does not contain a restorable snapshot.");
            return;
        }
        // Preserve locked identity & scope fields and keep effective date >= minEffectiveDate
        const safeRestored: QATemplateFormState = {
            ...restored,
            inspection_category: form.inspection_category,
            inspection_type: form.inspection_type,
            product_type_id: isScopeLocked ? form.product_type_id : restored.product_type_id,
            product_id: isScopeLocked ? form.product_id : restored.product_id,
            effective_date:
                restored.effective_date && restored.effective_date >= minEffectiveDate
                    ? restored.effective_date
                    : form.effective_date >= minEffectiveDate
                      ? form.effective_date
                      : "",
        };
        pushUndo(formRef.current);
        formRef.current = safeRestored;
        setForm(safeRestored);
        setIsEditing(true);
        setDirty(true);
        setActiveTab("build");
        setInvalidKeys(new Set());
        toast.info(`Loaded Rev ${rev.revision_code} into editor. Enter a Reason for change and click Save New Revision.`);
    };

    if (loading) {
        return (
            <div className="space-y-4">
                <div className="h-24 rounded-xl border bg-muted/40 animate-pulse" />
                <div className="h-36 rounded-xl border bg-muted/40 animate-pulse" />
                <div className="h-64 rounded-xl border bg-muted/40 animate-pulse" />
            </div>
        );
    }

    if (loadError) {
        return (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-center space-y-3">
                <AlertCircle className="h-7 w-7 text-destructive mx-auto" />
                <p className="text-sm font-semibold text-destructive">{loadError}</p>
                <div className="flex items-center justify-center gap-2">
                    <button
                        type="button"
                        onClick={() => loadBootstrap(activeTemplateId)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/40 bg-background px-3.5 py-1.5 text-xs font-semibold hover:bg-muted cursor-pointer"
                    >
                        <RotateCcw className="h-3.5 w-3.5" /> Retry
                    </button>
                    <button
                        type="button"
                        onClick={() => router.push(LIST_ROUTE)}
                        className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3.5 py-1.5 text-xs font-medium hover:bg-muted cursor-pointer"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" /> Back to Template List
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div ref={topAnchorRef} className="space-y-4 pb-16">
            {/* Top Sticky-style Controlled Header */}
            <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <button
                                type="button"
                                onClick={() => guardNavigation(() => router.push(LIST_ROUTE))}
                                className="inline-flex items-center gap-1 font-semibold hover:text-foreground transition cursor-pointer"
                            >
                                <ArrowLeft className="h-3.5 w-3.5" /> Back to Template List
                            </button>
                            <span>·</span>
                            <span>{form.template_id ? "Controlled QA Template" : "New QA Template"}</span>
                        </div>
                        <h1 className="text-lg font-bold tracking-tight truncate">
                            {form.template_name.trim() || "Untitled QA Template"}
                        </h1>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold tabular-nums">
                                {form.document_no || "Document no. assigned on save"}
                            </span>
                            <span className="text-muted-foreground">·</span>
                            <span className="font-semibold tabular-nums">Rev {form.revision || "1"}</span>
                            <span className="text-muted-foreground">·</span>
                            <button
                                type="button"
                                onClick={() => {
                                    setActiveTab("build");
                                    scrollToElement("qa-section-compliance");
                                }}
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums cursor-pointer transition ${getCoverageBadgeClass(
                                    compliance.percent
                                )}`}
                            >
                                Coverage {compliance.percent}%
                            </button>
                            {!form.is_active ? (
                                <span className="rounded-full border bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                                    Archived
                                </span>
                            ) : form.template_id !== null ? (
                                templateLifecycle.status === "scheduled" ? (
                                    <span
                                        title={`Scheduled to take effect on ${templateLifecycle.scheduledEffectiveDate}; cannot be used for inspections until that date.`}
                                        className="inline-flex items-center gap-1 rounded-full border border-blue-500/40 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 tabular-nums"
                                    >
                                        <CalendarClock className="h-3 w-3" />
                                        Scheduled · from {templateLifecycle.scheduledEffectiveDate}
                                    </span>
                                ) : (
                                    <>
                                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                            Active
                                            {templateLifecycle.scheduledRevisionCode && templateLifecycle.activeRevisionCode
                                                ? ` (Rev ${templateLifecycle.activeRevisionCode})`
                                                : ""}
                                        </span>
                                        {templateLifecycle.scheduledRevisionCode && templateLifecycle.scheduledEffectiveDate && (
                                            <span
                                                title={`Rev ${templateLifecycle.scheduledRevisionCode} is scheduled to take effect on ${templateLifecycle.scheduledEffectiveDate}.`}
                                                className="inline-flex items-center gap-1 rounded-full border border-blue-500/40 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 tabular-nums"
                                            >
                                                <CalendarClock className="h-3 w-3" />
                                                Rev {templateLifecycle.scheduledRevisionCode} scheduled · from{" "}
                                                {templateLifecycle.scheduledEffectiveDate}
                                            </span>
                                        )}
                                    </>
                                )
                            ) : isFutureEffectiveDate(form.effective_date, timeZone) ? (
                                <span
                                    title={`Will be saved as Scheduled until ${form.effective_date}.`}
                                    className="inline-flex items-center gap-1 rounded-full border border-blue-500/40 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 tabular-nums"
                                >
                                    <CalendarClock className="h-3 w-3" />
                                    Scheduled · from {form.effective_date}
                                </span>
                            ) : null}
                            {dirty && (
                                <span className="text-[11px] font-semibold text-destructive">Unsaved changes</span>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {form.template_id !== null && (
                            <button
                                type="button"
                                onClick={() => setHistoryOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted transition cursor-pointer"
                            >
                                <History className="h-3.5 w-3.5" />
                                Revisions ({revisions.length})
                            </button>
                        )}

                        {!isEditing && form.template_id !== null && (
                            <button
                                type="button"
                                onClick={handleDuplicateTemplate}
                                className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted transition cursor-pointer"
                            >
                                <Copy className="h-3.5 w-3.5" />
                                Duplicate
                            </button>
                        )}

                        {!isEditing && form.template_id !== null && form.is_active && (
                            <button
                                type="button"
                                onClick={() => setArchiveModalOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/30 bg-background px-3 py-2 text-xs font-medium text-destructive hover:bg-destructive/10 transition cursor-pointer"
                            >
                                <Archive className="h-3.5 w-3.5" />
                                Archive
                            </button>
                        )}

                        {isEditing ? (
                            <>
                                {form.template_id !== null && (
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={handleCancelEditing}
                                        className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-40 transition cursor-pointer"
                                    >
                                        <X className="h-3.5 w-3.5" /> Cancel Editing
                                    </button>
                                )}
                                <button
                                    type="button"
                                    disabled={undoStack.length === 0 || saving}
                                    onClick={handleUndo}
                                    className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-40 transition cursor-pointer"
                                >
                                    <Undo2 className="h-3.5 w-3.5" /> Undo
                                </button>
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={handleSave}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                                >
                                    {saving ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Save className="h-3.5 w-3.5" />
                                    )}
                                    {form.template_id === null ? "Save Template" : "Save New Revision"}
                                </button>
                            </>
                        ) : form.template_id !== null && !form.is_active ? (
                            <button
                                type="button"
                                disabled={restoring}
                                onClick={handleRestoreTemplate}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                            >
                                {restoring ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <RotateCcw className="h-3.5 w-3.5" />
                                )}
                                Restore Template
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => setIsEditing(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                            >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit Template
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={handleStartNewTemplate}
                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted transition cursor-pointer"
                        >
                            <FilePlus2 className="h-3.5 w-3.5" /> New Template
                        </button>
                    </div>
                </div>

                {/* Read-only controlled document / archived banner */}
                {!isEditing && form.template_id !== null && !form.is_active && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
                        <div className="flex items-center gap-2">
                            <Lock className="h-3.5 w-3.5 shrink-0" />
                            <span>
                                This template is archived. Restore it first before editing or creating a new revision.
                            </span>
                        </div>
                    </div>
                )}
                {!isEditing && form.template_id !== null && form.is_active && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3.5 py-2 text-xs">
                        <div className="flex items-center gap-2 text-muted-foreground">
                            <Lock className="h-3.5 w-3.5 shrink-0" />
                            <span>
                                Controlled revision <strong className="text-foreground">Rev {form.revision}</strong> is locked for viewing. Click{" "}
                                <strong className="text-foreground">Edit Template</strong> to prepare the next revision.
                            </span>
                        </div>
                    </div>
                )}

                {/* 409 Concurrency Conflict Banner */}
                {conflictMessage && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
                        <div className="flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span className="font-medium">{conflictMessage}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => loadBootstrap(activeTemplateId)}
                            className="inline-flex items-center gap-1 rounded-md bg-destructive px-3 py-1 text-xs font-semibold text-destructive-foreground hover:opacity-90 cursor-pointer"
                        >
                            <RotateCcw className="h-3.5 w-3.5" /> Reload Latest Revision
                        </button>
                    </div>
                )}
            </div>

            {/* Build / Preview Tab Bar */}
            <div className="flex items-center gap-1 border-b" role="tablist">
                <button
                    id="qa-tab-build"
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "build"}
                    aria-controls="qa-tabpanel-content"
                    onClick={() => setActiveTab("build")}
                    className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
                        activeTab === "build"
                            ? "border-primary text-foreground"
                            : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                >
                    <Wrench className="h-3.5 w-3.5" /> Build
                </button>
                <button
                    id="qa-tab-preview"
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "preview"}
                    aria-controls="qa-tabpanel-content"
                    onClick={() => setActiveTab("preview")}
                    className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
                        activeTab === "preview"
                            ? "border-primary text-foreground"
                            : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                >
                    <Eye className="h-3.5 w-3.5" /> Preview Form
                </button>
            </div>

            {/* Tab Content */}
            <div
                id="qa-tabpanel-content"
                role="tabpanel"
                aria-labelledby={activeTab === "build" ? "qa-tab-build" : "qa-tab-preview"}
            >
            <AnimatePresence mode="wait">
                {activeTab === "build" ? (
                    <BuilderTab
                        form={form}
                        readOnly={!isEditing}
                        isInspectionTypeLocked={isInspectionTypeLocked}
                        isScopeLocked={isScopeLocked}
                        minEffectiveDate={minEffectiveDate}
                        previousEffectiveDate={previousEffectiveDate}
                        inspectionTypes={inspectionTypes}
                        standardsCatalog={standardsCatalog}
                        productTypes={productTypes}
                        products={products}
                        units={units}
                        conflictingTemplates={conflictingTemplates}
                        compliance={compliance}
                        previewLotSize={previewLotSize}
                        onPreviewLotSizeChange={setPreviewLotSize}
                        invalidKeys={invalidKeys}
                        highlightedKeys={highlightedKeys}
                        onToggleStandard={handleToggleStandard}
                        onSelectInspectionType={handleSelectInspectionType}
                        onLoadStarterChecklist={handleLoadStarterChecklist}
                        onUpdateHeader={handleUpdateHeader}
                        onToggleRecordField={handleToggleRecordField}
                        onAddSection={handleAddSection}
                        onRenameSection={handleRenameSection}
                        onMoveSection={handleMoveSection}
                        onRemoveSection={handleRemoveSection}
                        onAddParameter={handleAddParameter}
                        onDuplicateParameter={handleDuplicateParameter}
                        onUpdateParameter={handleUpdateParameter}
                        onMoveParameter={handleMoveParameter}
                        onRemoveParameter={handleRemoveParameter}
                        onUpdateSampling={handleUpdateSampling}
                        onFixClause={handleFixClause}
                    />
                ) : (
                    <PreviewFormTab
                        form={form}
                        inspectionType={activeInspectionType}
                        standardsCatalog={standardsCatalog}
                        units={units}
                        compliance={compliance}
                        productTypeName={selectedProductTypeName}
                        productName={selectedProductName}
                        previewLotSize={previewLotSize}
                        onPreviewLotSizeChange={setPreviewLotSize}
                    />
                )}
            </AnimatePresence>
            </div>

            {/* Bottom Action Bar */}
            {activeTab === "build" && isEditing ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                    <div className="text-xs text-muted-foreground">
                        {form.template_id === null
                            ? "Saving assigns the next sequential document number and creates Revision 1."
                            : dirty
                              ? "Saving creates an immutable revision snapshot and increments the revision number."
                              : "No unsaved changes. Saving without edits keeps the current revision."}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {form.template_id !== null && (
                            <button
                                type="button"
                                disabled={saving}
                                onClick={handleCancelEditing}
                                className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-40 transition cursor-pointer"
                            >
                                <X className="h-3.5 w-3.5" /> Cancel Editing
                            </button>
                        )}
                        <button
                            type="button"
                            disabled={undoStack.length === 0 || saving}
                            onClick={handleUndo}
                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-40 transition cursor-pointer"
                        >
                            <Undo2 className="h-3.5 w-3.5" /> Undo
                        </button>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={handleSave}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                        >
                            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                            {form.template_id === null ? "Save Template" : "Save New Revision"}
                        </button>
                    </div>
                </div>
            ) : !isEditing && form.template_id !== null ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                    <div className="text-xs text-muted-foreground">
                        {form.is_active
                            ? `Viewing controlled revision Rev ${form.revision}.`
                            : "This template is archived. Restore it to edit or create a new revision."}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                setActiveTab(activeTab === "build" ? "preview" : "build");
                                scrollToTop();
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted transition cursor-pointer"
                        >
                            {activeTab === "build" ? (
                                <>
                                    <Eye className="h-3.5 w-3.5" /> Preview Form
                                </>
                            ) : (
                                <>
                                    <Wrench className="h-3.5 w-3.5" /> Back to Build
                                </>
                            )}
                        </button>
                        {form.is_active ? (
                            <button
                                type="button"
                                onClick={() => setIsEditing(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                            >
                                <Pencil className="h-3.5 w-3.5" /> Edit Template
                            </button>
                        ) : (
                            <button
                                type="button"
                                disabled={restoring}
                                onClick={handleRestoreTemplate}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                            >
                                {restoring ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <RotateCcw className="h-3.5 w-3.5" />
                                )}
                                Restore Template
                            </button>
                        )}
                    </div>
                </div>
            ) : null}

            {/* Floating Back to Top Button */}
            <AnimatePresence>
                {showBackToTop && (
                    <motion.button
                        type="button"
                        initial={{ opacity: 0, y: 12, scale: 0.92 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 12, scale: 0.92 }}
                        transition={{ duration: 0.16 }}
                        onClick={scrollToTop}
                        aria-label="Back to top"
                        className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-1.5 rounded-full border bg-card/95 px-3.5 py-2 text-xs font-semibold text-foreground shadow-lg backdrop-blur-xs hover:bg-muted transition cursor-pointer"
                    >
                        <ArrowUp className="h-3.5 w-3.5" />
                        Back to Top
                    </motion.button>
                )}
            </AnimatePresence>

            <RevisionHistoryDrawer
                isOpen={historyOpen}
                isActive={form.is_active}
                documentNo={form.document_no}
                revisions={revisions}
                timeZone={timeZone}
                inspectionTypes={inspectionTypes}
                standardsCatalog={standardsCatalog}
                productTypes={productTypes}
                products={products}
                units={units}
                previewLotSize={previewLotSize}
                canRestoreRevision={form.is_active}
                onRestoreRevision={handleRestoreRevision}
                onClose={() => setHistoryOpen(false)}
            />

            <StarterChecklistModal
                isOpen={starterModalOpen}
                inspectionTypeLabel={
                    activeInspectionType
                        ? `${activeInspectionType.category_label} · ${activeInspectionType.type_name}`
                        : form.inspection_type.toUpperCase()
                }
                existingSectionCount={form.sections.length}
                existingCheckCount={totalExistingChecks}
                onCancel={() => setStarterModalOpen(false)}
                onAppend={() => applyStarterChecklist("append")}
                onReplace={() => applyStarterChecklist("replace")}
            />

            <EditorArchiveModal
                isOpen={archiveModalOpen}
                documentNo={form.document_no}
                templateName={form.template_name}
                revision={form.revision || "1"}
                busy={archiving}
                onCancel={() => !archiving && setArchiveModalOpen(false)}
                onConfirm={handleArchiveTemplate}
            />

            <UnsavedChangesModal
                isOpen={pendingAction !== null}
                label={form.document_no || form.template_name.trim() || "Untitled QA Template"}
                saving={saving}
                onCancel={() => setPendingAction(null)}
                onDiscard={() => {
                    const next = pendingAction;
                    setPendingAction(null);
                    setDirty(false);
                    next?.();
                }}
                onSaveAndContinue={async () => {
                    const ok = await handleSave();
                    if (ok) {
                        const next = pendingAction;
                        setPendingAction(null);
                        next?.();
                    }
                }}
            />
        </div>
    );
}
