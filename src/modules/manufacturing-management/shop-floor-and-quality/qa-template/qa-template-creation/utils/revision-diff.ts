import {
    CheckKind,
    ControlTag,
    DefectClass,
    ProductOption,
    ProductTypeOption,
    QAInspectionTypeOption,
    QARecordFields,
    QARevisionRecord,
    QARevisionSnapshot,
    QASamplingConfig,
    QAStandardOption,
    QATemplateFormState,
    SamplingLevel,
    SamplingMode,
    SpecialCharacteristic,
    UnitOption,
} from "../../shared/types";
import { formatNumericRange } from "./form-export";
import { createClientId } from "./starter-checklists";

const DEFAULT_RECORD_FIELDS: QARecordFields = {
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
};

const RECORD_FIELD_LABELS: Record<keyof QARecordFields, string> = {
    rec_lot: "Lot / batch number",
    rec_qty: "Lot quantity",
    rec_source_ref: "Source reference",
    rec_gauge: "Gauge ID & calibration due",
    rec_inspector: "Inspector sign-off",
    rec_approver: "Release approval sign-off",
    rec_disposition: "Disposition",
    rec_ncr: "NCR reference",
    rec_car: "CAR reference",
    rec_special_char: "Special characteristic (SC/CC)",
};

export interface RevisionLookupMaps {
    inspectionTypes: QAInspectionTypeOption[];
    standardsCatalog: QAStandardOption[];
    productTypes: ProductTypeOption[];
    products: ProductOption[];
    units: UnitOption[];
}

export interface FieldChange {
    label: string;
    before: string;
    after: string;
}

export interface ParameterDiffItem {
    status: "added" | "removed" | "modified";
    sectionTitle: string;
    testName: string;
    details: FieldChange[];
    summary?: string;
}

export interface RevisionDiffResult {
    headerChanges: FieldChange[];
    standardsAdded: string[];
    standardsRemoved: string[];
    samplingChanges: FieldChange[];
    recordFieldChanges: FieldChange[];
    parameterDiffs: ParameterDiffItem[];
    totalChanges: number;
}

function normalizeSamplingFromSnapshot(snap: QARevisionSnapshot): QASamplingConfig {
    const nested = snap.sampling || {};
    const modeRaw = nested.sampling_mode ?? snap.sampling_mode ?? "iso_2859_1";
    const levelRaw = nested.sampling_level ?? snap.sampling_level ?? "II";
    const level: SamplingLevel = levelRaw === "I" || levelRaw === "III" ? levelRaw : "II";
    const fixedSize = Number(nested.fixed_sample_size ?? snap.fixed_sample_size ?? 5);
    return {
        sampling_mode: (modeRaw === "fixed" ? "fixed" : "iso_2859_1") as SamplingMode,
        sampling_level: level,
        fixed_sample_size: Number.isFinite(fixedSize) && fixedSize >= 1 ? Math.floor(fixedSize) : 5,
        aql_critical: String(nested.aql_critical ?? snap.aql_critical ?? "100"),
        aql_major: String(nested.aql_major ?? snap.aql_major ?? "1.0"),
        aql_minor: String(nested.aql_minor ?? snap.aql_minor ?? "2.5"),
    };
}

function normalizeRecordFieldsFromSnapshot(snap: QARevisionSnapshot): QARecordFields {
    const r = snap.record_fields || {};
    return {
        rec_lot: r.rec_lot ?? DEFAULT_RECORD_FIELDS.rec_lot,
        rec_qty: r.rec_qty ?? DEFAULT_RECORD_FIELDS.rec_qty,
        rec_source_ref: r.rec_source_ref ?? DEFAULT_RECORD_FIELDS.rec_source_ref,
        rec_gauge: r.rec_gauge ?? DEFAULT_RECORD_FIELDS.rec_gauge,
        rec_inspector: r.rec_inspector ?? DEFAULT_RECORD_FIELDS.rec_inspector,
        rec_approver: r.rec_approver ?? DEFAULT_RECORD_FIELDS.rec_approver,
        rec_disposition: r.rec_disposition ?? DEFAULT_RECORD_FIELDS.rec_disposition,
        rec_ncr: r.rec_ncr ?? DEFAULT_RECORD_FIELDS.rec_ncr,
        rec_car: r.rec_car ?? DEFAULT_RECORD_FIELDS.rec_car,
        rec_special_char: r.rec_special_char ?? DEFAULT_RECORD_FIELDS.rec_special_char,
    };
}

export function snapshotToFormState(
    rev: QARevisionRecord,
    liveMeta?: {
        template_id: number | null;
        document_no: string | null;
        revision: string;
        current_revision_id: number | null;
        is_active: boolean;
    }
): QATemplateFormState | null {
    const snap = rev.snapshot_json;
    if (!snap) return null;

    const sections = (Array.isArray(snap.sections) ? snap.sections : []).map((sec) => ({
        client_id: createClientId(),
        section_id: typeof sec.section_id === "number" && sec.section_id > 0 ? sec.section_id : undefined,
        section_title: String(sec.section_title || "General"),
        parameters: (Array.isArray(sec.parameters) ? sec.parameters : []).map((p) => {
            const clsRaw = String(p.defect_class || (p.is_critical ? "Critical" : "Major"));
            const defect_class: DefectClass =
                clsRaw === "Critical" || clsRaw === "Minor" ? clsRaw : "Major";
            const check_kind: CheckKind = p.check_kind === "Attribute" ? "Attribute" : "Measured";
            const scRaw = p.special_characteristic ? String(p.special_characteristic) : "";
            const special_characteristic: SpecialCharacteristic =
                scRaw === "SC" || scRaw === "CC" ? scRaw : "";
            const tagRaw = p.control_tag ? String(p.control_tag) : "";
            const control_tag: ControlTag =
                tagRaw === "CCP" || tagRaw === "OPRP" ? tagRaw : "";

            return {
                client_id: createClientId(),
                parameter_id: typeof p.parameter_id === "number" && p.parameter_id > 0 ? p.parameter_id : undefined,
                test_name: String(p.test_name || ""),
                specification: String(p.specification || ""),
                measurement_method: String(p.measurement_method || ""),
                defect_class,
                check_kind,
                special_characteristic,
                control_tag,
                reaction_plan: String(p.reaction_plan || ""),
                min_value: p.min_value !== null && p.min_value !== undefined ? String(p.min_value) : "",
                max_value: p.max_value !== null && p.max_value !== undefined ? String(p.max_value) : "",
                uom_id: typeof p.uom_id === "number" && p.uom_id > 0 ? p.uom_id : null,
            };
        }),
    }));

    return {
        template_id: liveMeta ? liveMeta.template_id : rev.template_id,
        document_no: liveMeta ? liveMeta.document_no : snap.document_no || rev.document_no || null,
        revision: liveMeta ? liveMeta.revision : rev.revision_code,
        current_revision_id: liveMeta ? liveMeta.current_revision_id : rev.revision_id,
        is_active: liveMeta ? liveMeta.is_active : true,
        inspection_category: String(snap.inspection_category || "production"),
        inspection_type: String(snap.inspection_type || "fqc"),
        template_name: String(snap.template_name || ""),
        description: String(snap.description || ""),
        effective_date: snap.effective_date ? String(snap.effective_date).slice(0, 10) : rev.effective_date || "",
        product_type_id: typeof snap.product_type_id === "number" ? snap.product_type_id : null,
        product_id: typeof snap.product_id === "number" ? snap.product_id : null,
        drawing_ref: String(snap.drawing_ref || ""),
        control_plan_ref: String(snap.control_plan_ref || ""),
        retention_period: String(snap.retention_period || ""),
        standards: Array.isArray(snap.standards) && snap.standards.length > 0 ? snap.standards : ["9001"],
        sampling: normalizeSamplingFromSnapshot(snap),
        record_fields: normalizeRecordFieldsFromSnapshot(snap),
        sections,
        change_summary: "",
    };
}

interface FlatParam {
    key: string;
    sectionTitle: string;
    testName: string;
    specification: string;
    numericRange: string;
    unit: string;
    method: string;
    defectClass: string;
    checkKind: string;
    sc: string;
    tag: string;
    reactionPlan: string;
}

function flattenSnapshotParams(snap: QARevisionSnapshot, unitMap: Map<number, string>): FlatParam[] {
    const out: FlatParam[] = [];
    const usedKeys = new Set<string>();
    for (const sec of Array.isArray(snap.sections) ? snap.sections : []) {
        const secTitle = String(sec.section_title || "General").trim();
        for (const p of Array.isArray(sec.parameters) ? sec.parameters : []) {
            const testName = String(p.test_name || "").trim();
            const baseKey =
                typeof p.parameter_id === "number" && p.parameter_id > 0
                    ? `id:${p.parameter_id}`
                    : `name:${secTitle.toLowerCase()}::${testName.toLowerCase()}`;
            let key = baseKey;
            let suffix = 2;
            while (usedKeys.has(key)) {
                key = `${baseKey}#${suffix++}`;
            }
            usedKeys.add(key);

            const checkKind = p.check_kind === "Attribute" ? "Attribute" : "Measured";
            const unit = checkKind === "Measured" && typeof p.uom_id === "number" ? unitMap.get(p.uom_id) || "" : "";
            const numericRange =
                checkKind === "Measured" ? formatNumericRange(p.min_value, p.max_value, unit) : "";

            out.push({
                key,
                sectionTitle: secTitle,
                testName,
                specification: String(p.specification || "").trim(),
                numericRange,
                unit,
                method: String(p.measurement_method || "").trim(),
                defectClass: String(p.defect_class || (p.is_critical ? "Critical" : "Major")),
                checkKind,
                sc: p.special_characteristic ? String(p.special_characteristic) : "",
                tag: p.control_tag ? String(p.control_tag) : "",
                reactionPlan: String(p.reaction_plan || "").trim(),
            });
        }
    }
    return out;
}

export function compareRevisionSnapshots(
    baseRev: QARevisionRecord,
    targetRev: QARevisionRecord,
    lookups: RevisionLookupMaps
): RevisionDiffResult {
    const empty: RevisionDiffResult = {
        headerChanges: [],
        standardsAdded: [],
        standardsRemoved: [],
        samplingChanges: [],
        recordFieldChanges: [],
        parameterDiffs: [],
        totalChanges: 0,
    };
    const base = baseRev.snapshot_json;
    const target = targetRev.snapshot_json;
    if (!base || !target) return empty;

    const typeMap = new Map(lookups.inspectionTypes.map((t) => [t.type_code, `${t.category_label} · ${t.type_name}`]));
    const stdMap = new Map(lookups.standardsCatalog.map((s) => [s.standard_code, s.standard_name]));
    const ptMap = new Map(lookups.productTypes.map((pt) => [pt.id, pt.name]));
    const prodMap = new Map(lookups.products.map((p) => [p.product_id, p.description || "-"]));
    const unitMap = new Map(lookups.units.map((u) => [u.unit_id, u.unit_shortcut]));

    const resolvePt = (snap: QARevisionSnapshot) =>
        typeof snap.product_type_id === "number"
            ? ptMap.get(snap.product_type_id) || snap.product_type_name || `#${snap.product_type_id}`
            : "-";
    const resolveProd = (snap: QARevisionSnapshot) =>
        typeof snap.product_id === "number"
            ? prodMap.get(snap.product_id) || snap.product_name || `#${snap.product_id}`
            : "All products of type";

    const headerPairs: Array<[string, string, string]> = [
        ["Template Title", String(base.template_name || "-"), String(target.template_name || "-")],
        [
            "Inspection Type",
            typeMap.get(String(base.inspection_type || "")) || String(base.inspection_type || "-"),
            typeMap.get(String(target.inspection_type || "")) || String(target.inspection_type || "-"),
        ],
        [
            "Effective Date",
            base.effective_date ? String(base.effective_date).slice(0, 10) : "-",
            target.effective_date ? String(target.effective_date).slice(0, 10) : "-",
        ],
        ["Product Type", resolvePt(base), resolvePt(target)],
        ["Product", resolveProd(base), resolveProd(target)],
        ["Drawing & Revision", String(base.drawing_ref || "-"), String(target.drawing_ref || "-")],
        ["Control Plan Ref", String(base.control_plan_ref || "-"), String(target.control_plan_ref || "-")],
        ["Retention Period", String(base.retention_period || "-"), String(target.retention_period || "-")],
        ["Description", String(base.description || "-"), String(target.description || "-")],
    ];

    const headerChanges: FieldChange[] = headerPairs
        .filter(([, b, a]) => b.trim() !== a.trim())
        .map(([label, before, after]) => ({ label, before, after }));

    const baseStds = new Set(Array.isArray(base.standards) ? base.standards : []);
    const targetStds = new Set(Array.isArray(target.standards) ? target.standards : []);
    const standardsAdded = [...targetStds].filter((s) => !baseStds.has(s)).map((s) => stdMap.get(s) || s);
    const standardsRemoved = [...baseStds].filter((s) => !targetStds.has(s)).map((s) => stdMap.get(s) || s);

    const bSamp = normalizeSamplingFromSnapshot(base);
    const tSamp = normalizeSamplingFromSnapshot(target);
    const eitherFixed = bSamp.sampling_mode === "fixed" || tSamp.sampling_mode === "fixed";
    const eitherIso = bSamp.sampling_mode !== "fixed" || tSamp.sampling_mode !== "fixed";
    const samplingPairs: Array<[string, string, string]> = [
        ["Sampling Mode", bSamp.sampling_mode === "fixed" ? "Fixed" : "ISO 2859-1", tSamp.sampling_mode === "fixed" ? "Fixed" : "ISO 2859-1"],
        ...(eitherFixed
            ? [
                  [
                      "Fixed Pieces per Check",
                      bSamp.sampling_mode === "fixed" ? String(bSamp.fixed_sample_size) : "-",
                      tSamp.sampling_mode === "fixed" ? String(tSamp.fixed_sample_size) : "-",
                  ] as [string, string, string],
              ]
            : []),
        ...(eitherIso
            ? [
                  [
                      "Inspection Level",
                      bSamp.sampling_mode !== "fixed" ? bSamp.sampling_level : "-",
                      tSamp.sampling_mode !== "fixed" ? tSamp.sampling_level : "-",
                  ] as [string, string, string],
                  [
                      "Critical AQL",
                      bSamp.sampling_mode !== "fixed"
                          ? bSamp.aql_critical === "100"
                              ? "100%"
                              : `${bSamp.aql_critical}%`
                          : "-",
                      tSamp.sampling_mode !== "fixed"
                          ? tSamp.aql_critical === "100"
                              ? "100%"
                              : `${tSamp.aql_critical}%`
                          : "-",
                  ] as [string, string, string],
                  [
                      "Major AQL",
                      bSamp.sampling_mode !== "fixed" ? `${bSamp.aql_major}%` : "-",
                      tSamp.sampling_mode !== "fixed" ? `${tSamp.aql_major}%` : "-",
                  ] as [string, string, string],
                  [
                      "Minor AQL",
                      bSamp.sampling_mode !== "fixed" ? `${bSamp.aql_minor}%` : "-",
                      tSamp.sampling_mode !== "fixed" ? `${tSamp.aql_minor}%` : "-",
                  ] as [string, string, string],
              ]
            : []),
    ];
    const samplingChanges: FieldChange[] = samplingPairs
        .filter(([, b, a]) => b !== a)
        .map(([label, before, after]) => ({ label, before, after }));

    const bRec = normalizeRecordFieldsFromSnapshot(base);
    const tRec = normalizeRecordFieldsFromSnapshot(target);
    const recordFieldChanges: FieldChange[] = (Object.keys(RECORD_FIELD_LABELS) as Array<keyof QARecordFields>)
        .filter((k) => bRec[k] !== tRec[k])
        .map((k) => ({
            label: RECORD_FIELD_LABELS[k],
            before: bRec[k] ? "Included" : "Hidden",
            after: tRec[k] ? "Included" : "Hidden",
        }));

    const baseParams = flattenSnapshotParams(base, unitMap);
    const targetParams = flattenSnapshotParams(target, unitMap);
    const baseByKey = new Map(baseParams.map((p) => [p.key, p]));
    const targetByKey = new Map(targetParams.map((p) => [p.key, p]));

    const parameterDiffs: ParameterDiffItem[] = [];

    for (const tp of targetParams) {
        const bp = baseByKey.get(tp.key);
        if (!bp) {
            parameterDiffs.push({
                status: "added",
                sectionTitle: tp.sectionTitle,
                testName: tp.testName || "Unnamed characteristic",
                details: [],
                summary: [tp.specification, tp.numericRange ? `Range: ${tp.numericRange}` : "", tp.defectClass]
                    .filter(Boolean)
                    .join(" · "),
            });
            continue;
        }

        const fieldPairs: Array<[string, string, string]> = [
            ["Section", bp.sectionTitle, tp.sectionTitle],
            ["Characteristic", bp.testName, tp.testName],
            ["Specification", bp.specification || "-", tp.specification || "-"],
            ["Numeric Range", bp.numericRange || "-", tp.numericRange || "-"],
            ["Unit (UOM)", bp.unit || "-", tp.unit || "-"],
            ["Method / Gauge", bp.method || "-", tp.method || "-"],
            ["Defect Class", bp.defectClass, tp.defectClass],
            ["Check Type", bp.checkKind, tp.checkKind],
            ["SC / CC", bp.sc || "-", tp.sc || "-"],
            ["Control Tag", bp.tag || "-", tp.tag || "-"],
            ["Reaction Plan", bp.reactionPlan || "-", tp.reactionPlan || "-"],
        ];

        const details = fieldPairs
            .filter(([, b, a]) => b !== a)
            .map(([label, before, after]) => ({ label, before, after }));

        if (details.length > 0) {
            parameterDiffs.push({
                status: "modified",
                sectionTitle: tp.sectionTitle,
                testName: tp.testName || bp.testName,
                details,
            });
        }
    }

    for (const bp of baseParams) {
        if (!targetByKey.has(bp.key)) {
            parameterDiffs.push({
                status: "removed",
                sectionTitle: bp.sectionTitle,
                testName: bp.testName || "Unnamed characteristic",
                details: [],
                summary: [bp.specification, bp.defectClass].filter(Boolean).join(" · "),
            });
        }
    }

    const totalChanges =
        headerChanges.length +
        standardsAdded.length +
        standardsRemoved.length +
        samplingChanges.length +
        recordFieldChanges.length +
        parameterDiffs.length;

    return {
        headerChanges,
        standardsAdded,
        standardsRemoved,
        samplingChanges,
        recordFieldChanges,
        parameterDiffs,
        totalChanges,
    };
}
